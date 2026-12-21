import {load} from './engine.js';
import {connectStore,transaction,names} from './cluster-store.js';

const $=selector=>document.querySelector(selector);
const labels=['Alpha','Bravo','Charlie','Delta'];
const key='skiff-lab-'+crypto.randomUUID();
const nodes=[], actions=[], start=performance.now();
const expected={Sales:[0],Units:[0]};
const checked={Sales:0,Units:0};
const limit=1000;
let electionAfter=0,attempt,store,module,state,paused=false,nextOrder=0,experiment=0,stopped=false;
const active=()=>nodes.filter(n=>n.mode==='online');
const find=id=>nodes.find(n=>n.id===id);
function log(text){
  const entry=document.createElement('li');
  const t=document.createElement('time');
  t.textContent=((performance.now()-start)/1000).toFixed(1)+'s';
  entry.append(t,document.createTextNode(text));
  $('#events').prepend(entry);
  if($('#events').children.length>60)$('#events').lastChild.remove();
}
function send(node,op,data={}){
  // Each round waits for all replies before accepting another command.
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error(node.label+' did not reply. Reset the lab to restart.')),15000);
    node.worker.onmessage=({data})=>{
      clearTimeout(timer);
      if(data.error)reject(Error(data.error));
      else resolve(data.result);
    };
    node.worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))};
    node.worker.postMessage({op,...data});
  });
}
function slot(){
  const label=labels[nodes.length];
  const el=$('#node').content.firstElementChild.cloneNode(true);
  el.querySelector('strong').textContent=label;
  const node={label,el,mode:'offline',generation:0};
  el.dataset.label=label;
  for(const button of el.querySelectorAll('button')){
    button.onclick=()=>actions.push([node,button.dataset.op]);
  }
  $('#fleet').append(el);
  nodes.push(node);
  return node;
}
async function launch(node){
  node.id=node.label+'-'+(++node.generation);
  node.mode='joining';
  node.recovering=new Set();
  node.worker=new Worker('./cluster-node.js?v='+__WORKER__,{name:node.id});
  await send(node,'start',{id:node.id,module,key});
  node.mode='online';
  log(node.label+' joined the cluster.');
}
function terminate(node){
  node.worker.terminate();
  node.mode='offline';
}
function apply(node,op){
  if(op==='add')return launch(nodes.find(n=>n.mode==='offline')??slot());
  if(!node)return;
  if(op==='restart'&&node.mode==='offline')return launch(node);
  if(op==='kill'&&node.mode!=='offline'){
    terminate(node);
    log(node.label+' stopped. Its worker was terminated.');
    if(state.leader===node.id){
      // Stretch this interval so a reader can see the data plane advance.
      electionAfter=performance.now()+2400;
      log('Holding the election for 2.4 s so you can watch the publishers.');
    }
  }else if(op==='pause'&&node.mode==='online'){
    node.heldSales=state.jobs.Sales.owner===node.id;
    node.mode='paused';
    node.until=performance.now()+3000;
    log(node.label+' paused. Waiting 3 seconds before replacement.');
  }else if(op==='resume'&&node.mode==='paused'){
    node.mode='online';
    log(node.label+' resumed with its previous assignments.');
  }else if(op==='drain'&&node.mode==='online'&&active().length>1){
    node.mode='draining';
    log(node.label+' is handing off its work.');
  }
}
async function append(){
  const n=state.orders.length;
  const units=1+(n*7)%5,price=[3,5,6][n%3];
  await transaction(store,s=>s.orders.push({units,price}));
  expected.Sales.push(expected.Sales[n]+units*price);
  expected.Units.push(expected.Units[n]+units);
  nextOrder=performance.now()+1500;
}

async function reconcile(){
  const live=active();
  const eligible=live.map(n=>n.id);
  const waiting=nodes.filter(n=>n.mode==='paused'&&n.until>performance.now()).map(n=>n.id);
  if(!live.length)return;
  if(!eligible.includes(state.leader)&&!waiting.includes(state.leader)){
    if(performance.now()<electionAfter)return;
    const terms=await Promise.all(live.map(n=>send(n,'elect',{term:state.term})));
    if(terms.filter(Boolean).length!==1)throw Error('Expected exactly one election winner');
    state=await transaction(store);
    log(find(state.leader).label+' elected scheduler for term '+state.term+'.');
    // Existing publishers can still advance before the next placement pass.
    return;
  }
  if(!eligible.includes(state.leader))return;
  if(names.some(name=>{
    const {owner}=state.jobs[name];
    return !eligible.includes(owner)&&!waiting.includes(owner);
  })){
    const ok=await send(find(state.leader),'place',{term:state.term,eligible,waiting});
    if(!ok)throw Error('Scheduler term changed during placement');
    const next=await transaction(store);
    for(const name of names){
      const job=next.jobs[name];
      if(job.revision===state.jobs[name].revision)continue;
      log(find(job.owner).label+' took ownership of '+name+' · revision '+job.revision+'.');
    }
    state=next;
  }
  for(const n of nodes.filter(n=>n.mode==='draining')){
    if(state.leader!==n.id && names.every(name=>state.jobs[name].owner!==n.id)){
      terminate(n);
      log(n.label+' drained and stopped.');
    }
  }
}

