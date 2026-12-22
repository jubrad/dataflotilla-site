import {open} from './engine.js';
import {Corrupt,join,practice,turns} from './regatta-store.js';

const $=id=>document.getElementById(id);
const names=['Kestrel','Marlin','Puffin'];
const sail=`<svg viewBox="0 0 60 58" aria-hidden="true">
  <path fill="#113e39" d="M3 41h54L46 51H16Z"/><path fill="currentColor" d="M29 3v35H5Z"/>
  <path fill="#fffbe9" d="M32 10v28h20Z"/><path stroke="#19483f" stroke-width="2" d="M30 3v38"/>
  <path d="M30 2l13 4-13 4" fill="currentColor"/>
  <path d="M5 54q6 3 12 0t12 0t12 0t12 0" fill="none" stroke="#337c77" stroke-width="2"/></svg>`;
for(const [i,name] of names.entries()){
  $('boats').insertAdjacentHTML('beforeend',`<div class="lane">
    <div><strong>${name}</strong><small></small></div>
    <div class="track"><div class="ship">${sail}</div></div><b>—</b></div>`);
  $('blocks').insertAdjacentHTML('beforeend',`<button aria-pressed="false">${name}</button>`);
}
const lanes=[...document.querySelectorAll('.lane')],blocks=[...$('blocks').children];
let game,wind=1,starting=false;
function animate(time){
  const position=(1-Math.cos(time*Math.PI/1350))/2;
  wind=position>.415&&position<.585?5:position>.22&&position<.78?3:1;
  $('meter').lastChild.style.left=100*position+'%';
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

function paint(g){
  if(game!==g)return;
  const scores=[0,0,0];
  for(const {values:[boat,miles]} of g.db.query('SELECT * FROM standings').rows)scores[boat]=miles;
  const own=g.readers[g.source.seat];
  $('total').textContent=g.hydrating?'—':scores.reduce((a,b)=>a+b,0);
  const lead=Math.max(...scores);
  for(const [i,r] of g.readers.entries()){
    const lane=lanes[i],mine=i===g.source.seat;
    lane.classList.toggle('out',!!r.reason);
    lane.querySelector('strong').textContent=names[i]+(mine?' · You':'');
    lane.querySelector('small').textContent=r.reason || (r.loading?'Reading…':
      [r.cursor+'/'+turns,scores[i]===lead&&lead?'Leading':''].filter(Boolean).join(' · '));
    lane.querySelector('.ship').style.left=(100*scores[i]/(5*turns))+'%';
    lane.querySelector('b').textContent=r.reason?'—':scores[i]+' nm';
    blocks[i].textContent=(r.blocked?'Restore ':'Block ')+names[i];
    blocks[i].setAttribute('aria-pressed',String(r.blocked));
    blocks[i].disabled=g.hydrating || r.bad || g.expired;
  }
  $('sail').disabled=!!(g.hydrating || g.sending || own.loading || own.reason || own.cursor===turns || g.expired);
  $('turn').textContent=own.reason || (own.cursor===turns?'Finished':'Move '+(own.cursor+1)+' / '+turns);
  $('crew').textContent=names[g.source.seat]+' · Aim for +5';
  const done=g.readers.every(r=>r.cursor===turns || r.bad);
  const winners=names.filter((_,i)=>scores[i]===lead).join(' & ');
  $('status').textContent=g.hydrating?'Checking all three streams…':g.expired?'Invite expired. Showing the last standings.':g.note ||
    (done && lead?winners+' finished on top with '+lead+' nm.':g.source.room?
      'Shared race · Reading every 4 seconds. Only confirmed moves count.':
      'Press Space or catch a gust as the needle crosses the center.');
}
function remove(g,i,reason){
  const r=g.readers[i];
  if(r.cursor)g.db.execute('DELETE FROM gusts WHERE boat = '+i);
  r.cursor=0;
  r.reason=reason;
}
async function sync(g,i){
  const r=g.readers[i];
  if(r.loading||r.blocked||r.bad||r.cursor===turns||g.expired||game!==g)return;
  r.loading=true;
  const revision=r.revision;
  let moves,error;
  try{moves=await g.source.read(i,r.cursor)}
  catch(e){error=e}
  if(g!==game)return;
  r.loading=false;
  if(revision!==r.revision){
    if(!r.blocked)void sync(g,i);
    else paint(g);
    return;
  }
  if(error){
    r.bad=error instanceof Corrupt;
    remove(g,i,r.bad?'Invalid move':'Retrying');
  }else{
    r.reason='';
    if(moves.length){
      const rows=moves.map((step,n)=>'('+(i*turns+r.cursor+n)+','+i+','+step+')');
      g.db.execute('INSERT INTO gusts VALUES '+rows.join(','));
      r.cursor+=moves.length;
    }
  }
  paint(g);
}
async function start(file){
  if(starting)return;
  starting=true;
  $('join').disabled=$('reset').disabled=true;
  try{
    const source=file?await join(file):practice();
    const db=await open();
    db.execute('CREATE TABLE gusts (id BIGINT PRIMARY KEY, boat BIGINT NOT NULL, miles BIGINT NOT NULL)');
    db.execute(document.querySelector('pre code').textContent);
    game?.db.close();
    const g=game={source,db,hydrating:true,readers:names.map(()=>({cursor:0,revision:0}))};
    $('mode').textContent=file?'S3 · '+source.room.slice(0,6):'Practice';
    $('reset').textContent=file?'Leave race':'New race';
    $('instructions').textContent=file?'Sail against two other crews. Each boat gets 12 gusts. Farthest wins.':
      'Race two computer crews. Time your gusts to sail the farthest in 12 turns.';
    $('detail').textContent=file?'Three private S3 streams feed this tab’s Skiff database. Invite expires at '+
      new Date(source.expires).toLocaleTimeString()+'.':'Each tab runs its own Skiff database in WebAssembly. Practice moves stay in memory.';
    const initial=names.map((_,i)=>sync(g,i));
    paint(g);
    await Promise.all(initial);
    g.hydrating=false;
    paint(g);
  }catch{
    $('status').textContent=file?'Cannot open this invite. Check the file and expiration.':'Could not start Skiff. Reload to retry.';
  }finally{
    starting=false;
    $('join').disabled=$('reset').disabled=false;
  }
}
$('file').onchange=e=>{
  const file=e.target.files[0];
  e.target.value='';
  if(file)void start(file);
};
$('join').onclick=()=>$('file').click();
$('reset').onclick=()=>start();
for(const [i,button] of blocks.entries())button.onclick=()=>{
  const g=game,r=g.readers[i];
  r.revision++;
  r.blocked=!r.blocked;
  g.note='';
  if(r.blocked)remove(g,i,'Blocked');
  else void sync(g,i);
  paint(g);
};
$('sail').onclick=async()=>{
  const g=game,i=g.source.seat,step=wind;
  if($('sail').disabled)return;
  g.sending=true;
  g.note='Checking the committed move…';
  paint(g);
  const before=g.readers[i].cursor;
  try{await g.source.write(before,step)}
  catch{/* Reconcile even on a lost reply. */}
  if(game!==g)return;
  if(g.source.room)await sync(g,i);
  else await Promise.all(names.map((_,i)=>sync(g,i)));
  g.sending=false;
  g.note=g.readers[i].cursor===before?'Move unconfirmed. Check your lane before retrying.':'';
  paint(g);
};
document.addEventListener('keydown',e=>{
  if(e.code==='Space' && !e.repeat && !e.target.closest('button,summary,input')){
    e.preventDefault();$('sail').click();
  }
});
setInterval(()=>{
  const g=game;
  if(!g?.source.room || g.expired || g.hydrating || g.sending)return;
  if(Date.now()>=g.source.expires){g.expired=true;paint(g);return}
  if(!document.hidden){
    names.forEach((_,i)=>void sync(g,i));
    paint(g);
  }
},4000);
blocks.forEach(b=>b.disabled=true);
void start();
