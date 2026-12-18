import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {join} from 'node:path';

const base = new URL(process.env.DEMO_URL ?? 'http://127.0.0.1:8285/');
const browser = await chromium.launch({channel:'chrome'});
try {
  const context = await browser.newContext({viewport:{width:1340,height:962}});
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  const requests = [];
  context.on('request', req=>requests.push(req.url()));
  context.on('response', res=>{if (res.status()>=400) errors.push(res.url()+' '+res.status())});
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', msg=>{if (msg.type()==='error') errors.push(msg.text())});
  const shot = async name=>{
    if (process.env.SCREENSHOTS) await page.screenshot({path:join(process.env.SCREENSHOTS,name+'.png'),fullPage:true});
  };
  const check = async (epoch,expected)=>{
    await page.waitForFunction(epoch=>document.querySelector('#epoch').textContent==='Epoch '+epoch ||
      !document.querySelector('#error').hidden,epoch);
    assert.equal(await page.textContent('#error'),'');
    const rows=await page.locator('#rows tr').evaluateAll(rs=>rs.map(r=>[...r.cells].map(c=>c.textContent)));
    assert.deepEqual(rows.sort(),expected.sort());
  };
  const latte = page.getByRole('button',{name:'Add Latte'});
  const preset = index=>page.selectOption('#preset',{index});
  const apply = async sql=>{
    await page.fill('#sql',sql);
    await page.click('#install');
    await page.waitForFunction(()=>!document.querySelector('#preset').disabled);
  };
  try {
    await page.goto(base.href);
    const initial = [['Espresso','4','12','1'],['Latte','6','30','1'],['Matcha','3','18','1']];
    await check(1,initial);
    await shot('cafe');
    await context.setOffline(true);
    const count = requests.length;
    await latte.click();
    await check(2,[['Espresso','4','12','1'],['Latte','7','35','1'],['Matcha','3','18','1']]);
    assert.deepEqual((await page.locator('#events tr').allTextContents()).slice(0,2),
      ['2−1Latte · 6 · 30','2+1Latte · 7 · 35']);
    await preset(1);
    await check(1,[['14','65','1']]);
    await apply('SELECT missing FROM orders');
    assert.ok(await page.isVisible('#error'));
    await latte.click();
    await check(2,[['15','70','1']]);
    await apply('SELECT price, SUM(units) AS cups FROM orders GROUP BY price');
    await check(1,[['3','4','1'],['5','8','1'],['6','3','1']]);
    await apply('SELECT 1 AS fixed');
    await check(1,[['1','1']]);
    await latte.click();
    await check(2,[['1','1']]);
    await preset(2);
    await check(1,[['Latte','9','1']]);
    await page.getByRole('button',{name:'Add Espresso'}).click();
    await check(2,[['Espresso','5','1'],['Latte','9','1']]);
    await page.click('#auto');
    await page.waitForFunction(()=>document.querySelector('#epoch').textContent==='Epoch 3');
    await page.click('#auto');
    assert.equal(requests.length,count,'unexpected network activity after startup');
    await context.setOffline(false);
    await page.setViewportSize({width:390,height:844});
    await page.click('#reset');
    await check(1,initial);
    await shot('cafe-mobile');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(requests.every(url=>url.startsWith(base.href)));
    assert.deepEqual(errors,[]);
    console.log('Passed Chrome desktop, offline SQL, subscription changes, recovery and mobile reset on '+base);
  } catch (e) {
    console.error(errors,(await page.locator('body').innerText()).slice(0,1000));
    throw e;
  }
} finally {
  await browser.close();
}
