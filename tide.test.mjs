import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {create,command,step,sensor,project,CLOSE,DT,SIGHT,FULL_SIGHT,CAST_RANGE,RADIUS,FEED,predict} from './src/tide-game.js';

export function verifyTide(db){
  const scan=sensor(db);
  // Use the bundled Wasm engine as the game's evaluator and an independent
  // integer geometry check for every position in the test.
  function verify(g){
    scan(g);
    const b=g.boat;
    for(const f of g.fish){
      const near=(where,r)=>Math.hypot(Math.round(f.x)-Math.round(where.x),Math.round(f.y)-Math.round(where.y))<=r;
      assert.equal(g.visible.has(f.id),f.alive&&near(b,SIGHT));
      assert.equal(g.inside.has(f.id),f.alive&&!!b.net&&near(b.net,RADIUS));
      assert.equal(g.feeding.has(f.id),f.alive&&near(g.bloom,FEED));
    }
  }
  const edge=create(verify);
  assert.ok(CAST_RANGE+RADIUS+Math.SQRT2<SIGHT);
  const place=(id,d)=>Object.assign(edge.fish[id],{x:edge.boat.x-d,y:edge.boat.y});
  place(0,SIGHT+1);verify(edge);
  assert.equal(project(edge,'fish').boat,null);
  assert.deepEqual(project(edge,'boat').fish,[]);
  place(0,SIGHT-1);verify(edge);
  const faint=project(edge,'boat').fish[0].alpha;
  assert.ok(faint>0&&faint<.01);
  assert.equal(project(edge,'fish').boat.alpha,faint);
  place(1,(SIGHT+FULL_SIGHT)/2);verify(edge);
  assert.deepEqual(project(edge,'boat').fish.map(f=>f.alpha),[faint,.5]);
  assert.equal(project(edge,'fish').boat.alpha,.5);
  assert.equal(project(edge,'boat').boat.alpha,1);
  assert.ok(project(edge,'fish').fish.every(f=>f.alpha===1));
  assert.ok(project(edge,'boat',true).fish.every(f=>f.alpha===1));
  place(1,FULL_SIGHT);verify(edge);
  assert.equal(project(edge,'fish').boat.alpha,1);
  place(1,SIGHT+1);verify(edge);
  assert.equal(project(edge,'fish').boat.alpha,faint);
  const g=create(verify,()=>.48);
  assert.equal(project(g,'boat').fish.length,0);
  assert.equal(project(g,'fish').boat,null);
  const guest=project(g,'fish'),before=structuredClone(guest);
  const predicted=predict(guest,{x:880,y:80},.16);
  assert.deepEqual(guest,before);
  assert.notEqual(predicted.fish[0].x,guest.fish[0].x);
  assert.deepEqual(predicted.target,{x:880,y:80});
  assert.ok(command(g,'fish',720,230));
  assert.equal(command(g,'fish',300,300),false);
  assert.deepEqual(g.target,{x:720,y:230});
  for(let i=0;i<156;i++)step(g);
  assert.ok(g.visible.size>0);
  assert.equal(project(g,'boat').target,null);
  assert.ok(command(g,'boat',720,230));
  step(g);
  assert.ok(g.boat.net);
  assert.equal(command(g,'boat',410,100),false);
  for(let i=0;i<Math.floor(CLOSE/DT);i++)step(g);
  assert.equal(g.caught,0);
  step(g);
  assert.equal(g.caught,4);
  assert.equal(g.boat.net,null);
  const caught=g.fish.filter(f=>!f.alive);
  assert.equal(caught.length,4);
  for(const role of ['boat','fish']){
    const view=project(g,role);
    assert.equal(view.fish.length,12);
    for(const f of caught){
      assert.ok(view.splash.spots.some(p=>p.x===f.x&&p.y===f.y));
      assert.ok(!predict(view,null,.2).fish.some(p=>p.id===f.id));
    }
  }
  assert.ok(command(g,'fish',66,232));
  for(let i=0;i<135;i++)step(g);
  assert.equal(project(g,'boat').fish.length,0);
  assert.equal(project(g,'fish').boat,null);
  assert.equal(project(g,'fish').splash,null);
  assert.equal(project(g,'fish').fish.length,12);
  const round=create(verify,()=>.6);
  while(!round.end){
    command(round,'fish',round.bloom.x,round.bloom.y);
    step(round);
  }
  assert.equal(round.end,'fish');
  const escape=create(verify);
  Object.assign(escape.boat,{x:261,y:302});
  command(escape,'boat',256,300);step(escape);
  command(escape,'fish',925,310);
  for(let i=0;i<35;i++)step(escape);
  assert.equal(escape.caught,0);
  console.log('Verified Wasm sight, signed position updates, steering, impact, escape and feeding.');
}

