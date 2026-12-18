import './navigation.js';
import {menu,update} from './menu.js';

const $ = selector => document.querySelector(selector);
const presets = [
  'SELECT drink, units AS cups,\n       units * price AS revenue\nFROM orders\nWHERE units > 0',
  'SELECT SUM(units) AS cups,\n       SUM(units * price) AS revenue\nFROM orders',
  'SELECT drink, units AS cups\nFROM orders\nWHERE units >= 5',
];

function cup(index) {
  const colors = [['#fbefdc','#a75628','#592d19'],['#f9e7dc','#d68858','#ad5c31'],['#e5f0d9','#80a957','#4f782e']][index];
  const [base,fill,top] = colors;
  return `<svg aria-hidden="true" viewBox="0 0 52 52">
    <rect width="52" height="52" rx="14" fill="${base}"/>
    <ellipse cx="25" cy="38" rx="17" ry="3" fill="${fill}" opacity=".35"/>
    <path d="M34 21Q46 19 40 29Q38 32 33 32" stroke="${fill}" stroke-width="3" fill="none"/>
    <path d="M11 19H37Q36 37 27 37H21Q12 37 11 19" fill="${fill}"/>
    <ellipse cx="24" cy="19" rx="13" ry="4.8" fill="#fffdf6"/>
    <ellipse cx="24" cy="20" rx="11" ry="3.2" fill="${top}"/>
    <path d="M17 25Q17 30 21 32" stroke="#fff" stroke-opacity=".6" stroke-width="2" stroke-linecap="round" fill="none"/>
    ${index ? '<path d="M19 19Q21 16 24 19Q29 16 29 19L24 22Z" fill="#fff7e4"/>' : ''}
  </svg>`;
}

const inputs = menu.map(({drink,price},index) => {
  const el = document.createElement('div');
  el.className='item';
  el.innerHTML = cup(index) + `<div class="name">${drink}<small>$${price} each</small></div>
    <div class="count"><button aria-label="Remove ${drink}">−</button><output></output><button aria-label="Add ${drink}">+</button></div>`;
  const [less,more] = el.querySelectorAll('button');
  less.onclick=()=>{pause(); change(index,-1)};
  more.onclick=()=>{pause(); change(index,1)};
  $('#menu').append(el);
  return {less,more,label:el.querySelector('output')};
});

let worker, pending, queued, timeout, timer, runningSql, epoch;
let quantities = menu.map(item=>item.initial);
const rows = new Map();
function controls() {
  inputs.forEach(({less,more,label},i)=>{
    label.textContent=quantities[i];
    less.disabled=!!pending || !runningSql || quantities[i]===0;
    more.disabled=!!pending || !runningSql || quantities[i]===999;
  });
  // A simulated update must never interrupt typing or close the preset menu.
  const foreground = queued ?? (pending?.kind === 'update' ? null : pending);
  $('#install').disabled=!!foreground || !worker || !$('#sql').value.trim() || runningSql===$('#sql').value;
  $('#auto').disabled=!runningSql;
  $('#sql').readOnly=foreground?.kind==='install';
  $('#preset').disabled=!!foreground || !worker;
  $('#run').disabled=!!foreground || !runningSql || !$('#query').value.trim();
  $('#query').readOnly=foreground?.kind==='query';
}

function header(target,columns) {
  target.replaceChildren();
  const head = target.insertRow();
  for (const label of [...columns,'Weight']) {
    const cell=document.createElement('th');
    cell.textContent=label;
    head.append(cell);
  }
}

function showQuery(result,error) {
  $('#query-error').hidden=!error;
  $('#query-error').textContent=error ?? '';
  $('#query-columns').replaceChildren();
  const body=$('#query-rows');
  body.replaceChildren();
  $('#snapshot').textContent=result ? 'Epoch '+epoch : 'Snapshot';
  const status=$('#query-status');
  if (!result) {
    status.textContent=error ? '' : 'Run a query to see a snapshot of the current data.';
    return;
  }
  header($('#query-columns'),result.columns);
  for (const {values,diff} of result.rows) {
    const row=body.insertRow();
    for (const value of [...values,diff]) row.insertCell().textContent=display(value);
  }
  const n=result.total;
  const label=n>result.rows.length ? 'Showing '+result.rows.length+' of '+n : n;
  status.textContent=label+(n===1?' row':' rows')+' · Run again to refresh this snapshot.';
}

