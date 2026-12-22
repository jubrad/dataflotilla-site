import {pages, chapters, header, footer} from './shell.mjs';
import {guides} from './guides.mjs';
import {article} from './trace.mjs';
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
await bundle('tide',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('shoals',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('regatta',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('replay',{__WASM__:JSON.stringify(hash(wasm))});
const clusterWorker=await bundle('cluster-node');
await bundle('cluster',{__WORKER__:clusterWorker,__WASM__:JSON.stringify(hash(wasm))});
await bundle('shell');
await bundle('field-guide');
copyFileSync('LICENSE','dist/license.txt');
copyFileSync('src/robots.txt','dist/robots.txt');
const worker = await bundle('worker',{__WASM__:JSON.stringify(hash(wasm))});
for (const entry of ['app','database']) await bundle(entry,{__WORKER__:worker});
const challengeWorker=await bundle('challenge-worker',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('play',{__WORKER__:challengeWorker});
const labWorker=await bundle('lab-worker',{__WASM__:JSON.stringify(hash(wasm))});
await bundle('lab',{__WORKER__:labWorker});
for(const file of ['lab.css','database.css','play.css','mark.svg']) copyFileSync('src/'+file,'dist/'+file);
const read=path=>readFileSync(path,'utf8').replace('<!-- query path -->',()=>readFileSync('src/query-path.html','utf8'));
const licenseFiles={
  'node_modules/qrcode-generator':'vendor/qrcode-generator-LICENSE',
  'node_modules/webrtc-adapter':'node_modules/webrtc-adapter/LICENSE.md'
};
const notices=Object.entries(JSON.parse(read('package-lock.json')).packages)
  .filter(([path,dep])=>path&&!dep.dev)
  .map(([path,dep])=>path.slice(13)+' '+dep.version+'\n'+read(licenseFiles[path]??path+'/LICENSE'));
writeFileSync('dist/notices.txt',[read('vendor/notices.txt'),...notices].join('\n\n'));
writeFileSync('dist/style.css',read('src/style.css')+'\n'+read('src/navigation.css')+'\n'+read('src/query-path.css'));
for(const file of ['tide.css','shoals.css','regatta.css','cluster.css','how.css','guide.css','replay.css','lifecycle.css','surface.svg','waterline.svg','depths.svg','turn.svg','shoal.svg'])
  copyFileSync('src/'+file,'dist/'+file);

for(const page of [...Object.keys(pages),...chapters.map(([file])=>file),'tide.html','shoals.html','regatta.html','replay.html','cluster.html',...Object.keys(guides)]) {
  let html=guides[page]??read('src/'+page);
  if (page==='lifecycle.html') html=article(html,wasm);
  if (pages[page]) {
    const guide=read('src/help.html')
      .replace('Page help',page==='index.html'?'Challenge help':pages[page]+' help')
      .replace('<!-- page-guide -->',read('src/'+page.replace('.html','-guide.html')));
    html=html.replace('</body>',guide+'</body>')
      .replace('<a href="./notices.txt">','<a href="./license.txt">Site terms</a><a href="./notices.txt">');
  }
  html=html.replace('<!-- header -->',header(page)).replace('<!-- footer -->',footer(page))
    .replace('</head>','<script defer src="./shell.js"></script>\n</head>');
  // Chrome refetches external favicons on each in-page challenge navigation.
  html=html.replace('href="./mark.svg"', 'href="data:image/svg+xml;base64,'+readFileSync('src/mark.svg','base64')+'"');
  writeFileSync('dist/'+page,html.replace(/\.\/([a-z-]+\.(?:js|css)|mark\.svg)"/g,
    (_,file) => './'+file+'?v='+hash(readFileSync('dist/'+file))+'"'));
}
writeFileSync('dist/.nojekyll','');
