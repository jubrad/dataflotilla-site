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
const how = await bundle('how',{__WASM__:JSON.stringify(hash(wasm))});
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
const notices=Object.entries(JSON.parse(read('package-lock.json')).packages)
  .filter(([path,dep])=>path&&!dep.dev)
  .map(([path,dep])=>path.slice(13)+' '+dep.version+'\n'+read(path+'/LICENSE'));
writeFileSync('dist/notices.txt',[read('vendor/notices.txt'),...notices].join('\n\n'));
const pages={'index.html':'Challenges','cafe.html':'Café demo','lab.html':'Flow lab','database.html':'SQL workspace'};
writeFileSync('dist/style.css',read('src/style.css')+'\n'+read('src/navigation.css')+'\n'+read('src/query-path.css'));
function header(page) {
  const links=Object.entries({...pages,'how.html':'How it works'}).map(([file,title])=>
    '<a href="./'+(file==='index.html'?'':file)+'"'+(file===page?' aria-current="page"':'')+
    (file==='database.html'?' class="mode"':'')+'>'+title+'</a>').join('');
  const controls=page==='cafe.html'||page==='database.html'?
    '<span id="state" role="status">Opening engine…</span><button id="reset" aria-label="Reset">↺ &nbsp; Reset</button>':'';
  return '<header><div class="wrap"><a class="brand" href="./"><img src="./mark.svg" alt="" width="44">Dataflotilla</a>'+
    '<nav class="site-nav" aria-label="Explore">'+links+'</nav><div class="head-actions">'+controls+
    (!pages[page]?'<a href="./database.html#guide">Try Skiff →</a>':'<button id="help" aria-haspopup="dialog">'+(page==='index.html'?'Challenge help':'Help')+'</button>')+'</div></div></header>';
}
for (const page of Object.keys(pages)) {
  let html=read('src/'+page);
  const guide=read('src/help.html').replace('Page help',page==='index.html'?'Challenge help':pages[page]+' help').replace('<!-- page-guide -->',read('src/'+page.replace('.html','-guide.html')));
  html=html.replace('<!-- header -->',header(page)).replace('<a href="./notices.txt">','<a href="./license.txt">Site terms</a><a href="./notices.txt">').replace('</body>',guide+'</body>');
  // Chrome refetches external favicons on each in-page challenge navigation.
  html=html.replace('href="./mark.svg"', 'href="data:image/svg+xml;base64,'+readFileSync('src/mark.svg','base64')+'"');
  writeFileSync('dist/'+page, html.replace(/\.\/(lab.js|lab.css|play.js|app.js|database.js|style.css|database.css|play.css|mark.svg)"/g,
    (_,name) => './'+name+'?v='+hash(readFileSync('dist/'+name))+'"'));
}
copyFileSync('src/how.css','dist/how.css');
writeFileSync('dist/how.html', read('src/how.html').replace('<!-- header -->',header('how.html'))
  .replace('./how.js"', './how.js?v='+JSON.parse(how)+'"')
  .replace('./how.css"', './how.css?v='+hash(readFileSync('dist/how.css'))+'"')
  .replace('./style.css"', './style.css?v='+hash(readFileSync('dist/style.css'))+'"'));
writeFileSync('dist/.nojekyll','');

// A static article, with the same navigation and no Wasm download on read.
const guideHeader=header('lifecycle.html');
const story=article(read('src/lifecycle.html'),wasm).replace('<!-- header -->',guideHeader);
for(const file of ['lifecycle.css','surface.svg','waterline.svg','depths.svg','turn.svg','shoal.svg'])
  copyFileSync('src/'+file,'dist/'+file);
writeFileSync('dist/lifecycle.html', story.replace(/\.\/(style.css|lifecycle.css|mark.svg)"/g,
  (_,name) => './'+name+'?v='+hash(readFileSync('dist/'+name))+'"'));
