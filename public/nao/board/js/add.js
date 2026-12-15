/* Adding a task (typed or spoken), "take me to that task", and "improve this board". */
/* ---------------- add, including speech ---------------- */
/* A task added with a bare title could not be found, because a bare title has no owner, no
   phase and no dates, so it can be neither a priority nor part of the plan.
   The dialog asks the three things that decide where it lands, and nothing else. */
var addPick = {owners:[], phase:'', priority:false};
/* What does the vault already hold about this? Asked as you type, not on request. */
var addAttach=[];
var lookTimer=null;
function lookForRelated(){
  /* Already on the board? Asked as you type, so the same task is not added twice. */
  var box=document.getElementById('addbox'); if(!box||box.hidden) return;
  var text=(box.querySelector('.atitle').value||'')+' '+(box.querySelector('.adetail').value||'');
  var res=box.querySelector('.arelated');
  var words=text.toLowerCase().split(/[^a-z0-9\u00c0-\u024f]+/).filter(function(w){ return w.length>3 && STOP.indexOf(w)<0; });
  if(words.length<1){ res.innerHTML='<p class="ahint">Type the task and anything like it already on the board appears here.</p>'; return; }
  var hits=TASKS.filter(function(t){ return !t.done; }).map(function(t){
      var h=String(t.t||'').toLowerCase(), n=0;
      words.forEach(function(w){ if(h.indexOf(w)>=0) n++; });
      return {t:t, n:n}; })
    .filter(function(x){ return x.n>=Math.min(2,words.length); })
    .sort(function(a,b){ return b.n-a.n; }).slice(0,5);
  res.innerHTML = hits.length
    ? '<p class="ahint">Already on the board:</p>'+hits.map(function(h){
        return '<p class="ahint">'+esc(h.t.t)+' <i>('+esc(ownerText(h.t))+')</i> '+
          '<button type="button" class="mini" data-see="'+h.t.id+'">show me</button></p>'; }).join('')
    : '<p class="ahint">Nothing like it on the board yet.</p>';
  /* And the notes in the repo about it, ticked to attach them (Jay, 22 Nov). */
  vaultReady().then(function(){
    if(box.hidden) return;
    var nh=vaultSearch(text,5);
    var old=res.querySelector('.arelnotes'); if(old) old.remove();
    if(!nh.length) return;
    res.insertAdjacentHTML('beforeend','<div class="arelnotes"><p class="ahint">Notes in the repo about this. Tick to attach:</p>'+
      nh.map(function(h){ var on=addAttach.indexOf(h.n.p)>=0;
        return '<label class="hit"><input type="checkbox" data-attach="'+esc(h.n.p)+'"'+(on?' checked':'')+'>'+
          '<span>'+esc(h.n.t)+' <i>'+esc(h.n.f)+'</i> <a href="'+esc(repoUrl(h.n.p))+'" target="_blank" rel="noopener">open</a></span></label>'; }).join('')+'</div>');
  });
}
/* A link is not the only thing worth attaching. Most of what a task leans on is a note in
   the vault, which has a path rather than a URL. Returns what to store, or nothing if it is
   neither. A path is kept as a path: the board points it at each reader's own vault, and an
   obsidian:// URI would carry the vault name of whoever pasted it. */
