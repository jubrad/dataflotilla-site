import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {record,shuffle,layout,unpack,ocean,answer,canCast} from './src/shoals-game.js';

const [, , dir,url=new URL('shoals.html',process.env.DEMO_URL??'http://127.0.0.1:8285/').href]=process.argv;
for(let i=0;i<100;i++){
  const p=shuffle();
  assert.deepEqual(unpack(layout(p)+'0'.repeat(32)),p);
  assert.equal(ocean(p).filter(Boolean).length,12);
}
const probe={score:0,turns:[],seen:Array(64)};
assert.equal(record(probe,0,'1101').length,3);
assert.equal(record(probe,1,'1110').length,1);
assert.equal(canCast(probe,0),false);
assert.throws(()=>record(probe,2,'0000'));
assert.throws(()=>record(probe,7,'0000'));
assert.equal(answer(ocean([{r:0,n:0},{r:0,n:4},{r:0,n:48}]),0),'1111');
const browser=await chromium.launch({channel:'chrome'});
const errors=[];
async function tab(){
  const p=await browser.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.name));
  await p.goto(url);
  await p.waitForSelector('#new:enabled');
  return p;
}
const wait=(p,id,value)=>p.waitForFunction(([id,value])=>document.getElementById(id).textContent===value,[id,value]);
const cell=(p,n)=>p.click('[data-cell="'+n+'"]');
async function place(p){
  await wait(p,'title','Hide the animals');
  await cell(p,0);
  await cell(p,0);
  assert.match(await p.innerText('#tip'),/overlaps/);
  await cell(p,4);
  await cell(p,48);
  assert.equal(await p.locator('.animal').count(),12);
  await p.click('#action');
}
async function cast(p,n,count){
  await cell(p,n);
  await p.click('#action');
  await wait(p,'left',String(11-count));
}
async function play(p){
  for(const [i,n] of [0,1,4,5,48].entries())await cast(p,n,i+1);
  await wait(p,'found','12 / 12');
}
async function online(seat){
  const p=await tab();
  await p.click('#new');
  await p.setInputFiles('#file',join(dir,'player-'+seat+'.invite.json'));
  await p.waitForFunction(()=>document.querySelector('#mode').textContent.startsWith('Online'));
  return p;
}
try{
  const p=await tab();
  assert.equal(await p.locator('.animal').count(),12);
  await p.click('#new');
  await p.click('#solo');
  await p.click('[data-cell="63"]');
  await p.click('#action');
  await wait(p,'left','10');
  await p.click('#new');
  await p.click('#pass');
  await p.click('#rotate');
  await cell(p,0);
  assert.equal(await p.locator('[data-cell="17"].animal').count(),1);
  await p.click('#new');
  await p.click('#pass');
  await place(p);
  await p.click('#accept');
  assert.equal(await p.locator('.animal').count(),0);
  await play(p);
  await wait(p,'title','Player 2 wins!');
  await p.click('#action');
  await wait(p,'role','Player 2 · Reef keeper');
  await wait(p,'found','0 / 12');
  await place(p);
  await p.click('#accept');
  for(const [i,n] of [0,2,4,6,16,18,20,22,32,34,36].entries())await cast(p,n,i+1);
  await wait(p,'title','Player 2 wins!');
  await wait(p,'left','0');
  assert.equal(await p.locator('.missed').count(),3);
  await p.close();
  console.log('PASS Hidden placement, overlapping casts, two rounds with swapped roles and both win conditions.');
  if(dir){
    const data=JSON.parse(readFileSync(join(dir,'player-2.invite.json')));
    assert.ok(!data.rounds[0].get.board && !data.rounds[0].put.reply0);
    assert.ok(!data.rounds[1].put.cast0);
    const [a,b]=await Promise.all([online(1),online(2)]);
    await place(a);
    await wait(b,'title','Where are they hiding?');
    assert.equal(await b.locator('.animal').count(),0);
    await play(b);
    for(const client of [a,b]){
      await wait(client,'role','Verified reef');
      await wait(client,'title','Player 2 wins!');
    }
    await b.click('#action');
    await wait(a,'action','Accept rematch');
    await a.click('#action');
    await wait(b,'role','Player 2 · Reef keeper');
    await wait(a,'round','2');
    await wait(a,'found','0 / 12');
    await place(b);
    await wait(a,'title','Where are they hiding?');
    await cast(a,0,1);
    await a.close();
    const c=await online(1);
    await wait(c,'round','2');
    await wait(c,'found','4 / 12');
    assert.equal(await c.locator('.animal').count(),4);
    for(const [i,n] of [1,4,5,48].entries())await cast(c,n,i+2);
    for(const client of [b,c]){
      await wait(client,'title','Player 1 wins!');
      await wait(client,'role','Verified reef');
    }
    console.log('PASS S3 invites, private boards, verified reveals, rematch, role reversal and mid-round reconnect.');
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
