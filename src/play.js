import './navigation.js';
import {editor as createEditor} from './editor.js';
import {challengeRequest,languages,hint,reference,returns} from './challenge-languages.js';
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
const requested=new URLSearchParams(location.search).get('lang')??read('language');
let language=Object.hasOwn(languages,requested)?requested:'sql';
const code=createEditor($('code'),edit,()=>$('run').click());
const text=()=>language==='sql'?editor.value:code.text();
const prefix=(t,lang=language)=>t.id+'.'+(lang==='sql'?'':lang+'.');
let task,worker,pending,timer,timeout,activeCode,running,frame,queued;
const key=kind=>prefix(task)+kind;
// Preserve previously saved SQL, but require the new positive-total rule
// before crediting a solution that passed the old Port totals challenge.
function solved(t,lang=language) {
  return !!read(prefix(t,lang)+'solution') && (lang!=='sql' || t.id!=='totals' || read('totals.positive')==='yes');
}
function progress() {
  const options=Object.keys(languages);
  let count=0;
  const levels=$('levels');
  levels.replaceChildren();
  challenges.forEach((t,i)=>{
    const passed=options.filter(lang=>solved(t,lang));
    const done=passed.includes(language);
    const complete=passed.length===options.length;
    const summary=complete?'Solved in all languages':passed.length?
      'Solved in '+passed.map(lang=>languages[lang]).join(', '):'';
    if(t===task) {
      for(const button of $('languages').children) {
        const lang=button.dataset.lang;
        const checked=passed.includes(lang);
        button.classList.toggle('solved',checked);
        button.setAttribute('aria-label',languages[lang]+(checked?', solved':', unsolved'));
      }
    }
    if(done) count++;
    const a=document.createElement('a');
    a.href='#'+t.id;
    a.title=[t.title,t.difficulty,summary].filter(Boolean).join(' · ');
    a.classList.add(t.difficulty);
    a.textContent=complete?'★':done?'✓':String(i+1);
    if(complete) a.classList.add('complete');
    a.setAttribute('aria-label',`Challenge ${i+1}, ${t.title}, ${t.difficulty}${summary?', '+summary:''}`);
    if(t===task) a.setAttribute('aria-current','step');
    if(done) a.classList.add('solved');
    levels.append(a);
  });
  $('progress-language').textContent=languages[language];
  $('progress').textContent=count+' of '+challenges.length+' solved';
  $('solution').hidden=!read(key('solution'));
  $('solution').textContent=solved(task)?'My solution':'Previous SQL';
  $('next').hidden=!solved(task) || count===challenges.length;
}
function controls() {
  const checking=pending?.kind==='check'||!!queued;
  $('run').disabled=checking || pending?.kind==='start' || !text().trim();
  $('run').textContent=checking?'Checking…':'Run & check';
  $('diagram').disabled=!frame || checking;
  $('pause').disabled=!frame || checking;
  $('step').disabled=!frame || checking;
  $('pause').textContent=running?'Ⅱ Pause':'▶ Play';
  $('source-label').textContent=checking || !frame || !activeCode || text()===activeCode?'':'Showing last run';
  $('draft').hidden=!read(key('draft')) || text()===read(key('draft'));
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
function loadText(value) {
  if(language==='sql') {
    editor.value=value;
    editor.setSelectionRange(0,0);
    editor.scrollTop=0;
  }else code.load(language,value);
  controls();
}
function edit() {
  save(key('draft'),text());
  controls();
}
editor.oninput=edit;
for(const button of $('languages').children) button.onclick=()=>{
  if(language===button.dataset.lang) return;
  language=button.dataset.lang;
  save('language',language);
  const url=new URL(location.href);
  url.searchParams.set('lang',language);
  history.replaceState(null,'',url);
  choose(true);
};
editor.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter') {
    e.preventDefault();
    $('run').click();
  }
};
$('schema').onclick=()=>$('definitions').showModal();
$('draft').onclick=()=>loadText(read(key('draft')));
$('solution').onclick=()=>loadText(read(key('solution')));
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
  const source=text();
  let program;
  try {program=challengeRequest(task,language,source);}
  catch(e) {notice(e.message,true);controls();return;}
  const request={kind:'check',id:task.id,source,program};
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
  $('actual').textContent=data.columns?.join(' · ')??'Awaiting '+languages[language];
  const body=$('pairs');
  body.replaceChildren();
  if(data.expected) {
    for(const values of data.expected.length?data.expected:[['No rows']]) {
      const tr=body.insertRow();
      cell(tr,values);
      cell(tr,null);
    }
    $('matched').textContent='Run your '+languages[language]+' to compare results.';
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
  notice(message+' Edit your code and run again.',true);
  $('source-label').textContent='Stopped';
}
function send(request) {
  if(!worker) {
    worker=new Worker('./challenge-worker.js?v='+__WORKER__);
    worker.onerror=()=>recover('The worker stopped.');
    worker.onmessage=receive;
  }
  pending=request;
  controls();
  timeout=setTimeout(()=>recover('The worker timed out.'),30000);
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
      activeCode=null;
      const changed=read(key('solution')) && !solved(task);
      const prompt={sql:'Write a query',ddir:'Use a source directly or export "answer"',rust:'Write a DD Toolkit expression',python:'Write a DD Toolkit expression'};
      notice(changed?'New positive-total rule. Recheck your previous SQL.':
        text().trim()?'Draft restored. Run & check to compare '+totalChecks+' snapshots.':
        prompt[language]+' to check '+totalChecks+' snapshots.');
      play(true);
    }
    if(request.kind==='check') {
      activeCode=request.source;
      $('output').scrollTo(0,0);
      if(data.solved) {
        save(key('solution'),request.source);
        if(language==='sql'&&task.id==='totals') save('totals.positive','yes');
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

function choose(force=false) {
  const id=location.hash.slice(1)||read('last');
  const selected=challenges.find(t=>t.id===id)??challenges[0];
  if (location.hash!=='#'+selected.id) history.replaceState(null,'','#'+selected.id);
  if(selected===task && force!==true) return;
  task=selected;
  save('last',task.id);
  clearTimeout(timeout);
  // Keep the compiled Wasm module for the next challenge. Cancel a still
  // running evaluation so a late answer cannot replace the new task.
  if(pending) {
    worker.terminate();
    worker=null;
  }
  pending=frame=activeCode=queued=null;
  play(false);
  graph=!!task.graph;
  $('diagram').hidden=!graph;
  $('source-title').textContent=graph?'Routes':'Live sources';
  $('number').textContent=String(challenges.indexOf(task)+1).padStart(2,'0')+' / '+task.skill;
  $('difficulty').className=task.difficulty;
  $('difficulty').textContent=task.difficulty;
  $('title').textContent=task.title;
  $('task').textContent=task.description;
  $('guidance').textContent=hint(task,language);
  $('guidance').hidden=true;
  $('guidance').parentElement.scrollTop=0;
  $('hint').textContent='Hint';
  for(const link of document.querySelectorAll('.language-guide')) {
    link.href='./guide-'+language+'.html#'+task.id;
    link.textContent=languages[language]+' guide ↗';
    link.title='Open the '+languages[language]+' guide in a new tab';
  }
  $('goal').textContent='Return  '+task.columns.join(' · ');
  $('epoch').textContent='Loading';
  for(const id of ['pairs','sources','expected','actual','matched','different','mutation']) $(id).replaceChildren();
  const sql=language==='sql';
  for(const button of $('languages').children) button.setAttribute('aria-pressed',button.dataset.lang===language);
  $('sql-box').hidden=!sql;
  $('code').hidden=sql;
  $('schema').textContent=sql?'Schema':'Schema & syntax';
  $('ddl').textContent=sql?sources(task).map(s=>s.ddl+';').join('\n\n'):reference(task,language);
  $('returns').textContent='Return in order — '+returns(task).map(c=>c.name+' '+c.ty).join(', ')+'.';
  loadText(read(key('draft'))??'');
  notice('Opening the engine…');
  progress();
  send({kind:'start',id:task.id});
}
window.addEventListener('hashchange',()=>{
  const lang=new URLSearchParams(location.search).get('lang');
  const changed=Object.hasOwn(languages,lang)&&lang!==language;
  if(changed) {language=lang;save('language',lang);}
  choose(changed);
});
choose();
