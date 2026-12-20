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
    program:fixture.logical,
    sql:data.spec.code.sql, request:data.spec, ports, source,
    first:data.first, second:data.second, initial:data.initial, changes:data.changes,
    pipeline:request('python',examples.python[0][1]).code,
    ddir:request('ddir',examples.ddir[0][1]).code.ddir,
  };
  return template.replace(/<!-- trace:(\w+) -->/g,(_,key)=>{
    const v=examplesByName[key];
    if (v===undefined) throw Error('Unknown example: '+key);
    const text=typeof v==='string'?v.trim():JSON.stringify(v,null,2);
    return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  });
}
