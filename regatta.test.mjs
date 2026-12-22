import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright-core';
import {frame,decode,Corrupt} from './src/regatta-store.js';

const [, , directory, pageURL=new URL('regatta.html',process.env.DEMO_URL??'http://127.0.0.1:8285/').href]=process.argv;
assert.equal(decode(frame('race','a',0,1),'race','a',0),1);
for(const args of [['other','a',0,1],['race','b',0,1],['race','a',1,1],['race','a',0,9]])
  assert.throws(()=>decode(frame(...args),'race','a',0),Corrupt);

const browser=await chromium.launch({channel:'chrome'});
const errors=[];
async function page(seat){
  const p=await browser.newPage();
  p.setDefaultTimeout(18000);
  p.on('pageerror',()=>errors.push('script error'));
  await p.goto(pageURL);
  await p.waitForSelector('#sail:enabled');
  if(seat){
    await p.setInputFiles('#file',join(directory,seat+'.invite.json'));
    await p.waitForFunction(()=>document.querySelector('#mode').textContent.startsWith('S3'));
    await p.waitForFunction(()=>document.querySelector('#total').textContent!=='—');
    assert.ok(!(await p.innerText('#boats')).includes('Reading…'));
  }
  return p;
}
const getTotal=async p=>Number(await p.innerText('#total'));
const waitTotal=(p,n)=>p.waitForFunction(n=>Number(document.querySelector('#total').textContent)===n,n);
const move=async p=>{
  const before=await getTotal(p);
  await p.click('#sail');
  await p.waitForFunction(before=>Number(document.querySelector('#total').textContent)>before,before);
  return await getTotal(p)-before;
};
try{
  const local=await page();
  await move(local);
  const total=await getTotal(local),other=parseInt(await local.innerText('.lane:nth-child(2) b'));
  await local.click('#blocks button:nth-child(2)');
  await waitTotal(local,total-other);
  await local.click('#blocks button:nth-child(2)');
  await waitTotal(local,total);
  for(let i=1;i<12;i++)await move(local);
  assert.ok(await local.isDisabled('#sail'));
  await local.click('#reset');
  await waitTotal(local,0);
  await local.close();
  console.log('PASS Local Skiff view removes and replays a lane.');
  if(directory){
    const [a,b,c]=await Promise.all(['a','b','c'].map(page));
    for(const p of [a,b,c])await waitTotal(p,1);
    const bStep=await move(b);
    await Promise.all([a,c].map(p=>waitTotal(p,1+bStep)));
    const cStep=await move(c);
    await Promise.all([a,b].map(p=>waitTotal(p,1+bStep+cStep)));
    const {room}=JSON.parse(readFileSync(join(directory,'a.invite.json')));
    const bad=frame(room,'b',1,9);
    const response=await fetch(readFileSync(join(directory,'invalid'),'utf8'),{
      method:'PUT',headers:{'If-None-Match':'*','x-amz-checksum-sha256':createHash('sha256').update(bad).digest('base64')},body:bad
    });
    assert.equal(response.status,200);
    for(const p of [a,b,c]){
      await waitTotal(p,1+cStep);
      assert.equal(await p.innerText('.lane:nth-child(2) small'),'Invalid move');
    }
    assert.ok(await b.isDisabled('#sail'));
    const next=await move(a);
    await Promise.all([b,c].map(p=>waitTotal(p,1+cStep+next)));
    await c.close();
    const fresh=await page('c');
    assert.equal(await getTotal(fresh),1+cStep+next);
    await waitTotal(fresh,1+cStep+next);
    assert.equal(await fresh.innerText('.lane:nth-child(2) small'),'Invalid move');
    console.log('PASS Three isolated browsers agreed, retracted a corrupt source, kept racing and recovered after reopening.');
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
