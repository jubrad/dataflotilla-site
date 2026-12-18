import assert from 'node:assert/strict';
import {compare} from './src/challenges.js';

// These examples serve as browser tests. The grading code is independent
// of SQL text and does not use this module or these answers.
const answers={
  heavy:'SELECT * FROM cargo WHERE crates >= 10',
  totals:'SELECT port, SUM(crates) AS n FROM cargo GROUP BY port',
  busy:'SELECT port, SUM(crates) FROM cargo GROUP BY port HAVING SUM(crates) >= 20',
  fees:'SELECT id, fee * crates FROM cargo JOIN rates ON cargo.port = rates.port',
  idle:'SELECT r.port, COUNT(c.id) FROM rates r LEFT JOIN cargo c ON c.port = r.port GROUP BY r.port',
};

export async function checkChallenges(page,base,requests,shot) {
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
  assert.match(await run(),/First difference/);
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
  for(const [id,sql] of Object.entries(answers)) {
    if(id!=='heavy') await select(id);
    assert.match(await run(sql),/Solved/);
    assert.equal(await page.locator('#pairs .unequal').count(),0);
    assert.ok(await page.isVisible('#solution'));
    if(id==='heavy') {
      const before=await page.textContent('#epoch');
      await page.waitForFunction(old=>document.querySelector('#epoch').textContent!==old,before,{timeout:6000});
      await page.click('#starter');
      await run();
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
