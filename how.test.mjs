import assert from 'node:assert/strict';

export async function checkHow(page,base) {
  const requests=[];
  const observe = request => requests.push(request.url());
  page.on('request', observe);
  await page.goto(new URL('how.html',base).href);
  assert.match(await page.textContent('main .lead'),/^Skiff is a streaming SQL database/);
  assert.equal(await page.locator('#replay').count(),0);
  for (const width of [320,375,840,1101,1360]) {
    await page.setViewportSize({width, height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'how width '+width);
  }
  await page.click('.pager [rel=next]');
  assert.equal(await page.textContent('h1'),'Life of a query');
  assert.equal(await page.textContent('.site-nav [aria-current]'),'How it works');
  await page.click('.pager [rel=next]');
  assert.equal(await page.textContent('h1'),'Running Skiff');
  await page.setViewportSize({width:375,height:780});
  await page.click('.chapters summary');
  await page.click('.chapters .options a[href="./how.html"]');
  assert.equal(await page.textContent('h1'),'What is Skiff?');
  assert.ok(requests.every(url=>!url.includes('.wasm')), 'Chapters should not download the engine');
  page.off('request',observe);
  await page.click('header .compact summary');
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('header .compact .options'));
  await page.click('header .compact summary');
  await page.click('header .compact a[href="./replay.html"]');
  await page.waitForURL(new URL('replay.html',base).href);
  const wait = (id,text)=>page.waitForFunction(([id,text])=>document.getElementById(id).textContent===text,[id,text],{timeout:12000});
  await page.click('#start');
  await wait('read','$10');
  await page.click('#add');
  await wait('total','$15');
  await page.click('#add');
  await wait('total','$20');
  assert.equal(await page.textContent('#read'),'$10');
  // Already shared links to the original demo keep their stored state.
  await page.goto(new URL('how.html#replay',base).href);
  await page.waitForURL(new URL('replay.html',base).href);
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
