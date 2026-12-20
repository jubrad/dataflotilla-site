// Capture the example from the same reactor and input adapter the Flow lab ships.
// This runs once at build time. Reading the article needs no running database.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {WASI} from 'node:wasi';
import {connect} from './vendor/connection.mjs';
import {examples,request} from './src/languages.js';

export function trace(wasm) {
  const wasi=new WASI({version:'preview1',args:[],env:{},preopens:{}});
  const instance=new WebAssembly.Instance(new WebAssembly.Module(gunzipSync(wasm)),wasi.getImportObject());
  wasi.initialize(instance);
  const db=connect(instance);
  try {
    const spec=request('sql',examples.sql[0][1]);
    const plan=db.installFlow(spec);
    const initial={orders:[[1,2,5],[2,4,3],[3,1,5],[4,3,4]].map(values=>({values,diff:1})),
      fees:[[1,2],[2,1],[3,3],[4,2]].map(values=>({values,diff:1}))};
    const changes={orders:[{values:[1,2,5],diff:-1},{values:[1,3,5],diff:1}]};
    return {spec,plan,initial,changes,first:db.advanceFlow(initial),second:db.advanceFlow(changes)};
  } finally { db.close(); }
}

// Line totals is a pinned example. Read the actual field numbers, types and
// operations so the short views and their full sources stay in sync.
function programTree(program) {
  const project=program.root.Project;
  const filter=project.input.Filter;
  const input=filter.input.Input;
  const fields=cols=>cols.map(c=>c.name+' '+c.ty).join(', ');
  const expr=({op})=>{
    if ('Field' in op) return 'Field('+op.Field+')';
    if ('Literal' in op) return String(op.Literal);
    const [operator,left,right]=op.Binary;
    return expr(left)+' '+operator+' '+expr(right);
  };
  return [
    'Project',
    ...project.expressions.map((e,i)=>'  '+program.columns[i].name+' = '+expr(e)+' → '+e.ty),
    '└─ Filter',
    '     '+expr(filter.predicate)+' → '+filter.predicate.ty,
    '   └─ Input '+input.table,
    '      '+fields(input.columns),
  ].join('\n');
}

function graphOutline(source) {
  // Keep the top-level operators and bindings. Omit the helpers and the
  // bodies of generated scalar expressions, including nested parentheses.
  return source.split('\n').filter(line=>/^(let |output )/.test(line))
    .map(line=>line.replace(/(filter|map)\(.*?\)(?= \||;)/g,'$1(…)'))
    .join('\n');
}

// Keep an entire weighted row on one line, even inside a larger batch.
function compactJson(value,indent='',prefix=0) {
  const inline=JSON.stringify(value);
  if (inline.length+indent.length+prefix<=36 || typeof value!=='object') return inline;
  const pad=indent+'  ';
  const list=Array.isArray(value);
  const lines=Object.entries(value).map(([key,v])=>{
    const label=list?'':JSON.stringify(key)+': ';
    return pad+label+compactJson(v,pad,label.length);
  });
  return (list?'[':'{')+'\n'+lines.join(',\n')+'\n'+indent+(list?']':'}');
}

const escapeHtml=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function highlight(text) {
  const safe=escapeHtml(text);
  return safe.replace(/--[^\n]*|"(?:\\.|[^"\\])*"|\b(?:SELECT|AS|FROM|WHERE|Project|Filter|Input|let|input|output|filter|map|call|distinct|func|enum)\b|-?\b\d+\b/g,
    (token,i,s)=>{
      if (token.startsWith('--')) return '<span class="comment">'+token+'</span>';
      if (token.startsWith('"')) return s[i+token.length]===':' ? token : '<span class="string">'+token+'</span>';
      return /^[A-Za-z]/.test(token) ? '<b>'+token+'</b>' : '<span class="number">'+token+'</span>';
    });
}

export function article(template, wasm) {
  const data=trace(wasm);
  const {source,...ports}=data.plan;
  // installFlow exposes the lowered graph. Capture the earlier compiler IR
  // separately and refuse to reuse it for a different request or graph.
  const fixture=JSON.parse(readFileSync(new URL('./src/line-totals-program.json',import.meta.url)));
  const digest=text=>createHash('sha256').update(text).digest('hex');
  if (digest(JSON.stringify(data.spec))!==fixture.requestSha256 || digest(source)!==fixture.ddirSha256)
    throw Error('Recapture the Line totals Program for this request and DDIR (see README).');
  const rows=snapshot=>snapshot.result.map(row=>'('+row.values.join(', ')+')').join('  ');
  const examplesByName={
    beforeRows:rows(data.first), afterRows:rows(data.second),
    program:fixture.logical, tree:programTree(fixture.logical), outline:graphOutline(source),
    sql:data.spec.code.sql, request:data.spec, ports, source,
    first:data.first, second:data.second, initial:data.initial, changes:data.changes,
    pipeline:request('python',examples.python[0][1]).code,
    ddir:request('ddir',examples.ddir[0][1]).code.ddir,
  };
  return template.replace(/<!-- trace:(\w+) -->/g,(_,key)=>{
    const v=examplesByName[key];
    if (v===undefined) throw Error('Unknown example: '+key);
    const text=typeof v==='string'?v.trim():compactJson(v);
    return key.endsWith('Rows') ? escapeHtml(text) : highlight(text);
  });
}