async function advance(node){
  node.replay='';
  for(const change of await send(node,'advance')){
    const {name,from,results}=change;
    if(change.fenced){
      log(node.label+' discarded its stale '+name+' assignment.'+(change.rejected?' Storage rejected the write.':''));
      if(attempt?.node===node)attempt.fenced=name;
    }else if(change.replay){
      node.replay='Replayed '+change.replay+' / '+state.jobs[name].offset;
      if(change.replay===state.jobs[name].offset)log(node.label+' rebuilt '+name+' through order '+change.replay+'.');
    }else{
      if(from!==checked[name])throw Error(name+' skipped or repeated a position');
      for(const total of results){
        if(total!==expected[name][++checked[name]])throw Error(name+' total diverged at '+checked[name]);
      }
      if(node.recovering?.has(name)){
        log(name+' caught up on '+node.label+' through order '+checked[name]+'.');
        node.recovering.delete(name);
      }
    }
    if(change.replay)node.recovering.add(name);
  }
}

const experiments=[
  ['Lose the scheduler','Kill the scheduler. The other nodes elect a successor. If the scheduler held no views, both totals can keep changing throughout the election.','Kill scheduler','kill'],
  ['Move a live view','Pause the Sales owner. Watch its last total stay readable as orders arrive. After three seconds, a replacement can replay the journal and catch up.','Pause Sales owner','pause'],
  ['Bring back an old owner','Resume a paused node after Sales has moved. The old assignment has expired. The new publisher keeps its job.','Resume node','resume'],
  ['Plan a handoff','Drain the Units owner. Its replacement takes ownership before the old worker shuts down. Restart the node to bring it back as a standby.','Drain Units owner','drain'],
];
function target(){
  if(!state)return;
  const n=[find(state.leader),find(state.jobs.Sales.owner),nodes.find(n=>n.mode==='paused'&&n.heldSales&&state.jobs.Sales.owner!==n.id),find(state.jobs.Units.owner)][experiment];
  if(experiment===2)return n;
  if(n?.mode==='online'&&active().length>1)return n;
}
// Explain changes using observed roles and committed positions, even if
// the visitor changes the topology midway through an experiment.
function observation(){
  if(!attempt){
    if(experiment===2&&!target())return 'Pause the Sales owner and wait for Sales to move. Then resume the old worker to see why a stale result cannot replace a newer one.';
    if(experiment!==2&&state&&active().length<2)return 'Start a second node so there is a replacement ready for this experiment.';
    return experiments[experiment][1];
  }
  const {node,id,term}=attempt;
  const sales=state.jobs.Sales;
  switch(experiment){
    case 0:
      if(state.term===term)return 'Waiting for an election. Other workers can still publish under their existing assignments.';
      return 'Term '+state.term+' replaced term '+term+'. '+(find(state.leader)?.label??'A new node')+' won the election. Only views that lost their owner need to move.';
    case 1:
      if(sales.owner===id)return node.mode==='paused'?'Orders keep arriving. The last Sales total stays readable while the scheduler waits to see if '+node.label+' returns.':'Sales still has its original owner. A short pause does not require a handoff.';
      return (find(sales.owner)?.label??'A replacement')+' took Sales revision '+sales.revision+'. '+(sales.offset<state.orders.length?'Watch the gap shrink as it replays orders.':'Sales has caught up. The previous owner’s claim has expired.');
    case 2:
      return attempt.fenced?node.label+' discarded its old '+attempt.fenced+' assignment. Only the worker with the current revision can publish.':node.label+' rejoined. It must check who owns each view before publishing.';
    case 3:
      return node.mode==='offline'?node.label+' stopped after handing off its roles. Restart it to add a standby.':'The scheduler moves work off '+node.label+' before shutting it down.';
  }
}
function lesson(){
  const [title,,action]=experiments[experiment];
  $('#number').textContent='0'+(experiment+1);
  $('#title').textContent=title;
  $('#copy').textContent=observation();
  $('#try').textContent=action;
  $('#try').disabled=!!attempt||!target();
}
function next(){
  attempt=null;
  experiment=(experiment+1)%experiments.length;
  lesson();
}
$('#try').onclick=()=>{
  const n=target();
  if(!n)return;
  attempt={node:n,id:n.id,term:state.term};
  actions.push([n,experiments[experiment][3]]);
  $('#try').disabled=true;
};
$('#next').onclick=next;
$('#feed').onclick=()=>{
  paused=!paused;
  $('#feed').textContent=paused?'Resume orders':'Pause orders';
};
$('#reset').onclick=()=>location.reload();
$('#add').onclick=()=>{actions.push([null,'add']);$('#add').disabled=true};

