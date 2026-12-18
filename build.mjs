import {build} from 'esbuild';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const hash = data => createHash('sha256').update(data).digest('hex').slice(0,16);
mkdirSync('dist',{recursive:true});
const wasm = readFileSync('vendor/sql.wasm.gz');
writeFileSync('dist/sql.wasm.gz',wasm);
const bundle = async (entry,constants={})=>{
  const result=await build({entryPoints:['src/'+entry+'.js'],write:false,platform:'browser',
    bundle:true,minify:true,define:constants});
  const script=result.outputFiles[0].contents;
  writeFileSync('dist/'+entry+'.js',script);
  return JSON.stringify(hash(script));
};
const worker = await bundle('worker',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('app',{__WORKER__:worker});
for(const file of ['style.css','mark.svg']) copyFileSync('src/'+file,'dist/'+file);
copyFileSync('vendor/notices.txt','dist/notices.txt');
writeFileSync('dist/index.html', readFileSync('src/index.html','utf8').replace(/\.\/(app.js|style.css|mark.svg)"/g,
    (_,name) => './'+name+'?v='+hash(readFileSync('dist/'+name))+'"'));
writeFileSync('dist/.nojekyll','');
