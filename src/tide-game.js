// World units are independent of pixel density. A single host advances the
// simulation; the two players only receive their role's projection.
export const W=1000,H=560,DT=1/30,FISH=16,CATCH=10,BLOOMS=5,TIME=60;
export const SIGHT=120,FULL_SIGHT=72,RADIUS=86,CLOSE=1.12,FEED=55;
// Keep the entire splash zone within mutual sight, even with integer
// rounding in the sensor. A fish at risk must get the dodge warning.
export const CAST_RANGE=SIGHT-RADIUS-2;
export const islands=[[0,0,102],[1000,560,116],[-22,530,90],[994,-25,78]];
export const STROKE=.38;
export const sql=`SELECT id,
  (x-bx)*(x-bx) + (y-by)*(y-by) <= sight*sight AS visible,
  radius > 0 AND (x-nx)*(x-nx) + (y-ny)*(y-ny) <= radius*radius AS in_net,
  (x-gx)*(x-gx) + (y-gy)*(y-gy) <= ${FEED}*${FEED} AS feeding
FROM fish CROSS JOIN boat
WHERE alive = 1`;

// The engine receives one atomic set of signed changes per tick. Keep the
// graph installed across rounds, including when switching who drives.
export function sensor(db){
  const fields=names=>names.split(' ').map(name=>({name,ty:'Int'}));
  db.installFlow({schemas:{fish:fields('id x y alive'),boat:fields('bx by sight nx ny radius gx gy')},code:{sql}});
  let last={fish:[],boat:[]};
  return g=>{
    const {boat:b,bloom:p}=g,r=Math.round;
    const next={fish:g.fish.map(f=>[f.id,r(f.x),r(f.y),+f.alive]),
      boat:[[r(b.x),r(b.y),SIGHT,r(b.net?.x??0),r(b.net?.y??0),b.net?RADIUS:0,r(p.x),r(p.y)]]};
    const changes={};
    for(const key of ['fish','boat']){
      const batch=changes[key]=[];
      next[key].forEach((row,i)=>{
        const prior=last[key][i];
        if(prior&&row.every((v,j)=>v===prior[j]))return;
        if(prior)batch.push({values:prior,diff:-1});
        batch.push({values:row,diff:1});
      });
    }
    const result=db.advanceFlow(changes).result;
    last=next;
    g.writes=changes.fish.length+changes.boat.length;
    g.tick++;
    g.visible=new Set();g.inside=new Set();g.feeding=new Set();
    for(const {values:[id,visible,inside,feeding]} of result){
      if(visible)g.visible.add(id);
      if(inside&&b.net)g.inside.add(id);
      if(feeding)g.feeding.add(id);
    }
  };
}

