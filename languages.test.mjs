// Test fixtures only. The static build never bundles answers.
import assert from 'node:assert/strict';
import {challenges,check} from './src/challenges.js';
import {request} from './src/languages.js';
import {challengeRequest} from './src/challenge-languages.js';
export const python={
  heavy:'cargo.filter(col("crates") >= 10)',
  totals:'cargo.group_by("port").select("port", total=col("crates").sum()).filter(col("total") > 0)',
  busy:'cargo.group_by("port").select("port", total=col("crates").sum()).filter(col("total") >= 20)',
  fees:`bill = col("fee") * col("crates")
cargo.join(rates,"port","port")
     .select("id",bill=bill)`,
  idle:'rates.left_join(cargo,"port","port").group_by("port").select("port",shipments=col("id").count())',
  rolling:'cargo.rolling_sum("crates","port","id",3,"total").select("id","total")',
  ranking:'cargo.dense_rank("port","crates","desc","place").filter(col("place") <= 2).select("id","place")',
  transfer:'routes.join(routes,"dst","src").filter(col("src") != col("right_dst")).select("src",dst=col("right_dst")).difference(routes.select("src","dst"))',
  reach:'routes.select("src","dst").iterate(lambda paths: paths.join(routes,"dst","src").select("src",dst=col("right_dst"))).filter(col("src") != col("dst"))',
};
export const rust={
  heavy:'cargo.filter(col("crates").ge(10))',
  totals:'cargo.group_by(col("port")).select([("port",col("port")),("total",col("crates").sum())]).filter(col("total").gt(0))',
  busy:'cargo.group_by(col("port")).select([("port",col("port")),("total",col("crates").sum())]).filter(col("total").ge(20))',
  fees:`let bill = col("fee") * col("crates");
let joined = cargo.join(rates,"port","port");
joined.select([("id",col("id")),("bill",bill)])`,
  idle:'rates.left_join(cargo,"port","port").group_by(col("port")).select([("port",col("port")),("shipments",col("id").count())])',
  rolling:'cargo.rolling_sum("crates","port","id",3,"total").select([("id",col("id")),("total",col("total"))])',
  ranking:'cargo.dense_rank("port","crates","desc","place").filter(col("place").le(2)).select([("id",col("id")),("place",col("place"))])',
  transfer:'routes.join(routes,"dst","src").filter(col("src").ne(col("right_dst"))).select([("src",col("src")),("dst",col("right_dst"))]).difference(routes.select([("src",col("src")),("dst",col("dst"))]))',
  reach:'routes.select([("src",col("src")),("dst",col("dst"))]).iterate(|paths| paths.join(routes,"dst","src").select([("src",col("src")),("dst",col("right_dst"))])).filter(col("src").ne(col("dst")))',
};
const sumByPort=`cargo | map(((_,p,n),_) -> (p,n))
  | reduce((_, vals) -> (vals map ((n,d) -> (n,d) mul) fold_add, 1) enlist)`;
