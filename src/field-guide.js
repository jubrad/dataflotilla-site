// Keep the same worked example when comparing languages, even after scrolling.
const sections=[...document.querySelectorAll('article section')];
const links=[...document.querySelectorAll('.topics a')];
const tabs=[...document.querySelectorAll('.tabs a')];
let active;
function syncTopic() {
  const current=sections.findLast(s=>s.getBoundingClientRect().top<=92)??sections[0];
  if(current===active) return;
  active=current;
  for(const a of tabs) a.hash=current.id;
  for(const a of links) {
    if(a.hash==='#'+current.id) a.setAttribute('aria-current','location');
    else a.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll',syncTopic,{passive:true});
window.addEventListener('pageshow',syncTopic);
window.addEventListener('resize',syncTopic);
syncTopic();

for(const button of document.querySelectorAll('.snippet button')) {
  const code=button.parentElement.querySelector('code');
  button.hidden=false;
  let timer;
  button.onclick=async()=>{
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent='Copied ✓';
    } catch {
      window.getSelection().selectAllChildren(code);
      button.textContent='Selected';
    }
    clearTimeout(timer);
    timer=setTimeout(()=>button.textContent='Copy',2000);
  };
}
