// Parse only DD Toolkit builder expressions. No eval, imports or arbitrary calls.
import {compileBuilder} from './relations.js';
import {parser as rust} from '@lezer/rust';
import {parser as python} from '@lezer/python';

export const schemas=Object.fromEntries([
  ['orders',['id','units','price']],['fees',['id','fee']]
].map(([name,fields])=>[name,fields.map(name=>({name,ty:'Int'}))]));

export const examples={
  ddir:[
    ['Line totals',`output "totals" = orders
  | filter(((id, units, price), _) -> (units, 1) gt)
  | map(((id, units, price), _) ->
      (id, (units, price) mul));`],
    ['Join fees',`let totals = orders
  | map(((id, n, price), _) -> (id, (n, price) mul));
let extra = fees | map(((id, fee), _) -> (id, fee));
output "bill" = totals | join(extra)
  | map((id, (total, fee)) -> (id, (total, fee) add));`],
    ['Two outputs',`output "all" = orders;
output "bulk" = orders
  | filter(((id, units, price), _) -> (units, 2) gt);`],
  ],
  rust:[
    ['Line totals',`orders
    .filter(col("units").gt(1))
    .select([
        ("id", col("id")),
        ("total", col("units") * col("price")),
    ])`],
    ['Group by price',`orders
    .group_by(col("price"))
    .select([
        ("price", col("price")),
        ("sold", col("units").sum()),
    ])`],
  ],
  python:[
    ['Line totals',`(
    orders.filter(col("units") > 1)
    .select("id", total=col("units") * col("price"))
)`],
    ['Group by price',`(
    orders.group_by("price")
    .select("price", sold=col("units").sum())
)`],
  ],
  sql:[
    ['Line totals',`SELECT id, units * price AS total
FROM orders
WHERE units > 1`],
    ['Group by price',`SELECT price, SUM(units) AS sold
FROM orders
GROUP BY price`],
    ['Join fees',`SELECT o.id, o.units * o.price + f.fee AS bill
FROM orders o JOIN fees f ON o.id = f.id`],
  ],
};

// Only add the shorthand bindings for bare collection names. Full programs
// with input declarations pass through verbatim, including compiler output.
export function bindDdir(text,inputs=schemas) {
  const words=new Set(text.replace(/--[^\n]*|"(?:\\.|[^"\\])*"/g,' ').match(/[A-Za-z_]\w*/g));
  if(words.has('input')) return text;
  const bindings=Object.entries(inputs).filter(([name])=>words.has(name)).map(([name,cols],i)=>
    'let '+name+' = input '+i+' : (('+cols.map(c=>c.ty==='Text'?'List(int)':'int').join(', ')+'), ());\n');
  return bindings.join('')+text;
}

function children(n) {
  const nodes=[];
  for(let c=n.firstChild;c;c=c.nextSibling)
    if(!/^(?:LineComment|BlockComment|Comment|[()[\]{},.;])$/.test(c.name)) nodes.push(c);
  return nodes;
}

