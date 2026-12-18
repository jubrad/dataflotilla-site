import './navigation.js';
import {lessons} from './guide.js';

const $ = id=>document.getElementById(id);
const editor=$('command');
const recent=[];
let worker, pending, timeout, ready=false;
let step=0, guiding=false, completed=false, draft='', previousView;
const objects = new Set();
const label = (n,word)=>n+' '+word+(n===1?'':'s');
const show = value=>value===null?'NULL':String(value);
const quote = name=>'"'+name.replaceAll('"','""')+'"';

function controls() {
  const busy=!ready || !!pending;
  $('run').disabled=busy || !editor.value.trim();
  $('history').disabled=busy || !recent.length;
  $('follow').disabled=busy || previousView===undefined;
  $('advance').disabled=busy || (guiding && !completed);
  $('exit').disabled=$('restore').disabled=!!pending;
  $('reset').disabled=!!pending && pending.kind==='open';
  editor.readOnly=!!pending;
  for (const el of $('objects').querySelectorAll('button')) el.disabled=busy;
}
function loadSql(sql) {
  editor.value=sql;
  editor.setSelectionRange(0,0);
  editor.scrollTop=0;
  controls();
}
function paintLesson() {
  const finished=step===lessons.length;
  const active=guiding && !finished;
  $('exit').hidden=$('restore').hidden=$('progress').hidden=!active;
  $('progress').max=lessons.length;
  $('progress').value=step+(completed?1:0);
  $('step').textContent=active?'Step '+(step+1)+' of '+lessons.length:'Guided tour';
  const button=$('advance');
  if (finished) {
    $('lesson-title').textContent='Your views are live';
    $('lesson-text').textContent='Each run adds 12 crates to Lima with a new shipment ID. Watch busy_ports change. Reset clears the database and restarts the guide.';
    button.textContent='Load challenge →';
  } else if (active) {
    $('lesson-title').textContent=lessons[step].title;
    $('lesson-text').textContent=lessons[step].text;
    button.textContent=step===lessons.length-1?'Finish guide ✓':'Next step →';
  } else {
    $('lesson-title').textContent='Track a shipment';
    $('lesson-text').textContent='Build a table, calculate cargo totals and watch two live views react to a correction. You run each statement in the editor.';
    button.textContent=step || completed?'Resume guide →':'Start guide →';
  }
  controls();
}
$('advance').onclick=()=>{
  if (step===lessons.length) {
    loadSql("INSERT INTO cargo\nSELECT COALESCE(MAX(id), 0) + 1, 'Lima', 12\nFROM cargo;");
    return;
  }
  if (!guiding) {
    draft=editor.value;
    guiding=true;
  }
  if (completed) {
    step++;
    completed=false;
  }
  if (step===lessons.length) {
    guiding=false;
    loadSql(draft);
  } else loadSql(lessons[step].sql);
  paintLesson();
};
$('exit').onclick=()=>{
  guiding=false;
  loadSql(draft);
  paintLesson();
};
$('restore').onclick=()=>loadSql(lessons[step].sql);

function remember(sql) {
  const i=recent.indexOf(sql);
  if (i>=0) recent.splice(i,1);
  recent.unshift(sql);
  if(recent.length>30) recent.pop();
  $('history').replaceChildren(new Option('History',''));
  recent.forEach((text,index)=>{
    const summary=text.replace(/\s+/g,' ').slice(0,65);
    $('history').add(new Option(summary+(text.length>65?'…':''),index));
  });
}
$('history').onchange=()=>{
  if ($('history').value) loadSql(recent[Number($('history').value)]);
  $('history').selectedIndex=0;
};

function typeName(column) {
  return typeof column.ty==='string'?column.ty:Object.keys(column.ty)[0];
}
function addObject({name,columns,view}) {
  if (!objects.size) $('objects').replaceChildren();
  objects.add(name);
  $('count').textContent=label(objects.size,'object');
  const item=document.createElement('button');
  item.type='button';
  item.className='relation';
  const title=document.createElement('strong');
  title.textContent=name;
  const kind=document.createElement('span');
  kind.textContent=view?'Live view':'Table';
  const fields=document.createElement('small');
  fields.textContent=columns.map(c=>c.name+' '+typeName(c)).join(' · ');
  item.append(title,kind,fields);
  item.onclick=()=>send({kind:'statement',sql:'SELECT * FROM '+quote(name)+';',preview:name});
  $('objects').append(item);
  $('objects').scrollTop=$('objects').scrollHeight;
  if (view) {
    if (previousView===undefined) $('follow').replaceChildren();
    $('follow').add(new Option(name,name));
    $('follow').value=previousView=name;
  }
}
$('follow').onchange=()=>send({kind:'follow',name:$('follow').value});

function renderChanges(batch) {
  if (!batch) return;
  $('waiting').hidden=true;
  $('feed').hidden=false;
  const events=$('events');
  if (batch.snapshot) events.replaceChildren();
  const rows=batch.rows.length?batch.rows:[{diff:0,values:[batch.snapshot?'Empty view':'No change']}];
  for (const {diff,values} of rows.toSorted((a,b)=>b.diff-a.diff)) {
    const row=events.insertRow(0);
    row.insertCell().textContent=batch.epoch+(batch.snapshot?' · initial':'');
    const pill=document.createElement('span');
    pill.className='diff '+(diff<0?'neg':diff>0?'pos':'neutral');
    pill.textContent=(diff>0?'+':diff<0?'−':'')+Math.abs(diff);
    row.insertCell().append(pill);
    row.insertCell().textContent=values.map(show).join(' · ');
    if (events.rows.length>100) events.deleteRow(-1);
  }
  $('feed-status').textContent=batch.total>100?'Showing 100 of '+batch.total+' changes.':'−1 removes a row. +1 adds a row.';
  $('feed-scroll').scrollTop=0;
}