export const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function water(p,margin=23){
  p.x=clamp(p.x,margin,W-margin);
  p.y=clamp(p.y,margin,H-margin);
  for(const [x,y,r] of islands){
    const d=Math.hypot(p.x-x,p.y-y);
    if(d<r+margin){
      p.x=x+(p.x-x)*(r+margin)/d;
      p.y=y+(p.y-y)*(r+margin)/d;
    }
  }
  return p;
}
function steer(a,desired,max){
  return a+clamp(Math.atan2(Math.sin(desired-a),Math.cos(desired-a)),-max,max);
}
function center(g){
  const f=g.fish.filter(f=>f.alive);
  return {x:f.reduce((s,p)=>s+p.x,0)/f.length,y:f.reduce((s,p)=>s+p.y,0)/f.length};
}
const reefs=[[510,260],[855,370],[638,113],[250,441],[113,205],[796,455],[414,112],[578,425],[871,164],[201,343]];
export function create(scan,random=Math.random){
  const g={random,time:0,tick:0,score:0,caught:0,casts:0,meter:0,flash:null,scan,burst:0,
    bloom:{x:505,y:276},target:{x:273,y:300},brain:0,locks:{boat:0,fish:0},
    boat:{x:719,y:233,a:2.9,v:0,cool:0,goal:null,net:null},
    fish:Array.from({length:FISH},(_,id)=>({
      id,alive:true,x:244+Math.cos(id*2.4)*Math.sqrt(id)*17,
      y:306+Math.sin(id*2.4)*Math.sqrt(id)*13,a:-.2+.25*Math.sin(id*1.74),v:48
    }))};
  scan(g);
  return g;
}
export function command(g,role,x,y){
  if(g.end||!Number.isFinite(x)||!Number.isFinite(y)||g.time<g.locks[role])return false;
  if(role==='boat'&&g.boat.net)return false;
  if(role==='fish'){
    g.target=water({x,y},45);
    if(g.boat?.net&&g.visible.size&&!g.boat.net.dashed){
      g.burst=.48;
      g.boat.net.dashed=true;
    }
  }
  else if(role==='boat')g.boat.goal=water({x,y},35);
  else return false;
  g.locks[role]=g.time+STROKE;
  return true;
}
function swim(g){
  const fish=g.fish.filter(f=>f.alive);
  const c=center(g);
  g.burst=Math.max(0,g.burst-DT);
  const update=fish.map(f=>{
    const dx=g.target.x-f.x,dy=g.target.y-f.y,d=Math.hypot(dx,dy);
    // Flock with a local alignment neighborhood and a short-range repulsion.
    let x=dx/(d+20)+(c.x-f.x)/115,y=dy/(d+20)+(c.y-f.y)/115;
    for(const other of fish)if(f!==other){
      const r=distance(f,other);
      if(r<75){
        x+=Math.cos(other.a)*.045;y+=Math.sin(other.a)*.045;
        const push=Math.max(0,32-r)/(17*(r||1));
        x+=push*(f.x-other.x);y+=push*(f.y-other.y);
      }
    }
    x+=.19*Math.cos(g.time*2+f.id*4);
    y+=.21*Math.sin(g.time*2.7+f.id*3);
    const a=steer(f.a,Math.atan2(y,x),DT*(g.burst?8.5:5.1));
    const speed=clamp(d*1.4,27,(g.burst?201:112)+5*Math.sin(f.id));
    const v=f.v+(speed-f.v)*(g.burst?.32:.14);
    return water({a,v,x:f.x+Math.cos(a)*v*DT,y:f.y+Math.sin(a)*v*DT},14);
  });
  fish.forEach((f,i)=>Object.assign(f,update[i]));
}
function sail(g){
  const b=g.boat;
  b.cool=Math.max(0,b.cool-DT);
  if(b.net){b.net.age+=DT;return}
  if(!b.goal){b.v=0;return}
  const d=distance(b,b.goal);
  if(d<CAST_RANGE){
    b.v=0;
    if(!b.cool){
      b.net={age:0,...b.goal};b.a=Math.atan2(b.goal.y-b.y,b.goal.x-b.x);g.casts++;b.goal=null;
    }
    return;
  }
  const desired=Math.atan2(b.goal.y-b.y,b.goal.x-b.x);
  b.a=steer(b.a,desired,DT*4);
  b.v=Math.min(b.v+DT*390,178,d/DT,Math.sqrt(d*780))*Math.max(0,Math.cos(b.a-desired));
  b.x+=Math.cos(b.a)*b.v*DT;b.y+=Math.sin(b.a)*b.v*DT;
  water(b,30);
}
function ai(g,role){
  if(g.time<g.brain)return;
  const b=g.boat;
  g.brain=g.time+.36;
  if(role==='boat'){
    if(b.net)return;
    const seen=g.fish.filter(f=>g.visible.has(f.id));
    if(seen.length){
      const avg=key=>seen.reduce((s,f)=>s+f[key],0)/seen.length;
      const heading=Math.atan2(seen.reduce((s,f)=>s+Math.sin(f.a),0),seen.reduce((s,f)=>s+Math.cos(f.a),0));
      const lead=22+g.random()*64;
      command(g,'boat',avg('x')+lead*Math.cos(heading),avg('y')+lead*Math.sin(heading));
      g.brain=g.time+1.35;
    }else if(!b.goal){
      command(g,'boat',g.bloom.x+Math.sin(g.time)*62,g.bloom.y+Math.cos(g.time)*66);
    }
  }else{
    const c=center(g);
    if(g.visible.size&&b.net&&distance(c,b.net)<135&&b.net.age>.52){
      const a=Math.atan2(c.y-b.net.y,c.x-b.net.x);
      command(g,'fish',c.x+145*Math.cos(a),c.y+145*Math.sin(a));
      g.brain=g.time+.88;
    }else command(g,'fish',g.bloom.x,g.bloom.y);
  }
}
function event(g,msg,x,y){
  g.flash={msg,x,y,until:g.time+1.45};
}
export function step(g,bot){
  if(g.end)return;
  g.time+=DT;
  if(bot)ai(g,bot);
  sail(g);swim(g);g.scan(g);
  const b=g.boat;
  if(b.net?.age>=CLOSE){
    // The instant the thrown net lands decides the catch. Re-scan in the
    // same simulation step so vanished fish cannot feed or remain visible.
    const nearest=[...g.inside].sort((i,j)=>distance(g.fish[i],b.net)-distance(g.fish[j],b.net)).slice(0,4);
    // Retain stable row IDs for the sensor. Only a short-lived bubble
    // effect remains at each last position, even if a bloom scores too.
    g.splash={at:g.time,spots:nearest.map(id=>{
      const f=g.fish[id];
      f.alive=false;
      return {x:f.x,y:f.y};
    })};
    const n=nearest.length;
    g.caught+=n;
    event(g,n?'+'+n+' caught':'Empty net',b.net.x,b.net.y);
    b.net=null;b.cool=3.5;
    g.scan(g);
  }
  g.meter=clamp(g.meter+DT*(g.feeding.size>=4?1.25:-.9),0,1);
  if(g.meter>=1){
    g.score++;
    event(g,'Bloom +1',g.bloom.x,g.bloom.y);
    const choices=reefs.filter(([x,y])=>distance(g.bloom,{x,y})>390);
    const [x,y]=choices[Math.floor(g.random()*choices.length)];
    g.bloom={x,y};g.meter=0;
    g.scan(g);
  }
  if(g.caught>=CATCH||g.time>=TIME)g.end='boat';
  else if(g.score>=BLOOMS)g.end='fish';
}
export function project(g,role,overview=false){
  const b=g.boat,showAll=overview||!!g.end;
  const boatSeen=showAll||role==='boat'||g.visible.size>0;
  // The query decides which coordinates can leave the host. Within
  // that boundary, blend each fish independently and use the nearest
  // swimmer's view of the boat for the whole school.
  let boatAlpha=showAll||role==='boat'?1:0;
  const fish=[];
  for(const f of g.fish){
    if(!f.alive)continue;
    const seen=g.visible.has(f.id);
    if(!seen&&!showAll&&role==='boat')continue;
    const u=seen?clamp((SIGHT-distance(f,b))/(SIGHT-FULL_SIGHT),0,1):0;
    const alpha=u*u*(3-2*u);
    boatAlpha=Math.max(boatAlpha,alpha);
    fish.push({...f,alpha:showAll||role==='fish'?1:alpha});
  }
  const boat=boatSeen?{alpha:boatAlpha,x:b.x,y:b.y,a:b.a,v:b.v,cool:role==='boat'?b.cool:0,
    net:b.net?{age:b.net.age,x:b.net.x,y:b.net.y}:null,goal:role==='boat'?b.goal:null}:null;
  const flash=g.flash?.until>g.time?g.flash:null;
  return {role,time:g.time,tick:g.tick,writes:g.writes,caught:g.caught,score:g.score,
    splash:g.splash&&g.time-g.splash.at<.65?g.splash:null,
    visible:[...g.visible],inside:g.inside.size,casts:g.casts,end:g.end,fish,boat,
    bloom:g.bloom,meter:g.meter,target:role==='fish'?g.target:null,
    flash:flash&&(boatSeen||flash.msg==='Bloom +1')?flash:null};
}

// A guest can predict steering from its own visible state. Limit prediction
// to six fixed steps. Decisions about hits, visibility and food stay on host.
export function predict(frame,input,seconds){
  if(!frame||frame.end)return frame;
  const s={...frame,boat:frame.boat&&{...frame.boat,net:frame.boat.net&&{...frame.boat.net}},
    fish:frame.fish.map(f=>({...f})),visible:new Set(frame.visible),locks:{boat:0,fish:0},burst:0};
  if(input)command(s,s.role,input.x,input.y);
  const steps=Math.min(6,Math.floor(seconds/DT));
  for(let i=0;i<steps;i++){
    if(s.role==='fish')swim(s);
    // A predicted destination must not start an unconfirmed cast.
    if(s.role==='boat'&&!s.boat.net&&s.boat.goal&&distance(s.boat,s.boat.goal)>=CAST_RANGE)sail(s);
    if(s.boat?.net)s.boat.net.age=Math.min(CLOSE,s.boat.net.age+DT);
  }
  s.visible=frame.visible;
  return s;
}
