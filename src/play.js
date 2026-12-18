import {diagram} from './network.js';
import {challenges,sources,totalChecks} from './challenges.js';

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

let graph=false;
let task,worker,pending,timer,timeout,activeSql,running,frame,queued;
const key=kind=>task.id+'.'+kind;
// Preserve previously saved SQL, but require the new positive-total rule
// before crediting a solution that passed the old Port totals challenge.
function solved(t) {
  return !!read(t.id+'.solution') && (t.id!=='totals' || read('totals.positive')==='yes');
}
function progress() {
  let count=0;
  const levels=$('levels');
  levels.replaceChildren();
  challenges.forEach((t,i)=>{
    const done=solved(t);
    if(done) count++;
    const a=document.createElement('a');
    a.href='#'+t.id;
    a.title=t.title+' · '+t.difficulty;
    a.classList.add(t.difficulty);
    a.textContent=done?'✓':String(i+1);
    a.setAttribute('aria-label',`Challenge ${i+1}, ${t.title}, ${t.difficulty}${done?', solved':''}`);
    if(t===task) a.setAttribute('aria-current','step');
    if(done) a.classList.add('solved');
    levels.append(a);
  });
  $('progress').textContent=count+' of '+challenges.length+' solved';
  $('solution').hidden=!read(key('solution'));
  $('solution').textContent=solved(task)?'My solution':'Previous SQL';
  $('next').hidden=!solved(task) || count===challenges.length;
}
function controls() {
  const checking=pending?.kind==='check'||!!queued;
  $('run').disabled=checking || pending?.kind==='start' || !editor.value.trim();
  $('run').textContent=checking?'Checking…':'Run & check';
  $('diagram').disabled=!frame || checking;
  $('pause').disabled=!frame || checking;
  $('step').disabled=!frame || checking;
  $('pause').textContent=running?'Ⅱ Pause':'▶ Play';
  $('source-label').textContent=checking || !frame || !activeSql || editor.value===activeSql?'':'Showing last run';
  $('draft').hidden=!read(key('draft')) || editor.value===read(key('draft'));
  $('replay').hidden=!checking;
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
  controls();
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
$('schema').onclick=()=>$('definitions').showModal();
$('draft').onclick=()=>setSql(read(key('draft')));
$('solution').onclick=()=>setSql(read(key('solution')));
$('help').onclick=()=>$('directions').showModal();
$('hint').onclick=()=>{
  $('guidance').hidden=!$('guidance').hidden;
  $('hint').textContent=$('guidance').hidden?'Hint':'Hide hint';
  if(!$('guidance').hidden) $('guidance').parentElement.scrollTop=$('guidance').parentElement.scrollHeight;
};
$('next').onclick=()=>{
  const i=challenges.indexOf(task);
  const next=challenges.slice(i+1).concat(challenges.slice(0,i)).find(t=>!solved(t));
  if(next) location.hash=next.id;
};
$('diagram').onclick=()=>{
  graph=!graph;
  renderSource(frame);
};
$('pause').onclick=()=>play(!running);
$('step').onclick=()=>{
  play(false);
  if(!pending) send({kind:'tick'});
};
$('run').onclick=()=>{
  play(false);
  $('replay').value=0;
  $('replay').max=totalChecks;
  notice('Checking '+totalChecks+' snapshots…');
  $('output').scrollTo(0,0);
  const request={kind:'check',id:task.id,sql:editor.value};
  if(pending) {queued=request;controls();}
  else send(request);
};

function renderSource(data) {
  const {state,change}=data;
  const tables=$('sources');
  tables.replaceChildren();
  tables.classList.toggle('network',graph);
  $('diagram').textContent=graph?'Rows':'Graph';
  if(graph) tables.append(diagram(state,change));
  else for(const {name,types} of sources(task)) {
    const table=document.createElement('table');
    table.createCaption().textContent=name;
    const header=table.createTHead().insertRow();
    for(const [column,type] of Object.entries(types)) {
      const th=document.createElement('th');
      th.textContent=column;
      const note=document.createElement('small');
      note.textContent=type.replace('PRIMARY KEY','PK').replace(' NOT NULL','');
      th.title=column+' '+type;
      th.append(note);
      header.append(th);
    }
    const body=table.createTBody();
    for(const values of state[name]) {
      const row=body.insertRow();
      if(change?.table===name && change.key===values[0]) row.className='changed';
      for(const v of values) row.insertCell().textContent=v;
    }
    tables.append(table);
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
  renderSource(data);
  $('epoch').textContent='Stream '+(data.variant+1)+' · Epoch '+data.epoch;
  $('expected').textContent=task.columns.join(' · ');
  $('actual').textContent=data.columns?.join(' · ')??'Awaiting SQL';
  const body=$('pairs');
  body.replaceChildren();
  if(data.expected) {
    for(const values of data.expected.length?data.expected:[['No rows']]) {
      const tr=body.insertRow();
      cell(tr,values);
      cell(tr,null);
    }
    $('matched').textContent='Run your SQL to compare results.';
    $('different').textContent='';
    return;
  }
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
  if(data.progress) {
    $('replay').value=data.checked;
    notice(data.checked+' / '+data.total+' snapshots · '+data.failed+' mismatched');
    render(data.frame);
    return;
  }
  clearTimeout(timeout);
  const request=pending;
  pending=null;
  if(data.error) {
    if(request.kind==='tick'||request.kind==='start') return recover(data.error);
    if(frame) render(frame);
    notice(data.error,true);
  } else {
    frame=data.frame;
    render(frame);
    if(request.kind==='start') {
      activeSql=null;
      const changed=read(key('solution')) && !solved(task);
      notice(changed?'New positive-total rule. Recheck your previous SQL.':'Write a query to check '+totalChecks+' snapshots.');
      play(true);
    }
    if(request.kind==='check') {
      activeSql=request.sql;
      $('output').scrollTo(0,0);
      if(data.solved) {
        save(key('solution'),request.sql);
        if(task.id==='totals') save('totals.positive','yes');
        progress();
        notice('✓ Solved · All '+data.checked+' snapshots matched.');
        play(true);
      } else {
        const mismatch=$('pairs').querySelector('.unequal');
        if(mismatch) {
          const header=$('output').querySelector('thead');
          $('output').scrollTop=mismatch.getBoundingClientRect().top-header.getBoundingClientRect().bottom;
        }
        notice(data.failed+' / '+data.checked+' mismatched. First difference at stream '+(frame.variant+1)+', epoch '+frame.epoch+'.',true);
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
  graph=!!task.graph;
  $('diagram').hidden=!graph;
  $('source-title').textContent=graph?'Routes':'Live sources';
  $('number').textContent=String(challenges.indexOf(task)+1).padStart(2,'0')+' / '+task.skill;
  $('difficulty').className=task.difficulty;
  $('difficulty').textContent=task.difficulty;
  $('title').textContent=task.title;
  $('task').textContent=task.description;
  $('guidance').textContent=task.hint;
  $('guidance').hidden=true;
  $('guidance').parentElement.scrollTop=0;
  $('hint').textContent='Hint';
  $('goal').textContent='Return  '+task.columns.join(' · ');
  $('epoch').textContent='Loading';
  for(const id of ['pairs','sources','expected','actual','matched','different','mutation']) $(id).replaceChildren();
  $('ddl').textContent=sources(task).map(s=>s.ddl+';').join('\n\n');
  $('returns').textContent='Return columns in this order — '+task.columns.join(', ')+'.';
  editor.value='';
  editor.setSelectionRange(0,0);
  editor.scrollTop=0;
  notice('Opening the SQL engine…');
  progress();
  send({kind:'start',id:task.id});
}
window.addEventListener('hashchange',choose);
choose();
