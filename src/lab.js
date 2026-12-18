import './navigation.js';
import {editor} from './editor.js';
import {examples,request,schemas} from './languages.js';

const $=id=>document.getElementById(id);
const fresh=()=>({orders:[[1,2,5],[2,4,3],[3,1,5],[4,3,4]],fees:[[1,2],[2,1],[3,3],[4,2]]});
const events=[['orders',1,3],['orders',3,4],['fees',2,5],['orders',4,1],['orders',2,2],['orders',1,2],['fees',2,1],['orders',3,1],['orders',4,3],['orders',2,4]];
const hints={
  ddir:'Use orders and fees directly. Inputs bind automatically.',
  python:'DD Toolkit expressions · orders and fees are ready to use.',
  rust:'DD Toolkit expressions · orders and fees are ready to use.',
  sql:'Write one unordered SELECT over orders or fees.',
};
const names={ddir:'DDIR',rust:'Rust',python:'Python',sql:'SQL'};
const drafts=new Map();
const code=editor($('code'),dirty,run);
let language,worker,timeout,timer,plan,pending,installed,epoch=0,inputs=fresh(),previous={},snapshot={};
function node(tag,text,cls) {
  const element=document.createElement(tag);
  if(text!=null) element.textContent=text;
  if(cls) element.className=cls;
  return element;
}
const show=value=>value===null?'NULL':String(value);
function table(headers,rows,touched) {
  const t=node('table'), head=t.createTHead().insertRow(),body=t.createTBody();
  for(const h of headers) head.append(node('th',h));
  for(const row of rows.slice(0,100)) {
    const tr=body.insertRow();
    if(row[0]===touched) tr.className='touched';
    for(const value of row) tr.insertCell().append(value instanceof Node?value:show(value));
  }
  return t;
}
function renderInputs(event) {
  $('inputs').replaceChildren();
  for(const [name,cols] of Object.entries(schemas)) {
    const div=node('div');
    div.append(node('h3',name),table(cols.map(c=>c.name),inputs[name],event?.name===name?event.id:undefined));
    $('inputs').append(div);
  }
  $('epoch').textContent='Epoch '+epoch;
  $('event').textContent=event?event.text:'Input columns are integers. Bindings are automatic.';
}
function notice(text,status='ok') {
  $('notice').textContent=text;
  $('notice').dataset.status=status;
}
function controls() {
  const active=!!plan && !pending && installed===code.text();
  $('run').disabled=!!pending;
  $('step').disabled=!active;
  $('auto').disabled=!active;
  $('inspect').disabled=!plan;
  $('auto').textContent=timer?'Ⅱ Pause':'▶ Simulate';
}
function stop() {
  clearInterval(timer);
  timer=null;
}
function dirty() {
  stop();
  controls();
  notice('Edited · Run flow to update the result.','dirty');
}
function display() {
  const key=$('output').value;
  const current=snapshot[key]??[];
  const columns=plan.columns?.map(c=>c.name)??['key','value'];
  const weight=n=>node('span',(n>0?'＋':'')+n,'diff '+(n>0?'pos':'neg'));
  $('rows').replaceChildren(table([...columns,'weight'],current.map(r=>[...r.values,weight(r.diff)])));
  if(!current.length) $('rows').append(node('p','No rows at this epoch.','note'));
  const changes=new Map();
  for(const [rows,sign] of [[previous[key]??[],-1n],[current,1n]]) {
    for(const {values,diff} of rows) {
      const id=JSON.stringify(values.map(v=>[typeof v,show(v)]));
      const delta=(changes.get(id)?.delta??0n)+sign*BigInt(diff);
      if(delta) changes.set(id,{values,delta});
      else changes.delete(id);
    }
  }
  const deltaRows=[...changes.values()].map(({values,delta})=>[weight(delta),values.map(show).join(' · ')]);
  $('changes').replaceChildren(table(['diff','row values'],deltaRows));
  if(!deltaRows.length) $('changes').append(node('p','No change to this output.','note'));
  $('badge').textContent=previous[key]?'Epoch '+epoch:'Initial rows';
  const count=current.length;
  notice(names[language]+' · '+count+' row'+(count===1?'':'s')+(count>100?' · showing first 100':'')+' · '+(timer?'Simulating':'Ready'));
}
function fail(message,discard=true) {
  stop();
  clearTimeout(timeout);
  pending=null;
  if(discard) worker?.terminate();
  if(discard) worker=null;
  plan=null;
  for(const id of ['output','rows','changes']) $(id).replaceChildren();
  $('badge').textContent='Stopped';
  notice(message || 'The worker stopped. Check the graph and run again.','error');
  controls();
}
function send(changes,request,event) {
  if(!worker) {
    worker=new Worker('./lab-worker.js?v='+__WORKER__);
    worker.onerror=e=>{e.preventDefault();fail(e.message);};
    worker.onmessage=({data})=>{
      clearTimeout(timeout);
      if(data.error) return fail(data.error,false);
      if(data.plan) {
        plan=data.plan;
        installed=pending.text;
        previous={};
        $('output').replaceChildren(...Object.keys(data.snapshot).map(name=>new Option(name,name)));
        if(Object.hasOwn(data.snapshot,'result')) $('output').value='result';
        $('bindings').textContent=plan.bindings.map((name,i)=>'Input '+i+' → '+(name??'unit')).join('   ·   ') || 'No live inputs';
        $('ddir').textContent=plan.source;
      } else {
        previous=snapshot;
        const event=pending.event;
        inputs[event.name][event.id-1]=event.next;
        epoch++;
        renderInputs(event);
      }
      snapshot=data.snapshot;
      pending=null;
      display();
      controls();
      if(installed!==code.text()) dirty();
    };
  }
  pending={text:code.text(),event};
  controls();
  timeout=setTimeout(()=>fail('Execution timed out. Simplify the graph and run again.'),plan?5000:20000);
  worker.postMessage({request,changes});
}
function run() {
  if(pending) return;
  stop();
  let spec;
  try {spec=request(language,code.text());}
  catch(e){return fail(e.message,false);}
  notice('Installing '+names[language]+' flow…','busy');
  const initial=Object.fromEntries(Object.entries(inputs).map(([name,rows])=>[name,rows.map(values=>({values,diff:1}))]));
  send(initial,spec);
}
function step() {
  if(!plan || pending || installed!==code.text()) return;
  const [name,id,value]=events[epoch%events.length];
  const old=inputs[name][id-1],next=[...old];
  next[1]=value;
  const text=name+' · id '+id+' · '+schemas[name][1].name+' '+old[1]+' → '+value;
  send({[name]:[{values:old,diff:-1},{values:next,diff:1}]},undefined,{name,id,next,text});
}
function select(lang,source) {
  if(language) drafts.set(language,code.text());
  if(pending) fail('Stopping previous flow…');
  language=lang;
  plan=null;
  stop();
  const text=source??drafts.get(lang)??examples[lang][0][1];
  for(const el of $('langs').children) el.setAttribute('aria-pressed',el.dataset.lang===lang);
  $('example').replaceChildren(new Option('Examples…',''),...examples[lang].map(([label],i)=>new Option(label,i)));
  $('hint').textContent=hints[lang];
  code.load(lang,text);
  for(const id of ['output','rows','changes']) $(id).replaceChildren();
  run();
}
function fromHash() {
  const lang=location.hash.slice(1);
  select(Object.hasOwn(examples,lang)?lang:'ddir');
}
for(const button of $('langs').children) button.onclick=()=>{
  if(button.dataset.lang!==language) location.hash=button.dataset.lang;
};
window.addEventListener('hashchange',fromHash);
$('example').onchange=()=>{
  const index=$('example').value;
  if(index!=='') select(language,examples[language][index][1]);
};
$('output').onchange=()=>{display();if(installed!==code.text())dirty();};
$('step').onclick=()=>{stop();step();};
$('restart').onclick=()=>{
  if(pending) fail('Resetting…');
  inputs=fresh();
  epoch=0;
  renderInputs();
  run();
};
$('auto').onclick=()=>{
  if(timer) {stop();controls();display();}
  else {timer=setInterval(step,1400);step();}
};
$('run').onclick=run;
$('inspect').onclick=()=>{$('copy').textContent='Copy DDIR';$('plan').showModal();};
$('copy').onclick=async ()=>{
  try {await navigator.clipboard.writeText($('ddir').textContent);$('copy').textContent='Copied ✓';}
  catch {window.getSelection().selectAllChildren($('ddir'));$('copy').textContent='Use ⌘ / Ctrl + C';}
};
$('edit').onclick=()=>{
  $('plan').close();
  const source=$('ddir').textContent;
  history.replaceState(null,'','#ddir');
  select('ddir',source);
};
renderInputs();
fromHash();
