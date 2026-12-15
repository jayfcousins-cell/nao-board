/* The tabs along the top. */
/* ---------------------------------------------------------------------------------------
   Tabs. Two panes: the plan, and the transcripts lane. The lane is drawn here from what the
   server sent, rather than fetched as a separate page, so nothing about it exists until the
   sign-in has been accepted.
--------------------------------------------------------------------------------------- */
(function(){
  var tabs=document.getElementById('tabs');
  if(!tabs) return;
  function paneEl(name){ return document.getElementById('pane-'+name); }
  var HELP={
    triage:'Useful: decide which of these transcripts are worth harvesting into tasks, and '+
      'whether the work is a priority. Nothing reaches the board until somebody keeps it. Works on a phone.'
  };
  var helpEl=null;
  function paintHelp(name){
    if(!helpEl){
      helpEl=document.createElement('p');
      helpEl.className='helpline panehelp';
      tabs.parentNode.insertBefore(helpEl, tabs.nextSibling);
    }
    helpEl.textContent=HELP[name]||'';
    helpEl.hidden=!HELP[name];
  }
  function show(name, push){
    if(!paneEl(name)) name='plan';
    var all=tabs.querySelectorAll('.tab');
    for(var i=0;i<all.length;i++){
      var n=all[i].getAttribute('data-pane');
      all[i].setAttribute('aria-current', n===name?'page':'false');
    }
    [].forEach.call(document.querySelectorAll('.pane'),function(p){ p.hidden = (p.id!=='pane-'+name); });
    [].forEach.call(document.querySelectorAll('[data-open-pane]'),function(b){
      b.setAttribute('aria-pressed', String(b.getAttribute('data-open-pane')===name)); });
    paintHelp(name);
    if(name==='triage' && window.naoPaintTriage) window.naoPaintTriage();
    if(name==='decisions' && window.naoPaintDecisions) window.naoPaintDecisions();
    if((name==='insights'||name==='artifacts') && window.naoPaintInsights) window.naoPaintInsights(name);
    if(name==='time' && window.naoPaintTime) window.naoPaintTime();
    if(push){
      var h = name==='plan' ? ' ' : '#'+name;
      if(location.hash.replace('#','')!==name) history.pushState({pane:name}, '', h);
    }
    window.scrollTo(0,0);
  }
  document.addEventListener('click',function(e){
    var o=e.target.closest('[data-open-pane]'); if(!o) return;
    show(o.getAttribute('data-open-pane'), true);
  });
  tabs.addEventListener('click',function(e){
    var b=e.target.closest('.tab'); if(!b) return;
    show(b.getAttribute('data-pane'), true);
  });
  window.addEventListener('popstate',function(){
    show((location.hash||'#plan').slice(1)||'plan', false);
  });
  show((location.hash||'#plan').slice(1)||'plan', false);
  window.wvShowPane=show;
})();

