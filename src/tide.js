import {open} from './engine.js';
import {W,H,DT,STROKE,CLOSE,FISH,BLOOMS,CATCH,TIME,sql,sensor,create,project,command,step,predict,clamp,water} from './tide-game.js';
import {ocean} from './tide-art.js';
import {localLink,rtcLink} from './tide-peer.js';

const $=id=>document.getElementById(id);
function text(id,value){if($(id).textContent!==value)$(id).textContent=value}
const canvas=$('sea'),draw=ocean(canvas);
const other=role=>role==='fish'?'boat':'fish';
const name=role=>role==='fish'?'School':'Skipper';
const now=()=>performance.now()/1000;
let scan,world,role='fish',phase='loading',frame,aim,peer,guest=false,connected=false,serial=0;
let time=0,acc=0,received=0,lastPacket=0,lastBeat=0,seq=0,ack=0,input,locked=0,round=0;
let voted=false,remoteVote=false,smoothed=null,events=[],lag=0,prior;
const hash=location.hash.slice(1);
if(hash)history.replaceState(null,'',location.pathname);
text('sql',sql);
for(const [id,count] of [['blooms',BLOOMS],['captures',CATCH]]){
  for(let i=0;i<count;i++)$(id).append(document.createElement('i'));
}
const log=(s,line)=>{
  events.unshift('Tick '+s.tick+'  ·  '+line);
  events.length=Math.min(events.length,5);
  $('events').replaceChildren(...events.map(event=>{
    const li=document.createElement('li');li.textContent=event;return li;
  }));
};
function observe(s){
  if(prior&&s.tick!==prior.tick){
    const added=s.visible.filter(i=>!prior.visible.includes(i)).length;
    const removed=prior.visible.filter(i=>!s.visible.includes(i)).length;
    if(added||removed)log(s,(added?'+'+added+' in view  ':'')+(removed?'−'+removed+' out of view':''));
    if(s.caught!==prior.caught)log(s,'Caught '+(s.caught-prior.caught));
    if(s.score!==prior.score)log(s,'Bloom consumed');
  }
  prior=s;frame=s;
}
function paintHUD(){
  const s=frame;
  if(!s)return;
  const fish=role==='fish',ready=phase==='preview',running=phase==='play';
  for(const id of ['fish','boat']){
    $(id).setAttribute('aria-pressed',String(id===role));
    $(id).disabled=!!peer||!ready;
  }
  $('pause').disabled=!['play','paused'].includes(phase)||!!peer;
  text('pause',phase==='paused'?'▶':'Ⅱ');
  $('pause').setAttribute('aria-label',phase==='paused'?'Resume':'Pause');
  $('reset').disabled=false;text('reset',peer?'Leave':'Restart');
  $('friend').disabled=!!peer;
  $('start').hidden=!ready;$('start').disabled=!ready;
  $('meter').hidden=ready;
  text('start','Play solo');
  text('food',s.score+' / '+BLOOMS);text('caught',s.caught+' / '+CATCH);
  for(const [id,value] of [['blooms',s.score],['captures',s.caught]]){
    Array.from($(id).children).forEach((node,i)=>node.classList.toggle('on',i<value));
  }
  const seconds=Math.max(0,Math.ceil(TIME-s.time));
  text('clock',Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));
  const sight=s.visible.length?s.visible.length+' in sight':'Out of sight';
  text('role',(connected?'Round '+round+' · ':'')+name(role)+' · '+(ready?'Choose a side':(FISH-s.caught)+' swimming · '+sight));
  const warning=s.boat?.net;
  let tip=fish?'Swim to the green bloom. Keep four fish inside to feed.':'Aim ahead of the school. Your boat will sail over and throw.';
  if(ready)tip=fish?'Lead the school to five blooms. Dodge the net along the way.':'Catch ten fish or guard the blooms for a minute. Click to sail and cast.';
  else if(warning)tip=fish?'Net incoming! Tap away from the circle to dart.':'Net in flight. The splash catches up to four fish.';
  else if(s.meter&&fish)tip='Stay inside the bloom until its green ring fills.';
  else if(!fish&&s.boat?.cool)tip='Reloading. Pick your next target while you sail.';
  text('tip',tip);
  const wait=Math.max(0,locked-now());
  text('action',warning?'Splash in '+Math.max(0,CLOSE-warning.age).toFixed(1)+'s':wait?'Steering…':!fish&&s.boat?.cool?'Reloading':fish?'Swim ready':'Net ready');
  $('recovery').value=warning?warning.age/CLOSE:wait?1-wait/STROKE:!fish&&s.boat?.cool?1-s.boat.cool/3.5:1;
  $('veil').hidden=ready||running;
  if(!$('veil').hidden){
    const done=phase==='done',paused=phase==='paused';
    text('result',done?(s.end===role?'You won':'Round over'):paused?'Time out':'Multiplayer');
    text('winner',done?(s.end==='fish'?'School escapes!':'Skipper wins!'):paused?'Paused':phase==='lost'?'Connection lost':'Waiting for player');
    text('reason',done?(s.score>=BLOOMS?'Five blooms eaten.':s.caught>=CATCH?'Ten fish landed.':'Time ran out.'):
      paused?'The clock is stopped.':phase==='lost'?'The match has stopped.':'The other player needs to join.');
    text('again',paused?'Resume':done?(voted?'Waiting…':remoteVote?'Accept rematch':'Rematch · Swap sides'):'Back to solo');
    $('again').disabled=done&&voted;
  }
  text('view','Tick '+s.tick+' · '+s.visible.length+' visible'+(connected?' · '+lag+' ms':''));
  text('metrics',s.writes+' input changes · '+s.inside+' in splash zone');
}

