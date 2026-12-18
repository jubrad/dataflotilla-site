// Parse only DD Toolkit builder expressions. No eval, imports or arbitrary calls.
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
export function bindDdir(text) {
  const words=new Set(text.replace(/--[^\n]*|"(?:\\.|[^"\\])*"/g,' ').match(/[A-Za-z_]\w*/g));
  if(words.has('input')) return text;
  const bindings=Object.entries(schemas).filter(([name])=>words.has(name)).map(([name,cols],i)=>
    'let '+name+' = input '+i+' : (('+cols.map(()=>'int').join(', ')+'), ());\n');
  return bindings.join('')+text;
}

function children(n) {
  const nodes=[];
  for(let c=n.firstChild;c;c=c.nextSibling)
    if(!/^(?:LineComment|BlockComment|Comment|[()[\]{},.;])$/.test(c.name)) nodes.push(c);
  return nodes;
}

export function builder(language,source) {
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
      if(method==='sum'&&!params.length) return {aggregate:{function:'sum',operand:expr(base)}};
      if(rs && ['gt','lt','equals'].includes(method) && params.length===1)
        return {binary:[{gt:'>',lt:'<',equals:'='}[method],expr(base),expr(params[0])]};
    }
    fail(n,'Use col("name"), integer arithmetic, comparisons or .sum().');
  }
  function query(n) {
    if(n.name==='ParenthesizedExpression') return query(one(n));
    if(Object.hasOwn(schemas,raw(n))) return {input:raw(n),groupBy:[],select:[]};
    if(n.name!=='CallExpression') fail(n,'Start with orders or fees.');
    const [base,method,args]=call(n);
    const q=query(base);
    if(method==='filter'&&args.length===1) {
      const test=expr(args[0]);
      q.filter=q.filter?{binary:['AND',q.filter,test]}:test;
    } else if(method==='group_by'&&args.length && (!rs||args.length===1)) {
      for(const a of args) q.groupBy.push(!rs&&a.name==='String'?{column:name(a)}:expr(a));
    } else if(method==='select'&&rs&&args.length===1&&args[0].name==='ArrayExpression') {
      for(const tuple of children(args[0])) {
        if(tuple.name!=='TupleExpression'||children(tuple).length!==2) fail(tuple,'Use ("name", expression) pairs.');
        const [key,value]=children(tuple);
        q.select.push([name(key),expr(value)]);
      }
    } else if(method==='select'&&!rs) {
      for(let i=0;i<args.length;i++) {
        const a=args[i];
        if(a.name==='String') q.select.push([name(a),{column:name(a)}]);
        else if(a.name==='VariableName'&&args[i+1]?.name==='AssignOp'&&args[i+2]) {
          q.select.push([raw(a),expr(args[i+2])]);
          i+=2;
        } else fail(a,'Use a column name or alias=expression.');
      }
    } else fail(n,'Expected .filter(...), .group_by(...) or .select(...).');
    return q;
  }
  const top=one(tree.topNode);
  const statement=rs?one(top.getChild('Block')):top;
  if(statement.name!=='ExpressionStatement') fail(statement,'Write a DD Toolkit query expression.');
  return query(one(statement));
}

export function request(language,text) {
  if(!text.trim()) throw Error('Enter a query or choose an example.');
  const code=language==='ddir'?{ddir:bindDdir(text)}:language==='sql'?{sql:text}:{pipeline:builder(language,text)};
  return {schemas,code};
}