function display(value) {return value===null ? 'NULL' : String(value);}
function render({batch,columns}) {
  if (batch.snapshot) {
    rows.clear();
    $('#rows').replaceChildren();
    header($('#columns'),columns);
    $('#events').replaceChildren();
  }
  for (const {values,diff} of batch.rows) {
    const id=JSON.stringify(values,(_,v)=>typeof v==='bigint'?{int:String(v)}:v);
    const weight=(rows.get(id)?.weight??0)+diff;
    if (weight<0) throw Error('Subscription lost a batch. Reset to reconnect.');
    if (weight===0) rows.delete(id);
    else rows.set(id,{values,weight});
  }
  $('#rows').replaceChildren();
  for (const {values,weight} of rows.values()) {
    const row=$('#rows').insertRow();
    for (const value of [...values,weight]) row.insertCell().textContent=display(value);
  }
  $('#empty').hidden=!!rows.size;
  $('#empty').textContent='The view currently has no rows.';
  epoch=batch.epoch;
  $('#epoch').textContent='Epoch '+epoch;
  const events=$('#events');
  const deltas=batch.rows.length ? batch.rows.toSorted((a,b)=>b.diff-a.diff) : [{values:['No change'],diff:0}];
  for (const {values,diff} of deltas) {
    const r=events.insertRow(0);
    r.insertCell().textContent=batch.snapshot?'Initial':batch.epoch;
    const pill=document.createElement('span');
    pill.className='diff '+(diff>0?'pos':diff<0?'neg':'neutral');
    pill.textContent=(diff>0?'+':diff<0?'−':'')+Math.abs(diff);
    r.insertCell().append(pill);
    r.insertCell().textContent=values.map(display).join(' · ');
    if (events.rows.length>30) events.deleteRow(-1);
  }
  events.parentElement.parentElement.scrollTop=0;
}

function showError(msg) {
  $('#error').hidden=!msg;
  $('#error').textContent=msg;
}
function stop(message) {
  pause();
  clearTimeout(timeout);
  worker?.terminate();
  worker=pending=queued=runningSql=null;
  $('#state').textContent='Stopped';
  $('#state').className='';
  showError(message+' Select Reset to start over.');
  controls();
}
function send(payload) {
  if (!worker) return;
  if (pending) {
    // Serialize one user action behind the in-flight order. The controls
    // prevent a second submission until the first one finishes.
    if (pending.kind==='update' && !queued) {
      queued=payload;
      controls();
    }
    return;
  }
  pending=payload;
  if (payload.kind==='update' && !timer) showError('');
  if (payload.kind==='install') {
    // Capture quantities only after any preceding write has committed.
    payload.quantities=quantities;
    showError('');
  }
  controls();
  timeout=setTimeout(()=>stop('The SQL worker timed out.'),30000);
  worker.postMessage(payload);
}
function receive({data}) {
  clearTimeout(timeout);
  if (pending.kind==='query') {
    showQuery(data.error ? null : data,data.error);
  } else if (data.error) {
    showError(data.error);
    if (pending.kind==='update') pause();
    else if (!runningSql) $('#state').textContent='Unable to start';
    else $('#hint').textContent='Your previous view is still running.';
  } else {
    if (pending.kind==='install') {
      runningSql=pending.sql;
      showQuery();
      $('#write').textContent='Use + or − to update an order.';
      $('#hint').textContent='Edit the query to try your own view.';
    } else {
      quantities[pending.index]=pending.quantity;
      $('#write').textContent=update(pending.index,pending.quantity);
    }
    try {render(data);} catch(e) {return stop(e.message);}
    $('#state').className='ready';
    $('#state').textContent='Running in this tab';
  }
  pending=null;
  if (queued) {
    const action=queued;
    queued=null;
    send(action);
  } else controls();
}
function change(index,diff) {
  const quantity=quantities[index]+diff;
  if (quantity>=0 && quantity<=999) send({kind:'update',index,quantity});
}
function pause() {
  clearInterval(timer);
  timer=null;
  $('#auto').textContent='▶  Simulate orders';
}
function install() {
  send({kind:'install',sql:$('#sql').value});
}
function reset() {
  pause();
  worker?.terminate();
  clearTimeout(timeout);
  worker=new Worker('./worker.js?v='+__WORKER__);
  worker.onmessage=receive;
  worker.onerror=()=>stop('The SQL worker stopped.');
  runningSql=pending=queued=null;
  $('#query').value=$('#query').defaultValue;
  showQuery();
  for (const id of ['#rows','#events','#columns']) $(id).replaceChildren();
  $('#epoch').textContent='View';
  $('#empty').hidden=false;
  $('#empty').textContent='Loading the first snapshot…';
  $('#write').textContent='Waiting for the first orders…';
  quantities=menu.map(item=>item.initial);
  $('#state').textContent='Loading SQL engine…';
  $('#state').className='';
  $('#sql').value=presets[0];
  $('#preset').selectedIndex=0;
  install();
}
$('#sql').oninput=()=>{
  const preset = presets.indexOf($('#sql').value);
  $('#preset').selectedIndex = preset < 0 ? presets.length : preset;
  $('#hint').textContent='Apply to replace the view and restart its feed.';
  controls();
};
$('#preset').onchange=()=>{
  $('#sql').value=presets[$('#preset').selectedIndex];
  install();
};
$('#install').onclick=install;
$('#query').oninput=controls;
$('#run').onclick=()=>send({kind:'query',sql:$('#query').value});
for (const [editor,button] of [['#sql','#install'],['#query','#run']]) {
  $(editor).onkeydown=event=>{
    if ((event.ctrlKey || event.metaKey) && event.key==='Enter') {
      event.preventDefault();
      $(button).click();
    }
  };
}
$('#reset').onclick=reset;
$('#auto').onclick=()=>{
  if (timer) return pause();
  $('#auto').textContent='Ⅱ  Pause orders';
  const tick=()=>{
    if (pending) return;
    const i=Math.floor(Math.random()*menu.length);
    change(i,quantities[i]===999 || (quantities[i] && Math.random()<0.35)?-1:1);
  };
  timer=setInterval(tick,1300);
  tick();
};
reset();
