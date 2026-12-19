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
    ['Line totals',`let total = col("units") * col("price");
orders
    .filter(col("units").gt(1))
    .select([
        ("id", col("id")),
        ("total", total),
    ])`],
    ['Group by price',`orders
    .group_by(col("price"))
    .select([
        ("price", col("price")),
        ("sold", col("units").sum()),
    ])`],
  ],
  python:[
    ['Line totals',`total = col("units") * col("price")
orders.filter(col("units") > 1)
      .select("id", total=total)`],
    ['Group by price',`orders.group_by("price")
      .select("price", sold=col("units").sum())`],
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
  // Treat a leading dot as an explicit Python line continuation in the editor.
  // Preserve line numbers, including in already-parenthesized expressions.
  const text=rs?'fn build() {\n'+source+'\n}':
    source.replace(/([\w)])[ \t]*(?:#[^\n]*)?\r?\n(?=[ \t]*\.[a-zA-Z_])/g,'$1\\\n');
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
  const locals=new Map();
  // Bindings share subtrees here, but the Wasm request serializes each use.
  // Bound the expanded size before lowering a repeatedly doubled expression.
  let size=0;
  function lookup(n,kind) {
    const binding=locals.get(raw(n));
    size+=binding?.size??1;
    if(size>16384) fail(n,'Expanded query is too large. Simplify repeated expressions.');
    if(binding && binding.kind!==kind) fail(n,'Expected a '+kind+' here.');
    return binding?.value;
  }
  function expr(n) {
    const local=lookup(n,'column expression');
    if(local) return local;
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
    const local=lookup(n,'query');
    if(local) return {...local,steps:local.steps.slice()};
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
      if(!/^[a-zA-Z_]\w*$/.test(variable)||Object.hasOwn(scope,variable)||locals.has(variable)) fail(fn,'Choose one new name for the recursive input.');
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
  // A chain starting at an input or a saved query is a relation. Everything
  // else must pass the scalar expression parser, even unused assignments.
  function isQuery(n) {
    if(n.name==='ParenthesizedExpression') return isQuery(one(n));
    if(n.name==='CallExpression') {
      const callee=n.firstChild;
      return ['FieldExpression','MemberExpression'].includes(callee.name)&&isQuery(callee.firstChild);
    }
    return Object.hasOwn(inputs,raw(n)) || locals.get(raw(n))?.kind==='query';
  }
  function assign(statement) {
    const parts=children(statement);
    if(rs) parts.shift(); // let
    const [id,op,rhs]=parts;
    if(statement.name!==(rs?'LetDeclaration':'AssignStatement') || parts.length!==3 ||
      id.name!==(rs?'BoundIdentifier':'VariableName') || raw(op)!=='=')
      fail(statement,rs?'Use let name = expression; before the query.':'Use name = expression before the query.');
    const key=raw(id);
    if(key==='col'||Object.hasOwn(inputs,key)||locals.has(key)) fail(id,'Choose a new local name instead of '+key+'.');
    const before=size,relation=isQuery(rhs);
    const value=relation?query(rhs):expr(rhs);
    locals.set(key,{kind:relation?'query':'column expression',value,size:size-before});
  }
  const body=rs?one(tree.topNode).getChild('Block'):tree.topNode;
  let statements=children(body);
  // Accept a single named query as the entry point. Its parameters are
  // supplied builders, matched by source name, never executable callbacks.
  const fn=statements[0];
  const wrapped=fn?.name===(rs?'FunctionItem':'FunctionDefinition');
  if(wrapped) {
    if(statements.length!==1) fail(fn,'Write one query function.');
    const block=fn.getChild(rs?'Block':'Body');
    const args=fn.getChild('ParamList');
    const resultType=fn.getChild(rs?'TypeIdentifier':'TypeDef');
    if(!block||!args) fail(fn,'Write a query function with a body.');
    if(rs && (!resultType||raw(resultType)!=='Query')) fail(fn,'Return a Query with -> Query.');
    if(!rs && resultType && raw(resultType.lastChild)!=='Query') fail(resultType,'Use Query as the return type.');
    const seen=new Set();
    for(const arg of children(args)) {
      if(!rs && arg.name==='TypeDef' && raw(arg.lastChild)==='Query') continue;
      const id=rs?arg.firstChild:arg;
      if(rs ? arg.name!=='Parameter'||id.name!=='BoundIdentifier'||raw(arg.lastChild)!=='Query'
            : arg.name!=='VariableName') fail(arg,'Use a source name'+(rs?' followed by : Query.':'.'));
      const key=raw(id);
      if(!Object.hasOwn(inputs,key)||seen.has(key)) fail(id,'Use each source name at most once. Available inputs are '+Object.keys(inputs).join(', ')+'.');
      seen.add(key);
    }
    statements=children(block).filter(n=>n.name!==':');
  }
  const last=statements.pop();
  for(const statement of statements) assign(statement);
  if(!last) fail(body,'Finish with a query.');
  let result;
  if(wrapped&&!rs) {
    if(last.name!=='ReturnStatement'||children(last).length!==2) fail(last,'Return the query.');
    result=last.lastChild;
  } else {
    if(last.name!=='ExpressionStatement') fail(last,'Finish with a DD Toolkit query expression.');
    result=one(last);
    if(rs&&result.name==='ReturnExpression') result=result.lastChild;
  }
  return compileBuilder(query(result),inputs);
}

export function request(language,text,inputs=schemas) {
  if(text.length>131072) throw Error('Use a shorter program (up to 131072 characters).');
  if(!text.trim()) throw Error('Enter a query or choose an example.');
  const code=language==='ddir'?{ddir:bindDdir(text,inputs)}:language==='sql'?{sql:text}:builder(language,text,inputs);
  return {schemas:inputs,code};
}