function clearRound(){
  input=aim=prior=smoothed=null;events=[];$('events').replaceChildren();
  locked=acc=ack=seq=0;voted=remoteVote=false;
}
function snapshot(){
  observe(project(world,role,phase==='preview'));
  frame.preview=phase==='preview';
  if(connected){
    peer.send({type:'frame',frame:project(world,other(role)),round,ack});
  }
}
function preview(){
  if(!scan)return;
  clearRound();world=create(scan);phase='preview';snapshot();paintHUD();
}
function play(){
  if(!world||guest)return;
  clearRound();world=create(scan);phase='play';round++;
  time=now();snapshot();paintHUD();
}
function pause(){
  if(peer||!['play','paused'].includes(phase))return;
  phase=phase==='play'?'paused':'play';time=now();paintHUD();
}
function stop(){
  serial++;
  peer?.close();peer=null;guest=connected=false;round=0;
  $('pair').close();preview();
}
function lose(){
  if(!peer)return;
  serial++;peer.close();peer=null;connected=guest=false;round=0;
  phase='lost';$('pair').close();paintHUD();
}
function rematch(){
  if(phase!=='done')return;
  if(!peer){role=other(role);play();return}
  voted=true;peer.send({type:'vote',round});checkVotes();paintHUD();
}
function checkVotes(){
  if(!guest&&voted&&remoteVote){role=other(role);play()}
}
function startPeer(){
  if(connected)return;
  connected=true;lastPacket=now();$('pair').close();
  if(!guest)play();
  else{phase='waiting';paintHUD()}
}
function onMessage(msg){
  if(!msg||!peer)return;
  lastPacket=now();
  if(msg.type==='hello'&&!guest){startPeer();return}
  if(msg.type==='ping')return peer.send({type:'pong',at:msg.at});
  if(msg.type==='pong'){lag=clamp(Math.round((now()-msg.at)*1000),0,9999);return}
  if(guest&&msg.type==='frame'){
    const s=msg.frame;
    if(!connected||msg.round<round||!s||!['boat','fish'].includes(s.role)||s.fish.length>16)return;
    if(msg.round!==round){round=msg.round;clearRound();role=s.role}
    if(input&&msg.ack>=input.seq)input=null;
    received=now();observe(s);
    phase=s.end?'done':'play';
    return;
  }
  if(msg.round!==round)return;
  if(msg.type==='vote'&&phase==='done'){remoteVote=true;checkVotes()}
  if(!guest&&msg.type==='steer'&&phase==='play'&&Number.isSafeInteger(msg.seq)&&msg.seq>ack){
    ack=msg.seq;
    command(world,other(role),msg.x,msg.y);
  }
}

function steer(point){
  if(phase==='preview'&&!peer)play();
  if(phase!=='play'||now()<locked||role==='boat'&&frame.boat?.net)return;
  const target=water({...point},role==='boat'?35:45);
  if(guest){
    input={type:'steer',...target,round,seq:++seq};
    peer.send(input);
  }else if(!command(world,role,target.x,target.y))return;
  if(role==='fish')aim=null;
  locked=now()+STROKE;
  if(!guest)snapshot();
  paintHUD();
}
function coords(e){
  const r=canvas.getBoundingClientRect();
  return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};
}
canvas.onpointerdown=e=>{if(e.button===0){canvas.focus({preventScroll:true});steer(coords(e))}};
canvas.onpointermove=e=>{if(e.pointerType==='mouse')aim=role==='boat'?coords(e):null};
canvas.onpointerleave=()=>aim=null;
canvas.onkeydown=e=>{
  const p=aim||{x:W/2,y:H/2};
  if(e.key.startsWith('Arrow')){
    const offset=e.shiftKey?70:20;
    e.preventDefault();
    aim=water({x:p.x+offset*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),y:p.y+offset*((e.key==='ArrowDown')-(e.key==='ArrowUp'))});
  }else if(e.key==='Enter'||e.key===' '){e.preventDefault();steer(p)}
};
$('start').onclick=play;$('reset').onclick=stop;$('pause').onclick=pause;
$('again').onclick=()=>phase==='done'?rematch():phase==='paused'?pause():stop();
for(const id of ['fish','boat'])$(id).onclick=()=>{role=id;preview()};
$('help').onclick=()=>{if(phase==='play'&&!peer)pause();$('rules').showModal()};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase==='play'&&!peer)pause()});

