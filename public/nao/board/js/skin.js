/* The Agnesiv skin, on unless ?skin=plain was chosen in this browser. */
(function(){var s='agnesiv';try{var q=new URLSearchParams(location.search).get('skin');
 if(q==='plain'||q==='agnesiv')localStorage.setItem('nao-skin',q);if(localStorage.getItem('nao-skin')==='plain')s='plain';}catch(e){}
 if(s==='plain')return;document.documentElement.classList.add('skin-agnesiv');
 document.write('<link rel="stylesheet" href="agnesiv.css">');
 addEventListener('DOMContentLoaded',function(){var p=document.querySelector('.page')||document.body,c=document.createElement('p');
  c.className='agv-credit';c.innerHTML='<a href="https://infinitewin.world" target="_blank" rel="noopener">Agnesiv Theme by Agnes Friedrich, Solarpunk NOW</a>';p.appendChild(c);});
})();
