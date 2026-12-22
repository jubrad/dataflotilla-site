import {open} from './engine.js';
import {species,goal,limit,coord,shape,fit,net,ocean,layout,shuffle,answer,canCast,finish,record,standings,requireMove} from './shoals-game.js';
import {animals,wave,ripple,shapeIcon} from './shoals-art.js';
import {readInvite,reconcile,salt,Offline} from './shoals-store.js';

const $=id=>document.getElementById(id);
const text=(id,value)=>{$(id).textContent=value};
const tiles=[],cards=[];
let game,insert,serial=0;
function axis(label){
  const div=document.createElement('div');
  div.className='axis';
  div.textContent=label;
  $('board').append(div);
}
axis('');
for(const letter of 'ABCDEFGH')axis(letter);
for(let i=0;i<64;i++){
  if(i%8===0)axis(1+(i>>3));
  const b=document.createElement('button');
  b.className='tile';
  b.dataset.cell=i;
  b.onclick=()=>pick(i);
  b.onpointerenter=e=>{if(e.pointerType==='mouse'&&game?.phase==='place')highlight(game,i)};
  b.onkeydown=e=>{
    const d={ArrowLeft:-1,ArrowRight:1,ArrowUp:-8,ArrowDown:8}[e.key];
    if(!d)return;
    e.preventDefault();
    if(!tiles[i+d] || (Math.abs(d)===1 && (i>>3)!==((i+d)>>3)))return;
    tiles[i+d].focus();
    if(game.phase==='fish')pick(i+d,true);
    if(game.phase==='place')highlight(game,i+d);
  };
  tiles.push(b);
  $('board').append(b);
}
$('board').onpointerleave=()=>{if(game?.phase==='place')highlight(game,null)};
function color(el,k){
  el.style.setProperty('--color',species[k].ink);
  el.style.setProperty('--tint',species[k].tint);
}
species.forEach(({name},k)=>{
  const b=document.createElement('button');
  b.className='species';
  color(b,k);
  b.onclick=()=>{
    game.selected=k;
    game.rotation=game.places[k]?.r??0;
    game.warning='';
    paint(game);
  };
  cards.push(b);
  $('wildlife').append(b);
});

