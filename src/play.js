import {challenges,fields} from './challenges.js';

const $=id=>document.getElementById(id);
const editor=$('sql');
const namespace='dataflotilla.challenges.v1.';
const memory=new Map();
let local=true;
function save(key,value) {
  memory.set(key,value);
  if(local) {
    try { localStorage.setItem(namespace+key,value); }
    catch { unavailable(); }
  }
}
function read(key) {
  if(local) {
    try { return localStorage.getItem(namespace+key); }
    catch { unavailable(); }
  }
  return memory.get(key)??null;
}
function unavailable() {
  local=false;
  $('storage').textContent='Browser storage unavailable. Progress lasts until reload.';
}

let task,worker,pending,timer,timeout,activeSql,running,frame,queued;
const key=kind=>task.id+'.'+kind;
function progress() {
  let count=0;
  const levels=$('levels');
  levels.replaceChildren();
  challenges.forEach((t,i)=>{
    const done=!!read(t.id+'.solution');
    if(done) count++;
    const a=document.createElement('a');
    a.href='#'+t.id;
    a.title=t.title;
    a.textContent=done?'✓':String(i+1);
    a.setAttribute('aria-label',`Challenge ${i+1}, ${t.title}${done?', solved':''}`);
    if(t===task) a.setAttribute('aria-current','step');
    if(done) a.className='solved';
    levels.append(a);
  });
  $('progress').textContent=count+' of '+challenges.length+' solved';
  $('solution').hidden=!read(key('solution'));
  $('next').hidden=!read(key('solution')) || count===challenges.length;
}
function controls() {
  const checking=pending?.kind==='check'||!!queued;
  $('run').disabled=checking || pending?.kind==='start' || !editor.value.trim();
  $('run').textContent=checking?'Checking…':'Run & check';
  $('pause').disabled=!frame || checking;
  $('step').disabled=!frame || checking;
  $('pause').textContent=running?'Ⅱ Pause':'▶ Play';
  $('source-label').textContent=!frame?'':editor.value===activeSql?'':activeSql===task.starter?'Showing starter':'Showing last run';
}
function notice(text,error=false) {
  $('notice').textContent=text;
  $('notice').className=error?'error':'';
  $('notice').scrollTop=0;
}
function play(on) {
  clearInterval(timer);
  running=on;
  if(on) timer=setInterval(()=>{
    if(!pending && !document.hidden) send({kind:'tick'});
  },2300);
  controls();
}
function setSql(sql) {
  editor.value=sql;
  editor.setSelectionRange(0,0);
  editor.scrollTop=0;
  editor.oninput();
}
editor.oninput=()=>{
  save(key('draft'),editor.value);
  controls();
};
editor.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter') {
    e.preventDefault();
    $('run').click();
  }
};
$('starter').onclick=()=>setSql(task.starter);
$('solution').onclick=()=>setSql(read(key('solution')));
$('help').onclick=()=>$('directions').showModal();
$('hint').onclick=()=>{
  $('guidance').hidden=!$('guidance').hidden;
  $('hint').textContent=$('guidance').hidden?'Hint':'Hide hint';
  if(!$('guidance').hidden) $('guidance').parentElement.scrollTop=$('guidance').parentElement.scrollHeight;
};
$('next').onclick=()=>{
  const i=challenges.indexOf(task);
  const next=challenges.slice(i+1).concat(challenges.slice(0,i)).find(t=>!read(t.id+'.solution'));
  if(next) location.hash=next.id;
};
$('pause').onclick=()=>play(!running);
$('step').onclick=()=>{
  play(false);
  if(!pending) send({kind:'tick'});
};
$('run').onclick=()=>{
  play(false);
  const request={kind:'check',id:task.id,sql:editor.value};
  if(pending) {queued=request;controls();}
  else send(request);
};

function renderSource(data) {
  const {state,change}=data;
  const sources=$('sources');
  sources.replaceChildren();
  for(const name of task.rates?['cargo','rates']:['cargo']) {
    const table=document.createElement('table');
    table.createCaption().textContent=name;
    const header=table.createTHead().insertRow();
    for(const column of fields[name]) {
      const th=document.createElement('th');
      th.textContent=column;
      header.append(th);
    }
    const body=table.createTBody();
    for(const values of state[name]) {
      const row=body.insertRow();
      if(change?.table===name && change.key===values[0]) row.className='changed';
      for(const v of values) row.insertCell().textContent=v;
    }
    sources.append(table);
  }
  $('mutation').textContent=change?
    change.action+' · '+change.table+' ('+[change.key,...change.values??[]].join(', ')+')':
    'Initial snapshot';
}

