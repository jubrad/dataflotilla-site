import {W,H,islands,SIGHT,RADIUS,CLOSE,FEED,clamp} from './tide-game.js';

const TAU=Math.PI*2;
function path(c,d,fill,stroke,width=1){
  const p=new Path2D(d);
  if(fill){c.fillStyle=fill;c.fill(p)}
  if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke(p)}
}
function dot(c,x,y,r,color,ry=r,a=0){
  c.beginPath();c.ellipse(x,y,r,ry,a,0,TAU);c.fillStyle=color;c.fill();
}
function arc(c,x,y,r,color,width=1,start=0,end=TAU){
  c.beginPath();c.arc(x,y,r,start,end);c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function glow(c,x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,'transparent');
  dot(c,x,y,r,g);
}
function seedRandom(){
  let seed=7821;
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function palm(c,x,y,s,rand){
  c.save();c.translate(x,y);c.scale(s,s);
  dot(c,7,10,30,'#304c3d36',22,.5);
  path(c,'M4 14Q0 9 -1 0','#8c5635','#845435',5);
  const turn=rand()*TAU;
  for(let layer=0;layer<3;layer++){
    for(let i=0;i<8;i++){
      c.save();c.rotate(turn+i*TAU/8+layer*.45);
      const len=(1+rand()*.4)*(1.18-layer*.24);
      c.scale(len,len);
      const green=['#145a4e','#258354','#72b844'][layer];
      path(c,'M0 0 Q8 -13 29 -2 L22 -2 L24 1 L17 0 L20 3 L12 2 L15 5 Q5 5 0 0',green);
      path(c,'M0 0Q12 -5 26 -2',null,'#cbeb775c',1);
      c.restore();
    }
  }
  dot(c,0,-1,2.5,'#f9be42');c.restore();
}
function island(c,x,y,r,rand){
  c.save();c.translate(x,y);
  const edge=(size,color)=>{
    c.beginPath();
    for(let i=0;i<=160;i++){
      const a=TAU*i/160;
      const d=size*(1+.045*Math.sin(6*a)+.035*Math.sin(9*a)+.012*Math.cos(20*a));
      c.lineTo(Math.cos(a)*d,Math.sin(a)*d);
    }
    c.closePath();c.fillStyle=color;c.fill();
  };
  edge(r+47,'#77ffdf24');edge(r+29,'#5ce1c960');edge(r+14,'#d7fff058');
  edge(r+9,'#eaffeaac');edge(r+5,'#b1ebcd');edge(r,'#e5be7b');
  edge(r-5,'#ffe4ab');edge(r-17,'#f9d692');edge(r-29,'#316656');
  for(let n=0;n<75;n++){
    const a=rand()*TAU,t=r-25+rand()*17;
    dot(c,t*Math.cos(a),t*Math.sin(a),rand()*1.3+.4,'#a3744561');
  }
  for(let n=0;n<28;n++){
    const a=rand()*TAU,d=r-35+rand()*10,xx=d*Math.cos(a),yy=d*Math.sin(a);
    dot(c,xx+3,yy+6,11,'#554b383d',7);
    dot(c,xx,yy+2,10,'#545b57',7);dot(c,xx-1,yy,9,'#958c73',6);
  }
  for(let i=0;i<16;i++){
    const a=TAU*i/16;
    palm(c,Math.cos(a)*(r-43),Math.sin(a)*(r-43),.8+rand()*.5,rand);
  }
  palm(c,0,0,1.48,rand);c.restore();
}
function reef(c,x,y,s,rand){
  c.save();c.translate(x,y);c.rotate(rand()*Math.PI);c.scale(s,s);
  glow(c,0,0,110,'#05556570');
  for(let i=0;i<66;i++){
    const xx=(rand()-.5)*123,yy=(rand()-.5)*40+10*Math.sin(xx/15),r=3+rand()*12;
    dot(c,xx,yy,r,'#0a54656b',r*.72);
    dot(c,xx,yy-3,r*.9,rand()>.7?'#71c9a85c':'#36948e87',r*.7);
    if(rand()<.4)arc(c,xx,yy-4,r*.52,'#91f3d149',2,3.1,5.6);
    if(rand()<.14)for(let k=0;k<7;k++){
      const a=TAU*k/7;dot(c,xx+4*Math.cos(a),yy+4*Math.sin(a),1.8,'#f1aa8280');
    }
  }
  c.restore();
}
function sea(scale){
  const pic=document.createElement('canvas');pic.width=W*scale;pic.height=H*scale;
  const c=pic.getContext('2d');c.scale(scale,scale);
  const rand=seedRandom();
  const g=c.createLinearGradient(0,0,160,540);
  ['#43c5ca','#199db4','#107b9e','#0c658c'].forEach((color,i)=>g.addColorStop(i/3,color));
  c.fillStyle=g;c.fillRect(0,0,W,H);
  for(const [x,y] of [[0,0],[W,H],[0,H],[W,0],[80,320],[630,10]]){
    glow(c,x,y,320,'#65ffe197');
    glow(c,x,y,190,'#a0efbb5b');
  }
  for(let i=0;i<190;i++){
    const x=rand()*W,y=rand()*H;
    glow(c,x,y,20+rand()*86,rand()>.6?'#c6fbe71b':'#083d6c11');
  }
  for(const [x,y,s] of [[150,88,1],[37,289,.84],[197,509,1.35],[831,492,.94],[908,98,1.28],[641,26,.83],[960,365,.82],[416,398,.52]])reef(c,x,y,s,rand);
  // A pattern of refracted light broken by long moving wavelets.
  for(let i=0;i<1650;i++){
    const x=rand()*W,y=rand()*H;
    c.save();c.translate(x,y);c.rotate(-.2+rand()*.25);
    c.scale(.22+rand()*.85,.25+rand()*.56);
    path(c,'M-13 0 Q-7 -3 1 0T15 0',null,rand()>.4?'#acffff36':'#0d719428',1+rand()*1.4);c.restore();
  }
  for(const p of islands)island(c,...p,rand);
  return pic;
}
function fish(c,f,t){
  const a=t*(9+f.v*.075)+f.id*1.65;
  c.save();c.translate(f.x,f.y);c.rotate(f.a);
  const s=.84+(f.id%4)*.075;
  c.scale(s,s);
  const tail=Math.sin(a)*3.7;
  c.translate(0,Math.sin(a)*.55);
  path(c,`M-5 0 Q-10 ${tail} -15 ${tail-5} L-13 ${tail} L-15 ${tail+5} Q-10 ${tail} -5 1`,'#ff912f','#754331',.8);
  c.rotate(Math.sin(a)*.12);
  path(c,'M-10 0 Q0 -9 10 -1 Q12 0 10 2 Q2 9 -10 0','#ffae31','#683c25',1);
  path(c,'M-7 0Q0 -6 9 -1 Q0 -2 -7 0','#fff0a2');
  path(c,'M0 0L-4 5L3 2','#e26621');
  dot(c,6,-.7,1.9,'#fff7d0');dot(c,6,-.7,1.15,'#222530');
  c.restore();
}
function skipper(c,b,t){
  c.save();c.translate(b.x,b.y);c.rotate(b.a);
  const strength=b.v/180;
  for(const dir of [1,-1]){
    c.save();c.scale(1,dir);
    c.globalAlpha=.25+strength*.5;
    path(c,`M12 -11 Q-8 -12 ${-37-strength*38} ${-14-strength*14} Q-21 -11 -20 -7 Z`,'#cffefa');
    for(let j=0;j<17*strength;j++){
      const p=(j/17+t*1.25)%1;
      dot(c,-19-p*59,-8-Math.sin(j*54)*5-p*9,1+(1-p)*3,'#e5fffbac');
    }
    c.restore();
  }
  c.rotate(.022*Math.sin(t*2.4));
  path(c,'M-25 -11Q12 -18 35 0Q12 18 -25 11Z','#073754','#134353',3);
  path(c,'M-23 -10Q11 -16 32 0Q11 16 -23 10Z','#f9f4dd','#ff7048',2);
  path(c,'M-20 -8Q4 -12 23 0Q4 12 -20 8Z','#b78048');
  for(let i=-15;i<11;i+=6)path(c,`M${i} -8v16`,null,'#865b38',1.4);
  path(c,'M-12 -9H11V9H-12Z','#faf7dc','#544a42',1);
  path(c,'M3 -7H10V7H3Z','#285269');
  path(c,'M-13 -10H4V10H-13Z','#f26242','#8b3b24',1.2);
  path(c,'M-12 -8H2V-3H-12Z','#ff9470');
  path(c,'M-27 -4H-22V4H-27Z','#122c41');
  dot(c,19,0,3,'#b13922');dot(c,19,0,1.5,'white');
  c.restore();
}
function bloom(c,p,meter,t){
  const {x,y}=p;
  glow(c,x,y,83,'#b3fa4587');
  arc(c,x,y,FEED,'#aeffbcaa',1.4);
  arc(c,x,y,FEED-4,'#ecff86',5,-Math.PI/2,-Math.PI/2+TAU*meter);
  for(let j=0;j<27;j++){
    const a=t*(.35+(j%3)*.15)+j*3.3,r=13+j%7*5;
    const k=1.4+Math.sin(t*2+j);
    dot(c,x+r*Math.cos(a),y+r*Math.sin(a),k,'#e5ff91');
  }
  dot(c,x,y,13,'#154c50');
  for(let i=0;i<5;i++){
    const a=i*TAU/5+t*.3;
    dot(c,x+5*Math.cos(a),y+5*Math.sin(a),5,'#c7fb60',2.35,a);
  }
}
function drawNet(c,b){
  const {x,y,age}=b.net;
  const p=clamp(age/CLOSE,0,1);
  const u=b.x+(x-b.x)*p,v=b.y+(y-b.y)*p;
  const height=4*p*(1-p)*76;
  // Fixed splash zone. The net is airborne until one impact.
  dot(c,x,y,RADIUS,'#ff935b26');
  c.setLineDash([8,6]);arc(c,x,y,RADIUS,'#ffefd2',2);c.setLineDash([]);
  arc(c,x,y,RADIUS,'#ff7648',4,-Math.PI/2,-Math.PI/2+TAU*p);
  // Keep the landing warning legible even when the skipper is faint.
  c.save();c.globalAlpha=b.alpha+(1-b.alpha)*p;
  dot(c,u,v+4,8+24*p,'#063f5345',5+10*p);
  c.save();c.translate(u,v-height);c.scale(1,.67+.33*p);
  const r=8+p**2*54;
  c.rotate(.7*p);
  c.beginPath();c.arc(0,0,r,0,TAU);c.clip();
  c.fillStyle='#ffdf9457';c.fillRect(-r,-r,2*r,2*r);
  for(let i=-5;i<=5;i++){
    const n=i*r/5;
    path(c,`M${n} -70V70 M-70 ${n}H70`,null,'#fff3c8dc',1.4);
  }
  arc(c,0,0,r-1,'#ef6139',4);c.restore();c.restore();
}
function pin(c,p,r,color){
  arc(c,p.x,p.y,r,color,2);
  dot(c,p.x,p.y,3,color);
  for(let j=0;j<4;j++){
    const a=j*TAU/4;
    dot(c,p.x+(r+3)*Math.cos(a),p.y+(r+3)*Math.sin(a),3,color,1.2,a);
  }
}
function plaque(c,x,y,msg){
  c.font='bold 15px system-ui';c.textAlign='center';
  const w=c.measureText(msg).width+26;
  x=clamp(x,w/2+8,W-w/2-8);y=clamp(y,27,H-24);
  c.fillStyle='#092f3ce8';c.beginPath();c.roundRect(x-w/2,y-20,w,30,14);c.fill();
  c.fillStyle='#fff8d9';c.fillText(msg,x,y);
}
// Composite each sprite once so overlapping paint (hull, cabin, wake)
// fades uniformly. Reuse a small scratch canvas, only in the fade band.
function spriteLayer(c,paint,r){
  const layer=document.createElement('canvas');
  layer.width=layer.height=r*4;
  const ctx=layer.getContext('2d');
  return (obj,t)=>{
    if(obj.alpha>=1)return paint(c,obj,t);
    if(obj.alpha<=0)return;
    ctx.setTransform(2,0,0,2,2*r,2*r);
    ctx.clearRect(-r,-r,2*r,2*r);
    ctx.translate(-obj.x,-obj.y);
    paint(ctx,obj,t);
    c.save();c.globalAlpha=obj.alpha;
    c.drawImage(layer,obj.x-r,obj.y-r,2*r,2*r);
    c.restore();
  };
}
function bubbles(c,splash,time){
  const q=clamp((time-splash.at)/.65,0,1);
  c.save();c.globalAlpha=1-q;
  for(const {x,y} of splash.spots){
    arc(c,x,y,4+q*17,'#fff2ad',2);
    for(let j=0;j<6;j++){
      const a=TAU*j/6,r=6+q*18;
      arc(c,x+r*Math.cos(a),y+r*Math.sin(a)-q*22,1.5+j%3,'#f3ffff',1.5);
    }
  }
  c.restore();
}
export function ocean(canvas){
  const c=canvas.getContext('2d',{alpha:false});
  const pic=sea(2);
  const drawFish=spriteLayer(c,fish,24),drawBoat=spriteLayer(c,skipper,90);
  const rand=seedRandom(),sparkles=Array.from({length:240},()=>[rand()*W,rand()*H,rand()*TAU]);
  return (s,t,aim)=>{
    const px=Math.min(2,Math.max(1,window.devicePixelRatio));
    const width=Math.min(2200,Math.round(canvas.clientWidth*px));
    if(!width)return;
    if(canvas.width!==width){canvas.width=width;canvas.height=Math.round(width*H/W)}
    c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);c.lineCap='round';
    c.drawImage(pic,0,0,W,H);
    for(const [x,y,z] of sparkles){
      const q=Math.sin(t*1.8+z);
      if(q>.4){
        dot(c,x+q*4,y,(q-.4)*9,'#e3fff9ae',.96,-.1);
        if(q>.965)dot(c,x+q*4,y,.95,'#ffffffaf',3);
      }
    }
    if(!s)return;
    const b=s.boat;
    if(b){
      c.save();c.globalAlpha=b.alpha;
      dot(c,b.x,b.y,SIGHT,'#effffd15');
      c.setLineDash([6,9]);arc(c,b.x,b.y,SIGHT,'#e6ffff90',1.5);c.restore();
    }
    bloom(c,s.bloom,s.meter,t);
    if(s.role==='boat'&&b?.goal){
      c.setLineDash([4,6]);path(c,`M${b.x} ${b.y} L${b.goal.x} ${b.goal.y}`,null,'#fff6cbbe',2);c.setLineDash([]);
      pin(c,b.goal,14,'#fff5cc');
    }else if(s.role==='fish'&&s.target&&!s.preview)pin(c,s.target,11+Math.sin(t*4)*2,'#fff6c8');
    c.save();
    for(const f of s.fish){
      c.globalAlpha=f.alpha;
      dot(c,f.x+3,f.y+6,10,'#00395563',4,f.a);
    }
    if(b){
      c.globalAlpha=b.alpha;
      dot(c,b.x+4,b.y+7,32,'#00324c7c',15,b.a);
    }
    c.restore();
    for(const f of s.fish)drawFish(f,t);
    if(b)drawBoat(b,t);
    if(s.splash)bubbles(c,s.splash,s.time);
    if(b?.net)drawNet(c,b);
    if(s.flash&&s.flash.msg!=='Bloom +1'){
      const age=1.45-s.flash.until+s.time;
      if(age>=0&&age<.7){
        const q=age/.7;
        c.save();c.globalAlpha=1-q;
        arc(c,s.flash.x,s.flash.y,RADIUS+q*24,'#e4fffb',5*(1-q));
        for(let j=0;j<44;j++){
          const a=TAU*j/44,r=RADIUS-10+q*(12+Math.sin(13*j)*28);
          dot(c,s.flash.x+Math.cos(a)*r,s.flash.y+Math.sin(a)*r-28*q*(1-q)*3,2+j%4,'#eafffb');
        }
        c.restore();
      }
    }
    if(aim&&s.role==='fish'&&!s.end)pin(c,aim,12,'#fff');
    if(aim&&s.role==='boat'&&!s.end){
      c.setLineDash([6,5]);arc(c,aim.x,aim.y,RADIUS,'#ffefbccc',2);c.setLineDash([]);
    }
    if(s.preview){
      plaque(c,246,210,'The school');
      plaque(c,505,195,'Plankton');
      plaque(c,720,170,'The skipper');
    }else if(s.flash){
      plaque(c,s.flash.x,s.flash.y-62-(1.45-s.flash.until+s.time)*13,s.flash.msg);
    }
  };
}
