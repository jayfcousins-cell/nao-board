/* The plan: one bar per phase, who is away, and the road ahead. */
/* The plan view. One bar per phase, spanning the work inside it, filled to show how
   much is finished, with dashed arrows for the order the work has to happen in. */
function phaseSpan(p){
  var ts=phaseTasks(p), e=PEDIT[p.id]||{}, a=null, b=null;
  ts.forEach(function(t){
    var s0=projStart(t), e0=projEnd(t);
    if(!a||s0<a) a=s0;
    if(!b||e0>b) b=e0;
  });
  return {start:e.start||p.start||a, end:e.end||p.end||b, tasks:ts, set:!!(e.start||e.end),
          done:ts.filter(function(t){ return t.done; }).length};
}
function detailFor(p, sp){
  return '<div class="pndetail" data-for="'+p.id+'" hidden><div class="pnwrap">'+
        '<p class="pnwhat">'+esc(p.what)+'</p>'+
        (p.after&&p.after.filter(function(a){ return !phaseGone(a); }).length?'<p class="pnafter">Cannot finish before: '+
          p.after.filter(function(a){ return !phaseGone(a); }).map(function(a){ var q=PHASES.filter(function(x){return x.id===a;})[0];
            return esc(q?phaseName(q):a); }).join(', ')+'</p>':'')+
        (p.pages&&p.pages.length||p.notes&&p.notes.length?'<div class="pnlinks">'+
          ((p.pages||[]).map(function(u){
            return '<a class="pnpage" href="'+u[1]+'">'+esc(u[0])+'</a>'; }).join(''))+
          noteLinks(p.notes||[])+'</div>':'')+
        '<div class="pnadd">'+
          '<input type="text" class="pnnew" data-pnew="'+p.id+'" '+
            'placeholder="Add a task to this phase" aria-label="new task in '+esc(phaseName(p))+'">'+
          '<button type="button" class="mini" data-pnewgo="'+p.id+'">Add</button>'+
        '</div>'+
        '<div class="pnedit">'+
          '<label class="pf"><span class="lb">Name</span>'+
            '<input type="text" data-pset="name" data-p="'+p.id+'" value="'+
            esc(phaseName(p)).replace(/"/g,'&quot;')+'"></label>'+
          '<label class="pf"><span class="lb">Starts</span>'+
            '<input type="date" data-pset="start" data-p="'+p.id+'" value="'+((PEDIT[p.id]||{}).start||sp.start||'')+'"></label>'+
          '<label class="pf"><span class="lb">Ends</span>'+
            '<input type="date" data-pset="end" data-p="'+p.id+'" value="'+((PEDIT[p.id]||{}).end||sp.end||'')+'"></label>'+
          (sp.set?'<button type="button" class="mini" data-preset="'+p.id+'">Back to the planned dates</button>'
                 :'<span class="pnote">Leave the dates empty and it keeps the planned dates.</span>')+
        '</div>'+
        '<div class="pntasks">'+sp.tasks.map(function(t){
          return '<span class="pnchip'+(t.done?' done':'')+(who!=='*'&&mine0(t)?' mine':'')+'">'+
            '<button type="button" class="pntask" data-see="'+t.id+'">'+esc(t.t)+'</button>'+
            '<button type="button" class="pnx" data-drop="'+t.id+'" data-p="'+p.id+
              '" title="take it out of this phase">&#215;</button></span>'; }).join('')+'</div>'+
        '<div class="pndel">'+
          '<button type="button" class="mini del" data-pdel="'+p.id+'">Delete this phase</button>'+
          '<span class="pnote">'+(sp.tasks.length
            ? 'The '+sp.tasks.length+' task'+(sp.tasks.length>1?'s':'')+' in it stay on the board and move to Not in any phase.'
            : 'There are no tasks in it.')+'</span>'+
        '</div>'+
      '</div></div>';
}
function whoWord(){ return who==='unassigned'?'with nobody':(GROUPS[who]?'for '+who:'for '+who); }
function renderPlan(){
  var host=document.getElementById('plan'); if(!host) return;
  var start='2026-10-26', end='2027-01-18', span=days(start,end), COLS=12, LBL=250;
  function pct(d){ return Math.max(0,Math.min(100,days(start,d)/span*100)); }
  window.PLANRANGE={start:start, span:span};
  var grid='grid-template-columns:'+LBL+'px repeat('+COLS+',1fr);';
  var out='<div class="pnhead" style="'+grid+'"><div>Phase</div>';
  for(var i=0;i<COLS;i++){
    var wk=new Date(new Date(start).getTime()+i*7*86400000);
    out+='<div>'+wk.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})+'</div>';
  }
  out+='</div>';
  var any=false;
  livePhases().forEach(function(p){
    var sp=phaseSpan(p);
    any=true;
    /* A phase with planned dates keeps its bar even before any task lands in it. */
    if(!sp.tasks.length && !(sp.start && sp.end)){
      /* The old pipeline page marked Stewardship "empty" and it was right to. A piece of
         work nobody has put a single task against is worth seeing, not hiding. */
      out+='<div class="pnrow bare" data-phase="'+p.id+'" style="'+grid+'">'+
        '<div class="lbl"><b>'+esc(phaseName(p))+'</b>'+
          '<span class="nothing">nothing on this yet</span>'+
          '<button type="button" class="pnkill" data-pdel="'+p.id+'" '+
            'title="Delete this phase" aria-label="Delete '+esc(phaseName(p))+'">&#215;</button>'+
        '</div>'+
        '<div class="track" style="grid-column:2 / span '+COLS+'"></div></div>'+
        detailFor(p, sp);
      return;
    }
    var l=pct(sp.start), r=pct(sp.end), w=Math.max(3,r-l);
    var pctDone = sp.tasks.length? Math.round(sp.done/sp.tasks.length*100) : 0;
    var late = sp.end < TODAY && pctDone<100;
    out+='<div class="pnrow" data-phase="'+p.id+'" style="'+grid+'">'+
      '<div class="lbl"><b>'+esc(phaseName(p))+'</b>'+
        /* Just the name. The bar says how far along and when; saying it again in
           words was two facts competing for the same square inch. */
        (late?'<span class="lateflag">overdue</span>':'')+
        (who!=='*'?'<span class="yours">'+sp.tasks.filter(function(t){ return !t.done && mine0(t); }).length+' '+esc(whoWord())+'</span>':'')+
        /* Deleting one was only reachable by opening the row first, which is why nobody
           found it. It asks before it does anything, and it can be undone. */
        '<button type="button" class="pnkill" data-pdel="'+p.id+'" '+
          'title="Delete this phase" aria-label="Delete '+esc(phaseName(p))+'">&#215;</button>'+
      '</div>'+
      '<div class="track" style="grid-column:2 / span '+COLS+'">'+
        '<div class="pbar'+(pctDone===100?' complete':'')+(late?' late':'')+'" data-bar="'+p.id+'" '+
          'data-start="'+sp.start+'" data-end="'+sp.end+'" tabindex="0" '+
          'style="left:'+l+'%;width:'+w+'%" title="'+esc(phaseName(p)+' · '+dateWords(sp.start)+' to '+
          dateWords(sp.end)+' · drag to move it, drag an end to change it')+'">'+
          '<b class="ph ph-l" data-edge="start"></b>'+
          '<i style="width:'+pctDone+'%"></i><span>'+pctDone+'%</span>'+
          '<b class="ph ph-r" data-edge="end"></b></div>'+
      '</div></div>'+
      detailFor(p, sp);
  });
  if(!any) out+='<p class="empty">Nothing dated yet.</p>';
  var loose=looseTasks();
  if(loose.length){
    out+='<div class="pnrow loose" data-phase="__loose" style="'+grid+'">'+
      '<div class="lbl"><b>Not in any phase</b>'+
        '<span>'+loose.length+' task'+(loose.length>1?'s':'')+', put them somewhere</span></div>'+
      '<div class="track"></div></div>'+
      '<div class="pndetail" data-for="__loose" hidden><div class="pnwrap">'+
        '<p class="pnwhat">These are on the board but in none of the pieces above, so the plan '+
        'does not account for them. Choose where each one belongs.</p>'+
        loose.map(function(t){
          return '<div class="looserow"><span>'+esc(t.t)+'</span>'+
            '<select data-place="'+t.id+'"><option value="">choose a phase</option>'+
            livePhases().map(function(q){ return '<option value="'+q.id+'">'+esc(phaseName(q))+'</option>'; }).join('')+
            '</select></div>'; }).join('')+
      '</div></div>';
  }
  var gone=PHASES.filter(function(q){ return phaseGone(q.id); });
  if(gone.length){
    out+='<div class="pngone"><span class="lb">Deleted</span>'+gone.map(function(q){
      return '<span class="pnchip">'+esc(phaseName(q))+
        ' <button type="button" class="mini" data-pundo="'+q.id+'">restore</button></span>'; }).join('')+'</div>';
  }
  out+='<div class="pntoday" style="left:calc('+LBL+'px + (100% - '+LBL+'px) * '+(pct(TODAY)/100)+')"><span>today</span></div>';
  host.innerHTML=out;
  paintCountdown();
}
/* Who is away, in words, when every owner of a task is away. Their late work is waiting,
   not late, and reads that way. */
