import assert from 'node:assert/strict';
import {inputs,lessons} from './lessons.mjs';
import {challenges,installStream} from './src/challenges.js';
import {challengeRequest,languages} from './src/challenge-languages.js';

export function verifyLessons(open) {
  const failures=[];
  for(const task of challenges) {
    const example=lessons[task.id];
    for(const lang of Object.keys(languages)) {
      const label=lang+' / '+task.id;
      const db=open();
      try {
        let expected=example.before;
        const practice={...task,columns:example.columns,expected:()=>expected};
        const spec=challengeRequest(practice,lang,example[lang]);
        const stream=installStream(db,practice,spec,0,{
          initial:structuredClone(inputs),events:[example.change],
        });
        function verify(frame) {
          assert.equal(frame.different,0,JSON.stringify(frame.pairs));
        }
        verify(stream.initial);
        expected=example.after;
        verify(stream.next());
        stream.close();
      } catch(e) {
        failures.push(label+' '+e.message);
      } finally {db.close();}
    }
  }
  assert.equal(failures.length,0,failures.join('\n'));
  console.log('Verified language guide examples before and after each change');
}

export async function checkGuides(page,base) {
  await page.setViewportSize({width:960,height:600});
  await page.goto(new URL('?lang=python#fees',base).href);
  await page.waitForSelector('#step:enabled');
  await page.click('#code .cm-content');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('cargo.select("id")');
  const [guide]=await Promise.all([
    page.waitForEvent('popup'),
    page.click('.goal a'),
  ]);
  try {
    await guide.waitForSelector('#fees pre');
    assert.equal(guide.url(),new URL('guide-python.html#fees',base).href);
    for(const lang of ['python','ddir','rust','sql']) {
      if(lang!=='python') await guide.click('.tabs a[href*="guide-'+lang+'"]');
      await guide.waitForSelector('.topics a[aria-current][href="#fees"]');
      assert.ok(guide.url().endsWith('guide-'+lang+'.html#fees'));
      assert.equal(await guide.locator('#fees .lesson-nav a').getAttribute('href'),'./?lang='+lang+'#fees');
      for(const {id} of challenges)
        assert.equal(await guide.textContent('#'+id+' pre code'),lessons[id][lang]);
    }
    await guide.click('#fees .snippet button');
    await guide.waitForFunction(()=>/Copied|Selected/.test(document.querySelector('#fees button').textContent));
    await guide.setViewportSize({width:360,height:740});
    await guide.click('.bar summary');
    await guide.click('.bar a[href="#reach"]');
    await guide.waitForFunction(()=>document.querySelector('.tabs a').hash==='#reach');
    assert.ok(await guide.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await guide.click('#reach .lesson-nav a');
    await guide.waitForSelector('#step:enabled');
    assert.equal(await guide.getAttribute('#languages [aria-pressed=true]','data-lang'),'sql');
    assert.ok(guide.url().endsWith('#reach'));
  } finally {await guide.close();}
  assert.equal(await page.innerText('#code .cm-content'),'cargo.select("id")');
  await page.click('[data-lang=rust]');
  assert.equal(await page.getAttribute('.goal a','href'),'./guide-rust.html#fees');
}
