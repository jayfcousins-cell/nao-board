/* What a task is: owners, estimates, priorities, notes, phases, categories. */
/* No copy of any task is kept in this browser. All that is kept is the list of ids this
   browser deleted, so a delete that did not reach the server is tried again. */
function load(){}
function save(){
  var deleted=[];
  try{ deleted=(JSON.parse(localStorage.getItem(STORE)||'{}').deleted)||[]; }catch(e){}
  try{ localStorage.setItem(STORE,JSON.stringify({deleted:deleted})); }catch(e){}
  syncUp();
}
function forget(id){ pushChange({action:'delete', id:id});
  try{ var s=JSON.parse(localStorage.getItem(STORE)||'{}');
  s.deleted=(s.deleted||[]).concat([id]); localStorage.setItem(STORE,JSON.stringify({deleted:s.deleted})); }catch(e){} }
function esc(s){ return String(s==null?'':s).replace(/&(?![a-z#0-9]+;)/g,'&amp;').replace(/</g,'&lt;'); }
function days(a,b){ return Math.round((new Date(b)-new Date(a))/86400000); }
function taskById(id){ for(var i=0;i<TASKS.length;i++) if(TASKS[i].id===id) return TASKS[i]; return null; }
function trackOf(id){ for(var i=0;i<TRACKS.length;i++) if(TRACKS[i].id===id) return TRACKS[i]; return null; }
function blockersOf(t){ return (t.after||[]).map(taskById).filter(Boolean); }
function isBlocked(t){ return blockersOf(t).some(function(b){ return !b.done; }); }
function blockedByText(t){
  var b=blockersOf(t).filter(function(x){ return !x.done; });
  if(!b.length) return '';
  return '<b>Waiting on '+(b.length>1?b.length+' things':'')+'</b><ul class="wl">'+b.map(function(x){
    var tr=trackOf(x.track), owner=ownerText(x);
    return '<li>'+esc(x.t)+'<span>'+esc((tr?tr.name+', ':'')+owner)+'</span></li>'; }).join('')+'</ul>';
}
function dependents(id){ return TASKS.filter(function(t){ return (t.after||[]).indexOf(id)>=0; }); }
/* What does this actually hold up? Not "everything": the named tasks, and the column they
   belong to. Direct dependents plus anything downstream of those, grouped by column. */
function blockInfo(t){
  var direct=dependents(t.id).filter(function(x){ return !x.done; });
  var seen={}, queue=direct.slice(), all=[];
  while(queue.length){
    var x=queue.shift(); if(seen[x.id]) continue; seen[x.id]=1; all.push(x);
    dependents(x.id).forEach(function(y){ if(!y.done&&!seen[y.id]) queue.push(y); });
  }
  var byTrack={};
  all.forEach(function(x){ var tr=trackOf(x.track); var n=tr?tr.name:'elsewhere';
    (byTrack[n]=byTrack[n]||[]).push(x); });
  var gated=(t.gates||[]).map(trackOf).filter(Boolean);
  return {direct:direct, all:all, byTrack:byTrack, gated:gated};
}
/* Column names run to five words. In a 300px card that is a paragraph in a pill. */
function shortName(n){
  var map={'Treasury & patronage':'Treasury'};
  if(map[n]) return map[n];
  return n.length>24 ? n.slice(0,23)+'\u2026' : n;
}
function blocksChip(t){
  if(t.done) return '';
  var b=blockInfo(t);
  if(b.gated.length) return chip('red', shortName(b.gated[0].name)+' shut until this',
    'this cannot move at all until this is done');
  var names=Object.keys(b.byTrack);
  if(!names.length) return '';
  if(names.length===1) return chip('red', shortName(names[0])+' waits on this',
    b.byTrack[names[0]].map(function(x){return x.t;}).join(', '));
  return chip('red',b.all.length+' tasks in '+names.length+' columns are waiting on this', names.join(', '));
}
function blocksDetail(t){
  if(t.done) return '';
  var b=blockInfo(t), out='';
  b.gated.forEach(function(g){
    out+='<p class="feeds"><b>'+esc(g.name)+'</b> cannot move at all until this is done.</p>';
  });
  Object.keys(b.byTrack).forEach(function(n){
    var list=b.byTrack[n];
    out+='<p class="feeds"><b>'+esc(n)+'</b> waits on this: '+
      list.map(function(x){ return esc(x.t); }).join(' &#183; ')+'</p>';
  });
  return out;
}
function noteLinks(ids){ if(!ids||!ids.length) return '';
  return ids.map(function(k){ var n=NOTES[k];
    if(n) return '<a class="nl" href="'+n.url+'">'+esc(n.label)+'</a>';
    if(/^https?:\/\//.test(k)){
      var label=k.replace(/^https?:\/\//,'').replace(/\/$/,'');
      return '<a class="nl web" href="'+esc(k)+'" target="_blank" rel="noopener">'+
        esc(label.length>52?label.slice(0,50)+'\u2026':label)+'</a>';
    }
    /* A repo path: point it at the file in NAO_Shared, which every team member can open. */
    if(k.indexOf('/')>0 || /\.md$/.test(k)) return '<a class="nl web" target="_blank" rel="noopener" href="'+
      esc(repoUrl(k))+'">'+esc(k.split('/').pop().replace(/\.md$/,''))+'</a>';
    return ''; }).filter(Boolean).join(' &#183; '); }
function repoUrl(p){
  return 'https://github.com/treedeerheart/NAO_Shared/blob/main/'+
    String(p).split('/').map(encodeURIComponent).join('/');
}
/* Who is using the board, without asking. Drawing a task needs it, and the first draw runs
   before sort.js has loaded, so it lives here. */
function whoAmI(){ return (SHARED.on&&SHARED.actor)||ME||'somebody'; }
function whoAmIHere(){
  if(SHARED.on && SHARED.actor) return SHARED.actor;
  if(ME) return ME;
  var n=prompt('Your name, so confirmations carry it:\n'+PEOPLE.slice(1).join(', '),'');
  if(n&&n.trim()){ ME=n.trim(); try{ localStorage.setItem('nao.board.me',ME); }catch(e){} }
  return ME;
}

/* The Weave board read outreach numbers from its funding register. NAO has none, so the
   rail shows the Done scoreboard and the repo line only. */
var OUTREACH=null, OUTREACH_ERR='';
function loadDash(){}


var view='board', who='*', priAll=false;
var SCORE={};   /* which people's finished work is open on the scoreboard */
var EDITON='';  /* the card whose edit pane is open, so a redraw does not shut it */
var CARDOPEN={}; /* cards someone opened stay open through a redraw (Alex: edit many details in a row) */
var EDITFOLD=''; /* and which part of that pane is unfolded */
/* Owners. Older rows carry a single `owner` string; new ones carry an `owners` array.
   Read through here and both shapes behave the same. */
function ownersOf(t){
  if(t.owners&&t.owners.length) return t.owners.slice();
  return (t.owner&&t.owner!=='unassigned')? [t.owner] : [];
}
var TEAM=CORE.slice();
/* Everyone on a task does not mean five people each doing a fifth of it. It means the thing
   needs the team to settle it, which is a different kind of work and reads differently. */
function allOn(list){
  return !!list && list.length===TEAM.length && TEAM.every(function(n){ return list.indexOf(n)>=0; });
}
function isWholeTeam(t){
  var o=ownersOf(t);
  return o.length===TEAM.length && TEAM.every(function(n){ return o.indexOf(n)>=0; });
}
function ownerText(t){ var o=ownersOf(t);
  if(!o.length) return 'nobody';
  if(isWholeTeam(t)) return 'the whole team';
  if(o.length===1) return o[0];
  return o.slice(0,-1).join(', ')+' and '+o[o.length-1];
}
function setOwners(t,list){
  t.owners=list.slice();
  t.owner=list.length===1?list[0]:(list.length?list[0]:'unassigned');
}
/* How long will it take? A short ladder rather than a number field: people give an
   honest size in one click, and refuse to give a false one in a date picker. */
var SIZES=[[0.25,'2 hours'],[1,'a day'],[3,'3 days'],[7,'a week'],[14,'2 weeks'],[30,'a month']];
function estText(d){
  if(!d) return '';
  for(var i=0;i<SIZES.length;i++) if(SIZES[i][0]===d) return SIZES[i][1];
  return d+' days';
}
function addDays(d,n){ var x=new Date(String(d).slice(0,10)+'T00:00:00Z'); x.setUTCDate(x.getUTCDate()+Math.max(1,Math.ceil(n))); return x.toISOString().slice(0,10); }

/* Projected dates for work with no fixed dates: it starts when the last thing it is
   waiting on finishes, and runs for as long as somebody estimated. Depth-capped so a
   dependency loop cannot hang the page. */
function projStart(t,depth){
  if(t.start) return t.start;
  depth=depth||0; if(depth>12) return TODAY;
  var d=TODAY;
  blockersOf(t).forEach(function(x){ var e=projEnd(x,depth+1); if(e>d) d=e; });
  return d;
}
function projEnd(t,depth){
  if(t.end) return t.end;
  return addDays(projStart(t,depth), t.est||5);
}
function isProjected(t){ return !t.start||!t.end; }
/* A window far longer than the estimate is usually a placeholder nobody revisited. */
function overlong(t){
  if(!t.est||!t.start||!t.end) return 0;
  var span=days(t.start,t.end);
  return span > Math.max(7, t.est*3) ? span : 0;
}
/* A card being edited stays on screen even when the edit takes it out of the view (Alex
   handed one of Jay's tasks to Ruben while showing Jay, and it vanished mid-edit). */
function mine(t){ return (!t.triage && t.id===EDITON) || mine0(t); }
/* The call a board task was taken from, if it came from a transcript. */
function callOf(id){
  for(var i=0;i<INTAKE.length;i++){ var ts=INTAKE[i].tasks||[];
    for(var j=0;j<ts.length;j++) if(ts[j].id===id) return INTAKE[i]; }
  return null;
}
function mine0(t){
  if(t.triage) return false;              /* not in the pipeline until somebody says so */
  if(GROUPS[who]) return ownersOf(t).some(function(n){ return GROUPS[who].indexOf(n)>=0; });
  return who==='*'||ownersOf(t).indexOf(who)>=0||(who==='unassigned'&&!ownersOf(t).length);
}
var TRANSCRIPTS=D.transcripts||[];
/* Jay: the priority list should be things directly mentioned in meetings and transcribed as
   priorities. So a task is a priority if somebody called it one on a recorded call, or if a
   person marked it by hand. Kind is left out of it: ticking a task done used to lose the
   priority, because kind was doing two jobs. */
function saidOnACall(t){
  if(t.meet && t.meet.date) return true;
  return (t.notes||[]).some(function(k){ return TRANSCRIPTS.indexOf(k)>=0; });
}
function priReason(t){
  /* Say who, when a person put it there themselves. Otherwise name the call, which is better
     information than "somebody": a task can carry the flag from an undo without anybody
     having claimed it. */
  if(t.pri===true && t.priBy) return 'made a priority by '+t.priBy+(t.priOn?' on '+dateWords(t.priOn):'');
  var k=(t.notes||[]).filter(function(x){ return TRANSCRIPTS.indexOf(x)>=0; })[0];
  if(k && NOTES[k]) return 'called a priority on '+NOTES[k].label;
  if(t.meet && t.meet.title) return 'said on '+t.meet.title;
  if(t.pri===true) return 'marked a priority by hand';
  return '';
}
/* Alex, 21 Nov: she marked a task a priority and it showed nowhere, because the band only
   showed tasks she was on. Whoever marks a priority now sees it in their own band too. */
function priMine(t){ return mine(t) || (!t.triage && who!=='*' && t.pri===true && t.priBy===who); }
function isPriority(t){
  if(t.done) return false;
  if(t.pri===true) return true;
  if(t.pri===false) return false;
  return (t.kind==='blocking'||t.kind==='gated') && saidOnACall(t);
}
/* Which phases are open on the board, remembered per person per browser. */
var SECOPEN={}; try{ SECOPEN=JSON.parse(localStorage.getItem('nao.sections.v1')||'{}'); }catch(e){}
function secSave(){ try{ localStorage.setItem('nao.sections.v1',JSON.stringify(SECOPEN)); }catch(e){} }
function chip(cls,txt,title){ return '<span class="chip '+cls+'"'+(title?' title="'+esc(title)+'"':'')+'>'+esc(txt)+'</span>'; }
function kindChip(t){ var c=t.done?'green':(t.kind==='blocking'||t.kind==='gated'?'red':(t.kind==='craft'?'grey':'amber'));
  return chip(c, t.chip||t.kind); }
function laneChip(t){ if(!t.lane||!LANES[t.lane]) return '';
  var L=LANES[t.lane]; return chip(L[2],L[0],L[1]); }
function srcChip(t){
  if(t.source==='ai') return t.checkedBy
    ? chip('aiok','tool, checked by '+t.checkedBy+(t.checkedOn?' '+t.checkedOn:''),'a tool proposed this and a person checked it')
    : chip('ai','tool suggestion, unchecked','nobody has checked this yet');
  if(t.source==='vault') return chip('vault','from the vault');
  return '';
}
/* One slim row of buttons instead of three stacked panels. Nothing opens until
   somebody asks for it, so the priority tasks are the first thing on the page. */
function updateStrip(){
  /* All that is left of the old chip strip: the count on the AI/Transcribed Tasks button.
     Jay, 12 September: the two bare number buttons under the who-filter were never asked
     for. They opened a drawer of unchecked suggestions and a tool list, both of which now
     have their own place. */
  if(window.naoPaintTriage) window.naoPaintTriage();
}
/* Who owns this, stated plainly, with the two things you actually want to do about it:
   take it yourself, or hand it to somebody. Nothing here needs the edit controls. */
function assignBlock(t){
  var o=ownersOf(t);
  return '<div class="assign'+(o.length?'':' none')+'">'+
    '<span class="lb">Assigned to</span>'+
    '<b>'+(o.length?esc(ownerText(t)):'nobody yet')+'</b>'+
    (t.done?'' :
      (o.length?'' : '<button type="button" class="mini take" data-take="'+t.id+'">Take it</button>')+
      '<button type="button" class="mini assignb" data-assignopen="'+t.id+'" aria-expanded="false">'+
        (o.length?'Reassign':'Assign to someone')+'</button>')+
    '<div class="owners assignlist" hidden>'+
      PEOPLE.filter(function(p){ return p!=='unassigned'; }).map(function(p){
        var on=o.indexOf(p)>=0;
        return '<button type="button" class="own'+(on?' on':'')+'" data-own="'+p+
          '" aria-pressed="'+on+'">'+esc(p)+'</button>'; }).join('')+
    '</div></div>';
}
/* Where a task came from, in words. A task here comes from the team's own action list in the
   repo, from Jay's own list, from a transcript somebody decided to harvest, or from the board. */
/* Tree, 3 Dec: "I often have the impulse to add a note or question to a task." A short
   thread on each task, newest last, written by whoever is signed in. */
function alertSay(box,msg){ var p=document.createElement('p'); p.className='wvnote'; p.textContent=msg; box.parentNode.after(p); }
function talkBlock(t){
  var lines=(t.talk||[]).slice().sort(function(a,b){ return (a.n||0)-(b.n||0); });
  return '<div class="talk"><span class="lb">Notes and questions</span>'+
    (lines.length?'<ul>'+lines.map(function(x){ return '<li><b>'+esc(x.by||'')+'</b> <span class="w">'+
      esc(x.on?dateWords(x.on):'')+(x.edited?' (edited)':'')+'</span>'+
      (x.by&&x.by===whoAmI()?' <button type="button" class="mini" data-resay="'+t.id+'" data-n="'+x.n+'">Edit</button>'+
        ' <button type="button" class="mini del" data-unsay="'+t.id+'" data-n="'+x.n+'">Delete</button>':'')+
      '<br>'+linky(x.text||'')+'</li>'; }).join('')+'</ul>':'')+
    '<div class="talkadd"><textarea rows="2" data-talkin="'+t.id+'" aria-label="add a note or question" '+
      'placeholder="Add a note or a question"></textarea>'+
    '<button type="button" class="mini" data-say="'+t.id+'">Add</button></div></div>';
}
function saidBy(t){
  var who='';
  if(t.source==='repo') who='the team\u2019s action list (0.5 Action Items)'+(t.date?', '+dateWords(t.date):'')+
    (t.ownerRaw && ownersOf(t).join(' + ')!==t.ownerRaw ? '. Named there: '+t.ownerRaw : '');
  else if(t.source==='jay') who='Jay\u2019s own list (Signal, email and calls)'+(t.date?', '+dateWords(t.date):'');
  else if(t.source==='transcript') who='a transcript in the repo, kept for harvesting';
  else if(t.addedBy) who=t.addedBy+', on this board'+(t.createdAt?', '+dateWords(t.createdAt):'');
  if(!who) return '';
  return '<p class="said"><span class="lb">Raised by</span>'+esc(who)+'</p>';
}
/* Phase edits live alongside the task edits: a name, your own dates instead of the
   ones the tasks imply, and which tasks belong. */
var PSTORE='nao.phases.v1';
var PEDIT={}; try{ PEDIT=JSON.parse(localStorage.getItem(PSTORE)||'{}'); }catch(e){}
function psave(){ try{ localStorage.setItem(PSTORE,JSON.stringify(PEDIT)); }catch(e){} syncPhases(); }
function pe(id){ return PEDIT[id]||(PEDIT[id]={}); }
function phaseName(p){ return (PEDIT[p.id]&&PEDIT[p.id].name)||p.name; }
/* Make one, here, now, because the task in front of you does not fit the eleven we have. */
/* Task categories are the board's columns. The seven built in can be joined by more:
   "Add a new category" in a task's column picker, or the button beside the grouping. */
function addTrackLocal(id, name){
  if(!id||!name) return;
  var t=trackOf(id);
  if(t){ t.name=name; COLUMNS.forEach(function(c){ if(c.id===id) c.label=name; }); return; }
  TRACKS.push({id:id, name:name});
  COLUMNS.push({id:id, label:name, sub:'', tracks:[id]});
}
function newCategory(then){
  var name=prompt('Name the new category (it becomes a column for everyone):');
  name=(name||'').trim(); if(!name){ render(); return; }
  var id='c'+Date.now().toString(36);
  addTrackLocal(id, name);
  wvFetch('/api/nao-board',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'track', id:id, fields:{name:name}})})
    .then(function(r){ return r.json(); })
    .then(function(j){ if(j&&j.error) throw new Error(j.error); })
    .catch(function(e){ SHARED.err='category not saved: '+((e&&e.message)||'no answer'); paintShared(); });
  if(then) then(id);
  render();
}
document.addEventListener('click',function(e){ if(e.target.closest&&e.target.closest('#addcat')) newCategory(); });
/* Jay, 3 Dec: a new category can be made right where a task is being added, too. */
document.addEventListener('change',function(e){
  var sel=e.target; if(!sel.classList||!sel.classList.contains('atrack')||sel.value!=='__newtrack') return;
  sel.value='';
  newCategory(function(id){
    var o=document.createElement('option'); o.value=id; o.textContent=trackOf(id)?trackOf(id).name:id;
    sel.insertBefore(o, sel.lastElementChild); sel.value=id;
  });
});
/* A year this board could mean: anything typed half way is ignored until it is whole. */
function realDate(v){ var y=parseInt(String(v).slice(0,4),10); return /^\d{4}-\d{2}-\d{2}$/.test(v) && y>=2020 && y<=2100; }
/* Save at once, but redraw only when the person leaves the box, so typing is never cut off. */
function redrawAfter(el){ el._redraw=true; }
document.addEventListener('focusout',function(e){
  var el=e.target; if(!el||!el._redraw) return;
  el._redraw=false; setTimeout(render,0);
});
function makePhase(name, what){
  name=(name||'').trim(); if(!name) return null;
  var id='p'+Date.now().toString(36);
  PHASES.push({id:id, name:name, what:what||'Made on the board.',
               pages:[], notes:[], tasks:[], after:[], made:true});
  var e=pe(id); e.name=name; e.what=what||''; e.made=true;
  psave();
  return id;
}
/* Tasks arrive from the server with dates but no phase. A task belongs to the phase its due
   date (or start) falls in. Open work dated before the first phase is current backlog and sits
   in the first; finished work from before then sits in none. Anyone can still move a task by
   hand, and a hand placement wins over the dates. */
function phaseWindow(p){
  var e=PEDIT[p.id]||{};
  return {start:e.start||p.start||'', end:e.end||p.end||''};
}
function placedByHand(id){
  for(var i=0;i<PHASES.length;i++){
    var e=PEDIT[PHASES[i].id];
    if(e && e.add && e.add.indexOf(id)>=0 && !phaseGone(PHASES[i].id)) return PHASES[i].id;
  }
  return '';
}
function autoPhase(t){
  if(t.triage) return '';
  var live=livePhases().filter(function(q){ var w=phaseWindow(q); return w.start&&w.end; })
    .sort(function(a,b){ return phaseWindow(a).start.localeCompare(phaseWindow(b).start); });
  if(!live.length) return '';
  var d=t.end||t.start||'';
  /* Alex, 25 Nov: undated tasks all landed in the first phase. Without a date there is
     nothing to place them by, so they wait under "Not in any phase". */
  if(!d) return '';
  if(d<phaseWindow(live[0]).start) return t.done?'':live[0].id;
  for(var i=0;i<live.length;i++){ if(d<=phaseWindow(live[i]).end) return live[i].id; }
  return '';
}
function phaseTasks(p){
  var e=PEDIT[p.id]||{}, drop=e.drop||[], add=e.add||[];
  var ids=(p.tasks||[]).filter(function(x){ return drop.indexOf(x)<0; }).concat(add);
  TASKS.forEach(function(t){
    if(drop.indexOf(t.id)>=0 || placedByHand(t.id)) return;
    if(autoPhase(t)===p.id) ids.push(t.id);
  });
  var seen={};
  return ids.filter(function(x){ if(seen[x]) return false; seen[x]=1; return true; })
            .map(taskById).filter(Boolean);
}
function phaseGone(id){ return !!(PEDIT[id] && PEDIT[id].deleted); }
function livePhases(){ return PHASES.filter(function(q){ return !phaseGone(q.id); }); }
function phaseOf(id){
  var live=livePhases();
  for(var i=0;i<live.length;i++)
    if(phaseTasks(live[i]).some(function(t){ return t.id===id; })) return live[i];
  return null;
}
/* A deleted phase can come straight back. */
function showPhaseUndo(id){
  var host=document.getElementById('planview'); if(!host) return;
  var el=document.getElementById('pundo');
  if(!el){
    el=document.createElement('p'); el.id='pundo'; el.className='addsaid';
    host.insertBefore(el, host.querySelector('.pnwrapouter'));
  }
  var q=PHASES.filter(function(x){ return x.id===id; })[0];
  el.hidden=false;
  el.innerHTML='Deleted <b>'+esc(q?phaseName(q):id)+'</b> from the plan. '+
    '<button type="button" class="mini" data-pundo="'+id+'">Undo</button>';
  clearTimeout(el._t); el._t=setTimeout(function(){ el.hidden=true; }, 15000);
}
function looseTasks(){
  return TASKS.filter(function(t){ return !t.triage && !phaseOf(t.id); });
}
function dateWords(d){
  if(!d) return '';
  var x=new Date(d);
  return x.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
}
