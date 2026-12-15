/* The "What the calls say", "Artifacts" and "Team time" tabs, and the cheat sheets. */
/* ---- What the calls say, and Artifacts ----
   Read from the server past the same sign-in as the tasks, once per visit, when first opened. */
(function(){
  var INS=null, loading=null, F={cat:'', kind:'', q:''};
  var BOARD_PEOPLE=['Jay','Ruben','Alex','Tree','Simon','Andrew','Day','Viktoria','Jonathan','Paul','Nesma'];
  function load(){
    if(INS) return Promise.resolve(INS);
    if(!loading) loading=wvFetch('/api/nao-board?part=insights').then(function(r){ return r.json(); })
      .then(function(j){ if(!j||j.error) throw new Error((j&&j.error)||'not available'); INS=j; return j; })
      .catch(function(e){ loading=null; throw e; });
    return loading;
  }
  function li(a){ return (a||[]).length?'<ul>'+a.map(function(x){ return '<li>'+esc(x)+'</li>'; }).join('')+'</ul>':''; }
  function tid(t,x){ return 'call-'+(t.id+'-'+x.task).replace(/[^a-z0-9]+/gi,'-').toLowerCase().slice(0,56); }
  function paintCalls(){
    var el=document.getElementById('pane-insights'), S=INS.synthesis||{}, byId={};
    INS.transcripts.forEach(function(t){ byId[t.id]=t; });
    var cats=(S.categoryVocabulary||[]);
    var list=INS.transcripts.filter(function(t){
      if(F.cat && (t.categories||[]).indexOf(F.cat)<0) return false;
      if(F.q){ var q=F.q.toLowerCase(); if(JSON.stringify(t).toLowerCase().indexOf(q)<0) return false; }
      return true; }).slice().reverse();
    var newCount=0; INS.transcripts.forEach(function(t){ (t.tasks||[]).forEach(function(x){ if(!x.alreadyInActionList) newCount++; }); });
    el.innerHTML=
      '<div class="ins"><h2>Where NAO stands</h2><p>'+esc(S.overall||'')+'</p>'+
      '<p class="wvnote">From '+INS.transcripts.length+' calls in the repo. '+newCount+' tasks came out of them that are not on the action list yet; put the ones that matter on the board from the Transcripts tab. Money figures are left out.</p>'+
      '<h2>What keeps coming back</h2><div class="rep">'+(S.repeats||[]).map(function(r){
        return '<details><summary><b>'+esc(r.topic)+'</b> <span class="wvnote">in '+r.count+' calls</span></summary><p>'+esc(r.note||'')+'</p>'+
          '<p class="wvnote">'+(r.transcripts||[]).map(function(i){ return byId[i]?esc((byId[i].date||'')+' '+byId[i].title):''; }).filter(Boolean).join(' · ')+'</p></details>'; }).join('')+'</div>'+
      '<h2>Themes</h2><div class="rep">'+(S.themes||[]).map(function(r){
        return '<details><summary><b>'+esc(r.name)+'</b> <span class="wvnote">'+esc((r.firstSeen||'')+' to '+(r.lastSeen||''))+'</span></summary><p>'+esc(r.summary||'')+'</p></details>'; }).join('')+'</div>'+
      '<details><summary><h2 style="display:inline">Core facts</h2></summary>'+li((S.coreData||[]).map(function(c){ return c.fact; }))+'</details>'+
      '<h2>Every call</h2><p class="insf"><select id="ins-cat" aria-label="Category"><option value="">All categories</option>'+
        cats.map(function(c){ return '<option'+(c===F.cat?' selected':'')+'>'+esc(c)+'</option>'; }).join('')+'</select> '+
        '<input id="ins-q" class="wvin" placeholder="Search the calls" value="'+esc(F.q)+'"></p>'+
      list.map(function(t){
        var tasks=(t.tasks||[]);
        return '<details class="call"><summary><b>'+esc(t.title)+'</b> <span class="wvnote">'+esc(t.date||'undated')+' · '+esc((t.people||[]).join(', '))+' · '+esc((t.categories||[]).join(', '))+'</span></summary>'+
          '<p>'+esc(t.summary||'')+'</p>'+
          ((t.keyPoints||[]).length?'<h3>Key points</h3>'+li(t.keyPoints):'')+
          ((t.decisions||[]).length?'<h3>Decided</h3>'+li(t.decisions):'')+
          ((t.openQuestions||[]).length?'<h3>Still open</h3>'+li(t.openQuestions):'')+
          (tasks.length?'<h3>Tasks</h3><ul>'+tasks.map(function(x,i){
            var id=tid(t,x), onBoard=x.alreadyInActionList||(window.LAST&&LAST.tasks&&LAST.tasks[id]);
            return '<li><b>'+esc(x.owner||'Team')+':</b> '+esc(x.task)+(x.due?' <span class="wvnote">by '+esc(x.due)+'</span>':'')+' '+
              (onBoard?'<span class="wvnote">on the board</span>':'<button type="button" class="linkish" data-addcall="'+esc(t.id)+'" data-i="'+i+'">add to the board</button>')+'</li>'; }).join('')+'</ul>':'')+
          '<p class="wvnote">Source: '+esc(t.file||'')+'</p></details>'; }).join('');
    document.getElementById('ins-cat').onchange=function(){ F.cat=this.value; paintCalls(); };
    var q=document.getElementById('ins-q'); q.oninput=function(){ clearTimeout(q._t); var v=this.value; q._t=setTimeout(function(){ F.q=v; paintCalls(); var n=document.getElementById('ins-q'); n.focus(); n.setSelectionRange(v.length,v.length); },300); };
  }
  /* Ruben's cheat sheets: what each is, why it helps, who it is for, and what to check. The PDFs
     come from the server after sign-in, so they open through a fetch, never a bare link. */
  function paintSheets(){
    var C=INS.cheatsheets; if(!C||!(C.sheets||[]).length) return '';
    var list=C.sheets.filter(function(x){ return !F.aud || (x['for']||[]).indexOf(F.aud)>=0; });
    return '<div class="ins sheets"><h2>Cheat sheets</h2><p class="wvnote">'+esc(C.note||'')+'</p>'+
      '<p class="insf"><span class="wvnote">Who is it for?</span> '+[''].concat(C.audiences||[]).map(function(k){
        return '<button type="button" class="kindb forb" data-aud="'+esc(k)+'" aria-pressed="'+((F.aud||'')===k)+'">'+(k?esc(k):'Everyone')+'</button>'; }).join(' ')+'</p>'+
      '<div class="sheetl">'+list.map(function(x){
        return '<article class="sheet'+(x.start?' first':'')+'"><h3>'+(x.start?'<span class="kind">start here</span> ':'')+esc(x.title)+
          ' <span class="wvnote">'+esc(x.version+' · '+x.pages+(x.pages===1?' page':' pages'))+'</span></h3>'+
          '<p>'+esc(x.what)+'</p>'+
          '<dl><dt>Why it helps</dt><dd>'+esc(x.why)+'</dd><dt>For</dt><dd>'+esc((x['for']||[]).join(', '))+'</dd>'+
          '<dt>Use it for</dt><dd>'+esc(x.use)+'</dd><dt>Check first</dt><dd>'+esc(x.check)+'</dd></dl>'+
          '<p><button type="button" class="go" data-sheet="'+esc(x.file)+'">Open the PDF</button> <span class="wvnote">'+(x.inRepo?'also in the repo':'only here, not in the repo yet')+'</span></p></article>'; }).join('')+
      '</div></div>';
  }
  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-sheet]'); if(!b) return;
    var w=window.open('','_blank'), f=b.getAttribute('data-sheet');
    b.disabled=true; b.textContent='opening…';
    wvFetch('/api/nao-board?part=sheet&file='+encodeURIComponent(f)).then(function(r){ if(!r.ok) throw new Error('not available'); return r.blob(); })
      .then(function(bl){ var u=URL.createObjectURL(new Blob([bl],{type:'application/pdf'}));
        if(w) w.location=u; else location.href=u; b.disabled=false; b.textContent='Open the PDF'; })
      .catch(function(err){ if(w) w.close(); b.disabled=false; b.textContent='Could not open: '+String((err&&err.message)||err); });
  });
  // Team time: the NAO team calendar, its link fetched past sign-in
  window.naoPaintTime=function(){
    var el=document.getElementById('pane-time'); if(el.getAttribute('data-done')) return;
    load().then(function(j){
      if(!j.teamTime){ el.innerHTML='<p class="wvnote">No team calendar yet.</p>'; return; }
      el.setAttribute('data-done','1');
      el.innerHTML='<p class="wvnote">When the team is free, and the next time everyone can meet. Tap "+ add calendar" on your name to add yours. <a href="'+esc(j.teamTime)+'" target="_blank" rel="noopener">Open it on its own page</a></p>'
        +'<iframe src="'+esc(j.teamTime)+'" title="NAO team time" style="width:100%;height:calc(100vh - 170px);min-height:560px;border:1px solid currentColor;border-radius:4px;background:#fff"></iframe>';
    }).catch(function(e){ el.innerHTML='<p class="wvnote">Could not load: '+esc(String(e.message||e))+'</p>'; });
  };
  function paintArts(){
    var el=document.getElementById('pane-artifacts'), kinds={};
    INS.artifacts.forEach(function(a){ kinds[a.kind]=(kinds[a.kind]||0)+1; });
    var list=INS.artifacts.filter(function(a){
      if(F.kind && a.kind!==F.kind) return false;
      if(F.q2){ var q=F.q2.toLowerCase(); if(JSON.stringify(a).toLowerCase().indexOf(q)<0) return false; }
      return true; }).sort(function(a,b){ return String(b.date||'').localeCompare(String(a.date||'')); });
    el.innerHTML=paintSheets()+'<div class="ins"><h2>Everything the team has made or shared</h2>'+
      '<p class="wvnote">'+INS.artifacts.length+' items from the repo, email, Signal, Drive and downloads. Files known only by name say so.</p>'+
      '<p class="insf">'+['',''].concat(Object.keys(kinds).sort()).slice(1).map(function(k){
        return '<button type="button" class="kindb" data-kind="'+esc(k)+'" aria-pressed="'+(F.kind===k)+'">'+(k?esc(k)+' '+kinds[k]:'All '+INS.artifacts.length)+'</button>'; }).join(' ')+
      ' <input id="art-q" class="wvin" placeholder="Search" value="'+esc(F.q2||'')+'"></p>'+
      '<div class="arts">'+list.map(function(a){
        var u=String(a.url||''), link=/^https?:\/\//.test(u);
        return '<div class="art"><span class="kind">'+esc(a.kind)+'</span> '+(link?'<a href="'+esc(u)+'" target="_blank" rel="noopener">'+esc(a.title)+'</a>':'<b>'+esc(a.title)+'</b>')+
          '<br><span class="wvnote">'+esc([a.date,a.sharedBy?'shared by '+a.sharedBy:'',a.where,a.workstream].filter(Boolean).join(' · '))+'</span>'+
          (a.about?'<br>'+esc(a.about):'')+(link?'':'<br><span class="wvnote">'+esc(u)+'</span>')+'</div>'; }).join('')+'</div></div>';
    el.querySelectorAll('.kindb').forEach(function(b){ b.onclick=function(){ F.kind=b.getAttribute('data-kind'); paintArts(); }; });
    el.querySelectorAll('.forb').forEach(function(b){ b.onclick=function(){ F.aud=b.getAttribute('data-aud'); paintArts(); }; });
    var q=document.getElementById('art-q'); q.oninput=function(){ clearTimeout(q._t); var v=this.value; q._t=setTimeout(function(){ F.q2=v; paintArts(); var n=document.getElementById('art-q'); n.focus(); n.setSelectionRange(v.length,v.length); },300); };
  }
  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-addcall]'); if(!b||!INS) return;
    var t=INS.transcripts.filter(function(x){ return x.id===b.getAttribute('data-addcall'); })[0]; if(!t) return;
    var x=t.tasks[+b.getAttribute('data-i')], id=tid(t,x);
    var owner=BOARD_PEOPLE.indexOf(x.owner)>=0&&x.owner!=='Team'?x.owner:'unassigned';
    b.disabled=true; b.textContent='adding…';
    wvFetch('/api/nao-board',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'add', id:id, task:{id:id, t:x.task, owner:owner, owners:[owner], m:'From the call "'+t.title+'" ('+(t.date||'undated')+').'+(x.due?' Due '+x.due+'.':''), end:/^\d{4}-\d{2}-\d{2}$/.test(x.due||'')?x.due:undefined}})})
      .then(function(r){ return r.json(); })
      .then(function(j){ if(!j||!j.ok) throw new Error((j&&j.error)||'not saved');
        b.outerHTML='<span class="wvnote">added</span>'; if(typeof pullShared==='function') pullShared().then(function(){ if(typeof render==='function') render(); }); })
      .catch(function(err){ b.disabled=false; b.textContent='not saved: '+String((err&&err.message)||err); });
  });
  /* The sign-in is restored a moment after the page opens. A tab opened in that moment waits
     for it (up to half a minute) instead of saying "not signed in". */
  function signedIn(){ return !!(WV.weave||WV.user||WV.key); }
  function whenSignedIn(){
    return new Promise(function(ok,no){ var n=0; (function wait(){
      if(signedIn()) return ok(); if(++n>60) return no(new Error('the sign-in did not come back'));
      setTimeout(wait,500); })(); });
  }
  window.naoPaintInsights=function(name){
    var el=document.getElementById('pane-'+name);
    if(!INS && !signedIn()) el.innerHTML='<p class="wvnote">Signing you in…</p>';
    whenSignedIn().then(load).then(function(){ name==='insights'?paintCalls():paintArts(); })
      .catch(function(e){ el.innerHTML='<p class="warn">Could not load this: '+esc(String((e&&e.message)||e))+'. Reload the page.</p>'; });
  };
})();

