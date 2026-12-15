/* The Transcripts tab: calls to harvest, suggested tasks, and keep/drop/evidence. */
/* ---------------------------------------------------------------------------------------
   Transcripts to harvest.

   The server walks the NAO_Shared repo and lists every transcript whose harvest status is not
   harvested or done, newest first. No model reads them. Each one is a card with the verbs of
   the v4 triage lane: harvest it (a task joins the board to harvest it), not needed, need more
   first, and priority. Tasks somebody sent back with "need more first" wait here too.
--------------------------------------------------------------------------------------- */
(function(){
  var WORD={keep:'is worth harvesting',drop:'is not needed',evidence:'needs information'};
  var WORDT={keep:'is a task',drop:'is not a task',evidence:'needs information'};
  var WORDR={keep:'is worth harvesting',drop:'has been looked through',evidence:'needs information'};
  function host(){ return document.getElementById('pane-triage'); }
  /* Grey used to mean "somebody already decided", with nothing saying so. Now it is said. */
  var STATEW={keep:'Marked worth harvesting',drop:'Looked through',evidence:'Asked for information'};
  /* One task from a call. Done records it finished without it ever sitting on the board;
     a task on the board or done is crossed out, with who and when. */
  function taskLi(x, c, withCall){
    var tk=taskById(x.id), on=x.onList||!!tk, done=!!(tk&&tk.done);
    var tag=x.onList?'already on the action list':done?'done'+(tk.checkedBy?' by '+tk.checkedBy:'')+
      (tk.checkedOn?', '+dateWords(tk.checkedOn):''):'on the board';
    return '<li class="'+(on?'tr-gone':'')+'" data-tcard="'+esc(c.id)+'"><span class="tr-tt">'+esc(x.t)+
      (x.who?' <span class="wvnote">('+esc(x.who)+')</span>':'')+
      (x.end?' <span class="wvnote">by '+esc(x.end)+'</span>':' <span class="wvnote">no date yet, ask by when</span>')+
      (x.size?' <span class="wvnote">'+esc(x.size)+'</span>':'')+
      (x.blockers?' <span class="wvnote">needs first: '+esc(x.blockers)+'</span>':'')+
      (x.waitingOn?' <span class="wvnote">waiting on '+esc(x.waitingOn)+'</span>':'')+'</span>'+
      (withCall?' <span class="wvnote">from "'+esc(c.title)+'"'+(c.date?', '+esc(dateWords(c.date)):'')+'</span>':'')+' '+
      (on?'<span class="tr-tag">'+esc(tag)+'</span>':
        '<button type="button" class="tr-d" data-trput="'+esc(x.id)+'">Put on the board</button>'+
        '<button type="button" class="tr-d tr-done" data-trdone="'+esc(x.id)+'">Done</button>')+'</li>';
  }
  /* Calls straight from people's recorders (Jay, 21 Nov). The key goes to the server once and
     never comes back to any page; Fireflies needs its address and secret pasted on its side. */
  var RNAME={fathom:'Fathom',fireflies:'Fireflies'}, RECOPEN=false, RECSAID='';
  function recBox(){
    var rows=RECORDERS.map(function(r){
      return '<li><b>'+esc(RNAME[r.provider]||r.provider)+'</b>, connected by '+esc(r.by)+(r.at?' on '+esc(dateWords(r.at)):'')+
        '. '+r.kept+' NAO call'+(r.kept===1?'':'s')+' brought in, '+r.skipped+' other call'+(r.skipped===1?'':'s')+' left alone'+
        (r.merged?', '+r.merged+' duplicate'+(r.merged===1?'':'s')+' joined to a call already here':'')+
        (r.lastAt?'. Last: '+esc(r.lastTitle||'a call')+', '+esc(dateWords(r.lastAt.slice(0,10))):'')+'.'+
        (r.mine?'<div class="tr-recmine">'+
          '<label><input type="checkbox" data-recset="hold" data-rid="'+esc(r.id)+'"'+(r.hold?' checked':'')+'> Hold new calls so only I see them first</label>'+
          '<label><input type="checkbox" data-recset="repoCopy" data-rid="'+esc(r.id)+'"'+(r.repoCopy?' checked':'')+'> Copy calls into the repo</label>'+
          
          '<button type="button" class="tr-d" data-recoff="'+esc(r.id)+'">Disconnect</button></div>':'')+'</li>'; }).join('');
    return '<details class="tr-rec"'+(RECOPEN?' open':'')+'><summary>Bring calls in straight from your recorder'+
      (RECORDERS.length?' ('+RECORDERS.length+' connected)':'')+'</summary>'+
      '<p class="tr-sub">Connect your Fathom or Fireflies and every NAO call you record shows up here with its summary and tasks, '+
      'within half an hour of the call ending. Only calls with at least two people from the NAO team, or a NAO word in the title, '+
      'are brought in; anything else is left alone and nothing about it is kept. If two of us record the same call, it shows once.</p>'+
      (rows?'<ul class="tr-reclist">'+rows+'</ul>':'')+
      '<div class="tr-recform"><select class="rec-p" aria-label="recorder"><option value="fathom">Fathom</option><option value="fireflies">Fireflies</option></select>'+
      '<input type="password" class="rec-k" autocomplete="off" spellcheck="false" placeholder="Paste your access key" aria-label="access key">'+
      '<label><input type="checkbox" class="rec-h" checked> Hold new calls so only I see them first</label>'+
      '<label><input type="checkbox" class="rec-r"> Copy calls into the repo</label>'+
      '<button type="button" class="tr-d" data-recconnect="1">Connect</button></div>'+
      '<p class="tr-sub">Where the key is: Fathom: Settings, API Access. Fireflies: Settings, Developer settings.'+
      ' '+
      'The key is kept locked on the server and is never shown again, not even to you. Disconnect any time, or delete the key in your recorder.</p>'+
      (RECSAID?'<div class="tr-recsaid">'+RECSAID+'</div>':'')+'</details>';
  }
  function hookSaid(j){
    return '<p><b>One more step in Fireflies.</b> Open <a href="https://app.fireflies.ai/integrations/api/webhook" target="_blank" rel="noopener">'+
      'Fireflies webhooks</a>, paste this address, paste the signing secret, tick "meeting transcribed", and save.</p>'+
      '<p class="tr-code"><span class="lb">Address</span> <input readonly value="'+esc(j.hook)+'" aria-label="address"></p>'+
      '<p class="tr-code"><span class="lb">Signing secret</span> <input readonly value="'+esc(j.secret)+'" aria-label="signing secret"></p>';
  }
  /* Jay, 20 Nov: names across the top, so each of us sees our tasks from every call at once. */
  var TRWHO=''; try{ TRWHO=localStorage.getItem('nao-trwho')||''; }catch(e){}
  function whoStrip(){
    var rows=[], open={};
    INTAKE.forEach(function(c){ (c.tasks||[]).forEach(function(x){ rows.push({x:x,c:c});
      if(!(x.onList||taskById(x.id))) (x.owners||[]).forEach(function(n){ open[n]=(open[n]||0)+1; }); }); });
    var names=['Jay','Alex','Simon','Ruben'].concat(PEOPLE.filter(function(n){
      return open[n] && ['unassigned','Jay','Alex','Simon','Ruben'].indexOf(n)<0; }));
    var mineR=TRWHO?rows.filter(function(r){ return (r.x.owners||[]).indexOf(TRWHO)>=0; }):[];
    var openR=mineR.filter(function(r){ return !(r.x.onList||taskById(r.x.id)); }),
        doneR=mineR.filter(function(r){ return r.x.onList||taskById(r.x.id); });
    return '<div class="tr-who"><span class="lb">Tasks from every call for</span>'+
      names.map(function(n){ return '<button type="button" class="tr-d" data-trwho="'+esc(n)+'" aria-pressed="'+(TRWHO===n)+'">'+
        esc(n)+(open[n]?' <span class="n">'+open[n]+'</span>':'')+'</button>'; }).join('')+
      (TRWHO?'<button type="button" class="tr-d" data-trwho="">Close the list</button>':'')+'</div>'+
      (TRWHO?'<div class="tr-mine"><h3 class="tr-section">Tasks for '+esc(TRWHO)+' from the calls <span class="n">'+openR.length+'</span></h3>'+
        (openR.length?'<ul class="tr-tasks">'+openR.map(function(r){ return taskLi(r.x,r.c,true); }).join('')+'</ul>'
          :'<p class="tr-sub">Nothing waiting. Every task the calls gave '+esc(TRWHO)+' is on the board or done.</p>')+
        (doneR.length?'<details><summary>'+doneR.length+' already on the board or done</summary><ul class="tr-tasks">'+
          doneR.map(function(r){ return taskLi(r.x,r.c,true); }).join('')+'</ul></details>':'')+'</div>':'');
  }
  function verdictOf(id){ var d=TRIAGE[id]; return d&&d.verdict ? d : null; }
  function cardFor(c, isTask){
    var st=verdictOf(c.id), tk=taskById(c.id), pri=!!(tk && tk.pri===true);
    var cls='tr-card'+(pri?' pri':'')+(st?' decided '+(st.verdict==='keep'?'kept':st.verdict==='drop'?'dropped':'evidence'):'');
    var read=!isTask&&c.status==='read', words=isTask?WORDT:read?WORDR:WORD;
    return '<article class="'+cls+'" data-tid="'+esc(c.id)+'">'+
      '<div class="tr-hd">'+(st?'<p class="tr-state tr-'+st.verdict+'">'+esc(STATEW[st.verdict])+' by '+esc(st.by||'somebody')+
        (st.at?' on '+esc(dateWords(st.at)):'')+'</p>':'')+'<h3>'+esc(isTask?c.t:c.t)+'</h3>'+
      '<p class="tr-meta">'+(isTask
        ? 'Sent back from the board'+(c.by?' by '+esc(c.by):'')+(c.at?' on '+esc(dateWords(c.at)):'')+'. '+esc(ownerText(c))
        : c.source ? esc('From '+RNAME[c.source]+', recorded by '+c.recordedBy+((c.alsoFrom||[]).length?'. Also recorded by '+
            c.alsoFrom.map(function(a){ return a.by; }).join(' and '):''))
        : esc([c.folder, c.status==='none'?'no harvest status':('harvest status: '+c.status)].filter(Boolean).join(' · ')))+'</p></div>'+
      (c.url?'<div class="tr-src"><a href="'+esc(c.url)+'" target="_blank" rel="noopener">'+
        (isTask?'Open the source':c.source?'Watch the recording':'Open the transcript in the repo')+'</a></div>':'')+
      (c.held?'<p class="tr-sub tr-held">Only you can see this call. <button type="button" class="tr-d" data-recrelease="'+esc(c.id)+
        '">Show it to the team</button></p>':'')+
      ((c.alsoRepo||[]).length?'<p class="tr-sub">The same call is also in the repo, so it shows once: '+c.alsoRepo.map(function(a){
        return '<a href="'+esc(a.url||'#')+'" target="_blank" rel="noopener">'+esc(a.title)+'</a>'; }).join(', ')+'.</p>':'')+
      ((c.maybeSame||[]).length?'<p class="tr-sub tr-maybe">This might be the same call as '+c.maybeSame.map(function(a){
        return '<a href="'+esc(a.url||'#')+'" target="_blank" rel="noopener">'+esc(a.title)+'</a>'; }).join(' or ')+
        ' in the repo. If it is, mark one of them "Done looking through".</p>':'')+
      (!isTask&&c.harvesting&&c.source?'<p class="tr-sub tr-wait">Being read now: the summary and tasks appear here in a few minutes.</p>':'')+
      (!isTask&&c.harvesting&&!c.source?'<p class="tr-sub tr-wait">Being harvested automatically: the summary and tasks appear here within half an hour. '+
        '<button type="button" class="tr-d" data-trharvest="'+esc(c.id)+'">Harvest it now</button></p>':'')+
      (read&&c.harvested?'<p class="tr-sub">Harvested automatically on '+esc(dateWords(c.harvested.at))+(c.harvested.by&&c.harvested.by!=='the harvester'?' (asked for by '+esc(c.harvested.by)+')':'')+'. Check the tasks before putting them on the board.</p>':'')+
      (read?'<div class="tr-read">'+(c.summary?'<p>'+esc(c.summary)+'</p>':'')+
        ((c.agreements||[]).length?'<p class="tr-sub"><b>Agreed on how we work.</b></p><ul class="tr-tasks">'+c.agreements.map(function(a){ return '<li>'+esc(a)+'</li>'; }).join('')+'</ul>':'')+
        ((c.tasks||[]).length?'<p class="tr-sub"><b>Commitments in this call.</b> Only what a named person took on. Put the ones that matter on the board.</p><ul class="tr-tasks">'+
          c.tasks.map(function(x){ return taskLi(x,c,false); }).join('')+'</ul>'
          :'<p class="tr-sub">No one committed to a task in this call.</p>')+
        ((c.ideas||[]).length?'<p class="tr-sub"><b>Ideas floated, no one took them on.</b> They are not tasks until someone says by when.</p><ul class="tr-tasks tr-ideas">'+c.ideas.map(function(a){ return '<li>'+esc(a)+'</li>'; }).join('')+'</ul>':'')+'</div>':'')+
      '<div class="tr-acts">'+
        (read?'':'<button class="tr-d tr-pri" data-trpri="1" aria-pressed="'+pri+'" type="button">'+(pri?'Priority':'Make it a priority')+'</button>'+
        '<span class="tr-sep"></span>'+
        '<button class="tr-d tr-keep" data-trv="keep" aria-pressed="'+(!!st&&st.verdict==='keep')+'" type="button">'+(isTask?'It is a task':'Harvest it')+'</button>')+
        '<button class="tr-d tr-drop" data-trv="drop" aria-pressed="'+(!!st&&st.verdict==='drop')+'" type="button">'+(isTask?'Not a task':read?'Done looking through':'Not needed')+'</button>'+

        '<input type="text" class="tr-note" placeholder="why, in a few words" aria-label="reason" value="'+esc(st&&st.note||'').replace(/"/g,'&quot;')+'">'+
      '</div>'+
      needInfoForm(c.id)+
      (st?'<p class="tr-verdict"><b>'+esc(st.by||'somebody')+'</b> decided it '+words[st.verdict]+
        (st.at?' on '+esc(dateWords(st.at)):'')+(st.note?'. '+esc(st.note):'')+
        (st.verdict==='keep'?' <i>now on the board</i>':'')+'</p>':'')+
    '</article>';
  }
  function paint(){
    var h=host(); if(!h) return;
    var sent=TASKS.filter(function(t){ return t.triage && !t.done; });
    var n=INTAKE.filter(function(c){ return !verdictOf(c.id); }).length + sent.length;
    ['tricount','tritab'].forEach(function(id){ var el=document.getElementById(id); if(el) el.textContent=n; });
    if(h.hidden) return;
    h.innerHTML='<h2 class="tr-h">Transcripts</h2>'+
      '<p class="tr-lede">Every call in the NAO_Shared repo or from a connected recorder, newest first, already read: a short summary and the tasks '+
      'that came out of it. A new call is harvested automatically within half an hour of reaching the repo. '+
      'Nothing goes on the board by itself. Put on the board the tasks you think matter, '+
      'then mark the call as looked through.</p>'+
      '<div class="tr-bar"><span><b>'+n+'</b> not looked through</span>'+
        '<span><b>'+INTAKE.length+'</b> transcripts</span></div>'+recBox()+whoStrip()+
      (sent.length?'<h3 class="tr-section">Sent back for more <span class="n">'+sent.length+'</span></h3>'+
        '<p class="tr-sub">Tasks taken off the board before this changed. Say who has the information and the task goes back on the board, waiting on them.</p>'+
        sent.map(function(t){ return cardFor(t,true); }).join(''):'')+
      '<h3 class="tr-section">The calls <span class="n">'+INTAKE.length+'</span></h3>'+
      (INTAKE.length? INTAKE.map(function(c){ return cardFor(c,false); }).join('')
        : '<p class="empty">Every transcript in the repo is harvested.</p>');
  }
  window.naoPaintTriage=paint;
  document.addEventListener('change',function(e){
    var c=e.target.closest && e.target.closest('#pane-triage input[data-recset]'); if(!c) return;
    var body={action:'recorder', op:'set', id:c.getAttribute('data-rid')}; body[c.getAttribute('data-recset')]=c.checked;
    RECOPEN=true; post(body).then(function(){ return refresh(); });
  });
  document.addEventListener('toggle',function(e){ if(e.target.classList&&e.target.classList.contains('tr-rec')) RECOPEN=e.target.open; }, true);
  function post(body){
    return wvFetch('/api/nao-board',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body)}).then(function(r){ return r.json(); })
      .then(function(j){ if(j&&j.error) throw new Error(j.error); return j; })
      .catch(function(e){ SHARED.err='not saved: '+((e&&e.message)||'no answer'); paintShared(); return null; });
  }
  function refresh(){ return pullShared().then(function(){ render(); paint(); }); }
  document.addEventListener('click',function(e){
    var hb=e.target.closest && e.target.closest('#pane-triage button[data-trharvest]');
    if(hb){
      hb.disabled=true; hb.textContent='Harvesting, about a minute…';
      post({action:'harvest', id:hb.getAttribute('data-trharvest')})
        .then(function(j){ if(j) return refresh(); hb.disabled=false; hb.textContent='Harvest it now, try again'; });
      return;
    }
    var rb=e.target.closest && e.target.closest('#pane-triage [data-recconnect],#pane-triage [data-recoff],#pane-triage [data-rechook],#pane-triage [data-recrelease]');
    if(rb){
      var box=rb.closest('.tr-rec'), was2=rb.textContent; RECOPEN=!!box || RECOPEN; rb.disabled=true; rb.textContent='working…';
      var body={action:'recorder'};
      if(rb.hasAttribute('data-recconnect')){
        var k=(box.querySelector('.rec-k').value||'').trim();
        if(!k){ rb.disabled=false; rb.textContent=was2; box.querySelector('.rec-k').focus(); return; }
        body.op='connect'; body.provider=box.querySelector('.rec-p').value; body.apiKey=k;
        body.hold=box.querySelector('.rec-h').checked; body.repoCopy=box.querySelector('.rec-r').checked;
        box.querySelector('.rec-k').value='';
      } else if(rb.hasAttribute('data-recoff')){ body.op='disconnect'; body.id=rb.getAttribute('data-recoff'); }
      else if(rb.hasAttribute('data-rechook')){ body.op='hookinfo'; body.id=rb.getAttribute('data-rechook'); }
      else { body.op='release'; body.id=rb.getAttribute('data-recrelease'); }
      post(body).then(function(j){
        if(!j){ rb.disabled=false; rb.textContent=was2; RECSAID='Not done: '+esc(SHARED.err||'no answer'); paint(); return; }
        RECSAID = j.hook ? hookSaid(j) : body.op==='connect' ? '<p>Connected. Your next NAO call will show up here within half an hour of it ending.</p>' : '';
        return refresh();
      });
      return;
    }
    var wb=e.target.closest && e.target.closest('#pane-triage button[data-trwho]');
    if(wb){ TRWHO=wb.getAttribute('data-trwho'); try{ localStorage.setItem('nao-trwho',TRWHO); }catch(e2){} paint(); return; }
    var pb=e.target.closest && e.target.closest('#pane-triage button[data-trput], #pane-triage button[data-trdone]');
    if(pb){
      var isDone=pb.hasAttribute('data-trdone'), tid=pb.getAttribute(isDone?'data-trdone':'data-trput');
      var cid=pb.closest('[data-tcard]').getAttribute('data-tcard'), card=INTAKE.filter(function(c){ return c.id===cid; })[0];
      var x=card&&(card.tasks||[]).filter(function(t){ return t.id===tid; })[0];
      if(!x) return;
      var was=pb.textContent; pb.disabled=true; pb.textContent=isDone?'marking it done…':'putting it on…';
      var task={id:x.id, t:x.t, owner:x.owner, owners:x.owners, m:x.m, end:x.end||undefined, url:card.url||undefined};
      if(isDone){ task.done=true; task.chip='done'; task.checkedBy=whoAmIHere()||'somebody'; task.checkedOn=TODAY; }
      post({action:'add', id:x.id, task:task})
        .then(function(j){ if(j) return refresh(); pb.disabled=false; pb.textContent=was; });
      return;
    }
    var b=e.target.closest && e.target.closest('#pane-triage button[data-trv], #pane-triage button[data-trpri]');
    if(!b) return;
    var c=b.closest('[data-tid]'), id=c.getAttribute('data-tid');
    var note=(c.querySelector('.tr-note')||{}).value||'';
    var st=verdictOf(id);
    if(b.hasAttribute('data-trpri')){
      var tk=taskById(id), on=!(tk && tk.pri===true);
      var f={pri:on, priBy:whoAmIHere()||'somebody', priOn:TODAY};
      var jobs=[];
      /* Calling something a priority is calling it a task. */
      if(on && !(st && st.verdict==='keep')) jobs.push(post({action:'triage', id:id, verdict:'keep', note:note.trim()||'made a priority'}));
      Promise.all(jobs).then(function(){ return post({action:'task', id:id, fields:f}); }).then(refresh);
      return;
    }
    var v=b.getAttribute('data-trv');
    post({action:'triage', id:id, verdict:(st&&st.verdict===v)?'clear':v, note:note.trim()}).then(refresh);
  });
})();



