import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {create,command,step,sensor,project,CLOSE,DT,SIGHT,RADIUS,FEED,predict} from './src/tide-game.js';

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
  assert.equal(project(g,'boat').fish.length,12);
  assert.ok(command(g,'fish',66,232));
  for(let i=0;i<135;i++)step(g);
  assert.equal(project(g,'boat').fish.length,0);
  assert.equal(project(g,'fish').boat,null);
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
    if(remote){
      const info=await a.evaluate(()=>({
        lag:document.querySelector('#view').textContent,
        hidden:window.frames.some(f=>f.boat===null),
        seen:window.frames.some(f=>f.boat?.net),
      }));
      assert.ok(info.hidden&&info.seen);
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
