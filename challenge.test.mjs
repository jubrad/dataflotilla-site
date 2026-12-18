import assert from 'node:assert/strict';
import {compare,challenges,totalChecks,route} from './src/challenges.js';

// These examples serve as browser tests. The grading code is independent
// of SQL text and does not use this module or these answers.
const answers={
  heavy:'SELECT * FROM cargo WHERE crates >= 10',
  totals:'SELECT port, SUM(crates) AS total FROM cargo GROUP BY port HAVING SUM(crates) > 0;',
  busy:'SELECT port, SUM(crates) FROM cargo GROUP BY port HAVING SUM(crates) >= 20',
  fees:'SELECT id, fee * crates FROM cargo JOIN rates ON cargo.port = rates.port',
  idle:'SELECT r.port, COUNT(c.id) FROM rates r LEFT JOIN cargo c ON c.port = r.port GROUP BY r.port',
};

export async function checkChallenges(page,base,requests,shot) {
  const totals=challenges.find(t=>t.id==='totals');
  assert.deepEqual(totals.expected({cargo:[[1,'A',0],[2,'B',-3],[3,'C',8],[4,'C',-7]]}),[['C',1]]);
  for(const task of challenges) {
    for(let variant=0;variant<2;variant++) {
      const {initial,events}=route(task,variant);
      const state=structuredClone(initial);
      assert.equal(events.length+1,totalChecks/2);
      for(const [table,id,values] of events) {
        const i=state[table].findIndex(r=>r[0]===id);
        if(!values) {
          assert.ok(i>=0,'delete must target an existing row');
          state[table].splice(i,1);
        } else state[table][i<0?state[table].length:i]=[id,...values];
      }
      state.cargo.sort(([a],[b])=>a-b);
      assert.deepEqual(state,initial,'stream must loop');
    }
  }
  const int=[{ty:'Int'}];
  const row=(n,diff=1)=>({values:[n],diff});
  assert.ok(compare([[1],[2]],[row(2),row(1)],int).every(p=>p.matches));
  assert.equal(compare([[1]],[row(1,2)],int)[0].matches,false);
  assert.equal(compare([[1]],[row(1)],[{ty:'Text'}])[0].matches,false);
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#pause').disabled);
  const select=async id=>{
    await page.click('#levels a[href="#'+id+'"]');
    await page.waitForSelector('#levels a[href="#'+id+'"][aria-current]');
    await ready();
    assert.equal(await page.inputValue('#sql'),'');
    assert.ok(await page.isDisabled('#run'));
    assert.equal(await page.textContent('#actual'),'Awaiting SQL');
  };
  const run=async sql=>{
    if(sql!==undefined) await page.fill('#sql',sql);
    await page.click('#run');
    await page.waitForFunction(()=>!document.querySelector('#run').disabled);
    return page.textContent('#notice');
  };
  await page.goto(base.href);
  await ready();
  assert.equal(await page.textContent('#progress'),'0 of 5 solved');
  await page.click('#pause');
  await shot('challenges');
  await page.click('#help');
  assert.ok(await page.isVisible('#directions'));
  await page.keyboard.press('Escape');
  await page.click('#hint');
  assert.ok(await page.isVisible('#guidance'));
  await page.click('#hint');
  await page.context().setOffline(true);
  const count=requests.length;
  assert.equal(await page.inputValue('#sql'),'');
  assert.ok(await page.isDisabled('#run'));
  assert.equal(await page.locator('#pairs .unequal').count(),0);
  assert.equal(await page.locator('#sources small').first().textContent(),'BIGINT PK');
  await page.click('#schema');
  assert.match(await page.textContent('#ddl'),/id BIGINT PRIMARY KEY/);
  assert.doesNotMatch(await page.textContent('#ddl'),/CREATE TABLE rates/);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    window.samples=[];
    const bar=document.querySelector('#replay');
    new MutationObserver(()=>{
      if(!bar.hidden && bar.value>0 && bar.value<bar.max) window.samples.push({
        count:bar.value, epoch:document.querySelector('#epoch').textContent,
        diff:document.querySelector('#different').textContent,
      });
    }).observe(bar,{attributes:true,attributeFilter:['value']});
  });
  assert.match(await run('SELECT * FROM cargo'),/512 mismatched. First difference/);
  const samples=await page.evaluate(()=>window.samples);
  assert.ok(new Set(samples.map(s=>s.epoch)).size>=3);
  assert.ok(samples.some(s=>s.count>256 && /[1-9]\d* different/.test(s.diff)));
  assert.equal(await page.locator('#pairs .equal').count(),1);
  assert.equal(await page.locator('#pairs .unequal').count(),2);
  const colors=await page.evaluate(()=>['.equal','.unequal'].map(c=>
    getComputedStyle(document.querySelector(c)).backgroundColor.match(/\d+/g).map(Number)));
  assert.ok(colors[0][1]>colors[0][0] && colors[1][0]>colors[1][1]);
  // A snapshot-only answer breaks when a shipment reaches exactly ten crates.
  assert.match(await run('SELECT * FROM cargo WHERE crates > 10'),/stream 1, epoch 3/);
  assert.match(await page.textContent('#pause'),/Play/);
  assert.match(await page.textContent('#pairs'),/Lima/);
  await page.click('#step');
  await page.waitForFunction(()=>document.querySelector('#epoch').textContent.endsWith('Epoch 4'));
  assert.match(await run('SELECT * FROM cargo WHERE crates >= 10 AND id < 10'),/stream 2/);
  assert.equal(await page.textContent('#progress'),'0 of 5 solved');
  assert.match(await run('SELECT missing FROM cargo'),/missing/);
  await page.evaluate(()=>localStorage.setItem('dataflotilla.challenges.v1.totals.solution',
    'SELECT port, SUM(crates) FROM cargo GROUP BY port'));
  for(const [id,sql] of Object.entries(answers)) {
    if(id!=='heavy') await select(id);
    if(id==='totals') {
      assert.equal(await page.textContent('#progress'),'1 of 5 solved');
      assert.equal(await page.textContent('#solution'),'Previous SQL');
      await page.click('#solution');
      assert.match(await run(),/First difference at stream 1, epoch 4/);
      assert.match(await page.textContent('#pairs'),/Suva  ·  0/);
      await shot('zero-total');
      await page.click('#step');
      await page.waitForFunction(()=>document.querySelector('#epoch').textContent.endsWith('Epoch 5'));
      assert.match(await page.textContent('#pairs'),/Suva  ·  23/);
      assert.match(await run('SELECT port, SUM(crates) FROM cargo WHERE crates > 0 GROUP BY port'),/First difference/);
      assert.equal(await page.textContent('#progress'),'1 of 5 solved');
    }
    if(id==='fees') {
      await page.click('#schema');
      assert.match(await page.textContent('#ddl'),/CREATE TABLE rates/);
      await page.keyboard.press('Escape');
    }
    assert.match(await run(sql),/Solved · All 512 snapshots matched/);
    assert.equal(await page.locator('#pairs .unequal').count(),0);
    assert.ok(await page.isVisible('#solution'));
    if(id==='heavy') {
      const before=await page.textContent('#epoch');
      await page.waitForFunction(old=>document.querySelector('#epoch').textContent!==old,before,{timeout:6000});
      await run('SELECT * FROM cargo');
      assert.equal(await page.textContent('#progress'),'1 of 5 solved');
      await page.click('#solution');
      assert.equal(await page.inputValue('#sql'),answers.heavy);
    }
  }
  assert.equal(await page.textContent('#progress'),'5 of 5 solved');
  assert.equal(requests.length,count);
  await page.context().setOffline(false);
  await page.fill('#sql','SELECT 1 AS draft');
  await page.reload();
  await ready();
  assert.equal(await page.textContent('#progress'),'5 of 5 solved');
  assert.equal(await page.inputValue('#sql'),'');
  await page.click('#draft');
  assert.equal(await page.inputValue('#sql'),'SELECT 1 AS draft');
  await page.click('#solution');
  assert.equal(await page.inputValue('#sql'),answers.idle);
  await page.setViewportSize({width:960,height:600});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight &&
    document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:390,height:844});
  await shot('challenges-mobile');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1340,height:962});
  await page.click('a[href="./cafe.html"]');
  await page.waitForSelector('#state.ready');
}