function awayUntil(n){ var a=AWAY[n]; return a && (!a.until || a.until>=TODAY) ? a : null; }
function awayAll(t){
  var o=ownersOf(t); if(!o.length || !o.every(awayUntil)) return '';
  return o.map(function(n){ var a=AWAY[n]; return n+' away'+(a.until?' until '+dateWords(a.until):''); }).join(', ');
}
/* The road ahead in one line: the next dates, how many days to each, and who is away. */
function paintCountdown(){
  var el=document.getElementById('countdown'); if(!el) return;
  var next=livePhases().map(function(p){ return {p:p, end:phaseSpan(p).end}; })
    .filter(function(x){ return x.end && x.end>=TODAY; })
    .sort(function(a,b){ return a.end<b.end?-1:1; });
  /* The next two dates, and the date everything is heading for, however far off it is. */
  next=next.slice(0,2).concat(next.slice(2).filter(function(x){ return x.p.goal; }));
  var open=TASKS.filter(function(t){ return !t.done && !t.triage; }).length;
  var dec=Object.keys(DECISIONS).filter(function(k){ var s=DECISIONS[k].status||'open'; return s==='open'||s==='leaning'; }).length;
  var away=Object.keys(AWAY).filter(awayUntil);
  el.innerHTML='<div class="cdrow">'+next.map(function(x){
      var n=days(TODAY,x.end), prop=!!x.p.proposed;
      return '<span class="cd"><b>'+(n===0?'today':n+(n===1?' day':' days'))+'</b>'+
        esc(phaseName(x.p))+(prop?' <i>proposed</i>':'')+' · '+dateWords(x.end)+'</span>'; }).join('')+
    '<span class="cd"><b>'+open+'</b>open tasks</span>'+
    '<button type="button" class="cd cdgo" data-open-pane="decisions"><b>'+dec+'</b>decisions to make</button></div>'+
    '<div class="cdaway">'+(away.length?'<span class="lb">Away</span>'+away.map(function(n){ var a=AWAY[n];
      return '<span class="awaychip">'+esc(n)+(a.until?' until '+dateWords(a.until):'')+(a.note?' · '+esc(a.note):'')+
        ' <button type="button" class="pnx" data-awayx="'+esc(n)+'" title="back now" aria-label="'+esc(n)+' is back">&#215;</button></span>'; }).join('')
      :'')+
    '<details class="awayadd"><summary>Mark someone away</summary>'+
      '<select id="awayn" aria-label="who">'+PEOPLE.filter(function(p){ return p!=='unassigned'&&p!=='Team'; })
        .map(function(p){ return '<option>'+esc(p)+'</option>'; }).join('')+'</select> '+
      '<label>until <input type="date" id="awayu"></label> '+
      '<button type="button" class="mini" id="awaygo">Save</button></details></div>';
}
document.addEventListener('click',function(e){
  var x=e.target.closest('[data-awayx]'), g=e.target.closest('#awaygo');
  if(x){ var n=x.getAttribute('data-awayx'); delete AWAY[n]; paintCountdown(); render();
    pushChange({action:'away', id:n, fields:{deleted:true}}); }
  if(g){ var n2=document.getElementById('awayn').value, u=document.getElementById('awayu').value;
    AWAY[n2]={until:u}; paintCountdown(); render();
    pushChange({action:'away', id:n2, fields:{until:u}}); }
});

