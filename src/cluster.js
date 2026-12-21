import {load} from './engine.js';
import {connectStore,transaction,names} from './cluster-store.js';

const $=selector=>document.querySelector(selector);
const labels=['Alpha','Bravo','Charlie','Delta'];
const key='skiff-lab-'+crypto.randomUUID();
const nodes=[], actions=[], start=performance.now();
const expected={Sales:[0],Units:[0]};
const checked={Sales:0,Units:0};
const limit=1000,timeout=3000;
const committed=[],reads=[],replies={};
let balance=false,rotation=0,nextRead=0;
const age=node=>performance.now()-node.lastBeat;
const duration=ms=>ms<1000?Math.round(ms)+' ms':(ms/1000).toFixed(1)+' s';
let electionAfter=0,attempt,store,module,state,paused=false,nextOrder=0,experiment=0,stopped=false;
// One admission rule for elections, placement, publication and reads.
// A heartbeat establishes liveness. Only verified replay establishes readiness.
const active=()=>nodes.filter(n=>n.mode==='ready'&&n.position===committed.length&&age(n)<timeout);
const warming=n=>n.mode==='joining'||n.mode==='hydrating';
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
      if(data.heartbeat){
        node.lastBeat=performance.now();
        node.el.classList.toggle('beat');
        return;
      }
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
  node.lastBeat=null;
  node.position=0;
  node.newWorker=true;
  render();
  node.worker=new Worker('./cluster-node.js?v='+__WORKER__,{name:node.id});
  await send(node,'start',{id:node.id,module,key});
  node.mode='hydrating';
  node.firstReplay=true;
  node.batch=Math.min(64,Math.max(1,Math.ceil(committed.length/4)));
  log(node.label+' joined. Replaying orders before accepting reads.');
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
  }else if(op==='pause'&&node.mode==='ready'){
    node.heldSales=state.jobs.Sales.owner===node.id;
    node.mode='paused';
    log(node.label+' paused. The last heartbeat expires after 3 seconds.');
    return send(node,'mute',{paused:true});
  }else if(op==='resume'&&node.mode==='paused'){
    node.mode='hydrating';
    node.batch=64;
    log(node.label+' resumed. Checking both views before routing reads.');
    return send(node,'mute',{paused:false});
  }else if(op==='drain'&&node.mode==='ready'&&active().length>1){
    node.mode='draining';
    log(node.label+' is handing off its work.');
  }
}
async function append(){
  const n=state.orders.length;
  const units=1+(n*7)%5,price=[3,5,6][n%3];
  await transaction(store,s=>s.orders.push({units,price}));
  committed.push(performance.now());
  expected.Sales.push(expected.Sales[n]+units*price);
  expected.Units.push(expected.Units[n]+units);
  nextOrder=performance.now()+1500;
}

