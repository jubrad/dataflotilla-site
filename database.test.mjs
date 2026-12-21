import assert from 'node:assert/strict';

export async function checkWorkspace(page,base,requests,shot) {
  const idle=()=>page.waitForFunction(()=>!document.querySelector('#command').readOnly);
  const rows=id=>page.locator(id+' tr').evaluateAll(rs=>rs.map(r=>[...r.cells].map(c=>c.textContent)));
  const run=async (sql,expectError=false)=>{
    if (sql!==undefined) await page.fill('#command',sql);
    await page.click('#run');
    await idle();
    assert.equal(await page.isVisible('#failure'),expectError,await page.textContent('#failure'));
  };
  await page.click('header .compact summary');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('header .compact a[href="./database.html"]');
  await page.waitForSelector('#state.ready');
  assert.equal(page.url(),new URL('database.html',base).href);
  assert.equal(await page.textContent('#count'),'0 objects');
  assert.equal(await page.inputValue('#command'),'');
  await page.setViewportSize({width:1280,height:720});
  await shot('blank');
  await page.context().setOffline(true);
  const requestCount=requests.length;
  await run('SELECT * FROM orders',true);
  await run('SELECT * FROM cargo',true);
  await run('CREATE TABLE "First" (id BIGINT PRIMARY KEY, txt TEXT)');
  await run("INSERT INTO \"First\" VALUES (1, 'a;b')");
  await run("INSERT INTO \"First\" VALUES (1, 'duplicate')",true);
  assert.equal(await page.textContent('#epoch'),'Epoch 1');
  await page.click('#objects button');
  await idle();
  assert.deepEqual(await rows('#rows'),[['1','a;b','1']]);
  await run('DELETE FROM "First"; SELECT 1',true);
  await page.fill('#command','SELECT 5; SELECT 6');
  await page.locator('#command').evaluate(e=>e.setSelectionRange(0,9));
  await page.press('#command','Control+Enter');
  await idle();
  assert.deepEqual(await rows('#rows'),[['5','1']]);
  await page.selectOption('#history',{index:1});
  assert.equal(await page.inputValue('#command'),'SELECT 5;');
  await page.click('#inspect-path');
  assert.equal(await page.textContent('#path-title'),'DDIR');
  assert.equal(await page.isVisible('#path-dialog .path-direct'),false);
  await page.keyboard.press('Escape');
  await page.click('#advance');
  await page.click('#exit');
  assert.equal(await page.inputValue('#command'),'SELECT 5;');

  async function reset() {
    page.once('dialog',d=>d.accept());
    await page.click('#reset');
    await page.waitForSelector('#state.ready');
    assert.equal(await page.textContent('#epoch'),'Epoch 0');
    assert.equal(await page.textContent('#count'),'0 objects');
    assert.equal(await page.inputValue('#command'),'');
    assert.equal(await page.locator('#events tr').count(),0);
  }
  await reset();
  await run('SELECT * FROM "First"',true);
  await page.setViewportSize({width:960,height:600});
  for(let step=1;step<=8;step++) {
    await page.click('#advance');
    assert.equal(await page.textContent('#step'),'Step '+step+' of 8');
    assert.ok(await page.isVisible('#step'));
    if (step===1) {
      await run('INVALID',true);
      assert.ok(await page.isDisabled('#advance'));
      await page.click('#restore');
    }
    await run();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      document.documentElement.scrollHeight<=innerHeight &&
      [...document.querySelectorAll('.card')].every(c=>c.scrollWidth<=c.clientWidth && c.scrollHeight<=c.clientHeight)
    ),'overflow at step '+step);
    if(step===3) assert.deepEqual(await rows('#rows'),[['Oslo','17','1'],['Lima','9','1']]);
    if(step===5) {
      assert.deepEqual((await rows('#events')).slice(0,2),[['2','−1','Oslo · 17'],['2','+1','Oslo · 21']]);
      await shot('database');
    }
    if(step===7) assert.deepEqual((await rows('#events'))[0],['3','−1','Oslo · 21']);
    if(step===8) assert.deepEqual(await rows('#rows'),[['Lima','9','1'],['Oslo','9','1']]);
  }
  await page.click('#advance');
  await page.click('#advance');
  await run();
  assert.deepEqual((await rows('#events'))[0],['4','+1','Lima · 21']);
  await run();
  assert.deepEqual((await rows('#events')).slice(0,2),[['5','−1','Lima · 21'],['5','+1','Lima · 33']]);
  await page.click('#advance');
  await run();
  assert.deepEqual((await rows('#events'))[1],['6','+1','Lima · 45']);
  await page.selectOption('#follow','by_port');
  await idle();
  assert.deepEqual((await rows('#events')).map(r=>r[2]).sort(),['Lima · 45','Oslo · 9']);
  await reset();
  await run('SELECT * FROM by_port',true);
  assert.equal(requests.length,requestCount);
  await page.context().setOffline(false);
  await page.setViewportSize({width:390,height:844});
  await page.goto(new URL('database.html#guide',base).href);
  await page.waitForSelector('#state.ready');
  await page.waitForFunction(()=>document.querySelector('#command').value.startsWith('CREATE TABLE cargo'));
  await page.reload();
  await page.waitForSelector('#state.ready');
  assert.match(await page.inputValue('#command'),/CREATE TABLE cargo/);
  assert.equal(await page.textContent('#count'),'0 objects');
  await run();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot('database-mobile');

  // The article opens the walkthrough in a fresh tab.
  await page.goto(new URL('lifecycle.html#paths',base).href);
  assert.equal(await page.locator('#paths .query-path').count(),1);
  const guide=await page.locator('#paths a').getAttribute('href');
  await page.goto(new URL(guide,base).href);
  await page.waitForSelector('#state.ready');
  for (const [step,title] of [null,null,'Direct · built index','Direct · reused index','Index → DDIR'].entries()) {
    if (step) await page.click('#advance');
    await run();
    assert.equal(await page.isVisible('#inspect-path'),!!title);
    if(!title) continue;
    await page.click('#inspect-path');
    assert.equal(await page.textContent('#path-title'),title);
    assert.equal(await page.textContent('#path-sql'),await page.inputValue('#command'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      document.querySelector('#path-dialog').scrollWidth<=document.querySelector('#path-dialog').clientWidth));
    if(step===4) {
      assert.match(await page.textContent('#path-detail'),/3 candidates.*61 rows/);
      await shot('index-mobile');
    }
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({width:1280,height:720});
  await page.click('#advance');
  await page.click('#advance');
  await run();
  assert.equal(await page.isVisible('#inspect-path'),false);
  await page.selectOption('#history',{index:3});
  await page.click('#inspect-path');
  assert.equal(await page.textContent('#path-title'),'Direct · reused index');
  assert.match(await page.textContent('#path-epoch'),/Epoch 1/);
  await page.keyboard.press('Escape');
  await run();
  assert.deepEqual(await rows('#rows'),[['3','25','1']]);
  await page.click('#inspect-path');
  assert.equal(await page.textContent('#path-title'),'Direct · built index');
  assert.match(await page.textContent('#path-epoch'),/Epoch 2/);
  await page.keyboard.press('Escape');
  await reset();
  assert.equal(await page.isVisible('#inspect-path'),false);
  assert.equal(await page.locator('#history option').count(),1);
}