function output(status,message,caption) {
  $('status').textContent=status;
  $('message').textContent=message;
  $('message').hidden=!message;
  $('caption').textContent=caption;
  $('failure').hidden=true;
  $('columns').replaceChildren();
  $('rows').replaceChildren();
  $('result-scroll').scrollTo(0,0);
}
function failure(text) {
  output('Error','','Check your SQL and try again.');
  $('failure').hidden=false;
  $('failure').textContent=text;
}
function table(headers,rows) {
  const head=$('columns').insertRow();
  for(const name of headers) {
    const th=document.createElement('th');
    th.textContent=name;
    head.append(th);
  }
  for(const values of rows) {
    const row=$('rows').insertRow();
    for(const value of values) row.insertCell().textContent=show(value);
  }
}
function renderResult(result,epoch) {
  $('epoch').textContent='Epoch '+epoch;
  if (result.kind==='created') {
    addObject(result);
    output('Created',(result.view?'Materialized view ':'Table ')+result.name+' created.',
      result.view?'Changes now follows this view.':'Choose the table in Schema to inspect its contents.');
    table(['Column','Type'],result.columns.map(c=>[c.name,typeName(c)]));
  } else if (result.kind==='write') {
    output('Epoch '+epoch,label(result.affected,'row')+' affected.',
      previousView===undefined?'Select a table in Schema to see the latest rows.':'The materialized views have processed this write.');
  } else {
    const count=(result.total>result.rows.length?'Showing '+result.rows.length+' of ':'')+label(result.total,'row');
    output('Epoch '+epoch,result.total?'':'No matching rows.',
      (pending.preview?'Preview of '+pending.preview+' · ':'')+count+' · Weight counts copies.');
    table([...result.columns.map(c=>c.name),'Weight'],result.rows.map(r=>[...r.values,r.diff]));
  }
}

function stop(message) {
  clearTimeout(timeout);
  worker?.terminate();
  worker=null;
  ready=false;
  pending=null;
  $('state').textContent='Stopped';
  $('state').className='';
  failure(message+' Reset to open a new database.');
  controls();
}
function send(request) {
  if (pending || !worker) return;
  pending=request;
  controls();
  timeout=setTimeout(()=>stop('The SQL worker timed out.'),30000);
  worker.postMessage(request);
}
function receive({data}) {
  clearTimeout(timeout);
  if (data.error) {
    if (pending.kind==='open') return stop(data.error);
    if (pending.kind==='follow') $('follow').value=previousView;
    failure(data.error);
  } else if (data.ready) {
    ready=true;
    $('state').className='ready';
    $('state').textContent='Running in this tab';
  } else {
    if (pending.kind==='follow') previousView=pending.name;
    if (data.result) {
      renderResult(data.result,data.epoch);
      if (!pending.preview) {
        remember(pending.sql);
        if (guiding) {
          completed=true;
          $('progress').value=step+1;
        }
      }
    }
    renderChanges(data.batch);
  }
  pending=null;
  controls();
}
function reset() {
  if (!worker || pending) {
    clearTimeout(timeout);
    worker?.terminate();
    worker=new Worker('./worker.js?v='+__WORKER__);
    worker.onmessage=receive;
    worker.onerror=()=>stop('The SQL worker stopped.');
  }
  pending=null;
  ready=false;
  step=0;
  guiding=completed=false;
  draft='';
  previousView=undefined;
  recent.length=0;
  objects.clear();
  $('state').className='';
  $('state').textContent='Opening database…';
  $('epoch').textContent='Epoch 0';
  $('count').textContent='0 objects';
  $('objects').replaceChildren(emptySchema.cloneNode(true));
  $('events').replaceChildren();
  $('feed').hidden=true;
  $('waiting').hidden=false;
  $('feed-status').textContent='−1 removes a row. +1 adds a row.';
  $('follow').replaceChildren(new Option('No views'));
  $('history').replaceChildren(new Option('History'));
  output('Ready','Run a statement to see its result here.','Queries read a snapshot. Writes update every dependent view.');
  loadSql('');
  paintLesson();
  send({kind:'open'});
}
$('reset').onclick=()=>{
  if (!(objects.size || editor.value || recent.length) || confirm('Clear this database, its SQL history and your editor?')) reset();
};
$('run').onclick=()=>{
  const selected=editor.value.slice(editor.selectionStart,editor.selectionEnd).trim();
  const sql=selected || editor.value.trim();
  if (sql) send({kind:'statement',sql});
};
editor.oninput=controls;
editor.onkeydown=e=>{
  if ((e.ctrlKey||e.metaKey) && e.key==='Enter') {
    e.preventDefault();
    $('run').click();
  }
};
const emptySchema=$('objects').firstElementChild;
reset();
function openGuide() {
  if (location.hash==='#guide' && !guiding && step===0 && !completed) {
    draft=editor.value;
    guiding=true;
    loadSql(lessons[0].sql);
    paintLesson();
  }
}
window.addEventListener('hashchange',openGuide);
openGuide();