const ddir={
  // Count shipments in the closed interval [start, end] to handle gaps in IDs.
  rolling:`let jobs = cargo | map(((id,p,n),_) -> (p,(id,n)));
let earlier = jobs | join(jobs)
    | filter((_,((i,_),(j,_))) -> (i,j) ge)
    | map((p,((i,_),(j,n))) -> (p,(i,j,n)));
let spans = earlier | join(jobs)
    | filter((_,((i,j,n),(k,_))) -> (k,j) ge)
    | filter((_,((i,j,n),(k,_))) -> (k,i) le)
    | map((_,(pair,_)) -> (pair,()))
    | reduce((_, vals) -> (vals map ((_,d) -> d) fold_add, 1) enlist);
output "answer" = spans | filter((_,size) -> (size,3) le)
    | map(((i,_,n),_) -> (i,n))
    | reduce((_, vals) -> (vals map ((n,d) -> (n,d) mul) fold_add, 1) enlist);`,
  ranking:`let jobs = cargo | map(((id,p,n),_) -> (p,(id,n)));
let levels = jobs | map((p,(_,n)) -> (p,n)) | distinct;
output "answer" = jobs | join(levels)
    | filter((_,((_,n),level)) -> (level,n) ge)
    | map((_,((id,_),_)) -> (id,()))
    | reduce((_, vals) -> (vals map ((_,d) -> d) fold_add, 1) enlist)
    | filter((_,rank) -> (rank,2) le);`,
  totals:sumByPort+' | filter((_,n) -> (n,0) gt)',
  busy:sumByPort+' | filter((_,n) -> (n,19) gt)',
  idle:`let zero = rates | map(((p,_),_) -> (p,0));
let one = cargo | map(((_,p,_),_) -> (p,1));
output "answer" = (zero + one)
    | reduce((_, vals) -> (vals map ((n,d) -> (n,d) mul) fold_add, 1) enlist);`,
  transfer:`let edges = routes | map(((_,a,b),_) -> (a,b)) | distinct;
let via = edges | map((a,b) -> (b,a)) | join(edges, (_, (a,c)) -> (a,c))
    | filter((a,b) -> (a,b) ne) | distinct;
output "answer" = ((via + edges) | distinct) - edges;`,
  reach:`let edges = routes | map(((_,a,b),_) -> (a,b));
walk: {
    let next = paths | map((a,b) -> (b,a)) | join(edges, (_, (a,c)) -> (a,c));
    set paths = (edges + next) | distinct;
}
output "answer" = walk::paths | filter((a,b) -> (a,b) ne);`,
  heavy:'cargo | filter(((id, port, crates), _) -> (crates, 9) gt)',
  fees:`let a = cargo | map(((id,p,n),_) -> (p,(id,n)));
let b = rates | map(((p,f),_) -> (p,f));
output "answer" = a | join(b) | map((_,((id,n),f)) -> (id,(n,f) mul));`,
};
export async function verifyFlows(open) {
  const sales=[{name:'product',ty:'Text'},{name:'units',ty:'Int'},{name:'price',ty:'Int'}];
  const lineTotals=request('rust',`fn line_totals(sales: Query) -> Query {
    let total = col("units") * col("price");
    sales
        .filter(col("units").gt(0))
        .select([("product", col("product")), ("total", total)])
}`,{sales});
  assert.deepEqual(lineTotals,request('python',`def line_totals(sales: Query) -> Query:
    total = col("units") * col("price")
    positive = sales.filter(col("units") > 0)
    return positive
        .select("product", total=total)`,{sales}));
  const db=await open();
  db.installFlow(lineTotals);
  const tea={values:['tea',2,4],diff:1};
  const result={values:['tea',8],diff:1};
  assert.deepEqual(db.advanceFlow({sales:[tea,{values:['coffee',0,3],diff:1}]}).result,[result]);
  assert.deepEqual(db.advanceFlow({sales:[{...tea,diff:-1}]}).result,[]);
  db.close();
  for(const task of challenges) {
    const compile=(lang,source)=>challengeRequest(task,lang,source);
    const py=compile('python',python[task.id]);
    assert.deepEqual(py,compile('rust',rust[task.id]),task.id);
    const db=await open();
    const {source}=db.installFlow(py);
    db.close();
    const specs=[py,compile('rust',rust[task.id]),compile('ddir',source),compile('ddir',ddir[task.id])];
    for(const spec of specs) {
      const r=await check(open,task,spec);
      assert.equal(r.solved,true,task.id+' '+JSON.stringify(r.frame.pairs));
      assert.equal(r.checked,512);
      r.stream.close();
    }
    console.log('Verified',task.id);
  }
}