export async function checkTide(base,remote=false){
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[];
  async function page(){
    const p=await browser.newPage({viewport:{width:1200,height:840}});
    p.setDefaultTimeout(15000);
    p.on('pageerror',e=>errors.push(e.message));
    if(remote)await p.addInitScript(()=>{
      const send=RTCDataChannel.prototype.send;
      window.commands=[];
      window.frames=[];
      RTCDataChannel.prototype.send=function(payload){
        const data=JSON.parse(payload);
        if(data.type==='steer')window.commands.push(data);
        if(data.type==='frame')window.frames.push(data.frame);
        setTimeout(()=>{if(this.readyState==='open')send.call(this,payload)},90);
      };
    });
    return p;
  }
  const url=new URL('tide.html',base).href;
  const wait=(p,selector,part)=>p.waitForFunction(([s,v])=>document.querySelector(s).textContent.toLowerCase().includes(v),[selector,part]);
  try{
    const a=await page();await a.goto(url);
    await a.waitForSelector('#start:enabled');
    await a.click('#boat');await a.click('#start');
    await a.click('#pause');await wait(a,'#winner','paused');
    await a.click('#reset');
    await a.click('#friend');
    let b;
    if(remote){
      await a.click('#offer');await a.waitForSelector('#code');
      b=await page();await b.goto(await a.inputValue('#code'));
      await b.click('#answer');await b.waitForSelector('#code');
      await a.fill('#reply',await b.inputValue('#code'));await a.click('#connect');
    }else{
      [b]=await Promise.all([a.waitForEvent('popup'),a.click('#second')]);
      b.on('pageerror',e=>errors.push(e.message));
    }
    await wait(a,'#role','round 1 · skipper');
    await wait(b,'#role','round 1 · school');
    const input=await b.evaluate(()=>{
      const c=document.querySelector('#sea'),r=c.getBoundingClientRect();
      for(const fraction of [.5,.1])c.dispatchEvent(new PointerEvent('pointerdown',{
        clientX:r.x+r.width*fraction,clientY:r.y+r.height/2,button:0}));
      return {action:document.querySelector('#action').textContent,count:window.commands?.length};
    });
    assert.match(input.action,/Steering/);
    if(remote)assert.equal(input.count,1);
    await a.locator('#sea').click();
    await wait(b,'#role','in sight');
    await wait(a,'#caught','4 / 10');
    await wait(b,'#caught','4 / 10');
    for(const p of [a,b])await wait(p,'#role','12 swimming');
    if(remote){
      const info=await a.evaluate(()=>({
        lag:document.querySelector('#view').textContent,
        hidden:window.frames.some(f=>f.boat===null),
        seen:window.frames.some(f=>f.boat?.net),
        fading:window.frames.some(f=>f.boat?.alpha>0&&f.boat.alpha<1),
        caught:window.frames.some(f=>f.caught===4&&f.fish.length===12&&f.splash?.spots.length===4),
      }));
      assert.ok(info.hidden&&info.seen&&info.fading&&info.caught);
      console.log('WebRTC with 90 ms each way:',info.lag);
      // Hold the school near the same bloom to verify authoritative results
      // through the final catch and exchange sides without a new connection.
      await a.locator('#sea').click();
      await wait(b,'#caught','8 / 10');
      await a.locator('#sea').click();
      await wait(a,'#winner','skipper wins');
      await wait(b,'#winner','skipper wins');
      await a.click('#again');
      await wait(b,'#again','accept rematch');
      await b.click('#again');
      await wait(a,'#role','round 2 · school');
      await wait(b,'#role','round 2 · skipper');
      await wait(b,'#caught','0 / 10');
      await a.locator('#sea').click();
      await b.locator('#sea').click();
      await wait(a,'#caught','4 / 10');
      await wait(b,'#caught','4 / 10');
      console.log('Verified the last catch, two votes, role swap and the next catch.');

    }
    await a.click('#inside');
    assert.ok(await a.locator('#events li').count());
    await b.close();
    console.log('Verified two live views, immediate input feedback and a shared catch.');
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}

// Browser-only discovery is part of the offline suite. Exercise the public
// signaling service only on request, with separate browser storage contexts.
export async function checkRooms(base,online=false){
  const browser=await chromium.launch({channel:'chrome'});
  const url=new URL('tide.html',base).href;
  const errors=[],sockets=[];
  const wait=(p,selector,part)=>p.waitForFunction(([s,v])=>document.querySelector(s).textContent.includes(v),[selector,part]);
  try{
    const a=await (await browser.newContext()).newPage(),b=online?await browser.newPage():await a.context().newPage();
    await b.setViewportSize({width:390,height:844});
    for(const p of [a,b]){
      p.setDefaultTimeout(16000);
      p.on('pageerror',e=>errors.push(e.message));
      p.on('websocket',s=>sockets.push(s));
      await p.goto(url);await p.waitForSelector('#start:enabled');
    }
    const play=async()=>{
      await wait(a,'#role','Round 1 · School');
      await wait(b,'#role','Round 1 · Skipper');
      await a.locator('#sea').click();await b.locator('#sea').click();
      for(const p of [a,b])await wait(p,'#role','12 swimming');
    };
    await a.click('#friend');await b.click('#friend');
    await b.fill('#roomInput','abc');await b.click('#joinRoom button');
    await wait(b,'#message','eight characters');
    assert.equal(sockets.length,0);
    if(!online){
      await b.waitForSelector('#nearby');
      await a.click('#pair .x');await b.waitForSelector('#nearby',{state:'hidden'});
      await a.click('#friend');await b.click('#nearby');await play();
      assert.equal(sockets.length,0);
      console.log('Verified tab discovery, withdrawal and a shared catch without signaling.');
    }else{
      await a.click('#hostRoom');await a.waitForSelector('#roomNumber');
      const expired=await a.inputValue('#roomLink');
      await a.click('#backRoom');
      await b.goto(expired);await b.click('#acceptRoom');
      await wait(b,'#message','Room not found');
      for(const [i,kind] of ['link','code'].entries()){
        if(i){
          for(const p of [a,b]){
            await p.goto(url);await p.waitForSelector('#start:enabled');await p.click('#friend');
          }
        }
        await a.click('#hostRoom');await a.waitForSelector('#roomNumber');
        const code=await a.textContent('#roomNumber'),link=await a.inputValue('#roomLink');
        assert.match(code,/^[A-Z2-9]{4} [A-Z2-9]{4}$/);
        assert.equal(link,url+'#room='+code.replace(' ',''));
        if(kind==='link'){
          const count=sockets.length;
          await b.goto(link);await b.waitForSelector('#acceptRoom');
          assert.equal(new URL(b.url()).hash,'');
          assert.equal(sockets.length,count);
          await b.click('#acceptRoom');
        }else{
          await b.fill('#roomInput',code.toLowerCase().replace(' ','-'));
          await b.press('#roomInput','Enter');
        }
        await play();
        assert.ok(sockets.every(s=>s.isClosed()));
        console.log('Verified '+kind+' pairing, closed signaling sockets and direct gameplay.');
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