function vaultOrLink(raw){
  /* A web link, a note path in the repo, or a GitHub link to one (kept as the path). */
  var v=String(raw==null?'':raw).trim();
  var m=v.match(/^https:\/\/github\.com\/treedeerheart\/NAO_Shared\/blob\/[^\/]+\/(.+)$/);
  if(m) return decodeURIComponent(m[1]);
  if(/\.md$/i.test(v) && !/^https?:/i.test(v)) return v.replace(/^\/+/,'');
  return /^https?:\/\//i.test(v) ? v : '';
}
function paintAttached(){
  var box=document.getElementById('addbox'); if(!box) return;
  var el=box.querySelector('.achosen');
  el.innerHTML = addAttach.length
    ? '<span class="lb">Attached</span>'+addAttach.map(function(k){
        var web=/^https?:\/\//.test(k);
        var label=web ? k.replace(/^https?:\/\//,'') : k.split('/').pop().replace(/\.md$/,'');
        return '<span class="achip'+(web?' web':' vault')+'" title="'+esc(k)+'">'+
          esc(label.length>44?label.slice(0,42)+'\u2026':label)+
          '<button type="button" class="ax" data-unattach="'+esc(k)+'">&#215;</button></span>'; }).join('')
    : '';
}
/* Jay: finishing something should not be the end of it. Ticking a task opens an invitation
   to say what happens next, who picks it up, and to tell them. The plan is asked first: if
   something in it is already waiting on this task, that is the next step and no one has to
   invent it. Only when the plan is silent is a suggestion offered, and it is labelled as a
   suggestion. Nothing is created until somebody presses Add it. */
/* Redrawing the board throws away the button that was just pressed and the keyboard with it.
   Put it back on the one that replaced it, so a run of presses feels like a run of presses. */
function backTo(sel){
  var el=document.querySelector(sel);
  if(el && el.focus) try{ el.focus({preventScroll:true}); }catch(e){ el.focus(); }
}
/* Take me to that task. Every "show me" on this page comes here, and so does pressing a task
   listed inside a phase. It used to look only inside the old columns, which became phase
   sections a while ago, so it quietly did nothing. Now it looks wherever cards are, opens the
   phase if it is folded shut, and says plainly when the task is real but the filter is hiding
   it, rather than appearing to ignore the press. */
function seeTask(id){
  function card(){ return document.querySelector('.card[data-id="'+id+'"]'); }
  var target=card();
  if(!target){
    /* Folded shut, most likely. Open the phase it belongs to and look again. */
    var ph=phaseOf(id);
    if(ph && SECOPEN[ph.id]===false){ SECOPEN[ph.id]=true; render(); target=card(); }
  }
  if(!target){
    var t=taskById(id);
    var say=document.getElementById('addsaid');
    if(say && t){
      var owns=ownersOf(t);
      say.hidden=false;
      say.innerHTML='<b>'+esc(t.t)+'</b> is '+(t.done?'finished, in the Done column'
        : 'on the board, but Showing is set to <b>'+esc(who==='*'?'everyone':who)+'</b> and this '+
          'one is '+(owns.length?'<b>'+esc(owns.join(' and '))+'</b>\u2019s':'on nobody'))+'.'+
        (t.done?'':' <button type="button" class="mini" data-showeveryone="1">Show everyone\u2019s</button>');
      clearTimeout(say._t); say._t=setTimeout(function(){ say.hidden=true; },12000);
    }
    return;
  }
  var bd=target.querySelector('.body');
  if(bd&&bd.hidden){ var ch=target.querySelector('[data-open]'); if(ch) ch.click(); }
  target=card() || target;
  target.scrollIntoView({block:'center'});
  target.classList.add('flash');
  setTimeout(function(){ var c2=card(); if(c2) c2.classList.remove('flash'); },1600);
}
function nextSuggest(t){
  var waiting=dependents(t.id).filter(function(x){ return !x.done; });
  if(waiting.length) return {from:'plan', list:waiting, text:waiting[0].t, who:ownersOf(waiting[0])};
  var ph=phaseOf(t.id);
  if(ph){
    var near=phaseTasks(ph).filter(function(x){ return !x.done && x.id!==t.id; })
      .sort(function(a,b){ return (a.end||'9999').localeCompare(b.end||'9999'); });
    if(near.length) return {from:'phase', list:near.slice(0,3), text:near[0].t,
                            who:ownersOf(near[0]), phase:ph};
  }
  return {from:'none', list:[], text:'Tell the team '+String(t.t).replace(/^[^:]*:\s*/,'')+' is done', who:[]};
}
function nextUp(t){
  var el=document.getElementById('nextup');
  if(!el){ el=document.createElement('aside'); el.id='nextup'; document.body.appendChild(el); }
  var sug=nextSuggest(t);
  var pass=(sug.who||[]).slice();
  var chosen=sug.text;
  function passText(){
    if(!pass.length) return 'Everyone';
    if(allOn(pass)) return 'Everyone';
    if(pass.length===1) return pass[0];
    return pass.slice(0,-1).join(', ')+' and '+pass[pass.length-1];
  }
  function tellLine(){
    return passText()+', '+(ME?ME+' has ':'I have ')+'finished “'+t.t+'”. Next is “'+chosen+'”.'+
      (allOn(pass)?' It needs the team to settle it.':'');
  }
  function paint(){
    var lead = sug.from==='plan'
      ? '<b>'+sug.list.length+(sug.list.length>1?' things are':' thing is')+' already waiting on this in the plan.</b>'
      : sug.from==='phase'
        ? '<b>Nothing was waiting on it.</b> The nearest open work in '+esc(phaseName(sug.phase))+':'
        : sug.from==='ai'
          ? '<b>Nothing in the plan follows this one.</b> This came back from the suggester:'
          : '<b>Nothing in the plan follows this one.</b>';
    el.innerHTML =
      '<div class="nuhead"><b>Finished:</b> '+esc(t.t)+
        '<button type="button" class="nux" data-nu="close" aria-label="close">×</button></div>'+
      '<p class="nuq">What happens next?</p>'+
      '<p class="nulead">'+lead+'</p>'+
      (sug.list.length
        ? '<ul class="nulist">'+sug.list.map(function(x){
            return '<li><button type="button" class="nupick'+(x.t===chosen?' on':'')+'" data-nupick="'+
              esc(x.t).replace(/"/g,'&quot;')+'" aria-pressed="'+(x.t===chosen)+'">'+esc(x.t)+'</button>'+
              '<span>'+esc(ownerText(x))+'</span></li>'; }).join('')+'</ul>'
        : '<p class="nusug"><span class="nutag">'+(sug.from==='ai'?'suggested':'proposed')+'</span> '+esc(chosen)+'</p>')+
      '<p class="nulb">Pass it to'+(pass.length>1?', all of whom get it':'')+'</p>'+
      '<div class="nuwho">'+TEAM.map(function(n){
          var on2=pass.indexOf(n)>=0;
          return '<button type="button" class="own'+(on2?' on':'')+'" data-nuwho="'+esc(n)+
            '" aria-pressed="'+on2+'">'+esc(n)+'</button>'; }).join('')+
        '<button type="button" class="own all'+(allOn(pass)?' on':'')+'" data-nuwhoall="1" '+
          'aria-pressed="'+allOn(pass)+'" title="Everyone on it, for something the team has to '+
          'decide together.">Whole team</button>'+
      '</div>'+
      '<p class="nulb">Or write your own</p>'+
      '<input class="nuown" type="text" data-nuown="1" placeholder="Say what happens next" '+
        'value="'+esc(chosen).replace(/"/g,'&quot;')+'">'+
      '<p class="nutell"><span class="lb">And tell them</span>'+
        '<span class="nutelltxt">'+esc(tellLine())+'</span>'+
        ' <button type="button" class="mini" data-nu="copy">Copy it</button>'+
        '<span class="nucopied" hidden>copied</span></p>'+
      '<div class="nubtns">'+
        '<button type="button" class="mini go" data-nu="add">Add it as the next step</button>'+
        /* Only when there is something already in the plan by that name. Add always makes a
           card; this is the other thing somebody might have meant, said plainly. */
        (sug.list.filter(function(x){ return x.t===chosen; })[0]
          ? '<button type="button" class="mini" data-nu="link">It is already in the plan, '+
            'point it at this</button>' : '')+
        '<button type="button" class="mini" data-nu="close">Nothing next</button>'+
      '</div>';
    el.hidden=false;
  }
  paint();
  el.oninput=function(ev){
    if(!ev.target.hasAttribute || !ev.target.hasAttribute('data-nuown')) return;
    chosen=ev.target.value;
    var line=el.querySelector('.nutelltxt');
    if(line) line.textContent=tellLine();
    /* Typing your own step means it is no longer the one taken off the plan. */
    [].forEach.call(el.querySelectorAll('[data-nupick]'), function(x){
      var on3=x.getAttribute('data-nupick')===chosen;
      x.classList.toggle('on', on3); x.setAttribute('aria-pressed', String(on3));
    });
  };
  el.onclick=function(ev){
    /* Whole team is its own attribute, and it was missing from this list, so the press
       matched nothing and the branch below never ran. */
    var b=ev.target.closest('[data-nu],[data-nuwho],[data-nuwhoall],[data-nupick]');
    if(!b) return;
    if(b.hasAttribute('data-nupick')){
      chosen=b.getAttribute('data-nupick');
      var hit=sug.list.filter(function(x){ return x.t===chosen; })[0];
      if(hit && ownersOf(hit).length) pass=ownersOf(hit);
      paint(); return; }
    if(b.hasAttribute('data-nuwhoall')){
      pass = allOn(pass) ? [] : TEAM.slice(); paint(); return; }
    if(b.hasAttribute('data-nuwho')){
      var n2=b.getAttribute('data-nuwho'), at2=pass.indexOf(n2);
      if(at2>=0) pass.splice(at2,1); else pass.push(n2);
      paint(); return; }
    var a=b.getAttribute('data-nu');
    if(a==='close'){ el.hidden=true; return; }
    if(a==='copy'){
      try{ navigator.clipboard.writeText(tellLine()); }catch(e){}
      var c=el.querySelector('.nucopied');
      if(c){ c.hidden=false; setTimeout(function(){ c.hidden=true; },1800); }
      return; }
    if(a==='link'){
      /* The other thing somebody might mean: not a new task, but the one already in the plan,
         made to wait on the job just finished. */
      var already=sug.list.filter(function(x){ return x.t===chosen; })[0];
      if(already){
        if((already.after||[]).indexOf(t.id)<0) already.after=(already.after||[]).concat([t.id]);
        if(pass.length) setOwners(already, pass);
        save(); render();
        var said=document.getElementById('addsaid');
        if(said){ said.hidden=false;
          said.innerHTML='<b>'+esc(already.t)+'</b> now waits on the one you finished'+
            (pass.length?', and is <b>'+esc(passText())+'</b>’s':'')+'. Tell them.';
          clearTimeout(said._t); said._t=setTimeout(function(){ said.hidden=true; },12000); }
      }
      el.hidden=true;
      return; }
    if(a==='add'){
      chosen=String(chosen||'').trim();
      if(!chosen){
        var fld=el.querySelector('[data-nuown]');
        if(fld) fld.focus();
        return;
      }
      /* Jay: this has to make a card, in the form a task is normally made in, whichever of
         the three places the words came from. Add used to mean something else when the words
         were picked off the plan, which is how a press produced no card at all. */
      var ph3=phaseOf(t.id);
      var twin=sug.list.filter(function(x){ return x.t===chosen; })[0];
      var twinPh=twin?phaseOf(twin.id):null;
      openAdd(chosen, {
        phase: ph3?ph3.id:'',
        after: [t.id],
        owners: pass.slice(),
        chip: allOn(pass) ? 'the team decides' : 'next step',
        kind: 'needed',
        detail: 'Next step after “'+t.t+'”, which '+(ME||'somebody')+' finished'+
                (TODAY?' on '+TODAY:'')+'.'+
                (pass.length?' Tell '+passText()+' it is theirs.':'')+
                (allOn(pass)?' Everyone is on it because it needs the team to settle it.':'')+
                (twin?' A task of this name is already in '+
                      (twinPh?phaseName(twinPh):'the plan')+
                      '. Cancel and use the other button if you meant that one.':'')
      });
      el.hidden=true;
      return; }
  };
}
function openAdd(text, opts){
  opts = opts || {};
  addPick = {owners:(opts.owners||[]).slice(), phase:(PHASES[0]||{}).id||'',
             priority:!!opts.priority, after:(opts.after||[]).slice(),
             chip:opts.chip||'', kind:opts.kind||''};
  var d=document.getElementById('addbox');
  d.querySelector('.atitle').value = text||'';
  d.querySelector('.atitle').placeholder = '';
  d.querySelector('.adetail').value = opts.detail||'';
  /* Alex, 25 Nov: every new task went into Chrysalis close, because the first phase was
     picked for you. Now no phase is the default; choose one only when it matters. */
  d.querySelector('.aphase').innerHTML = '<option value="">No phase yet</option>' + livePhases().map(function(q){
    return '<option value="'+q.id+'">'+esc(phaseName(q))+'</option>'; }).join('')
    + '<option value="__new">Add a new phase\u2026</option>';
  if(opts.phase) d.querySelector('.aphase').value = opts.phase;
  /* Alex could not put a task straight into Operations: the category came from whatever task
     led the phase. Now it is chosen here, and left blank it still follows the phase. */
  d.querySelector('.atrack').innerHTML = '<option value="">Same as the phase</option>'+
    TRACKS.map(function(x){ return '<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>'; }).join('')+
    '<option value="__newtrack">Add a new category…</option>';
  if(opts.track) d.querySelector('.atrack').value = opts.track;
  d.querySelector('.anewphase').hidden = true;
  d.querySelector('.anewphase input').value='';
  d.querySelector('.aowners').innerHTML = PEOPLE.filter(function(x){ return x!=='unassigned'; })
    .map(function(x){ var on=addPick.owners.indexOf(x)>=0;
      return '<button type="button" class="own'+(on?' on':'')+'" data-aown="'+x+
        '" aria-pressed="'+on+'">'+esc(x)+'</button>'; }).join('')+
    '<button type="button" class="own all'+(allOn(addPick.owners)?' on':'')+'" data-aownall="1" '+
      'aria-pressed="'+allOn(addPick.owners)+'" title="Everyone on it, for something the team '+
      'has to decide together. Press again to take everyone off.">Whole team</button>';
  d.querySelector('.apri').setAttribute('aria-pressed', String(addPick.priority));
  d.querySelector('.apri').classList.toggle('on', addPick.priority);
  addAttach=[]; paintAttached();
  d.hidden=false;                 /* open it first: the search bails if the box is hidden */
  lookForRelated();
  d.querySelector('.atitle').focus();
}
/* Saying "it is in the priority band" is a lie when twenty things are due sooner and only
   eight are on screen. Say where it actually sits. */
/* Where a new priority actually landed. The band shows the first PRICAP of whoever is
   selected in Showing, so a task can be a priority and still not be on screen: it can belong
   to somebody else, or sit below the cut. Say which, rather than a full stop. */
/* Notes keep their line breaks, and a pasted link opens. */
function linky(s){
  return esc(s).replace(/https:\/\/[^\s<]+/g,function(u){
    var h=u.replace(/[.,;:)]+$/,''), tail=u.slice(h.length);
    return '<a href="'+h+'" target="_blank" rel="noopener">'+h+'</a>'+tail; }).replace(/\n/g,'<br>');
}
/* "Flagged for you": notes whose front matter names somebody in flag_for. */
function flagFor(f,name){
  var n=String(name||'').toLowerCase();
  return (f.for||[]).some(function(x){ return String(x).toLowerCase().split(/\s+/)[0]===n; });
}
function paintFlags(){
  var band=document.getElementById('flagband'); if(!band) return;
  var list=FLAGS.filter(function(f){ return who==='*' ? true : flagFor(f,who); });
  band.hidden=!list.length;
  document.getElementById('flagcount').textContent=list.length;
  document.getElementById('flaglist').innerHTML=list.slice(0,20).map(function(f){
    return '<p class="flagrow"><a class="nl web" target="_blank" rel="noopener" href="'+esc(repoUrl(f.p))+'">'+esc(f.t)+'</a>'+
      ' <span class="wvnote">'+esc(f.p.split('/').slice(0,-1).join('/'))+(who==='*'?' · for '+esc(f.for.join(', ')):'')+'</span></p>'; }).join('')+
    (list.length>20?'<p class="wvnote">And '+(list.length-20)+' more.</p>':'');
}
function priWord(id){
  var t=taskById(id);
  if(!t || !isPriority(t)) return '.';
  var pri=TASKS.filter(function(x){ return isPriority(x)&&priMine(x); })
    .sort(function(a,b){ return (a.end||'9999-12-31').localeCompare(b.end||'9999-12-31'); });
  var i=pri.map(function(x){ return x.id; }).indexOf(id);
  if(i<0){
    var owns=ownersOf(t);
    return ', and it is a priority for '+esc(owns.length?owns.join(' and '):'nobody yet')+
      ', so it shows when they are the one showing.';
  }
  if(i<PRICAP) return ', and it is in the priority band.';
  return ', and it is a priority, sitting '+(i+1)+' of '+pri.length+
    ' by how soon it is due, so it waits in its phase below.';
}
/* The add form keeps its state in addPick and moves each button as it is pressed, rather
   than redrawing. Whole team changes all of them at once, so they are all moved here. */
function paintAddOwners(){
  var box=document.getElementById('addbox'); if(!box) return;
  [].forEach.call(box.querySelectorAll('[data-aown]'), function(x){
    var sel=addPick.owners.indexOf(x.getAttribute('data-aown'))>=0;
    x.classList.toggle('on', sel); x.setAttribute('aria-pressed', String(sel));
  });
  var all=box.querySelector('[data-aownall]');
  if(all){ all.classList.toggle('on', allOn(addPick.owners));
    all.setAttribute('aria-pressed', String(allOn(addPick.owners))); }
}
function commitAdd(){
  var d=document.getElementById('addbox');
  var text=(d.querySelector('.atitle').value||'').trim();
  if(!text){ d.querySelector('.atitle').focus(); return; }
  var detail=(d.querySelector('.adetail').value||'').trim();
  var pid=d.querySelector('.aphase').value;
  if(pid==='__new'){
    var nm=(d.querySelector('.anewphase input').value||'').trim();
    if(!nm){ d.querySelector('.anewphase input').focus(); return; }
    pid=makePhase(nm, 'Made on the board while adding "'+text+'".');
  }
  var ph=PHASES.filter(function(q){ return q.id===pid; })[0];
  var first=ph?phaseTasks(ph)[0]:null;
  var nid='u'+Date.now().toString(36);
  var t={id:nid, t:text, m:detail, owner:addPick.owners[0]||'unassigned',
         owners:addPick.owners.slice(), track:d.querySelector('.atrack').value||(first&&first.track)||'ready',
         kind:'needed',
         chip:addPick.priority?'made a priority by hand':'added by hand',
         source:'human', notes:addAttach.slice(), tools:[]};
  /* The band reads what was recorded, not what kind of task it is, so ticking the toggle has
     to record it. Without this the task landed in its phase and nowhere else, which
     is exactly what it looked like: a spot in the phases and no card. */
  if(addPick.priority){
    t.pri=true;
    t.priBy=(SHARED.on&&SHARED.actor)||ME||'somebody';
    t.priOn=TODAY;
  }
  if(addPick.chip) t.chip=addPick.chip;
  if(addPick.kind) t.kind=addPick.kind;
  /* Advance raises this one behind a finished job, so it starts blocked by it. */
  if(addPick.after && addPick.after.length) t.after=addPick.after.slice();
  /* Alex, 21 Nov: a priority used to get "due in 7 days" by itself, which read as a deadline
     nobody set. A date is now only what somebody types in. */
  TASKS.push(t);
  if(ph){ var ed=pe(pid); ed.add=(ed.add||[]).concat([nid]); psave(); }
  save(); render();
  d.hidden=true;
  /* Say where it went, because the whole complaint was not knowing. */
  var say=document.getElementById('addsaid');
  if(say){
    say.hidden=false;
    say.innerHTML='Added to <b>'+esc(ph?phaseName(ph):'the board')+'</b>'+
      (addPick.owners.length?', for <b>'+esc(addPick.owners.join(' and '))+'</b>':', with nobody on it yet')+
      (addPick.priority?priWord(nid):'.')+
      ' <button type="button" class="mini" data-see="'+nid+'">show me</button>';
    clearTimeout(say._t); say._t=setTimeout(function(){ say.hidden=true; }, 12000);
  }
}
function addTask(text){ openAdd(text); }
/* Jay, 20 Nov: anyone using the board can say what is missing or annoying. It lands as a task
   for Claude in Operations, and Claude works through those tasks to improve the board. */
document.addEventListener('click',function(e){
  if(!(e.target.closest&&e.target.closest('#improvebtn'))) return;
  if(window.wvShowPane) wvShowPane('plan', true);
  openAdd('', {owners:['Claude'], track:'ops', chip:'board feedback'});
  var t=document.querySelector('#addbox .atitle'); if(t) t.placeholder='What is missing or annoying, and on which tab?';
});
(function(){
  var box=document.getElementById('newtask'), mic=document.getElementById('mic');
  document.getElementById('addbtn').addEventListener('click',function(){ openAdd(box.value); box.value=''; });
  document.addEventListener('input',function(e){
    if(!e.target.classList) return;
    if(!e.target.classList.contains('atitle') && !e.target.classList.contains('adetail')) return;
    clearTimeout(lookTimer); lookTimer=setTimeout(lookForRelated, 350);
  });
  box.addEventListener('keydown',function(e){ if(e.key==='Enter'){ openAdd(box.value); box.value=''; } });
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){
    var ua=navigator.userAgent, br=/Firefox\//.test(ua)?'Firefox':(/Edg\//.test(ua)?'Edge':(/OPR\//.test(ua)?'Opera':'this browser'));
    mic.disabled=true; mic.textContent='speech needs Chrome or Safari';
    mic.title='Speech recognition does not exist in '+br+'. Open this page in Chrome, Edge or Safari.';
    return;
  }
  var rec=new SR(); rec.lang='en-GB'; rec.interimResults=true; var live=false, target=box, srcBtn=mic;
  function listen(input, btn){
    target=input; srcBtn=btn;
    if(live){ rec.stop(); return; }
    try{ rec.start(); }catch(e){}
  }
  mic.addEventListener('click', function(){ listen(box, mic); });
  /* Jay: "I'd love to add a microphone button to that as well." Same recogniser, dictating
     straight into the dialog's title field instead of the row. */
  document.addEventListener('click', function(e){
    var b=e.target.closest && e.target.closest('.amic');
    if(!b) return;
    listen(document.querySelector('#addbox .atitle'), b);
  });
  function idleLabel(b){ return b===mic ? 'speak a task' : 'speak it'; }
  rec.onstart=function(){ live=true; srcBtn.classList.add('live'); srcBtn.textContent='listening'; };
  rec.onend=function(){
    live=false; srcBtn.classList.remove('live'); srcBtn.textContent=idleLabel(srcBtn);
    if(target===box && box.value.trim()){ openAdd(box.value); box.value=''; }
    else if(target && target.value.trim()){ lookForRelated(); }
  };
  rec.onerror=function(){ live=false; srcBtn.classList.remove('live'); srcBtn.textContent=idleLabel(srcBtn); };
  rec.onresult=function(e){ var s=''; for(var i=0;i<e.results.length;i++) s+=e.results[i][0].transcript;
    if(target) target.value=s; };
})();