export async function checkLanguageSwitch(page,base,shot) {
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#pause').disabled);
  const choose=async lang=>{
    await page.click('#languages [data-lang='+lang+']');
    await ready();
    assert.equal(await page.getAttribute('#languages [aria-pressed=true]','data-lang'),lang);
  };
  const run=async text=>{
    await page.click('#code .cm-content');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(text);
    await page.click('#run');
    await page.waitForFunction(()=>!document.querySelector('#run').disabled);
    return page.textContent('#notice');
  };
  await page.goto(new URL('?lang=ddir#heavy',base).href);
  await ready();
  const solvedTabs=()=>page.locator('#languages .solved').evaluateAll(buttons=>buttons.map(b=>b.dataset.lang));
  const heavy=page.locator('#levels a[href="#heavy"]');
  const sqlProgress=await page.evaluate(()=>localStorage.getItem('dataflotilla.challenges.v1.heavy.solution'));
  await page.context().setOffline(true);
  await page.click('#schema');
  assert.match(await page.textContent('#ddl'),/List\(int\)/);
  await page.keyboard.press('Escape');
  assert.match(await run('cargo'),/512 mismatched/);
  assert.match(await run('cargo | filter(((id, p, n), _) -> (n, 10) gt)'),/First difference/);
  await page.click('#step');
  await page.waitForFunction(()=>document.querySelector('#epoch').textContent.endsWith('Epoch 4'));
  assert.match(await run(ddir.heavy),/Solved/);
  if(sqlProgress) {
    assert.deepEqual(await solvedTabs(),['sql','ddir']);
    assert.match(await heavy.getAttribute('title'),/Solved in SQL, DDIR/);
  }
  assert.equal(await heavy.textContent(),'✓');
  await shot('ddir');
  await page.click('#code .cm-content');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('cargo -- draft');
  for(const [lang,answers] of [['python',python],['rust',rust]]) {
    await choose(lang);
    assert.equal(await page.textContent('#progress'),'0 of 9 solved');
    assert.equal(await page.textContent('.cm-content'),'');
    assert.match(await run(lang==='python'?'cargo.filter(col("crates") > 10)':'cargo.filter(col("crates").gt(10))'),/First difference/);
    assert.equal(await heavy.textContent(),'1');
    assert.equal(await page.textContent('#progress-language'),lang==='python'?'Python':'Rust');
    const heavyCode=lang==='rust'?'let limit = 10;\ncargo.filter(col("crates").ge(limit))':
      'limit = 10\ncargo\n    .filter(col("crates") >= limit)';
    assert.match(await run(heavyCode),/Solved/);
    const complete=!!sqlProgress && lang==='rust';
    assert.equal(await heavy.textContent(),complete?'★':'✓');
    if(complete) {
      assert.deepEqual(await solvedTabs(),['sql','ddir','rust','python']);
      assert.match(await heavy.getAttribute('aria-label'),/Solved in all languages/);
    }
    await page.click('#levels a[href="#reach"]');
    await page.waitForSelector('#levels a[href="#reach"][aria-current]');
    await ready();
    assert.ok(!(await solvedTabs()).includes(lang));
    assert.match(await run(answers.reach),/Solved/);
    assert.equal(await page.textContent('#levels [aria-current]'),'✓');
    await shot(lang+'-reach');
    await page.click('#levels a[href="#heavy"]');
    await page.waitForSelector('#levels a[href="#heavy"][aria-current]');
    await ready();
    assert.equal(await page.locator('#code .cm-line').allTextContents().then(lines=>lines.join('\n')),heavyCode);
    assert.match(await page.textContent('#notice'),/Draft restored/);
  }
  await choose('ddir');
  assert.equal(await page.textContent('#progress'),'1 of 9 solved');
  assert.equal(await page.textContent('.cm-content'),'cargo -- draft');
  assert.ok(await page.isHidden('#draft'));
  await page.click('#solution');
  assert.equal(await page.textContent('.cm-content'),ddir.heavy);
  await page.click('#draft');
  assert.equal(await page.textContent('.cm-content'),'cargo -- draft');
  await page.setViewportSize({width:960,height:600});
  await shot('compact-ddir');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight&&document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:390,height:844});
  await shot('mobile-ddir');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await choose('sql');
  if(sqlProgress) {
    await page.click('#solution');
    assert.equal(await page.inputValue('#sql'),sqlProgress);
  }
  await page.context().setOffline(false);
  if(sqlProgress) {
    await page.reload();
    await ready();
    assert.equal(await heavy.textContent(),'★');
    assert.deepEqual(await solvedTabs(),['sql','ddir','rust','python']);
  }
}
