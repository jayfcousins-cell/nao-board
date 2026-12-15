/* "Sort tasks with me": size each task (sand, pebble, rock) and split the big ones. */
/* ---------------------------------------------------------------- Sort tasks with me
   Jay, 3 Dec: the tasks are not the same size, a big rock beside a grain of sand. Size rides
   on the estimate the cards already keep (est, in days), so nothing new is stored:
   sand = up to a day, pebble = a few days to a week, rock = two weeks or more.
   Splitting a rock adds its pebbles as ordinary tasks, and the rock waits on them (after). */
var GRAIN=[['sand',0.25,'Grain of sand','an hour or two, up to a day'],
           ['pebble',3,'Pebble','a few days, up to a week'],
           ['rock',14,'Big rock','weeks of work: best broken into pebbles']];
function grainOf(t){ if(!t||!t.est) return ''; return t.est<=1?'sand':(t.est<=7?'pebble':'rock'); }
var SORT={list:[], i:0, said:''};
function sortList(){
  var scope=document.getElementById('so-scope').value, unsized=document.getElementById('so-unsized').checked;
  var open=TASKS.filter(function(t){ return !t.done && !t.triage && !t.deleted; });
  if(scope==='mine') open=open.filter(mine0);
  if(scope==='block') open=open.filter(function(t){ return isPriority(t)||t.kind==='blocking'||t.kind==='gated'; });
  if(unsized) open=open.filter(function(t){ return !t.est; });
  var rank=function(t){ return (t.kind==='blocking'||t.kind==='gated'?0:2)+(isPriority(t)?0:1); };
  return open.sort(function(a,b){ return rank(a)-rank(b) || String(a.end||a.start||'9').localeCompare(String(b.end||b.start||'9')); })
             .map(function(t){ return t.id; });
}
function sortTouch(t, said){
  t.checkedBy=whoAmI(); t.checkedOn=TODAY;
  save(); render(); SORT.said=said; paintSort();
}
function placeIn(t, pid){
  livePhases().forEach(function(p){
    var ed=pe(p.id);
    ed.add=(ed.add||[]).filter(function(x){ return x!==t.id; });
    if(p.id===pid) ed.drop=(ed.drop||[]).filter(function(x){ return x!==t.id; });
    else if(autoPhase(t)===p.id && (ed.drop||[]).indexOf(t.id)<0) ed.drop=(ed.drop||[]).concat([t.id]);
  });
  if(pid){ var e2=pe(pid); e2.add=(e2.add||[]).concat([t.id]); }
  psave();
}
function paintSort(){
  var body=document.getElementById('so-body'), n=SORT.list.length;
  document.getElementById('so-count').textContent = n ? (SORT.i+1)+' of '+n : 'Nothing left here';
  document.getElementById('so-prev').disabled = SORT.i<=0;
  document.getElementById('so-next').textContent = SORT.i>=n-1 ? 'Finish' : 'Next';
  var t=n?taskById(SORT.list[SORT.i]):null;
  if(!t){ body.innerHTML='<p class="so-m">Every task in this view has a size. Choose another view above, or untick "only ones not sized yet".</p>'; return; }
  var g=grainOf(t), owns=ownersOf(t), ph=phaseOf(t.id), call=callOf(t.id), tr=trackOf(t.track);
  var waits=(t.after||[]).map(taskById).filter(Boolean);
  var meta=[];
  meta.push(owns.length ? 'With '+owns.join(', ') : 'Nobody holds it yet');
  if(t.addedBy) meta.push('added by '+t.addedBy+(t.createdAt?' on '+t.createdAt:''));
  if(tr) meta.push('category: '+tr.name);
  if(t.kind==='blocking'||t.kind==='gated') meta.push('others are waiting on it');
  if(isPriority(t)) meta.push('a priority'+(t.priBy?' for '+t.priBy:''));
  if(t.end) meta.push('due '+t.end);
  if(call) meta.push('from the call "'+(call.title||'')+'"');
  body.innerHTML=
    '<h2 class="so-t" id="so-title">'+esc(t.t)+'</h2>'+
    (t.m?'<p class="so-m">'+esc(t.m)+'</p>':'')+
    '<p class="so-meta">'+esc(meta.join(' · '))+
      (t.url?' · <a href="'+esc(t.url)+'" target="_blank" rel="noopener">where it came from</a>':'')+
      (waits.length?'<br>Waits on: '+waits.map(function(w){ return esc(w.t)+(w.done?' (done)':''); }).join('; '):'')+'</p>'+
    '<h3>How big is it?</h3><div class="so-row">'+GRAIN.map(function(z){
      return '<button type="button" class="so-size'+(g===z[0]?' on':'')+'" data-grain="'+z[0]+'" aria-pressed="'+(g===z[0])+'"><b>'+z[2]+'</b>'+z[3]+'</button>'; }).join('')+'</div>'+
    (g==='rock'?'<h3>Break it into pebbles</h3><textarea id="so-split" rows="4" placeholder="One step per line. Each becomes its own task, and this one waits on them."></textarea>'+
      '<p class="so-row"><button type="button" class="mini" id="so-dosplit">Add these steps</button></p>':'')+
    '<h3>Say it in your own words</h3><input type="text" id="so-words" value="'+esc(t.t)+'" aria-label="the task in plain words">'+
    '<p class="so-row"><button type="button" class="mini" id="so-saveword">Save the new words</button>'+
      '<button type="button" class="mini" id="so-ask">I do not understand it: ask '+esc(t.addedBy||'the team')+'</button></p>'+
    '<h3>Who holds it?</h3><div class="so-row">'+PEOPLE.filter(function(p){ return p!=='unassigned'; }).map(function(p){
      var on=owns.indexOf(p)>=0;
      return '<button type="button" class="so-who'+(on?' on':'')+'" data-sowho="'+esc(p)+'" aria-pressed="'+on+'">'+esc(p)+'</button>'; }).join('')+'</div>'+
    '<h3>Which phase?</h3><select id="so-phase" aria-label="which phase"><option value="">No phase</option>'+
      livePhases().map(function(q){ return '<option value="'+q.id+'"'+(ph&&ph.id===q.id?' selected':'')+'>'+esc(phaseName(q))+'</option>'; }).join('')+'</select>'+
    '<h3>Or close it</h3><p class="so-row so-acts"><button type="button" class="mini" id="so-done">It is done</button>'+
      '<button type="button" class="mini" id="so-drop">Not needed: take it off the board</button></p>'+
    '<p class="so-saved" role="status">'+esc(SORT.said||'')+'</p>';
  SORT.said='';
}
function openSort(){
  SORT.list=sortList(); SORT.i=0; SORT.said='';
  paintSort();
  var d=document.getElementById('sorter'); if(!d.open) d.showModal();
}
document.getElementById('sortbtn').addEventListener('click', openSort);
document.getElementById('so-scope').addEventListener('change', openSort);
document.getElementById('so-unsized').addEventListener('change', openSort);
document.getElementById('so-close').addEventListener('click', function(){ document.getElementById('sorter').close(); });
document.getElementById('so-prev').addEventListener('click', function(){ if(SORT.i>0){ SORT.i--; paintSort(); } });
document.getElementById('so-next').addEventListener('click', function(){
  if(SORT.i>=SORT.list.length-1){ document.getElementById('sorter').close(); return; }
  SORT.i++; paintSort();
});
document.getElementById('sorter').addEventListener('change', function(e){
  if(e.target.id!=='so-phase') return;
  var t=taskById(SORT.list[SORT.i]); if(!t) return;
  placeIn(t, e.target.value);
  sortTouch(t, e.target.value ? 'Moved to '+e.target.selectedOptions[0].textContent+'.' : 'Taken out of every phase.');
});
document.getElementById('sorter').addEventListener('click', function(e){
  var t=taskById(SORT.list[SORT.i]); if(!t) return;
  var b;
  if((b=e.target.closest('[data-grain]'))){
    var z=GRAIN.filter(function(x){ return x[0]===b.getAttribute('data-grain'); })[0];
    t.est=z[1]; t.estBy=whoAmI();
    sortTouch(t, 'Sized as '+z[2].toLowerCase()+'.'+(z[0]==='rock'?' You can break it into pebbles below.':''));
    return;
  }
  if((b=e.target.closest('[data-sowho]'))){
    var p=b.getAttribute('data-sowho'), o=ownersOf(t), k=o.indexOf(p);
    if(k>=0) o.splice(k,1); else o.push(p);
    t.owners=o; t.owner=o[0]||'unassigned';
    sortTouch(t, o.length ? 'Now with '+o.join(', ')+'.' : 'Nobody holds it now.');
    return;
  }
  if(e.target.id==='so-saveword'){
    var w=(document.getElementById('so-words').value||'').trim();
    if(!w||w===t.t) return;
    t.m=('Before '+whoAmI()+' reworded it on '+TODAY+': '+t.t+(t.m?'\n\n'+t.m:'')).slice(0,4000);
    t.t=w.slice(0,300);
    sortTouch(t, 'Saved the new words. The old ones are kept in the detail.');
    return;
  }
  if(e.target.id==='so-ask'){
    var q=whoAmI()+', '+TODAY+': I do not understand this one. What does done look like?';
    if((t.m||'').indexOf(q)>=0) return;
    t.m=((t.m?t.m+'\n\n':'')+q).slice(0,4000);
    t.chip='needs clearer words';
    sortTouch(t, 'Your question is on the task for '+(t.addedBy||'the team')+' to answer.');
    return;
  }
  if(e.target.id==='so-dosplit'){
    var lines=(document.getElementById('so-split').value||'').split('\n').map(function(s){ return s.trim(); }).filter(Boolean).slice(0,12);
    if(!lines.length){ document.getElementById('so-split').focus(); return; }
    var ids=[], base=Date.now();
    lines.forEach(function(s, k){
      var nid='u'+(base+k).toString(36);
      TASKS.push({id:nid, t:s.slice(0,300), m:'A pebble of "'+t.t+'".', owner:ownersOf(t)[0]||'unassigned',
        owners:ownersOf(t), track:t.track, kind:'needed', chip:'added by hand', source:'human',
        notes:[], tools:[], est:3, estBy:whoAmI(), end:t.end||''});
      ids.push(nid);
    });
    var ph=phaseOf(t.id);
    if(ph){ var ed=pe(ph.id); ed.add=(ed.add||[]).concat(ids); psave(); }
    t.after=(t.after||[]).concat(ids).slice(0,20);
    sortTouch(t, 'Added '+ids.length+' pebble'+(ids.length>1?'s':'')+'. This rock now waits on them.');
    return;
  }
  if(e.target.id==='so-done'){
    t.done=true; t.chip='done';
    SORT.list.splice(SORT.i,1); if(SORT.i>=SORT.list.length) SORT.i=Math.max(0,SORT.list.length-1);
    sortTouch(t, 'Marked done: "'+t.t+'".');
    return;
  }
  if(e.target.id==='so-drop'){
    var gone=t.t, id=t.id;
    TASKS=TASKS.filter(function(x){ return x.id!==id; }); forget(id);
    SORT.list.splice(SORT.i,1); if(SORT.i>=SORT.list.length) SORT.i=Math.max(0,SORT.list.length-1);
    save(); render(); SORT.said='Took "'+gone+'" off the board. It is kept in the record.'; paintSort();
    return;
  }
});