export function builder(language,source,inputs=schemas) {
  const rs=language==='rust';
  const text=rs?'fn build() {\n'+source+'\n}':source;
  const tree=(rs?rust:python).parse(text);
  const raw=n=>text.slice(n.from,n.to);
  function fail(n,msg) {
    const line=text.slice(0,n?.from??0).split('\n').length-Number(rs);
    throw Error('Line '+Math.max(line,1)+' · '+msg);
  }
  tree.iterate({enter(n){if(n.type.isError) fail(n,'Check the '+language+' syntax near '+(text.slice(n.from,n.from+22).trim()||'the end of the expression'));}});
  function one(n) {
    const items=children(n);
    if(items.length!==1) fail(n,'Write one query expression.');
    return items[0];
  }
  function name(n) {
    if(n?.name!=='String'||!/^["'][A-Za-z_]\w*["']$/.test(raw(n))) fail(n,'Use a quoted column name.');
    return raw(n).slice(1,-1);
  }
  function call(n) {
    const [callee,args]=children(n);
    if(!['FieldExpression','MemberExpression'].includes(callee.name))
      fail(n,'Use a DD Toolkit method.');
    const [base,method]=children(callee);
    return [base,raw(method),children(args)];
  }
  function expr(n) {
    if(n.name==='ParenthesizedExpression') return expr(one(n));
    if(/^-?\d+$/.test(raw(n)) && Number.isSafeInteger(Number(raw(n)))) return {literal:Number(raw(n))};
    if(n.name==='BinaryExpression') {
      const [left,op,right]=children(n);
      const token=raw(op);
      if(!['+','-','*','/'].includes(token) && (rs||!['==','!=','>','<','>=','<=','&','|'].includes(token)))
        fail(n,'Unsupported expression operator '+token);
      return {binary:[({'==':'=','!=':'<>','&':'AND','|':'OR'})[token]??token,expr(left),expr(right)]};
    }
    if(n.name==='CallExpression') {
      const [fn,args]=children(n);
      if(raw(fn)==='col') return {column:name(one(args))};
      const [base,method,params]=call(n);
      if(['sum','count','min','max'].includes(method)&&!params.length) return {aggregate:{function:method,operand:expr(base)}};
      if(rs && ['gt','lt','ge','le','equals','ne'].includes(method) && params.length===1)
        return {binary:[{gt:'>',lt:'<',ge:'>=',le:'<=',equals:'=',ne:'<>'}[method],expr(base),expr(params[0])]};
    }
    fail(n,'Use col("name"), integer arithmetic, comparisons or .sum().');
  }
  function query(n,scope=inputs) {
    if(n.name==='ParenthesizedExpression') return query(one(n),scope);
    if(Object.hasOwn(scope,raw(n))) return {input:raw(n),steps:[]};
    if(n.name!=='CallExpression') fail(n,'Start with '+Object.keys(scope).join(' or ')+'.');
    const [base,method,args]=call(n);
    const q=query(base,scope);
    const step=[method];
    if(method==='filter'&&args.length===1) step.push(expr(args[0]));
    else if(method==='group_by'&&args.length&&(!rs||args.length===1)) {
      for(const a of args) step.push(!rs&&a.name==='String'?{column:name(a)}:expr(a));
    } else if(['join','left_join'].includes(method)&&args.length===3) {
      step.push(query(args[0],scope),name(args[1]),name(args[2]));
    } else if(method==='difference'&&args.length===1) {
      step.push(query(args[0],scope));
    } else if(method==='distinct'&&!args.length) {
      // A set of complete rows.
    } else if(method==='rolling_sum'&&args.length===5) {
      const [value,partition,order,width,label]=args;
      if(!/^\d+$/.test(raw(width))||Number(raw(width))<1||Number(raw(width))>100000) fail(width,'Use a positive window size up to 100000.');
      step.push(name(partition),name(order),name(label),false,name(value),Number(raw(width)));
    } else if(method==='dense_rank'&&args.length===4) {
      const [partition,order,direction,label]=args;
      if(!['asc','desc'].includes(name(direction))) fail(direction,'Use "asc" or "desc".');
      step.push(name(partition),name(order),name(label),name(direction)==='desc');
    } else if(method==='iterate'&&args.length===1) {
      const fn=args[0];
      if(fn.name!==(rs?'ClosureExpression':'LambdaExpression')) fail(fn,'Pass a single-argument function to .iterate().');
      const param=fn.getChild('ParamList');
      const variable=raw(param).replace(/^\||\|$/g,'').trim();
      if(!/^[a-zA-Z_]\w*$/.test(variable)||Object.hasOwn(scope,variable)) fail(fn,'Choose one new name for the recursive input.');
      step.push(variable,query(fn.lastChild,{...scope,[variable]:true}));
    } else if(method==='select'&&rs&&args.length===1&&args[0].name==='ArrayExpression') {
      for(const tuple of children(args[0])) {
        if(tuple.name!=='TupleExpression'||children(tuple).length!==2) fail(tuple,'Use ("name", expression) pairs.');
        const [key,value]=children(tuple);
        step.push([name(key),expr(value)]);
      }
    } else if(method==='select'&&!rs) {
      for(let i=0;i<args.length;i++) {
        const a=args[i];
        if(a.name==='String') step.push([name(a),{column:name(a)}]);
        else if(a.name==='VariableName'&&args[i+1]?.name==='AssignOp'&&args[i+2]) {
          step.push([raw(a),expr(args[i+2])]);
          i+=2;
        } else fail(a,'Use a column name or alias=expression.');
      }
    } else fail(n,'Unsupported .'+method+'() call. See Schema for available methods.');
    if(method==='select'&&step.length===1) fail(n,'Select at least one field.');
    q.steps.push(step);
    return q;
  }
  const top=one(tree.topNode);
  const statement=rs?one(top.getChild('Block')):top;
  if(statement.name!=='ExpressionStatement') fail(statement,'Write a DD Toolkit query expression.');
  return compileBuilder(query(one(statement)),inputs);
}

export function request(language,text,inputs=schemas) {
  if(text.length>131072) throw Error('Use a shorter program (up to 131072 characters).');
  if(!text.trim()) throw Error('Enter a query or choose an example.');
  const code=language==='ddir'?{ddir:bindDdir(text,inputs)}:language==='sql'?{sql:text}:builder(language,text,inputs);
  return {schemas:inputs,code};
}
