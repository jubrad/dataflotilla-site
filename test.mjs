import {checkTide,checkRooms} from './tide.test.mjs';
import {checkCluster} from './cluster.test.mjs';
import {checkGuides} from './guides.test.mjs';
import {checkHow} from "./how.test.mjs";
import {checkLanguageSwitch} from './languages.test.mjs';
import {checkLab} from './lab.test.mjs';
import {checkChallenges} from './challenge.test.mjs';
import {checkWorkspace} from './database.test.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {trace} from './trace.mjs';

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
  page.on('console', msg=>{if (msg.type()==='error') errors.push(msg.location().url+' '+msg.text())});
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
  const query = async (sql, shortcut=false)=>{
    await page.fill('#query',sql);
    if (shortcut) await page.press('#query','Control+Enter');
    else await page.click('#run');
    await page.waitForFunction(()=>!document.querySelector('#run').disabled);
    return page.locator('#query-rows tr').evaluateAll(rs=>rs.map(r=>[...r.cells].map(c=>c.textContent)));
  };
  const nextEpoch = async ()=>{
    const before=await page.textContent('#epoch');
    await page.waitForFunction(old=>document.querySelector('#epoch').textContent!==old,before,{timeout:6000});
  };
  const latte = page.getByRole('button',{name:'Add Latte'});
  const preset = index=>page.selectOption('#preset',{index});
  const apply = async sql=>{
    await page.fill('#sql',sql);
    await page.click('#install');
    await page.waitForFunction(()=>!document.querySelector('#preset').disabled);
  };
  try {
    await checkChallenges(page,base,requests,shot);
    const initial = [['Espresso','4','12','1'],['Latte','6','30','1'],['Matcha','3','18','1']];
    await check(1,initial);
    await shot('cafe');
    await context.setOffline(true);
    const count = requests.length;
    // A full results panel or a long SQL statement must never resize the
    // view editor. Exercise both scroll directions with the real engine.
    const bigQuery='VALUES\n'+Array.from({length:101},(_,i)=>`(${i}, '${'wide'.repeat(24)}')`).join(',\n');
    for (const [width,height] of [[960,600],[1280,720],[1440,900]]) {
      await page.setViewportSize({width,height});
      const editor = page.locator('#sql');
      await query('SELECT * FROM sales');
      const original = await editor.boundingBox();
      const definition = await editor.inputValue();
      await editor.fill('SELECT drink FROM orders'+ '\n-- More SQL'.repeat(40));
      assert.deepEqual(await editor.boundingBox(),original);
      assert.ok(await editor.evaluate(el=>el.scrollHeight>el.clientHeight));
      await editor.fill(definition);
      assert.equal((await query(bigQuery)).length,100);
      assert.deepEqual(await editor.boundingBox(),original);
      assert.ok(await page.locator('#query').evaluate(el=>el.scrollHeight>el.clientHeight));
      assert.ok(await page.locator('.snapshot .scroll').evaluate(el=>
        el.scrollHeight>el.clientHeight && el.scrollWidth>el.clientWidth));
      assert.ok(await page.evaluate(()=>{
        const doc=document.documentElement;
        return doc.scrollWidth<=innerWidth && doc.scrollHeight<=innerHeight &&
          [...document.querySelectorAll('.card')].every(el=>
            el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight);
      }),`Clipped or overflowing panels at ${width} × ${height}`);
    }
    await page.setViewportSize({width:1280,height:720});
    assert.deepEqual(await query('SELECT * FROM sales ORDER BY drink'),initial);
    assert.equal(await page.textContent('#snapshot'),'Epoch 1');
    assert.deepEqual(await query('SELECT SUM(units) AS n FROM orders',true),[['13','1']]);
    assert.deepEqual(await query('DELETE FROM orders'),[]);
    assert.ok(await page.isVisible('#query-error'));
    assert.deepEqual(await query('SELECT * FROM orders WHERE units < 0'),[]);
    assert.match(await page.textContent('#query-status'),/^0 rows/);
    assert.ok(await page.isHidden('#query-error'));
    await check(1,initial);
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
    // Both clicks run in one browser task, so the order is guaranteed to
    // be in flight at submission, even when the worker answers immediately.
    await page.fill('#sql','SELECT SUM(units) AS total FROM orders');
    assert.ok(await page.evaluate(()=>{
      document.querySelector('#auto').click();
      const enabled = !document.querySelector('#preset').disabled && !document.querySelector('#install').disabled;
      document.querySelector('#install').click();
      return enabled;
    }));
    await page.waitForFunction(()=>document.querySelector('#columns th').textContent==='total');
    const readTotal = ()=>page.evaluate(()=>({
      value:Number(document.querySelector('#rows td').textContent),
      sum:[...document.querySelectorAll('#menu output')].reduce((n,c)=>n+Number(c.textContent),0)
    }));
    const {value,sum}=await readTotal();
    assert.equal(value,sum);
    assert.match(await page.textContent('#auto'),/Pause orders/);
    await page.fill('#sql','SELECT drink FROM orders');
    await nextEpoch();
    assert.equal(await page.inputValue('#sql'),'SELECT drink FROM orders');
    await preset(1);
    await page.waitForFunction(()=>document.querySelector('#columns th').textContent==='cups');
    await nextEpoch();
    const saved = await query('SELECT cups FROM sales');
    assert.equal(saved.length,1);
    const snapshot=await page.textContent('#snapshot');
    await nextEpoch();
    assert.equal(await page.textContent('#snapshot'),snapshot);
    assert.equal(await page.textContent('#query-rows td'),saved[0][0]);
    await apply('SELECT invalid FROM orders');
    await nextEpoch();
    assert.ok(await page.isVisible('#error'));
    assert.match(await page.textContent('#auto'),/Pause orders/);
    await page.click('#auto');
    await page.fill('#query','SELECT SUM(units) AS n FROM orders');
    await page.evaluate(()=>{
      document.querySelector('#auto').click();
      document.querySelector('#run').click();
      document.querySelector('#auto').click();
    });
    await page.waitForFunction(()=>!document.querySelector('#run').disabled);
    assert.equal(await page.textContent('#snapshot'),await page.textContent('#epoch'));
    assert.equal(await page.textContent('#query-rows td'),await page.textContent('#rows td'));
    assert.equal(requests.length,count,'unexpected network activity after startup');
    await context.setOffline(false);
    await page.setViewportSize({width:390,height:844});
    await page.click('#reset');
    await check(1,initial);
    assert.equal(await page.textContent('#snapshot'),'Snapshot');
    assert.deepEqual(await query('SELECT * FROM sales ORDER BY drink'),initial);
    await shot('cafe-mobile');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await checkWorkspace(page,base,requests,shot);
    await checkLab(page,shot);
    await page.setViewportSize({width:1280,height:720});
    await checkLanguageSwitch(page,base,shot);
    await page.click('#help');
    assert.equal(await page.locator('#directions a[href="./lifecycle.html"]').count(),1);
    await checkHow(page,base);
    await page.goto(new URL('lifecycle.html',base).href);
    assert.equal(await page.locator('.story section').count(),5);
    const shown=id=>page.locator('#'+id+' pre:visible code');
    const json=async id=>JSON.parse(await shown(id).innerText());
    const capture=trace(readFileSync('vendor/sql.wasm.gz'));
    const {source,...ports}=capture.plan;
    const views=['submission','program','generated'];
    const selectFormat=async (id,which)=>page.locator('#'+id+' input').nth(which).check();
    for(const id of [...views,'bindings','initial','first','changes','second']){
      assert.equal(await shown(id).count(),1,'Visible by default: '+id);
    }
    assert.equal(await shown('submission').innerText(),capture.spec.code.sql);
    assert.match(await shown('program').innerText(),/total = Field\(1\) \* Field\(2\) → Int/);
    assert.match(await shown('generated').innerText(),/input 0.*filter\(…\).*map\(…\).*output "result"/s);
    for(const id of views) await selectFormat(id,1);
    assert.deepEqual(await json('submission'),capture.spec);
    assert.equal(await shown('generated').innerText(),source.trim());
    const program=await json('program');
    const filter=program.root.Project.input.Filter;
    assert.equal(filter.input.Input.columns[filter.predicate.op.Binary[1].op.Field].name,'units');
    assert.deepEqual(program.columns,[{name:'id',ty:'Int'},{name:'total',ty:'Int'}]);
    assert.deepEqual(await json('bindings'),ports);
    assert.deepEqual(ports.bindings,['orders']);
    assert.deepEqual(ports.columns,program.columns);
    assert.deepEqual(ports.outputs.sort(),['errors','result']);
    for(const key of ['initial','first','changes','second']) assert.deepEqual(await json(key),capture[key]);
    const results=[await json('first'),await json('second')];
    assert.deepEqual(results.map(r=>r.result.map(row=>row.values)),[[[1,10],[2,12],[4,12]],[[1,15],[2,12],[4,12]]]);
    assert.deepEqual(await page.locator('.snapshots span').allTextContents(),
      results.map(s=>s.result.map(r=>'('+r.values.join(', ')+')').join('  ')));
    const stages=['request','plan','runtime','change','result'];
    assert.deepEqual(await page.locator('.route a').evaluateAll(as=>as.map(a=>a.hash)),stages.map(s=>'#'+s));
    for (const width of [1280,820,375,320]) {
      await page.setViewportSize({width,height:800});
      for(const open of [false,true]){
        for(const id of views) await selectFormat(id,Number(open));
        await page.locator('.story details').evaluateAll((ds,state)=>ds.forEach(d=>d.open=state),open);
        const stops=await page.locator('.story section').evaluateAll(nodes=>nodes.map(s=>{
          const pin=s.querySelector('.pin').getBoundingClientRect();
          const content=s.querySelector('.copy').getBoundingClientRect();
          return {id:s.id,x:pin.left,top:pin.top,left:content.left,right:content.right};
        }));
        assert.deepEqual(stops.map(s=>s.id),stages);
        for(const [i,s] of stops.entries()) {
          assert.ok(i%2 ? s.x>s.right : s.x<s.left);
          if(i)assert.ok(s.top>stops[i-1].top);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll('.copy,.visual,.route,.trace,.trace pre')].every(el=>el.scrollWidth<=el.clientWidth+1)));
      }
    }
    await page.click('.route a[href="#plan"]');
    await page.locator('#plan h2').waitFor();
    assert.ok(await page.locator('#plan h2').evaluate(h=>h.getBoundingClientRect().top<innerHeight));
    await page.click('.bottom a');
    assert.ok(await page.locator('h1').evaluate(h=>h.getBoundingClientRect().top>=0));
    // Follow the article's last exercise from an already stepped live query.
    await page.click('#result .launch');
    await page.waitForSelector('#step:enabled');
    await page.click('#step');
    await page.waitForSelector('#inputs tr.touched');
    await page.click('.cm-content');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('SELECT id, units * price AS total FROM orders WHERE units > 2');
    await page.click('#restart');
    await page.waitForSelector('#step:enabled');
    assert.equal(await page.locator('#rows tbody tr').count(),2);
    await page.click('#step');
    await page.waitForSelector('#inputs tr.touched');
    assert.deepEqual(await page.locator('#changes tbody td').allTextContents(),['＋1','1 · 15']);
    await checkGuides(page,base);
    await checkCluster(page,base);
    assert.ok(requests.every(url=>url.startsWith(base.href)));
    assert.deepEqual(errors,[]);
    console.log('Passed cluster failover, language guides, Flow lab, streaming challenges, café, blank database, offline SQL, guided tour, subscriptions and mobile reset on '+base);
  } catch (e) {
    console.error(errors,(await page.locator('body').innerText()).slice(0,1000));
    throw e;
  }
} finally {
  await browser.close();
}

await checkTide(base);
await checkRooms(base);