async function reconcile(){
  const live=active();
  const eligible=live.map(n=>n.id);
  const waiting=nodes.filter(n=>n.mode==='paused'&&age(n)<timeout).map(n=>n.id);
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
  if(balance||names.some(name=>{
    const {owner}=state.jobs[name];
    return !eligible.includes(owner)&&!waiting.includes(owner);
  })){
    const ok=await send(find(state.leader),'place',{term:state.term,eligible,waiting,balance});
    balance=false;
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

async function replay(node){
  // Show the starting position for one frame, even with a one-order journal.
  if(node.firstReplay){
    node.firstReplay=false;
    return;
  }
  const {position,values}=await send(node,'replay',{batch:node.batch});
  if(position<node.position||position>committed.length||names.some((name,i)=>values[i]!==expected[name][position]))
    throw Error(node.label+' computed an incorrect replica at order '+position);
  node.position=position;
  if(position!==committed.length||age(node)>=timeout){
    node.mode='hydrating';
    return;
  }
  if(node.mode==='hydrating'){
    node.mode='ready';
    node.batch=64;
    if(node.newWorker)balance=true;
    node.newWorker=false;
    nextRead=0;
    log(node.label+' ready. Both views verified through order '+position+'.');
  }
}

async function publishViews(node){
  for(const change of await send(node,'publish')){
    const {name,from,results}=change;
    if(change.fenced){
      log(node.label+' discarded its stale '+name+' assignment.'+(change.rejected?' Storage rejected the write.':''));
      if(attempt?.node===node)attempt.fenced=name;
    }else if(change.takeover){
      log(node.label+' took over '+name+' after order '+change.takeover+'.');
    }else{
      if(from!==checked[name])throw Error(name+' skipped or repeated a position');
      for(const total of results){
        if(total!==expected[name][++checked[name]])throw Error(name+' total diverged at '+checked[name]);
      }
    }
  }
}

// The reader only sees replies from the selected workers. The controller's
// snapshot is an independent oracle, never a fallback when all nodes are down.
async function query(){
  const live=active();
  if(!live.length)return;
  if(performance.now()<nextRead && names.every(name=>{
    const reply=replies[name];
    return reply&&live.some(n=>n.id===reply.id)&&reply.offset===state.jobs[name].offset;
  }))return;
  // Rotate the first read as well, so two nodes take turns serving BOTH views.
  for(const [index,name] of names.entries()){
    const node=live[(rotation+index)%live.length];
    const reply=await send(node,'read',{name});
    const {total,offset}=reply;
    if(reply.id!==node.id||offset!==checked[name]||total!==(offset?expected[name][offset]:null))
      throw Error(name+' read disagreed with the verified result');
    const previous=replies[name];
    if(offset)reply.elapsed=previous?.offset===offset?previous.elapsed:performance.now()-committed[offset-1];
    reply.reader=node.label;
    replies[name]=reply;
    reads.push(node.label);
    if(reads.length>24)reads.shift();
  }
  rotation++;
  nextRead=performance.now()+1500;
}

function pulses(){
  for(const node of nodes){
    const pulse=node.el.querySelector('.pulse span');
    if(node.mode==='offline'||node.lastBeat===null){
      pulse.textContent=node.mode==='offline'?'Stopped':'Starting';
      continue;
    }
    const ms=age(node);
    const lost=node.mode==='paused'||ms>=timeout;
    node.el.classList.toggle('silent',lost);
    pulse.textContent=lost?(ms>=timeout?'Timed out':((timeout-ms)/1000).toFixed(1)+' s left'):
      (ms/1000).toFixed(1)+' s ago';
  }
}
const ticker=setInterval(pulses,100);

const experiments=[
  ['Share the work','','Add a node','add'],
  ['Lose the scheduler','Kill the scheduler. The other nodes elect a successor. If the scheduler held no views, both totals can keep changing throughout the election.','Kill scheduler','kill'],
  ['Move a live view','Pause the Sales owner. Watch its last total stay readable as orders arrive. After three seconds, another replica can publish the missing totals.','Pause Sales owner','pause'],
  ['Bring back an old owner','Resume a paused node after Sales has moved. The old assignment has expired. The new publisher keeps its job.','Resume node','resume'],
  ['Plan a handoff','Drain the Units owner. Its replacement takes ownership before the old worker shuts down. Restart the node to rebuild its local views.','Drain Units owner','drain'],
];
function target(){
  if(!state)return;
  if(experiment===0)return nodes.length<labels.length||nodes.some(n=>n.mode==='offline');
  const n=[null,find(state.leader),find(state.jobs.Sales.owner),nodes.find(n=>n.mode==='paused'&&n.heldSales&&state.jobs.Sales.owner!==n.id),find(state.jobs.Units.owner)][experiment];
  if(experiment===3)return n;
  if(n?.mode==='ready'&&active().length>1)return n;
}
// Explain changes using observed roles and committed positions, even if
// the visitor changes the topology midway through an experiment.
function observation(){
  if(experiment===0){
    const joining=nodes.find(warming);
    if(joining)return joining.label+' is rebuilding both views. It sends heartbeats, but it only joins read routing and placement when both totals match the latest order.';
    if(!active().length)return 'Start a node to serve the saved totals and catch up on new orders.';
    if(active().length===1)return active()[0].label+' runs both views and serves every read. Add a node to replicate both views and share publishing and reads.';
    if(active().length===2)return 'Both nodes compute both views. Each publishes one. Add a third to move publication off the scheduler.';
    return 'Every node computes both views and serves reads. The role labels show who schedules work and publishes each view. Try an election.';
  }
  if(!attempt){
    if(experiment===3&&!target())return 'Pause the Sales owner and wait for Sales to move. Then resume the old worker to see why a stale result cannot replace a newer one.';
    if(experiment!==3&&state&&active().length<2)return 'Start a second node so there is a replacement ready for this experiment.';
    return experiments[experiment][1];
  }
  const {node,id,term}=attempt;
  const sales=state.jobs.Sales;
  switch(experiment){
    case 1:
      if(state.term===term)return 'Waiting for an election. Other workers can still publish under their existing assignments.';
      return 'Term '+state.term+' replaced term '+term+'. '+(find(state.leader)?.label??'A new node')+' won the election. Only views that lost their owner need to move.';
    case 2:
      if(sales.owner===id)return node.mode==='paused'?'Orders keep arriving. The last Sales total stays readable while the scheduler waits to see if '+node.label+' returns.':'Sales still has its original owner. A short pause does not require a handoff.';
      return (find(sales.owner)?.label??'A replacement')+' took Sales revision '+sales.revision+'. '+(sales.offset<state.orders.length?'Watch the gap shrink as it publishes the missing totals.':'Sales has caught up. The previous owner’s claim has expired.');
    case 3:
      return attempt.fenced?node.label+' discarded its old '+attempt.fenced+' assignment. Only the worker with the current revision can publish.':node.label+' rejoined. It must check who owns each view before publishing.';
    case 4:
      return node.mode==='offline'?node.label+' stopped after handing off its roles. Restart it to rebuild both views.':'The scheduler moves work off '+node.label+' before shutting it down.';
  }
}
function lesson(){
  const [title,,action]=experiments[experiment];
  $('#number').textContent='0'+(experiment+1);
  $('#title').textContent=title;
  $('#copy').textContent=observation();
  $('#try').textContent=experiment===0&&!target()?'At capacity':action;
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
  if(experiment===0){$('#add').click();$('#try').disabled=true;return}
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
  view.innerHTML='<div class="line"><b>'+name+'</b><span></span></div><div class="line"><strong>—</strong><em></em></div><small></small><div class="route"></div>';
  $('.views').append(view);
}

function render(){
  const count=state.orders.length;
  const leader=find(state.leader);
  const online=active();
  $('#term').textContent='Term '+state.term+' · '+(online.includes(leader)?leader.label+' schedules work':'Awaiting election');
  $('#ready').textContent=online.length+' of '+nodes.length+' ready';
  $('#input').textContent=count+(count===1?' order · ':' orders · ')+(count===limit?'Limit reached':paused?'Paused':'Live');
  $('#feed').disabled=!count||count===limit;
  $('#add').disabled=nodes.length>=labels.length&&!nodes.some(n=>n.mode==='offline');
  $('#window').textContent='Round robin · Last '+reads.length+' reads';
  $('#served').textContent=active().length?'Heartbeat every 1 s':'No reader available';
  for(const n of nodes){
    const {el,mode,id,label}=n;
    const jobs=names.filter(name=>state.jobs[name].owner===id);
    const roles=[...(state.leader===id?['Scheduler']:[]),...jobs];
    const phase=mode==='ready'&&!online.includes(n)?'waiting':mode;
    el.dataset.mode=phase;
    el.querySelector('.phase').textContent=phase[0].toUpperCase()+phase.slice(1);
    el.querySelector('.role').textContent=warming(n)?'Rebuilding views':mode==='offline'?'Offline':roles.join(' · ')||'Replica';
    const detail=jobs.map(name=>name+' r'+state.jobs[name].revision).join(' · ');
    el.querySelector('small').textContent=warming(n)?'Reads on hold':mode==='paused'?'Paused':mode==='draining'?'Draining':
      mode==='offline'?'Worker stopped':detail||(state.leader===id?'Term '+state.term:'No publish claim');
    el.querySelector('.position').textContent=mode==='offline'?'': 'Both views · '+n.position+'/'+count;
    const served=reads.filter(reader=>reader===label).length;
    const bar=el.querySelector('progress');
    bar.max=(warming(n)?count:reads.length)||1;
    bar.value=warming(n)?n.position:served;
    el.querySelector('.share span').textContent=warming(n)?
      'Replay · '+Math.floor(100*n.position/(count||1))+'%':
      served+' reads · '+(reads.length?Math.round(served*100/reads.length):0)+'%';
    const [pause,drain,kill]=el.querySelectorAll('button');
    pause.dataset.op=mode==='offline'?'restart':mode==='paused'?'resume':'pause';
    pause.textContent=mode==='offline'?'Restart':mode==='paused'?'Resume':'Pause';
    pause.disabled=mode==='draining'||warming(n);
    drain.hidden=mode!=='ready';
    drain.disabled=active().length<2;
    kill.hidden=mode==='offline';
    for(const b of [pause,drain,kill])b.setAttribute('aria-label',b.textContent+' '+label);
  }
  pulses();
  const offline=!online.length;
  let lag=0;
  for(const name of names){
    const job=state.jobs[name],reply=replies[name];
    const offset=reply?.offset??0;
    const view=$('#'+name);
    const delta=count-offset;
    lag=Math.max(lag,delta);
    view.querySelector('strong').textContent=offset?(name==='Sales'?'$':'')+reply.total.toLocaleString('en-US'):'—';
    const wait=delta?performance.now()-committed[offset]:0;
    view.querySelector('span').textContent=count?'Lag '+duration(wait):'Starting';
    const delay=delta?delta+' behind':offset?'Fresh in '+duration(reply.elapsed):'Waiting';
    view.querySelector('em').textContent=offline?(reply?'Cached'+(delta?' · '+delay:''):'Waiting'):delay;
    view.querySelector('small').textContent='Through order '+offset+' · Owner '+(find(job.owner)?.label??'—');
    view.querySelector('.route').textContent=reply?(offline?'Last read':'Read')+' via '+reply.reader:'Waiting for a reader';
    view.classList.toggle('behind',delta>0);
  }
  $('#check').textContent='✓ '+(checked.Sales+checked.Units)+' totals verified · '+(count===limit?'Reset for more orders':lag?'Waiting for catch-up':'No gaps or duplicates');
  $('#status').textContent=offline?(nodes.some(warming)?'Recovering':'Offline'):lag?'Behind':'In sync';
  $('#status').classList.toggle('behind',lag>0);
  lesson();
}

async function run(){
  [store,module]=await Promise.all([connectStore(key),load()]);
  state=await transaction(store);
  await launch(slot());
  while(!stopped){
    for(const [node,op] of actions.splice(0)){
      if(op!=='add'||nodes.length<labels.length||nodes.some(n=>n.mode==='offline'))await apply(node,op);
    }
    if(!paused&&state.orders.length<limit&&performance.now()>=nextOrder)await append();
    // The input cut is stable for this round. Rebuild before electing or
    // placing, including when the only survivor is a cold replacement.
    await Promise.all(nodes.filter(n=>n.mode==='ready'||n.mode==='hydrating').map(replay));
    await reconcile();
    const before=checked.Sales;
    await Promise.all(active().map(publishViews));
    if(find(state.leader)?.mode!=='ready'&&checked.Sales>before&&checked.Units===checked.Sales){
      log('Both views reached order '+checked.Sales+' without a scheduler.');
    }
    state=await transaction(store);
    await query();
    render();
    await new Promise(resolve=>setTimeout(resolve,400));
  }
}
function stop(){
  stopped=true;
  clearInterval(ticker);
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
