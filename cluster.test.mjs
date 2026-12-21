import assert from 'node:assert/strict';

export async function checkCluster(page,base) {
  const wait=async predicate=>{
    await page.waitForFunction(predicate,null,{timeout:15000});
    assert.equal(await page.isVisible('#failure'),false,await page.textContent('#failure'));
  };
  const atRest=()=>wait(()=>document.querySelector('#status').textContent==='In sync'&&
    [...document.querySelectorAll('.views strong')].every(e=>e.textContent!=='—'));
  const seen=text=>page.waitForFunction(text=>document.querySelector('#events').innerText.includes(text),text,{timeout:15000});
  const currentOrder=()=>page.locator('#input').evaluate(e=>parseInt(e.textContent));
  const checkWidth=async width=>{
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('.node .role,.commands,.views>div')].every(e=>e.scrollWidth<=e.clientWidth+1)), 'cluster width '+width);
  };
  await page.setViewportSize({width:1280,height:850});
  await page.goto(new URL('running.html',base).href);
  await page.click('.site-nav a[href="./cluster.html"]');
  await atRest();
  assert.equal(page.workers().length,1);
  assert.equal(await page.textContent('#ready'),'1 of 1 ready');
  assert.match(await page.textContent('.role'),/Scheduler · Sales · Units/);
  assert.match(await page.textContent('.share span'),/100%/);
  assert.equal(await page.textContent('#Sales .route'),'Read via Alpha');
  assert.equal(await page.textContent('#Sales span'),'Lag 0 ms');
  assert.match(await page.textContent('#Sales em'),/Fresh in .* (ms|s)/);
  // An idle input is still fresh. Actual pulses continue independently.
  await page.click('#feed');
  await wait(()=>document.querySelector('#input').textContent.includes('Paused'));
  const initialBeat=await page.locator('.node').evaluate(e=>e.classList.contains('beat'));
  await page.waitForFunction(beat=>document.querySelector('.node').classList.contains('beat')!==beat,initialBeat);
  assert.equal(await page.textContent('#Sales span'),'Lag 0 ms');
  // Inspect every routing round, including cases where hydration takes
  // only one input. Logged assignments are not a substitute for actual reads.
  await page.evaluate(()=>{
    window.samples=[];
    new MutationObserver(()=>{
      const nodes=[...document.querySelectorAll('.node')];
      const readers=[...document.querySelectorAll('.views .route')].map(e=>e.textContent);
      const owners=[...document.querySelectorAll('.views small')].map(e=>e.textContent.split('Owner ')[1]);
      const count=parseInt(document.querySelector('#input').textContent);
      for(const node of nodes){
        const label=node.dataset.label;
        const mode=node.dataset.mode;
        if(mode==='hydrating'||mode==='joining'||mode==='ready'){
          window.samples.push({label,mode,count,position:node.querySelector('.position').textContent,
            heartbeat:node.querySelector('.pulse span').textContent,
            progress:node.querySelector('progress').value,readers,owners});
        }
      }
    }).observe(document.querySelector('#ready'),{childList:true});
  });
  await page.click('#try');
  await wait(()=>document.querySelector('#ready').textContent==='2 of 2 ready');
  await seen('Bravo took over Sales');
  await wait(()=>document.querySelector('#Sales .route').textContent==='Read via Alpha'&&
    document.querySelector('#Units .route').textContent==='Read via Bravo');
  assert.match(await page.textContent('#Sales small'),/Owner Bravo/);
  await wait(()=>document.querySelector('#Sales .route').textContent==='Read via Bravo'&&
    document.querySelector('#Units .route').textContent==='Read via Alpha');
  assert.ok(await page.locator('progress').evaluateAll(bars=>bars.every(bar=>bar.value>0)&&
    bars.reduce((sum,bar)=>sum+bar.value,0)===bars[0].max));
  await page.click('#feed');
  await page.click('#add');
  await wait(()=>document.querySelector('#ready').textContent==='3 of 3 ready');
  await seen('Charlie took over Units');
  await atRest();
  await page.click('#next');
  assert.equal(page.workers().length,3);
  assert.equal(await page.locator('.node .role').filter({hasText:/^Scheduler$/}).count(),1);
  // The scheduler is independent of both publishers.
  await page.click('#try');
  await seen('without a scheduler');
  await wait(()=>document.querySelector('#term').textContent.startsWith('Term 2 ·'));
  await atRest();
  assert.equal(page.workers().length,2);
  assert.equal(await page.locator('.node small').filter({hasText:'r2'}).count(),2);
  await page.click('#add');
  await wait(()=>document.querySelector('#ready').textContent==='3 of 3 ready');
  await page.click('#add');
  await wait(()=>document.querySelector('#ready').textContent==='4 of 4 ready');
  // The fourth worker has no publication assignment. It still computes
  // both views, and the lab checks those results against the reference.
  const allCurrent=()=>wait(()=>[...document.querySelectorAll('.node .position')].every(el=>{
    const count=parseInt(document.querySelector('#input').textContent);
    return el.textContent==='Both views · '+count+'/'+count;
  }));
  await allCurrent();
  const position=await currentOrder();
  await page.waitForFunction(n=>parseInt(document.querySelector('#input').textContent)>n,position);
  await allCurrent();
  assert.equal(await page.textContent('[data-label="Delta"] .role'),'Replica');
  for(const width of [320,375,680,720,901,1024,1280])await checkWidth(width);
  const owner=async name=>(await page.textContent('#'+name+' small')).split('Owner ')[1];
  const former=await owner('Sales');
  const unitsOwner=await owner('Units');
  await page.click('#next');
  await page.click('#try');
  await wait(()=>document.querySelector('#Sales').classList.contains('behind')&&!document.querySelector('#Units').classList.contains('behind'));
  assert.match(await page.textContent('#Sales span'),/Lag [0-9.]+ (ms|s)/);
  assert.notEqual(await page.textContent('#Sales .route'),'Read via '+former);
  assert.equal(await page.textContent('#Units span'),'Lag 0 ms');
  await page.waitForFunction(id=>document.querySelector('[data-label="'+id+'"] .pulse span').textContent==='Timed out',former);
  await page.waitForFunction(id=>!document.querySelector('#Sales small').textContent.includes('Owner '+id),former);
  await atRest();
  assert.equal(await page.textContent('#Sales span'),'Lag 0 ms');
  await page.click('#next');
  await page.click('#try');
  await seen(former+' discarded its stale Sales assignment. Storage rejected the write.');
  await page.click('#next');
  await page.click('#try');
  await seen(unitsOwner+' drained and stopped');
  // The log reports the commit before the serving workers reply. Wait for
  // the panel to show the new owner and for the drained worker to be offline.
  await page.waitForFunction(old=>{
    const node=document.querySelector('[data-label="'+old+'"]');
    const current=document.querySelector('#Units small').textContent.split('Owner ')[1];
    return node.dataset.mode==='offline'&&['Alpha','Bravo','Charlie','Delta'].includes(current)&&current!==old;
  },unitsOwner);
  assert.notEqual(await owner('Units'),unitsOwner);
  await atRest();
  // Lose all compute, keep appending, then replay the backlog with one node.
  // Resolve by label so a render hiding one button cannot shift the next.
  for(const label of await page.locator('.node[data-mode="ready"] strong').allTextContents())
    await page.getByRole('button',{name:'Kill '+label,exact:true}).click();
  await wait(()=>document.querySelector('#ready').textContent==='0 of 4 ready');
  assert.equal(await page.textContent('#status'),'Offline');
  const saved=await page.textContent('#Sales strong');
  const before=await currentOrder();
  await page.waitForFunction(n=>parseInt(document.querySelector('#input').textContent)>n,before);
  assert.equal(await page.textContent('#Sales strong'),saved);
  assert.match(await page.textContent('#Sales .route'),/^Last read via/);
  const priorTerm=await page.textContent('#term');
  await page.locator('[data-op="restart"]').first().click();
  await wait(()=>document.querySelector('#status').textContent==='Recovering'&&
    document.querySelector('.node[data-mode="hydrating"] progress')?.value>0);
  assert.equal(await page.textContent('#Sales strong'),saved);
  assert.match(await page.textContent('#Sales .route'),/^Last read via/);
  assert.equal(await page.textContent('#term'),priorTerm);
  assert.match(await page.textContent('#Sales em'),/^Cached/);
  await page.click('#feed');
  await atRest();
  const n=await currentOrder();
  let sales=0,units=0;
  for(let i=0;i<n;i++){
    units+=1+(i*7)%5;
    sales+=(1+(i*7)%5)*[3,5,6][i%3];
  }
  assert.equal(await page.textContent('#Sales strong'),'$'+sales);
  assert.equal(await page.textContent('#Units strong'),String(units));
  assert.match(await page.textContent('#check'),new RegExp('✓ '+n*2+' totals verified'));
  const samples=await page.evaluate(()=>window.samples);
  const cold=samples.filter(s=>s.mode==='hydrating');
  assert.ok(cold.some(s=>s.label==='Bravo'&&s.heartbeat.includes('ago')));
  assert.ok(cold.some(s=>s.label==='Alpha'&&s.progress>0&&s.progress<s.count));
  for(const s of samples){
    if(s.mode==='ready')assert.equal(s.position,'Both views · '+s.count+'/'+s.count);
    else {
      assert.ok(!s.readers.includes('Read via '+s.label),JSON.stringify(s));
      assert.ok(!s.owners.includes(s.label),JSON.stringify(s));
    }
  }
  await Promise.all([page.waitForEvent('load'),page.click('#reset')]);
  await atRest();
  assert.equal(await page.textContent('#ready'),'1 of 1 ready');
  assert.ok(await currentOrder()<n);
}
