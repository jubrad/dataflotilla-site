const help=document.getElementById('directions');
document.getElementById('help').onclick=()=>help.showModal();
help.addEventListener('click',event=>{
  const b=help.getBoundingClientRect();
  if(event.target===help && (event.clientX<b.left || event.clientX>b.right || event.clientY<b.top || event.clientY>b.bottom)) help.close();
});
