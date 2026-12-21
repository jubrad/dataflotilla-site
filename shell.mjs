// Keep routes stable for saved challenges, deep links and chapter references.
export const chapters = [
  ['how.html', 'What is Skiff?'],
  ['lifecycle.html', 'Life of a query'],
  ['running.html', 'Running Skiff'],
];
const tools = [
  ['cafe.html', 'Café demo', 'Change an order and watch sales update'],
  ['database.html', 'SQL workspace', 'Write SQL or take the guided tour'],
  ['lab.html', 'Flow lab', 'Build a dataflow in four languages'],
  ['replay.html', 'Subscription replay', 'Catch up after a disconnect'],
];
export const pages = Object.fromEntries([
  ['index.html','Challenges'],
  ...tools.filter(([file])=>file!=='replay.html'),
]);

const entry = (file,title,active,sub='') =>
  `<a href="./${file==='index.html'?'':file}"${active?' aria-current="page"':''}>${title}${sub?'<small>'+sub+'</small>':''}</a>`;

function contents(index) {
  const links = chapters.map(([file,title],i)=>
    entry(file,`<span>0${i+1}</span>${title}`,i===index)).join('');
  return `<nav class="chapters" aria-label="Guide chapters">
    <div class="strip"><b>Chapters</b>${links}</div>
    <details class="compact dropdown"><summary>Chapter ${index+1} of ${chapters.length} · ${chapters[index][1]}</summary>
    <div class="options">${links}</div></details>
  </nav>`;
}

export function header(page) {
  const chapter = chapters.findIndex(([file])=>file===page);
  const guide = entry('how.html','How it works',chapter>=0);
  const cluster = entry('cluster.html','Cluster lab',page==='cluster.html');
  const challenges = entry('index.html','Challenges',page==='index.html');
  const toolLinks = tools.map(([file,title,sub])=>entry(file,title,page===file,sub)).join('');
  const current = tools.find(([file])=>file===page);
  const controls = page==='cafe.html'||page==='database.html' ?
    '<span id="state" role="status">Opening engine…</span><button id="reset" aria-label="Reset">↺ &nbsp; Reset</button>':'';
  return `<header><div class="wrap">
    <a class="brand" href="./"><img src="./mark.svg" alt="" width="44">Dataflotilla</a>
    <nav class="site-nav" aria-label="Explore">
      ${challenges}
      <details class="dropdown"><summary${current?' class="selected"':''}>Playgrounds</summary>
        <div class="options">${toolLinks}</div>
      </details>
      ${guide}
      ${cluster}
    </nav>
    <div class="head-actions">${controls}${pages[page]?`<button id="help" aria-haspopup="dialog">${page==='index.html'?'Challenge help':'Help'}</button>`:''}
      <details class="compact dropdown"><summary>Menu</summary>
        <nav aria-label="Site menu" class="options">${challenges}${guide}${cluster}<b>Playgrounds</b>${toolLinks}</nav>
      </details>
    </div>
  </div></header>${chapter>=0?contents(chapter):''}`;
}

export function footer(page) {
  const index = chapters.findIndex(([file])=>file===page);
  const prev = chapters[index-1], next = chapters[index+1];
  const pager = index<0?'':`<nav class="pager" aria-label="Continue reading">
    ${prev?`<a rel="prev" href="./${prev[0]}"><small>← Previous</small>${prev[1]}</a>`:''}
    ${next?`<a rel="next" href="./${next[0]}"><small>Next chapter →</small>${next[1]}</a>`:
      '<a href="./database.html#guide"><small>Try Skiff →</small>Guided SQL tour</a>'}
  </nav>`;
  return `${pager}<footer class="wrap book-end"><a href="./">Dataflotilla</a><a href="./license.txt">Site terms</a><a href="./notices.txt">Third-party notices</a></footer>`;
}
