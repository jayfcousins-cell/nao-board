/* Attaching notes and links, "waits on", and the board's event handlers. Ends with the first draw. */
/* ---------------- attach and waits-on ---------------- */
var attachFor=null, waitsFor=null;
function openAttach(id){ attachFor=id; var t=taskById(id);
  vaultReady().then(searchVault);
  document.getElementById('attachTitle').textContent=t?t.t:'';
  document.getElementById('attachq').value=t?t.t:'';
  document.getElementById('attach').hidden=false; searchVault(); }
/* Jay searched for an assessment and for GIN and got a page of assessments and no GIN.
   Three faults compounded. A word matched anywhere inside another, so "gin" hit begin,
   origin and engine in 467 notes. Every word weighed the same, so the common one buried
   the rare one. And the GIN brief never says GIN in its title or its first lines, so the
   index could not see it at all.

   Now a word has to be a whole word or the start of one; rare words count for more than
   common ones; each note's initials and acronyms (k) are searched too; and the best note
   for every word you typed is guaranteed a place, so no word is silently ignored. */
function vaultSearch(query, limit){
  limit=limit||8;
  var words=String(query||'').toLowerCase().replace(/[^a-z0-9 ]+/g,' ')
    .split(/\s+/).filter(function(w){ return w.length>1 && STOP.indexOf(w)<0; });
  words=words.filter(function(w,i){ return words.indexOf(w)===i; });
  if(!words.length) return [];
  var starts=words.map(function(w){ return new RegExp('(^|[^a-z0-9])'+w); });
  var df=words.map(function(){ return 0; }), found=[];
  for(var i=0;i<VAULT.length;i++){
    var n=VAULT[i], hay=n.s||n.t.toLowerCase(), key=' '+(n.k||'')+' ', title=n.t.toLowerCase(), hit=null;
    for(var j=0;j<words.length;j++){
      var inKey=key.indexOf(' '+words[j]+' ')>=0;
      if(!inKey && !starts[j].test(hay)) continue;
      df[j]++;
      (hit=hit||{})[j]={title:starts[j].test(title), key:inKey};
    }
    if(hit) found.push({n:n, h:hit});
  }
  var N=VAULT.length||1;
  var weight=df.map(function(d){ return Math.log(1+N/(d||1)); });
  var scored=found.map(function(x){
    var s=0, matched=0;
    Object.keys(x.h).forEach(function(j){
      matched++;
      s+=weight[j]*(1+(x.h[j].title?2:0)+(x.h[j].key?3:0));
    });
    if(words.length>1 && matched===words.length) s*=1.5;   /* has everything you asked for */
    return {n:x.n, s:s, h:x.h};
  }).sort(function(a,b){ return b.s-a.s || a.n.t.length-b.n.t.length; });
  var out=[], taken={};
  words.forEach(function(w,j){
    for(var k=0;k<scored.length;k++){
      if(!scored[k].h[j]) continue;
      if(!taken[scored[k].n.p]){ taken[scored[k].n.p]=1; out.push(scored[k]); }
      break;
    }
  });
  for(var k=0;k<scored.length && out.length<limit;k++){
    if(!taken[scored[k].n.p]){ taken[scored[k].n.p]=1; out.push(scored[k]); }
  }
  return out.sort(function(a,b){ return b.s-a.s; }).slice(0,limit);
}
var STOP=['the','and','for','with','that','this','from','into','out','put','get','our','are',
          'was','has','have','been','will','not','但','all','any','one','two','new','who',
          'what','when','how','why','its','it','a','of','to','on','in','is','as','by','we'];
