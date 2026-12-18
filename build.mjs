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
for (const entry of ['app','database']) await bundle(entry,{__WORKER__:worker});
const challengeWorker=await bundle('challenge-worker',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('play',{__WORKER__:challengeWorker});
for(const file of ['style.css','database.css','play.css','mark.svg']) copyFileSync('src/'+file,'dist/'+file);
copyFileSync('vendor/notices.txt','dist/notices.txt');
for (const page of ['index.html','database.html','cafe.html']) {
  let html=readFileSync('src/'+page,'utf8');
  // Chrome refetches external favicons on each in-page challenge navigation.
  if (page==='index.html') html=html.replace('href="./mark.svg"', 'href="data:image/svg+xml;base64,'+readFileSync('src/mark.svg','base64')+'"');
  writeFileSync('dist/'+page, html.replace(/\.\/(play.js|app.js|database.js|style.css|database.css|play.css|mark.svg)"/g,
    (_,name) => './'+name+'?v='+hash(readFileSync('dist/'+name))+'"'));
}
writeFileSync('dist/.nojekyll','');
