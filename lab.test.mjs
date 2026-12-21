import assert from 'node:assert/strict';
import {examples,request,bindDdir} from './src/languages.js';

export async function checkLab(page,shot) {
  for(const i of [0,1]) {
    assert.deepEqual(request('rust',examples.rust[i][1]),request('python',examples.python[i][1]));
  }
  assert.throws(()=>request('rust','orders.select([("x", unexpected())])'));
  assert.throws(()=>request('python','__import__("os")'));
  assert.throws(()=>request('python','orders.filter(3.14)'));
  const chain='orders.filter(col("id") > 1)\n      .select(twice=col("id") * 2)';
  assert.deepEqual(request('python',chain),request('python','(\n'+chain+'\n)'));
  assert.deepEqual(request('python',chain),request('python',chain.replace('\n','')));
  assert.deepEqual(request('python','q = orders\nq.filter(col("id") > 1).difference(q)'),
    request('python','orders.filter(col("id") > 1).difference(orders)'));
  assert.throws(()=>request('rust','let bad = unexpected();\norders'),/Line 1/);
  assert.throws(()=>request('rust','let a = col("id");\nlet a = 2;\norders'),/Line 2/);
  assert.throws(()=>request('rust','fn build(missing: Query) -> Query { missing }'),/Available inputs/);
  assert.throws(()=>request('python','import os\norders'),/Line 1/);
  assert.throws(()=>request('python','a = col("id")\norders\n    .unknown(a)'),/Unsupported/);
  const doubles=Array.from({length:20},(_,i)=>'v'+(i+1)+' = v'+i+' + v'+i);
  assert.throws(()=>request('python',['v0 = col("id")',...doubles,'orders.select(n=v20)'].join('\n')),/too large/);
  assert.equal(bindDdir('-- orders\noutput "orders" = fees;').split('\n')[0],'let fees = input 0 : ((int, int), ());');
  const ready=async (language)=>{
    await page.waitForFunction(lang=>document.querySelector('#notice').textContent.startsWith(lang+' ·')&&
      !document.querySelector('#step').disabled,language);
  };
  const rows=()=>page.locator('#rows tbody tr').evaluateAll(rows=>rows.map(r=>[...r.cells].map(c=>c.textContent)));
  const edit=async text=>{
    await page.click('.cm-content');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(text);
    await page.keyboard.press('Control+Enter');
  };
  await page.setViewportSize({width:1280,height:720});
  await page.click('.site-nav summary');
  await page.click('.site-nav a[href="./lab.html"]');
  await ready('DDIR');
  await page.context().setOffline(true);
  await shot('flow-lab');
  assert.deepEqual(await rows(),[['1','10','＋1'],['2','12','＋1'],['4','12','＋1']]);
  await page.click('#help');
  assert.ok(await page.isVisible('#directions'));
  await page.keyboard.press('Escape');
  await page.click('#step');
  await page.waitForSelector('#inputs tr.touched');
  assert.deepEqual((await rows())[0],['1','15','＋1']);
  assert.equal(await page.locator('#changes tbody tr').count(),2);
  await page.click('#inspect');
  assert.match(await page.textContent('#ddir'),/let orders = input 0/);
  await page.keyboard.press('Escape');
  await page.selectOption('#example','1');
  await ready('DDIR');
  assert.equal((await rows())[0][1],'17');
  await page.selectOption('#example','2');
  await ready('DDIR');
  await page.selectOption('#output','bulk');
  assert.equal((await rows()).length,3);
  await edit('output "costs" = fees | map(((id, fee), _) -> (id, fee));');
  await ready('DDIR');
  assert.equal((await rows())[0][1],'2');
  await page.click('#restart');
  await ready('DDIR');
  for(const lang of ['Rust','Python','SQL']) {
    await page.click('[data-lang="'+lang.toLowerCase()+'"]');
    await ready(lang);
    assert.equal((await rows())[0][1],'10');
    await page.selectOption('#example','1');
    await ready(lang);
    assert.deepEqual((await rows()).map(r=>r.slice(0,2)),[['3','4'],['4','3'],['5','3']]);
    await page.click('#inspect');
    assert.match(await page.textContent('#ddir'),/input 0/);
    await page.keyboard.press('Escape');
  }
  await page.click('[data-lang=rust]');
  await ready('Rust');
  await edit('orders.filter(col("units").gt(3)).select([("n",col("units") + 2)])');
  await ready('Rust');
  assert.equal((await rows())[0][0],'6');
  await page.click('[data-lang=python]');
  await ready('Python');
  await edit('orders.filter(col("units") > 3).select(n=col("units") + 2)');
  await ready('Python');
  assert.equal((await rows())[0][0],'6');
  await page.click('#inspect');
  await page.click('#edit');
  await ready('DDIR');
  assert.match((await rows())[0][0],/6/);
  await edit('output "bad" = unknown;');
  await page.waitForSelector('#notice[data-status="error"]');
  await page.click('[data-lang=rust]');
  await ready('Rust');
  assert.equal((await rows())[0][0],'6');
  await page.click('#auto');
  await page.waitForSelector('#inputs tr.touched');
  await page.click('#auto');
  await page.context().setOffline(false);
  for(const [width,height] of [[1280,720],[960,600],[390,844]]) {
    await page.setViewportSize({width,height});
    await shot('lab-'+width);
    if(width>=960) assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight), "height at "+width);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
  }
}