function begin(mode,index=0,games=null,first=false){
  const source=games?.[index];
  const keeper=index%2;
  const g=game={mode,index,games,source,id:++serial,turns:[],score:0,counts:[0,0,0],
    seen:Array(64),places:mode==='solo'||first?shuffle():[null,null,null],pending:null,
    aim:null,selected:0,rotation:0,phase:mode==='solo'?'fish':source?'start':'place',
    keeper:'Player '+(keeper+1),fisher:'Player '+(2-keeper)};
  g.rotation=g.places[0]?.r??0;
  paint(g);
  if(source)void sync(g);
}
function highlight(g,n){
  const place=g.phase==='place';
  const indices=n===null?[]:place?fit(g.selected,g.rotation,n):net(n);
  const copy=g.places.slice();
  copy[g.selected]={n,r:g.rotation};
  const invalid=n!==null && (place?!ocean(copy):!canCast(g,n));
  tiles.forEach((t,i)=>{
    t.classList.toggle('aim',indices.includes(i));
    t.classList.toggle('invalid',invalid&&indices.includes(i));
  });
}
function position(n){return Math.min(n%8,6)+8*Math.min(n>>3,6)}
function pick(n,aimOnly=false){
  const g=game;
  if(!g || g.busy || g.failed)return;
  if(g.phase==='place'){
    const next=g.places.slice();
    next[g.selected]={r:g.rotation,n};
    if(!ocean(next)){g.warning='That overlaps another animal. Try a free patch.'}
    else{
      g.places=next;
      g.warning='';
      const missing=next.indexOf(null);
      if(missing!==-1){g.selected=missing;g.rotation=0}
    }
  }else if(g.phase==='fish'&&g.pending===null){
    const aim=position(n);
    if(!aimOnly&&aim===g.aim&&canCast(g,aim))return $('action').click();
    g.aim=aim;
    g.warning=canCast(g,aim)?'':'Already explored. Include at least one new tile.';
  }
  paint(g);
}
function paint(g){
  if(game!==g)return;
  const phase=g.phase,local=g.mode==='pass',online=!!g.source;
  const placing=phase==='place',done=phase==='done',fishing=phase==='fish';
  const show=placing||done||phase==='watch';
  const last=g.turns.at(-1);
  text('mode',online?'Online · Player '+(1+g.source.seat)+' · Round '+(g.index+1)+'/'+g.games.length:
    (local?'Pass & play':'Solo practice')+' · Round '+(g.index+1));
  text('round',g.index+1);
  text('left',limit-g.turns.length);
  text('found',g.score+' / '+goal);
  text('last',last?coord(last.n)+' · '+(last.hits?'+'+last.hits+' found':'Empty net'):'No casts yet');
  const board=show?ocean(g.places):null;
  const recent=last?net(last.n):[];
  for(const [i,t] of tiles.entries()){
    const seen=g.seen[i],kind=seen??board?.[i];
    t.className='tile';
    if(kind){
      color(t,kind-1);
      t.classList.add('animal');
      t.classList.toggle('hit',!!seen);
      t.classList.toggle('missed',done&&!seen);
    }else if(seen===0)t.classList.add('empty');
    if(recent.includes(i)&&!done)t.classList.add('recent');
    const img=kind?animals[kind-1]:seen===0?ripple:wave;
    if(t.firstChild===null||t.symbol!==img){t.innerHTML=img;t.symbol=img}
    t.setAttribute('aria-label',coord(i)+' '+(kind?species[kind-1].name:seen===0?'empty':'unknown'));
    t.disabled=(!placing&&!fishing)||g.pending!==null||!!g.failed;
  }
  if(fishing)highlight(g,g.pending??g.aim);
  text('guide-label',placing?'Choose a shape':'Tiles found');
  cards.forEach((card,k)=>{
    card.disabled=!placing;
    card.classList.toggle('chosen',placing&&g.selected===k);
    const r=placing?(g.selected===k?g.rotation:g.places[k]?.r??0):0;
    const status=placing?(g.places[k]?'Placed':'Place'):g.counts[k]+' / '+species[k].shape.length;
    card.innerHTML='<span class="portrait">'+animals[k]+'</span><b>'+species[k].name+'</b>'+
      shapeIcon(shape(k,r))+'<small>'+status+'</small>';
  });
  $('setup').hidden=!placing;
  $('rotate').disabled=$('shuffle').disabled=!!g.busy;
  $('veil').hidden=phase!=='pass'&&phase!=='start';
  $('accept').hidden=phase!=='pass';
  text('cover',phase==='pass'?'Pass to '+g.fisher:'Checking the reef');
  text('message',phase==='pass'?'The animals are hidden. Take the screen and start fishing.':
    'Waiting for the keeper to lock the board.');
  let role='Skiff · Online',title='Waiting for the reef',tip='The keeper is placing the animals. Leave this tab open.',action='Waiting…',enabled=false;
  if(placing){
    role=g.keeper+' · Reef keeper';
    title='Hide the animals';
    tip=g.places.every(Boolean)?'Move any shape or shuffle the reef. Lock it when you’re ready.' :
      'Choose an animal, then tap the chart. The three shapes can’t overlap.';
    action='Lock reef'+(local?' & pass':'');
    enabled=g.places.every(Boolean);
  }else if(phase==='pass'){
    role='Board locked';title='Switch players';tip='Give the screen to the fisher. They can start when you’re ready.';action='Reef hidden';
  }else if(fishing){
    role=(g.mode==='solo'?'Your turn':g.fisher+' · Fisher');
    title=g.pending!==null?'Net in the water':g.aim!==null?'Ready to cast?':'Where are they hiding?';
    tip=g.pending!==null?'Waiting for the keeper’s browser to answer.':
      g.aim!==null?'Cast here or tap another spot to move your net.':'Aim a 2×2 net anywhere on the chart. Find all 12 animal tiles in 11 casts.';
    action=g.pending!==null?'Waiting for catch…':g.aim===null?'Select a spot to cast':'Cast net · '+coord(g.aim)+' – '+coord(g.aim+9);
    enabled=g.pending===null&&canCast(g,g.aim);
  }else if(phase==='watch'){
    role=g.keeper+' · Reef keeper';title='Your reef is live';
    tip='Keep this tab open. Your browser answers each cast and marks the tiles your opponent finds.';
    action='Watching for casts';
  }else if(phase==='checking'){
    title='Checking the catch';tip='Verifying each result against the original hidden board.';action='Checking…';
  }else if(done){
    role=online?'Verified reef':'Round complete';
    const won=g.score===goal;
    title=g.mode==='solo'?(won?'You found them all!':'The reef wins!'):(won?g.fisher:g.keeper)+' wins!';
    tip=(won?'All 12 tiles found in '+g.turns.length+' casts.':'Gold outlines show the tiles that got away.')+
      (online&&g.source.last?' The series is complete.':(online||local?' Swap roles for the next round.':''));
    action=g.mode==='solo'?'Play again':g.source?.last?'New game':g.again?'Waiting for opponent…':g.other?'Accept rematch':'Rematch · Swap roles';
    enabled=!g.again;
  }
  if(g.failed){
    title='Round paused';tip=g.failed;enabled=false;action='Game stopped';
  }else if(g.offline){
    tip='Connection interrupted. Rechecking the saved moves…';enabled=false;
  }else if(g.warning)tip=g.warning;
  text('role',role);text('title',title);text('tip',tip);text('action',action);
  $('action').disabled=!enabled||!!g.busy;
}
async function sync(g,write){
  if(game!==g||g.busy||g.failed)return;
  if(Date.now()>=g.source.expires){g.failed='The invite expired. Open a new pair to keep playing.';paint(g);return}
  g.busy=true;
  if(write||g.phase==='done')paint(g);
  try{
    if(write)await write();
    if(g!==game)return;
    if(g.phase!=='done')await reconcile(g,insert);
    if(g!==game)return;
    if(!g.ready&&g.source.role==='keeper')g.phase='place';
    if(g.phase==='done'&&!g.source.last){
      const has=await g.source.list();
      for(const seat of [0,1]){
        if(seat===g.source.seat?g.again:g.other)continue;
        const k='again'+seat;
        if(!has(k))continue;
        requireMove(await g.source.read(k)==='1');
        if(seat===g.source.seat)g.again=true;else g.other=true;
      }
      if(game===g&&g.again&&g.other)return begin('online',g.index+1,g.games);
    }
    g.offline=false;
  }catch(e){
    if(e instanceof Offline)g.offline=true;
    else g.failed='A game record could not be verified. The other rounds are separate.';
  }finally{g.busy=false;paint(g)}
}
$('action').onclick=()=>{
  const g=game;
  if(!g||g.busy||g.failed)return;
  if(g.phase==='place'){
    if(g.source){
      const secret=layout(g.places)+salt();
      void sync(g,async()=>{g.secret=await g.source.write('board',secret)});
    }else{g.phase='pass';paint(g)}
  }else if(g.phase==='fish'&&canCast(g,g.aim)){
    const n=g.aim;
    if(g.source){
      const key='cast'+g.turns.length;
      void sync(g,async()=>{
        const winner=await g.source.write(key,String(n).padStart(2,'0'));
        g.pending=Number(winner);
        g.aim=null;
      });
    }else{
      insert(g,record(g,n,answer(ocean(g.places),n)));
      g.aim=null;
      if(finish(g))g.phase='done';
      paint(g);
    }
  }else if(g.phase==='done'){
    if(!g.source)begin(g.mode,g.index+1);
    else if(g.source.last)$('chooser').showModal();
    else void sync(g,()=>g.source.write('again'+g.source.seat,'1'));
  }
};
$('rotate').onclick=()=>{
  const g=game;
  g.rotation=(g.rotation+1)%4;
  const selected=g.places[g.selected];
  g.warning='';
  if(selected){
    const next=g.places.slice();
    next[g.selected]={n:selected.n,r:g.rotation};
    if(ocean(next))g.places=next;
    else g.warning='Rotation overlaps a neighbor. Tap a free spot to place the rotated shape.';
  }
  paint(g);
};
document.addEventListener('keydown',e=>{
  if(game?.phase==='place'&&e.key.toLowerCase()==='r'&&!e.ctrlKey&&!e.metaKey&&!document.querySelector('dialog[open]'))$('rotate').click();
});
$('shuffle').onclick=()=>{game.places=shuffle();game.rotation=game.places[game.selected].r;game.warning='';paint(game)};
$('accept').onclick=()=>{game.phase='fish';game.warning='';paint(game)};
$('new').onclick=()=>{$('notice').textContent='';$('chooser').showModal()};
$('help').onclick=()=>$('rules').showModal();
for(const id of ['pass','solo'])$(id).onclick=()=>{$('chooser').close();begin(id)};
$('join').onclick=()=>$('file').click();
$('file').onchange=async e=>{
  const file=e.target.files[0];
  e.target.value='';
  if(!file)return;
  try{
    const {games,index}=await readInvite(file);
    $('chooser').close();
    begin('online',index,games);
  }catch{text('notice','Unable to open invite. Check the file, network and expiration.')}
};
setInterval(()=>{
  const g=game;
  if(!g?.source||document.hidden||g.failed||g.phase==='done'&&g.source.last)return;
  const idle=g.phase==='place'||(g.phase==='fish'&&g.pending===null);
  if(idle&&!g.offline&&Date.now()<g.source.expires)return;
  if(g.phase==='done'&&Date.now()<g.nextCheck)return;
  g.nextCheck=Date.now()+2800;
  void sync(g);
},1200);
$('new').disabled=true;
open().then(db=>{
  insert=standings(db);
  $('new').disabled=false;
  begin('pass',0,null,true);
}).catch(()=>{text('title','Skiff could not load');text('tip','Please reload to try again.')});