function cell(tr,values,weight) {
  const td=tr.insertCell();
  if(!values) {
    td.textContent='—';
    td.setAttribute('aria-label','No row');
    return;
  }
  td.textContent=values.map(v=>v===null?'NULL':typeof v==='string' && /^[-+]?\d+$/.test(v)?JSON.stringify(v):String(v)).join('  ·  ')+(weight>1?'  ×'+weight:'');
}
function render(data) {
  frame=data;
  renderSource(data);
  $('epoch').textContent='Stream '+(data.variant+1)+' · Epoch '+data.epoch;
  $('expected').textContent=task.columns.join(' · ');
  $('actual').textContent=data.columns.join(' · ');
  const body=$('pairs');
  body.replaceChildren();
  for(const {target,row,matches} of data.pairs) {
    const tr=body.insertRow();
    tr.className=matches?'equal':'unequal';
    cell(tr,target);
    cell(tr,row?.values,row?.diff);
    const icon=document.createElement('span');
    icon.className='symbol';
    icon.textContent=matches?'✓':'×';
    icon.setAttribute('aria-label',matches?'Match':'Difference');
    tr.cells[1].prepend(icon);
  }
  if(!data.pairs.length) {
    const td=body.insertRow().insertCell();
    td.colSpan=2;
    td.textContent='✓ Both results are empty';
    td.className='equal';
  }
  $('matched').textContent='✓ '+(data.total-data.different)+' matching';
  $('different').textContent='× '+data.different+' different'+(data.total>50?' · first 50 shown':'');
}
function recover(message) {
  clearTimeout(timeout);
  worker?.terminate();
  worker=pending=queued=null;
  frame=null;
  play(false);
  notice(message+' Edit your SQL and run again.',true);
  $('source-label').textContent='Stopped';
}
function send(request) {
  if(!worker) {
    worker=new Worker('./challenge-worker.js?v='+__WORKER__);
    worker.onerror=()=>recover('The SQL worker stopped.');
    worker.onmessage=receive;
  }
  pending=request;
  controls();
  timeout=setTimeout(()=>recover('The SQL worker timed out.'),30000);
  worker.postMessage(request);
}
function receive({data}) {
  clearTimeout(timeout);
  const request=pending;
  pending=null;
  if(data.error) {
    if(request.kind==='tick'||request.kind==='start') return recover(data.error);
    notice(data.error,true);
  } else {
    render(data.frame);
    if(request.kind==='start') {
      activeSql=task.starter;
      notice(editor.value===activeSql?'Edit the query, then check both streams.':'Draft restored. Run to compare it with the target.');
      play(true);
    }
    if(request.kind==='check') {
      activeSql=request.sql;
      $('output').scrollTo(0,0);
      if(data.solved) {
        save(key('solution'),request.sql);
        progress();
        notice('✓ Solved · All '+data.checked+' snapshots matched.');
        play(true);
      } else {
        notice('First difference at stream '+(data.frame.variant+1)+', epoch '+data.frame.epoch+'.',true);
      }
    }
  }
  if(queued) {
    const next=queued;
    queued=null;
    send(next);
  } else controls();
}

function choose() {
  const id=location.hash.slice(1)||read('last');
  const selected=challenges.find(t=>t.id===id)??challenges[0];
  if (location.hash!=='#'+selected.id) history.replaceState(null,'','#'+selected.id);
  if(selected===task) return;
  task=selected;
  save('last',task.id);
  clearTimeout(timeout);
  // Keep the compiled Wasm module for the next challenge. Cancel a still
  // running evaluation so a late answer cannot replace the new task.
  if(pending) {
    worker.terminate();
    worker=null;
  }
  pending=frame=activeSql=queued=null;
  play(false);
  $('number').textContent='0'+(challenges.indexOf(task)+1)+' / '+task.skill;
  $('title').textContent=task.title;
  $('task').textContent=task.description;
  $('guidance').textContent=task.hint;
  $('guidance').hidden=true;
  $('guidance').parentElement.scrollTop=0;
  $('hint').textContent='Hint';
  $('goal').textContent='Return  '+task.columns.join(' · ');
  $('epoch').textContent='Loading';
  for(const id of ['pairs','sources','expected','actual','matched','different','mutation']) $(id).replaceChildren();
  editor.value=read(key('draft'))??task.starter;
  editor.scrollTop=0;
  notice('Opening the SQL engine…');
  progress();
  send({kind:'start',id:task.id});
}
window.addEventListener('hashchange',choose);
choose();