for(const name of names){
  const view=document.createElement('div');
  view.id=name;
  view.innerHTML='<div class="line"><b>'+name+'</b><span></span></div><strong>—</strong><small></small>';
  $('.views').append(view);
}

function render(){
  const count=state.orders.length;
  const leader=find(state.leader);
  $('#term').textContent='Term '+state.term+' · '+(leader?.mode==='online'?leader.label+' schedules work':'Awaiting election');
  $('#ready').textContent=active().length+' of '+nodes.length+' online';
  $('#input').textContent=count+' orders · '+(count===limit?'Limit reached':paused?'Paused':'Live');
  $('#feed').disabled=count===limit;
  $('#add').disabled=nodes.length>=labels.length&&!nodes.some(n=>n.mode==='offline');
  for(const n of nodes){
    const {el,mode,id,label}=n;
    el.dataset.mode=mode;
    const jobs=names.filter(name=>state.jobs[name].owner===id);
    const roles=[...(state.leader===id?['Scheduler']:[]),...jobs];
    el.querySelector('.role').textContent=mode==='offline'?'Offline':roles.join(' · ')||'Standby';
    const detail=jobs.map(name=>name+' r'+state.jobs[name].revision).join(' · ');
    el.querySelector('small').textContent=mode==='paused'?'Paused':mode==='draining'?'Draining':
      mode==='offline'?'Worker stopped':n.replay||detail||(state.leader===id?'Term '+state.term:'Available');
    const [pause,drain,kill]=el.querySelectorAll('button');
    pause.dataset.op=mode==='offline'?'restart':mode==='paused'?'resume':'pause';
    pause.textContent=mode==='offline'?'Restart':mode==='paused'?'Resume':'Pause';
    pause.disabled=mode==='draining';
    drain.hidden=mode!=='online';
    drain.disabled=active().length<2;
    kill.hidden=mode==='offline';
    for(const b of [pause,drain,kill])b.setAttribute('aria-label',b.textContent+' '+label);
  }
  let lag=0;
  for(const name of names){
    const job=state.jobs[name],offset=job.offset;
    if(offset!==checked[name])throw Error('Unverified '+name+' position');
    const view=$('#'+name);
    const delta=count-offset;
    lag=Math.max(lag,delta);
    view.querySelector('strong').textContent=offset?(name==='Sales'?'$':'')+job.total.toLocaleString('en-US'):'—';
    view.querySelector('span').textContent=delta?delta+' behind':'Current';
    view.querySelector('small').textContent='Through order '+offset;
    view.classList.toggle('behind',delta>0);
  }
  $('#check').textContent='✓ '+(checked.Sales+checked.Units)+' totals verified · '+(count===limit?'Reset for more orders':lag?'Waiting for catch-up':'No gaps or duplicates');
  $('#status').textContent=lag?(active().length?'Behind':'Offline'):'In sync';
  $('#status').classList.toggle('behind',lag>0);
  lesson();
}

async function run(){
  [store,module]=await Promise.all([connectStore(key),load()]);
  state=await transaction(store);
  await Promise.all([slot(),slot(),slot()].map(launch));
  while(!stopped){
    for(const [node,op] of actions.splice(0)){
      if(op!=='add'||nodes.length<labels.length||nodes.some(n=>n.mode==='offline'))await apply(node,op);
    }
    if(!paused&&state.orders.length<limit&&performance.now()>=nextOrder)await append();
    await reconcile();
    const before=checked.Sales;
    await Promise.all(active().map(advance));
    if(find(state.leader)?.mode!=='online'&&checked.Sales>before&&checked.Units===checked.Sales){
      log('Both views reached order '+checked.Sales+' without a scheduler.');
    }
    state=await transaction(store);
    render();
    await new Promise(resolve=>setTimeout(resolve,400));
  }
}
function stop(){
  stopped=true;
  for(const node of nodes)node.worker?.terminate();
  store?.close();
  indexedDB.deleteDatabase(key);
}
window.addEventListener('pagehide',stop);
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
run().catch(error=>{
  if(stopped)return;
  $('#failure').textContent=error.message+' The lab has stopped. Allow browser storage and reset to try again.';
  $('#failure').hidden=false;
  $('#status').textContent='Stopped';
  $('#check').textContent='Verification stopped.';
  for(const button of document.querySelectorAll('main button:not(#reset)'))button.disabled=true;
  stop();
});
