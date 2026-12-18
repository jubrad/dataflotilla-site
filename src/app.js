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

let worker, pending, timeout, timer, runningSql;
let quantities = menu.map(item=>item.initial);
const rows = new Map();
function controls() {
  inputs.forEach(({less,more,label},i)=>{
    label.textContent=quantities[i];
    less.disabled=!!pending || !runningSql || quantities[i]===0;
    more.disabled=!!pending || !runningSql || quantities[i]===999;
  });
  $('#install').disabled=!!pending || !worker || !$('#sql').value.trim() || runningSql===$('#sql').value;
  $('#auto').disabled=!runningSql;
  $('#sql').readOnly=!!pending?.query;
  $('#preset').disabled=!!pending;
}

function display(value) {return value===null ? 'NULL' : String(value);}
function render({batch,columns}) {
  if (batch.snapshot) {
    rows.clear();
    $('#rows').replaceChildren();
    $('#columns').replaceChildren();
    const head = $('#columns').insertRow();
    for (const label of [...columns,'Weight']) {
      const cell=document.createElement('th');
      cell.textContent=label;
      head.append(cell);
    }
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
  $('#epoch').textContent='Epoch '+batch.epoch;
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
  worker=pending=runningSql=null;
  $('#state').textContent='Stopped';
  $('#state').className='';
  showError(message+' Select Reset to start over.');
  controls();
}
function send(payload) {
  if (pending || !worker) return;
  pending=payload;
  showError('');
  controls();
  timeout=setTimeout(()=>stop('The SQL worker timed out.'),30000);
  worker.postMessage(payload);
}
function receive({data}) {
  clearTimeout(timeout);
  if (data.error) {
    pause();
    showError(data.error);
    if (!runningSql) $('#state').textContent='Unable to start';
    else if (pending.query) $('#hint').textContent='Your previous view is still running.';
  } else {
    if (pending.query) {
      runningSql=pending.query;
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
  controls();
}
function change(index,diff) {
  const quantity=quantities[index]+diff;
  if (quantity>=0 && quantity<=999) send({index,quantity});
}
function pause() {
  clearInterval(timer);
  timer=null;
  $('#auto').textContent='▶  Simulate orders';
}
function install() {
  pause();
  send({query:$('#sql').value,quantities});
}
function reset() {
  worker?.terminate();
  clearTimeout(timeout);
  worker=new Worker('./worker.js?v='+__WORKER__);
  worker.onmessage=receive;
  worker.onerror=()=>stop('The SQL worker stopped.');
  runningSql=pending=null;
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
$('#reset').onclick=reset;
$('#auto').onclick=()=>{
  if (timer) return pause();
  $('#auto').textContent='Ⅱ  Pause orders';
  const tick=()=>{
    if (pending) return;
    const i=Math.floor(Math.random()*menu.length);
    change(i,quantities[i]===999 || (quantities[i] && Math.random()<0.35)?-1:1);
  };
  tick();
  timer=setInterval(tick,1300);
};
reset();