function smooth(s,delta){
  const factor=1-Math.exp(-delta*32);
  function move(p,prior){
    if(!prior)return p;
    const a=p.a-prior.a;
    return {...p,alpha:prior.alpha+(p.alpha-prior.alpha)*factor,
      x:prior.x+(p.x-prior.x)*factor,y:prior.y+(p.y-prior.y)*factor,
      a:prior.a+Math.atan2(Math.sin(a),Math.cos(a))*factor};
  }
  const fish=s.fish.map(f=>move(f,smoothed?.fish.find(p=>p.id===f.id)));
  smoothed={...s,fish,boat:s.boat&&move(s.boat,smoothed?.boat)};
  return smoothed;
}
let lastHUD=0,previous=0;
function loop(){
  const t=now(),dt=Math.min(.15,t-previous);previous=t;
  if(connected){
    if(t-lastPacket>8)lose();
    else if(t-lastBeat>1){lastBeat=t;peer.send({type:'ping',at:t})}
  }
  if(phase==='play'&&!guest){
    acc+=Math.max(0,Math.min(.16,t-time));
    let changed=false;
    while(acc>=DT&&!world.end){
      step(world,connected?null:other(role));acc-=DT;changed=true;
    }
    if(world.end)phase='done';
    if(changed)snapshot();
  }
  time=t;
  if(t-lastHUD>.07){paintHUD();lastHUD=t}
  let state=frame;
  if(frame&&phase==='play'){
    if(guest)state=predict(frame,input,Math.min(.2,t-received+lag/2000));
    state=smooth(state,dt);
  }
  if(state?.preview)state={...state,fish:state.fish.map(f=>({...f,x:f.x+11*Math.cos(.84*t+f.id),y:f.y+7*Math.sin(t+f.id)}))};
  draw(state,t,aim);
  requestAnimationFrame(loop);
}

// Offers stay in the fragment until this page loads. A connection is opened
// only after the invited player explicitly accepts.
const offer=hash.startsWith('offer=')?hash.slice(6):'';
function message(value){text('message',value)}
function pairing(joining=false){
  if(phase==='play')pause();
  $('choices').hidden=joining;$('joiner').hidden=!joining;
  $('exchange').hidden=true;text('choice',name(role));message('');
  $('pair').showModal();
}
$('friend').onclick=()=>pairing();
$('pair').addEventListener('close',()=>{
  if(!connected&&peer)stop();
  $('code').value=$('reply').value='';
});
$('second').onclick=()=>{
  const id=crypto.randomUUID();
  const win=window.open('./tide.html#window='+id,'_blank','popup,width=910,height=810');
  if(!win)return message('Allow pop-ups for this site and try again.');
  peer=localLink(id,true,onMessage);
  $('choices').hidden=true;message('Move the second window beside this one. Waiting for it to load…');
};
async function exchange(joining){
  const token=++serial;
  guest=joining;
  $('choices').hidden=$('joiner').hidden=true;
  message('Gathering connection details…');
  try{
    peer=rtcLink(onMessage,()=>{if(serial===token)startPeer()},()=>{if(serial===token)lose()});
    const code=await peer.code(joining?offer:'');
    if(serial!==token)return;
    $('code').value=joining?code:location.href.split('#')[0]+'#offer='+code;
    text('instructions',joining?'Send this reply back to the host.':'Send your friend this private link.');
    $('exchange').hidden=false;$('finish').hidden=joining;
    message(joining?'Waiting for the host to connect.':'');
  }catch{if(token===serial)message('Could not create the connection. Close and retry on a local network.')}
}
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('code').value);message('Copied.')}
  catch{$('code').select();message('Copy the selected text.')}
};
$('offer').onclick=()=>exchange(false);
$('answer').onclick=()=>exchange(true);
$('connect').onclick=async()=>{
  try{await peer.accept($('reply').value);message('Connecting…')}
  catch{message('Check the reply code. If the game has changed, start a new link.')}
};
open().then(db=>{
  scan=sensor(db);preview();loop();
  if(/^window=[a-f0-9-]{36}$/.test(hash)){
    guest=true;peer=localLink(hash.slice(7),false,onMessage);
    startPeer();peer.send({type:'hello'});
  }else if(offer)pairing(true);
}).catch(()=>{
  $('error').hidden=false;text('error','Could not open the live Skiff view. Reload the page to retry.');
});
