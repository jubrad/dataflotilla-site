// Keep native disclosures usable without scripting, including the guide.
const menus = [...document.querySelectorAll('details.dropdown')];
document.addEventListener('click', event => {
  for (const menu of menus) {
    if (!menu.contains(event.target) || event.target.closest('a')) menu.open = false;
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  for (const menu of menus) {
    if (menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  }
});
document.addEventListener('focusin', event => {
  for (const menu of menus) if (!menu.contains(event.target)) menu.open = false;
});
if (location.pathname.endsWith('/how.html') && location.hash === '#replay') {
  location.replace('./replay.html');
}