function searchVault(){
  var t=taskById(attachFor)||{notes:[]};
  var hits=vaultSearch(document.getElementById('attachq').value, 14);
  document.getElementById('attachres').innerHTML = hits.length ? hits.map(function(h){
    var on=(t.notes||[]).indexOf(h.n.p)>=0;
    return '<label class="hit"><input type="checkbox" data-p="'+esc(h.n.p)+'"'+(on?' checked':'')+'>'+
      '<span>'+esc(h.n.t)+'<br><i>'+esc(h.n.p.split('/').slice(0,-1).join('/'))+'</i></span></label>'; }).join('')
    : '<p class="empty">'+(!VAULT.length?'Loading the notes in the repo…':'Nothing matches.')+'</p>';
  if(VAULTWAIT) document.getElementById('attachres').insertAdjacentHTML('beforeend',
    '<p class="wvnote">'+VAULTWAIT+' newer notes are still being read and can only be found by title for now.</p>');
}
function openWaits(id){ waitsFor=id; var t=taskById(id);
  document.getElementById('waitsTitle').textContent=t?t.t:'';
  document.getElementById('waitsres').innerHTML=TASKS.filter(function(x){return x.id!==id;}).map(function(x){
    var on=(t.after||[]).indexOf(x.id)>=0, tr=trackOf(x.track);
    return '<label class="hit"><input type="checkbox" data-id="'+x.id+'"'+(on?' checked':'')+'>'+
      '<span>'+esc(x.t)+'<br><i>'+esc(tr?tr.name:'')+(x.done?' · done':'')+'</i></span></label>'; }).join('');
  document.getElementById('waits').hidden=false; }

