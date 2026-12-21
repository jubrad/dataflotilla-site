import assert from 'node:assert/strict';

export async function checkHow(page,base) {
  await page.goto(new URL('how.html',base).href);
  for (const width of [320,375,840,1101,1360]) {
    await page.setViewportSize({width, height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'how width '+width);
  }
  const wait = (id,text)=>page.waitForFunction(([id,text])=>document.getElementById(id).textContent===text,[id,text],{timeout:12000});
  await page.click('#start');
  await wait('read','$10');
  await page.click('#add');
  await wait('total','$15');
  await page.click('#add');
  await wait('total','$20');
  assert.equal(await page.textContent('#read'),'$10');
  await page.reload();
  await page.click('#start');
  await wait('total','$20');
  await wait('read','$10');
  await page.click('#pull');
  await wait('read','$15');
  assert.match(await page.textContent('#message'),/−1 × \$10.*\+1 × \$15/);
  await page.click('#pull');
  await wait('read','$20');
  assert.ok(await page.isDisabled('#pull'));
  await page.click('#clear');
  await wait('read','—');
  await page.click('#start');
  await wait('total','$10');
  await page.click('#clear');
  await wait('read','—');
}
