/* Anything that takes time shows at once that it is happening (Jay's rule). */
(function(){
  var last=null, lastAt=0, open=0, shown=null;
  document.addEventListener('click',function(e){ var b=e.target.closest&&e.target.closest('button,[role=checkbox],.mini,a.go');
    if(b){ last=b; lastAt=Date.now(); } },true);
  function on(){ open++; if(!shown) shown=setTimeout(function(){ if(open>0) document.documentElement.classList.add('is-working'); },250); }
  function off(){ open=Math.max(0,open-1); if(!open){ clearTimeout(shown); shown=null; document.documentElement.classList.remove('is-working'); } }
  var f=window.fetch; if(!f) return;
  window.fetch=function(u,o){
    var url=String((u&&u.url)||u||''), mine=/\/api\//.test(url);
    if(!mine) return f.apply(this,arguments);
    var b=(last&&Date.now()-lastAt<600&&document.contains(last))?last:null;
    if(b){ b.classList.add('is-busy'); b.setAttribute('aria-busy','true'); last=null; }
    on();
    var done=function(){ off(); if(b){ b.classList.remove('is-busy'); b.removeAttribute('aria-busy'); } };
    return f.apply(this,arguments).then(function(r){ done(); return r; },function(e){ done(); throw e; });
  };
  addEventListener('DOMContentLoaded',function(){ var d=document.createElement('div'); d.id='busybar'; d.setAttribute('aria-hidden','true'); document.body.appendChild(d); });
})();
