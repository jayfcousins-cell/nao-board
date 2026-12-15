/* Dragging a phase on the plan to move its dates. */
/* ---------------------------------------------------------------------------------------
   Drag the plan.

   Jay: make the phase timelines editable by clicking and dragging, so the time frame can be
   adjusted easily. Grab the middle of a bar to move the whole phase; grab either
   end to change when it starts or finishes. It snaps to whole days, shows the dates while
   you drag, and saves through the same phase dates the Starts and Ends boxes write, so it
   reaches everyone the same way. A click that does not move still opens the row.
   With the keyboard: focus a bar, arrows move it a day, Shift with an arrow moves the end.
--------------------------------------------------------------------------------------- */
(function(){
  var host=document.getElementById('plan');
  if(!host) return;
  var drag=null, swallowClick=false, tipEl=null;
  /* addDays() elsewhere on the board refuses to go backwards, which is right for how long
     a task takes and wrong for where a bar sits. */
  function shiftDays(d, n){
    var x=new Date(d+'T00:00:00Z');
    x.setUTCDate(x.getUTCDate()+n);
    return x.toISOString().slice(0,10);
  }

  function tip(bar, s, e){
    if(!tipEl){ tipEl=document.createElement('div'); tipEl.className='pntip'; host.appendChild(tipEl); }
    var hr=host.getBoundingClientRect(), br=bar.getBoundingClientRect();
    tipEl.textContent=dateWords(s)+' to '+dateWords(e)+' · '+(days(s,e)+1)+' days';
    tipEl.style.left=(br.left-hr.left)+'px';
    tipEl.style.top=(br.top-hr.top-22)+'px';
    tipEl.hidden=false;
  }
  function hideTip(){ if(tipEl) tipEl.hidden=true; }
  function place(bar, s, e){
    var R=window.PLANRANGE;
    var l=Math.max(0,Math.min(100,days(R.start,s)/R.span*100));
    var r=Math.max(0,Math.min(100,days(R.start,e)/R.span*100));
    bar.style.left=l+'%';
    bar.style.width=Math.max(1,r-l)+'%';
  }
  function commit(id, s, e){
    var ed=pe(id);
    ed.start=s; ed.end=e;
    psave();
    render();
  }

  host.addEventListener('pointerdown',function(e){
    var bar=e.target.closest('.pbar[data-bar]');
    if(!bar || e.button!==0 || !window.PLANRANGE) return;
    var br=bar.getBoundingClientRect(), track=bar.parentNode.getBoundingClientRect();
    var edge=e.target.getAttribute('data-edge');
    if(!edge){
      if(e.clientX-br.left<7) edge='start';
      else if(br.right-e.clientX<7) edge='end';
      else edge='move';
    }
    drag={id:bar.getAttribute('data-bar'), bar:bar, edge:edge, x0:e.clientX,
          perDay:track.width/window.PLANRANGE.span,
          s0:bar.getAttribute('data-start'), e0:bar.getAttribute('data-end'), moved:false};
    drag.s=drag.s0; drag.e=drag.e0;
    try{ bar.setPointerCapture(e.pointerId); }catch(x){}
    bar.classList.add('dragging');
    e.preventDefault();
  });

  host.addEventListener('pointermove',function(e){
    if(!drag) return;
    var dd=Math.round((e.clientX-drag.x0)/drag.perDay);
    if(dd!==0) drag.moved=true;
    var s=drag.s0, en=drag.e0;
    if(drag.edge==='move'){ s=shiftDays(drag.s0,dd); en=shiftDays(drag.e0,dd); }
    else if(drag.edge==='start'){ s=shiftDays(drag.s0,dd); if(s>en) s=en; }
    else { en=shiftDays(drag.e0,dd); if(en<s) en=s; }
    drag.s=s; drag.e=en;
    place(drag.bar, s, en);
    if(drag.moved) tip(drag.bar, s, en);
  });

  function finish(){
    if(!drag) return;
    var d=drag; drag=null;
    d.bar.classList.remove('dragging');
    hideTip();
    if(!d.moved) return;
    swallowClick=true;
    setTimeout(function(){ swallowClick=false; }, 350);
    commit(d.id, d.s, d.e);
  }
  host.addEventListener('pointerup', finish);
  host.addEventListener('pointercancel', finish);

  /* The row opens on click. After a real drag, that click is not a request to open it. */
  host.addEventListener('click',function(e){
    if(!swallowClick) return;
    swallowClick=false;
    e.stopPropagation(); e.preventDefault();
  }, true);

  host.addEventListener('keydown',function(e){
    var bar=e.target.closest && e.target.closest('.pbar[data-bar]');
    if(!bar || (e.key!=='ArrowLeft' && e.key!=='ArrowRight')) return;
    var step=e.key==='ArrowLeft'?-1:1;
    var id=bar.getAttribute('data-bar'), s=bar.getAttribute('data-start'), en=bar.getAttribute('data-end');
    if(e.shiftKey){ en=shiftDays(en,step); if(en<s) en=s; }
    else { s=shiftDays(s,step); en=shiftDays(en,step); }
    e.preventDefault();
    commit(id, s, en);
    var again=document.querySelector('.pbar[data-bar="'+id+'"]');
    if(again) again.focus();
  });
})();