document.addEventListener('click',function(e){
  var b;
  if((b=e.target.closest('[data-pritoggle]'))){
    var pt=taskById(b.getAttribute('data-pritoggle'));
    if(pt){
      var now=!isPriority(pt);
      pt.pri=now;
      pt.priBy=(SHARED.on&&SHARED.actor)||ME||'somebody';
      pt.priOn=TODAY;
      save(); render();
      var say2=document.getElementById('addsaid');
      if(say2){
        say2.hidden=false;
        say2.innerHTML=(now?'<b>'+esc(pt.t)+'</b> is now a priority'+priWord(pt.id):'<b>'+esc(pt.t)+'</b> is no longer a priority.');
        clearTimeout(say2._t); say2._t=setTimeout(function(){ say2.hidden=true; }, 12000);
      }
    }
    return; }
  if((b=e.target.closest('[data-say]'))){
    var sid=b.getAttribute('data-say'), st2=taskById(sid);
    var box=document.querySelector('[data-talkin="'+sid+'"]');
    var said=box&&box.value.trim();
    if(!st2||!said) return;
    if(!signedIn()){ alertSay(box,'Sign in to add a note.'); return; }
    st2.talk=(st2.talk||[]).concat([{by:(SHARED.actor||ME||'you'), on:TODAY, text:said, n:Date.now()}]);
    CARDOPEN[sid]=true; box.value=''; render();
    pushChange({action:'say', id:sid, text:said}).then(function(j){
      if(j&&j.task&&j.task.talk){ st2.talk=j.task.talk; render(); }
    });
    return; }
  if((b=e.target.closest('[data-resay],[data-unsay]'))){
    var del=b.hasAttribute('data-unsay'), rid=b.getAttribute(del?'data-unsay':'data-resay'), rt=taskById(rid), rn=+b.getAttribute('data-n');
    var old=rt&&(rt.talk||[]).filter(function(x){ return x.n===rn; })[0]; if(!old) return;
    var nt='';
    if(del){ if(!confirm('Delete this note?')) return; }
    else { nt=(prompt('Change your note:', old.text||'')||'').trim(); if(!nt||nt===old.text) return; }
    rt.talk=del?rt.talk.filter(function(x){ return x.n!==rn; })
               :rt.talk.map(function(x){ return x.n===rn?Object.assign({},x,{text:nt,edited:TODAY}):x; });
    CARDOPEN[rid]=true; render();
    pushChange(del?{action:'unsay', id:rid, n:rn}:{action:'resay', id:rid, n:rn, text:nt}).then(function(j){
      if(j&&j.task){ rt.talk=j.task.talk||[]; render(); }
    });
    return; }
  if((b=e.target.closest('[data-doing]'))){
    var dt=taskById(b.getAttribute('data-doing'));
    if(dt){ dt.doing=!dt.doing; dt.doingOn=dt.doing?TODAY:''; save(); render(); }
    return; }
  if((b=e.target.closest('[data-showeveryone]'))){
    var ws3=document.getElementById('whosel');
    if(ws3){ ws3.value='*'; ws3.dispatchEvent(new Event('change',{bubbles:true})); }
    return; }
  if((b=e.target.closest('[data-adv]'))){
    var at=taskById(b.getAttribute('data-adv'));
    if(at){
      if(!at.done){ at._chip=at.chip; at.done=true; at.chip='done'; }
      save(); render();
      var aph=phaseOf(at.id);
      openAdd('Review '+at.t, {
        phase: aph?aph.id:'',
        after: [at.id],
        detail: 'Raised by advancing "'+at.t+'", which '+(ME||'someone')+' finished'+
                (TODAY?' on '+TODAY:'')+'. Say what good looks like and who signs it off.',
        chip: 'waiting on review',
        kind: 'needed'
      });
    }
    return; }
  if((b=e.target.closest('[data-toggle]'))){ var t=taskById(b.getAttribute('data-toggle'));
    var justFinished=false;
    if(t){
      if(!t.done){
        t._chip=t.chip; t._kind=t.kind; t._wasPri=isPriority(t); t.done=true; t.chip='done';
        justFinished=true;
        /* Open the row it lands in, for everyone credited with it. Otherwise the card leaves
           the board and all you get is a number going up beside a closed name. */
        var fin=ownersOf(t);
        if(fin.length) fin.forEach(function(o){ SCORE[o]=true; });
        else SCORE['nobody owned these']=true;
      }
      else {
        /* Undo. The stash only exists if this browser was the one that ticked it, and a
           task ticked yesterday or on somebody else's machine has none, so kind was left
           reading "done" and the card came back still labelled done. Undo now always puts
           a real kind and a real label back. */
        t.done=false;
        if(t._kind && t._kind!=='done') t.kind=t._kind;
        else if(t.kind==='done' || !t.kind) t.kind='needed';
        var back=t._chip;
        if(back===undefined || back==='done'){
          var k=KINDS.filter(function(x){ return x[0]===t.kind; })[0];
          back = k ? k[1] : 'back on the board';
        }
        t.chip=back;
        /* Jay: a task that was a priority has to come back as one. Ticking it done overwrote
           the kind the band used to read, and the stash only survives in the browser that
           ticked it, so the fact is recorded instead: what a call named stays named, and
           anything taken off the band by hand stays off. */
        if(t.pri!==false && (t._wasPri || saidOnACall(t)) && !t.priBy) t.pri=true;
        delete t._chip; delete t._kind; delete t._wasPri;
        /* And say where it went, because it leaves the Done rail the moment you press it. */
        var ph=phaseOf(t.id), owns=ownersOf(t);
        var sayWhere=document.getElementById('addsaid');
        if(sayWhere){
          sayWhere.hidden=false;
          sayWhere.innerHTML='<b>'+esc(t.t)+'</b> is back on the board, in <b>'+
            esc(ph?phaseName(ph):'Not in any phase')+'</b>'+
            (owns.length?', for <b>'+esc(owns.join(' and '))+'</b>':', with nobody on it')+
            '. <button type="button" class="mini" data-see="'+t.id+'">show me</button>';
          clearTimeout(sayWhere._t);
          sayWhere._t=setTimeout(function(){ sayWhere.hidden=true; }, 12000);
        }
      }
    } save(); render(); if(justFinished) nextUp(t); return; }
  if((b=e.target.closest('[data-pnewgo]'))){
    var pid0=b.getAttribute('data-pnewgo');
    var inp=document.querySelector('.pnnew[data-pnew="'+pid0+'"]');
    var text=(inp&&inp.value||'').trim();
    if(!text) { if(inp) inp.focus(); return; }
    /* This used to make the task there and then: a title and nothing else, nobody on it,
       no dates, no priority, which is not a card anybody can act on. It opens the same form
       as Add instead, with this phase already chosen. */
    if(inp) inp.value='';
    openAdd(text, {phase: pid0});
    return; }
  if((b=e.target.closest('[data-drop]'))){
    var pid=b.getAttribute('data-p'), tid=b.getAttribute('data-drop'), ed=pe(pid);
    ed.add=(ed.add||[]).filter(function(x){ return x!==tid; });
    if((PHASES.filter(function(q){return q.id===pid;})[0].tasks||[]).indexOf(tid)>=0)
      ed.drop=(ed.drop||[]).concat([tid]);
    psave(); render(); return; }
  if((b=e.target.closest('[data-pdel]'))){
    var pdid=b.getAttribute('data-pdel'), pq=PHASES.filter(function(q){ return q.id===pdid; })[0];
    if(!pq) return;
    var pn=phaseTasks(pq).length;
    if(!confirm('Delete "'+phaseName(pq)+'" from the plan?\n\n'+
      (pn ? 'The '+pn+' task'+(pn>1?'s':'')+' in it are not deleted. They move to Not in any phase.'
          : 'There are no tasks in it.')+
      '\n\nIt can be restored from the bottom of the plan.')) return;
    pe(pdid).deleted=true;
    psave(); render(); showPhaseUndo(pdid); return; }
  if((b=e.target.closest('[data-pundo]'))){
    pe(b.getAttribute('data-pundo')).deleted=false;
    psave(); render();
    var ub=document.getElementById('pundo'); if(ub) ub.hidden=true;
    return; }
  if((b=e.target.closest('[data-preset]'))){
    var ed2=pe(b.getAttribute('data-preset'));
    delete ed2.start; delete ed2.end; psave(); render(); return; }
  if((b=e.target.closest('.pnrow'))){
    var d=document.querySelector('.pndetail[data-for="'+b.getAttribute('data-phase')+'"]');
    if(d){ d.hidden=!d.hidden; b.classList.toggle('open',!d.hidden); }
    return; }
  if((b=e.target.closest('[data-score]'))){
    var w=b.getAttribute('data-score');
    SCORE[w] = !SCORE[w];
    if(SCORE[w]){ TASKS.forEach(function(t){ if(t.done&&freshOf(t)) SEEN.ids[t.id]=t.at+'|'+t.by; });
      try{ localStorage.setItem('nao.board.seen',JSON.stringify(SEEN)); }catch(_){} }
    render(); return; }
  if((b=e.target.closest('#retrysend'))){ retryUnsent(); return; }
  if((b=e.target.closest('#priteam'))){
    var ws2=document.getElementById('whosel');
    if(ws2){ ws2.value='*'; ws2.dispatchEvent(new Event('change',{bubbles:true})); }
    return; }
  if((b=e.target.closest('[data-sectoggle]'))){
    var sid=b.getAttribute('data-sectoggle');
    SECOPEN[sid] = !(SECOPEN.hasOwnProperty(sid) ? SECOPEN[sid] : true);
    secSave(); render();
    var again=document.querySelector('[data-sectoggle="'+sid+'"]');
    if(again) again.focus();
    return; }
  if((b=e.target.closest('[data-aownall]'))){
    addPick.owners = allOn(addPick.owners) ? [] : TEAM.slice();
    paintAddOwners(); return; }
  if((b=e.target.closest('[data-aown]'))){
    var nm=b.getAttribute('data-aown'), at=addPick.owners.indexOf(nm);
    if(at>=0) addPick.owners.splice(at,1); else addPick.owners.push(nm);
    b.classList.toggle('on', at<0); b.setAttribute('aria-pressed', String(at<0));
    paintAddOwners(); return; }
  if((b=e.target.closest('.apri'))){
    addPick.priority=!addPick.priority;
    b.classList.toggle('on',addPick.priority); b.setAttribute('aria-pressed',String(addPick.priority)); return; }
  if((b=e.target.closest('#addlink'))){
    var u=prompt('Paste a link starting https://, for a note in the NAO_Shared repo, a file in Drive, a page or a PDF.');
    var k=vaultOrLink(u);
    if(k){
      if(addAttach.indexOf(k)<0) addAttach.push(k);
      paintAttached();
      if(typeof lookForRelated==='function') lookForRelated();
    } else if(u && u.trim()){
      alert('That is not a link. It needs to start with https://');
    }
    return; }
  if((b=e.target.closest('[data-unattach]'))){
    var k=b.getAttribute('data-unattach');
    addAttach=addAttach.filter(function(x){ return x!==k; });
    paintAttached(); lookForRelated(); return; }
  if((b=e.target.closest('#addgo'))){ commitAdd(); return; }
  if((b=e.target.closest('#newphasebtn'))){
    var nm=prompt('What is this new phase called?');
    if(nm && nm.trim()){ makePhase(nm.trim(), 'Made on the board.'); render(); }
    return; }
  if((b=e.target.closest('#addcancel'))){ document.getElementById('addbox').hidden=true; return; }
  if((b=e.target.closest('[data-chips]'))){
    var rest=b.parentNode.querySelector('.rest');
    rest.hidden=!rest.hidden; b.hidden=true; return; }
  if((b=e.target.closest('[data-edittoggle]'))){
    var eid=b.getAttribute('data-edittoggle');
    EDITON = (EDITON===eid) ? '' : eid;
    EDITFOLD='';
    render(); return; }
  if((b=e.target.closest('[data-fold]'))){
    var which=b.getAttribute('data-fold');
    EDITFOLD = (EDITFOLD===which) ? '' : which;
    render(); return; }
  if((b=e.target.closest('[data-see]'))){
    var seeId=b.getAttribute('data-see');
    var bb=document.querySelector('#viewsw button[data-v="board"]');
    if(view!=='board' && bb){ bb.click(); }
    seeTask(seeId);
    return; }
  if((b=e.target.closest('[data-ok]'))){ var me=whoAmIHere(); if(!me) return;
    var t2=taskById(b.getAttribute('data-ok'));
    if(t2){ t2.checkedBy=me; t2.checkedOn=new Date().toISOString().slice(0,10); } save(); render(); return; }
  if((b=e.target.closest('[data-no]'))){ var id=b.getAttribute('data-no'), t3=taskById(id);
    if(!confirm('Remove "'+(t3?t3.t:'this')+'"? It was suggested by a tool and never confirmed.')) return;
    TASKS=TASKS.filter(function(x){return x.id!==id;}); forget(id); save(); render(); return; }
  if((b=e.target.closest('[data-popen]'))){
    var pc=b.closest('.pcard'), pb=pc.querySelector('.pbody');
    pb.hidden=!pb.hidden; pc.classList.toggle('open',!pb.hidden);
    b.classList.toggle('up',!pb.hidden); b.setAttribute('aria-label',pb.hidden?'show detail':'hide detail'); b.setAttribute('aria-expanded',String(!pb.hidden));
    return; }
  if((b=e.target.closest('.pcard .phead'))&&!e.target.closest('[data-see]')){
    var ch2=b.querySelector('[data-popen]'); if(ch2){ ch2.click(); } return; }
  if((b=e.target.closest('[data-open]'))){
    /* Both the title and the chevron open a card. Whichever was pressed, the chevron shows
       the state, so it is found and set rather than whatever happened to be clicked. */
    var card0=b.closest('.card'); if(!card0) return;
    var body=card0.querySelector('.body'); if(!body) return;
    body.hidden=!body.hidden; card0.classList.toggle('open',!body.hidden);
    CARDOPEN[card0.getAttribute('data-id')]=!body.hidden;
    var chev=card0.querySelector('button.chev[data-open]');
    if(chev){
      chev.classList.toggle('up',!body.hidden);
      chev.setAttribute('aria-label', body.hidden?'show detail':'hide detail');
      chev.setAttribute('aria-expanded', String(!body.hidden));
    }
    if(!body.hidden) card0.scrollIntoView({block:'nearest'});
    return; }
  /* Jay: clicking a task should open it. The header strip alone meant most of a card was
     dead to a press. Anything that is not itself a control now opens the card. */
  if((b=e.target.closest('.card'))&&!e.target.closest(
      'button, a, input, select, textarea, [data-toggle], .editpane, .body')){
    var ch=b.querySelector('[data-open]'); if(ch){ ch.click(); } return; }
  if((b=e.target.closest('.del'))){
    /* First click asks, second click does it. A native confirm blocks the whole page,
       and this way the question sits next to the thing being deleted. */
    var id2=b.getAttribute('data-del')||b.closest('.card').getAttribute('data-id');
    if(b.classList.contains('arm')){
      TASKS=TASKS.filter(function(x){return x.id!==id2;}); forget(id2); save(); render(); return; }
    [].slice.call(document.querySelectorAll('.del.arm')).forEach(function(x){
      x.classList.remove('arm'); x.textContent='Delete'; });
    b.classList.add('arm'); b.textContent='Delete for good?';
    clearTimeout(b._t);
    b._t=setTimeout(function(){ b.classList.remove('arm'); b.textContent='Delete'; },4000);
    return; }
  if((b=e.target.closest('[data-est]'))){
    var t9=taskById(b.closest('.card').getAttribute('data-id')); if(!t9) return;
    var v=parseFloat(b.getAttribute('data-est'));
    if(!v){ delete t9.est; delete t9.estBy; }
    else { t9.est=v; if(ME) t9.estBy=ME; }
    save(); render(); return; }
  if((b=e.target.closest('[data-take]'))){
    var me=whoAmIHere(); if(!me) return;
    var tt=taskById(b.getAttribute('data-take')); if(!tt) return;
    setOwners(tt,[me]); save(); render(); return; }
  if((b=e.target.closest('[data-assignopen]'))){
    var list=b.parentNode.querySelector('.assignlist');
    list.hidden=!list.hidden; b.setAttribute('aria-expanded',String(!list.hidden)); return; }
  if((b=e.target.closest('[data-ownall]'))){
    var t9=taskById(b.getAttribute('data-ownall')); if(!t9) return;
    setOwners(t9, isWholeTeam(t9) ? [] : TEAM.slice());
    save(); render(); backTo('[data-ownall="'+t9.id+'"]'); return; }
  if((b=e.target.closest('[data-own]'))){
    var t8=taskById(b.closest('.card').getAttribute('data-id')); if(!t8) return;
    var name=b.getAttribute('data-own'), cur=ownersOf(t8), at=cur.indexOf(name);
    if(at>=0) cur.splice(at,1); else cur.push(name);
    setOwners(t8,cur); save(); render();
    backTo('.card[data-id="'+t8.id+'"] [data-own="'+name+'"]'); return; }
  if((b=e.target.closest('.attach'))){ openAttach(b.closest('.card').getAttribute('data-id')); return; }
  if((b=e.target.closest('.waits'))){ openWaits(b.closest('.card').getAttribute('data-id')); return; }
  if(e.target.id==='attachClose'||e.target.id==='attach'){ document.getElementById('attach').hidden=true; return; }
  if(e.target.id==='waitsClose'||e.target.id==='waits'){ document.getElementById('waits').hidden=true; return; }
  if(e.target.id==='attachSave'){
    var picked=[].slice.call(document.querySelectorAll('#attachres input:checked')).map(function(i){return i.getAttribute('data-p');});
    var shown=[].slice.call(document.querySelectorAll('#attachres input[data-p]')).map(function(i){return i.getAttribute('data-p');});
    var t5=taskById(attachFor); if(t5){ t5.notes=(t5.notes||[]).filter(function(n){ return shown.indexOf(n)<0 && picked.indexOf(n)<0; }).concat(picked); }
    save(); document.getElementById('attach').hidden=true; render(); return; }
  if(e.target.id==='waitsSave'){
    var pick=[].slice.call(document.querySelectorAll('#waitsres input:checked')).map(function(i){return i.getAttribute('data-id');});
    var t6=taskById(waitsFor); if(t6) t6.after=pick;
    save(); document.getElementById('waits').hidden=true; render(); return; }
  if(e.target.closest('.det a')) return;
  if((b=e.target.closest('[data-edit]'))){
    var id3=b.closest('.card').getAttribute('data-id'), f=b.getAttribute('data-edit'), t7=taskById(id3);
    if(!t7) return; var cur=f==='t'?t7.t:(t7.m||'');
    var next=prompt(f==='t'?'Task':'Detail',cur); if(next===null) return;
    if(f==='t') t7.t=next; else t7.m=next; save(); render(); return; }
});
document.addEventListener('keydown',function(e){
  if(e.key!==' '&&e.key!=='Enter') return;
  var b=e.target.closest&&e.target.closest('.box[data-toggle]');
  if(!b) return;
  e.preventDefault(); b.click();
});
document.addEventListener('change',function(e){
  if(e.target.hasAttribute && e.target.hasAttribute('data-attach')){
    var k=e.target.getAttribute('data-attach');
    if(e.target.checked){ if(addAttach.indexOf(k)<0) addAttach.push(k); }
    else addAttach=addAttach.filter(function(x){ return x!==k; });
    paintAttached(); return;
  }
  if(e.target.classList && e.target.classList.contains('aphase')){
    var box=document.querySelector('#addbox .anewphase');
    if(box){ box.hidden = e.target.value!=='__new';
      if(!box.hidden) box.querySelector('input').focus(); }
    return;
  }
  var ps=e.target.closest('[data-pset]');
  if(ps){
    var ed=pe(ps.getAttribute('data-p')), f=ps.getAttribute('data-pset'), v=ps.value.trim();
    /* A date box says "changed" while the year is still being typed (0002, 0020, 0202...).
       Alex, 18 Nov: those half-typed years were saved and the redraw threw the cursor out. */
    if(ps.type==='date' && v && !realDate(v)) return;
    if(v) ed[f]=v; else delete ed[f];
    psave(); redrawAfter(ps); return;
  }
  var pf=e.target.closest('[data-phasefor]');
  if(pf){ var tp=taskById(pf.getAttribute('data-phasefor')); if(tp){ placeIn(tp, pf.value); render(); } return; }
  var pl=e.target.closest('[data-place]');
  if(pl && pl.value){
    var ed3=pe(pl.value), tid2=pl.getAttribute('data-place');
    ed3.add=(ed3.add||[]).concat([tid2]);
    ed3.drop=(ed3.drop||[]).filter(function(x){ return x!==tid2; });
    psave(); render(); return;
  }
  var s=e.target.closest('[data-set]'); if(!s) return;
  var t=taskById(s.closest('.card').getAttribute('data-id')); if(!t) return;
  var f=s.getAttribute('data-set');
  if(s.type==='date' && s.value && !realDate(s.value)) return;
  if(f==='track' && s.value==='__newtrack'){ newCategory(function(id){ t.track=id; save(); }); return; }
  if(f==='t'){ if(s.value.trim()) t.t=s.value.trim(); }
  else if(f==='lane') t.lane = s.value? parseInt(s.value,10) : null;
  else t[f]=s.value;
  if(f==='end'&&s.value) t.unscheduled=false;
  if(f==='kind'){ var k=KINDS.filter(function(x){return x[0]===s.value;})[0]; if(k) t.chip=k[1]; }
  save(); if(s.type==='date') redrawAfter(s); else render();
});
document.getElementById('attachq').addEventListener('input',searchVault);
var vsw=document.getElementById('viewsw');
if(vsw) vsw.addEventListener('click',function(e){
  var b=e.target.closest('button[data-v]'); if(!b) return;
  view=b.getAttribute('data-v');
  this.querySelectorAll('button').forEach(function(x){ x.setAttribute('aria-pressed',String(x===b)); });
  var bv=document.getElementById('boardview');
  if(bv) bv.hidden = view!=='board';
  /* the bars have no size while the view is hidden, so the connectors must be drawn
     after it becomes visible or they all compute to zero */
  if(view==='time'){ drawDeps._tries=0; drawDeps(); }
});
var wsel=document.getElementById('whosel');
PEOPLE.forEach(function(p){ var o=document.createElement('option'); o.value=p;
  o.textContent=p==='unassigned'?'work nobody owns':(p+"'s work"); wsel.appendChild(o); });
Object.keys(GROUPS).forEach(function(g){ var o=document.createElement('option'); o.value=g;
  o.textContent='the '+g.toLowerCase()+"'s work"; wsel.appendChild(o); });
if(ME && PEOPLE.indexOf(ME)>=0){ wsel.value=ME; who=ME; }

wsel.addEventListener('change',function(){ who=wsel.value; render(); });

var gsel=document.getElementById('groupsel');
if(gsel){ gsel.value=GROUPBY;
  gsel.addEventListener('change',function(){ GROUPBY=gsel.value;
    try{ localStorage.setItem('nao.board.group',GROUPBY); }catch(e){} render(); }); }

render(); paintShared(); paintUnsent();
