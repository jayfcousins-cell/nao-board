/* Drawing the board: what is new since you last looked, the cards, the columns, the connectors. */
/* Which of Jay's three questions this task answers. First match wins, in the order that
   decides what to do next: something you cannot start is not first however urgent it looks. */
function priState(t){
  if(t.done) return {k:'plain', w:''};
  if(isBlocked(t)){
    var on=blockersOf(t).filter(function(x){ return !x.done; });
    return {k:'blocked', w:'waiting on '+(on.length>1?on.length+' things':'something else')};
  }
  if(t.end){
    var left=days(TODAY,t.end), aw=awayAll(t);
    if(left<0 && aw) return {k:'blocked', w:'waiting: '+aw};
    if(left<0) return {k:'soon', w:(-left)+' days overdue'};
    if(left<=7) return {k:'soon', w:left===0?'due today':'due in '+left+(left>1?' days':' day')};
  }
  var waiting=blockInfo(t).all.length;
  if(waiting) return {k:'unblocks', w:waiting+(waiting>1?' things are':' thing is')+' waiting on it'};
  return {k:'plain', w:''};
}
/* Jay, 3 Dec: every task says which phase it sits in, so the plan and the lists line up. */
/* Jay, 3 Dec: light up whatever somebody else added, changed or finished since you last
   looked. Dates are whole days, so a change from the day you last visited still shows
   until you press "Seen them". Kept in this browser only. */
var SEEN={day:'',ids:{}};
try{ SEEN=JSON.parse(localStorage.getItem('nao.board.seen')||'null')||{day:TODAY,ids:{},first:true}; }catch(e){ SEEN={day:TODAY,ids:{},first:true}; }
function freshOf(t){
  if(SEEN.first||!t.at||t.at<SEEN.day||t.by===whoAmI()||(ME&&t.by===ME)) return null;
  if(SEEN.ids[t.id]===t.at+'|'+t.by) return null;
  if(t.createdAt&&t.createdAt>=SEEN.day) return 'new'+(t.addedBy?' from '+t.addedBy:'');
  if(t.done) return 'done'+(t.by?' by '+t.by:'');
  return 'changed'+(t.by?' by '+t.by:'');
}
function freshTag(t){ var f=freshOf(t); return f?'<span class="freshtag" title="since you last looked">'+esc(f)+'</span>':''; }
function paintFresh(){
  var bar=document.getElementById('freshbar'); if(!bar) return;
  var n=TASKS.filter(function(t){ return !t.triage && freshOf(t); }).length;
  bar.hidden=!n;
  bar.innerHTML=n?n+' task'+(n>1?'s':'')+' added or changed since you last looked (marked yellow) '+
    '<button type="button" class="mini" id="freshseen">Seen them</button>':'';
}
document.addEventListener('click',function(e){
  if(!e.target.closest||!e.target.closest('#freshseen')) return;
  TASKS.forEach(function(t){ if(freshOf(t)) SEEN.ids[t.id]=t.at+'|'+t.by; });
  try{ localStorage.setItem('nao.board.seen',JSON.stringify(SEEN)); }catch(_){}
  render();
});
/* The next visit counts from today; marks already seen today stay seen. */
window.addEventListener('pagehide',function(){
  var keep={}; Object.keys(SEEN.ids||{}).forEach(function(k){ if(String(SEEN.ids[k]).slice(0,10)>=TODAY) keep[k]=SEEN.ids[k]; });
  try{ localStorage.setItem('nao.board.seen',JSON.stringify({day:TODAY,ids:keep})); }catch(_){}
});
/* Jay, 3 Dec: "need more first" sent a task back to Transcripts, where it vanished. Now
   needing information is an action: say who has it and what is needed. That becomes a task
   for them, and this one stays on the board, waiting on it. */
function needInfoForm(id){
  return '<details class="needinfo" data-ni="'+esc(id)+'"><summary>Needs information first</summary>'+
    '<div class="ni-row"><label>Who has it? <select class="ni-who">'+
      PEOPLE.filter(function(n){ return n!=='unassigned'; }).map(function(n){ return '<option>'+esc(n)+'</option>'; }).join('')+
    '</select></label>'+
    '<input type="text" class="ni-what" placeholder="What information is needed?" aria-label="what information is needed"></div>'+
    '<div class="ni-row"><button type="button" class="mini" data-niask="'+esc(id)+'">Ask them</button>'+
    '<span class="pnote">They get a task to provide it. This one waits until that is done.</span></div></details>';
}
document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('[data-niask]'); if(!b) return;
  var box=b.closest('.needinfo'), id=b.getAttribute('data-niask');
  var who=box.querySelector('.ni-who').value, what=(box.querySelector('.ni-what').value||'').trim();
  if(!what){ box.querySelector('.ni-what').focus(); return; }
  var t=taskById(id), call=t?null:(INTAKE||[]).filter(function(c){ return c.id===id; })[0];
  var title=t?t.t:(call?call.title:'this');
  var nid='i'+Date.now().toString(36), me=whoAmI()||'somebody';
  TASKS.push({id:nid, t:('Give '+me+' the information for "'+title+'": '+what).slice(0,300),
    m:'Asked by '+me+' on '+dateWords(TODAY)+'. "'+title+'" is waiting on this.',
    owner:who, owners:[who], track:t?t.track:'ops', kind:'blocking', chip:'added by hand', source:'human',
    notes:[], tools:[], url:call&&call.url||undefined, addedBy:me, createdAt:TODAY});
  if(t){
    t.after=(t.after||[]).concat([nid]).slice(0,20);
    t.triage=false;
    var ph=phaseOf(t.id); if(ph){ var ed=pe(ph.id); ed.add=(ed.add||[]).concat([nid]); psave(); }
  } else if(call){
    wvFetch('/api/nao-board',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'triage', id:id, verdict:'evidence', note:('needs from '+who+': '+what).slice(0,400)})});
  }
  save(); render(); if(window.naoPaintTriage) window.naoPaintTriage();
});
function phaseTag(t){
  var ph=phaseOf(t.id);
  return ph ? '<span class="phtag" title="phase">'+esc(phaseName(ph))+'</span>'
            : '<span class="phtag none" title="not in any phase yet">no phase</span>';
}
function phasePick(t){
  var ph=phaseOf(t.id);
  return '<label class="phpick"><span class="lb">Phase</span><select data-phasefor="'+t.id+'">'+
    '<option value="">not in any phase</option>'+
    livePhases().map(function(p){ return '<option value="'+p.id+'"'+(ph&&ph.id===p.id?' selected':'')+'>'+
      esc(phaseName(p))+'</option>'; }).join('')+
    '</select></label>';
}
function card(t,bare){
  /* Three depths. Closed: only what you scan for. Open: what you need to read.
     Edit: the controls, which almost nobody wants most of the time. */
  var tr=trackOf(t.track);
  var due = t.end ? days(TODAY,t.end)+'d'
          : (t.est ? '~'+days(TODAY,projEnd(t))+'d' : 'not sized');
  var hot = !t.done && t.end && days(TODAY,t.end)<=7;
  var unchecked = t.source==='ai' && !t.checkedBy && !t.done;
  var chips=[kindChip(t),blocksChip(t),laneChip(t),
             (isWholeTeam(t)?chip('team','the team decides','everyone is on this, so it is settled together'):''),
             (unchecked?chip('ai','unchecked','a tool suggested this'):'')].filter(Boolean);
  var extra=chips.length-1;
  var st=priState(t);
  var opn=!!CARDOPEN[t.id]||EDITON===t.id;
  return '<article class="card'+(opn?' open':'')+(t.done?' done':'')+(isBlocked(t)?' blocked':'')+
    (unchecked?' unchecked':'')+(bare?' bare':'')+(freshOf(t)?' fresh':'')+' pri-'+st.k+'" data-id="'+t.id+'">'+
    '<div class="head">'+
      '<span class="box'+(t.done?' on':'')+'" data-toggle="'+t.id+'" role="checkbox" tabindex="0" aria-checked="'+(!!t.done)+'" title="mark done"></span>'+
      /* The title area opens the card. Making it a control beats relying on the press not
         matching a list of other things, which is the sort of rule that works in one browser
         and quietly does not in another. */
      '<div class="headtext" data-open="'+t.id+'">'+
        (bare?'' : (chips.length?'<div class="chips">'+chips[0]+
          (extra>0?'<button type="button" class="more2" data-chips="'+t.id+'" aria-expanded="false">+'+extra+'</button>'+
            '<span class="rest" hidden>'+chips.slice(1).join('')+'</span>':'')+'</div>':''))+
        '<h4>'+esc(t.t)+'</h4>'+
        (bare? '<div class="glance bareown"><b>'+esc(ownerText(t))+'</b>'+
              (st.w?'<span class="pstate '+st.k+'">'+esc(st.w)+'</span>':'')+
              (t.doing&&!t.done?'<span class="doingtag">doing</span>':'')+freshTag(t)+phaseTag(t)+'</div>'
             : '<div class="glance"><b>'+esc(ownerText(t))+'</b>'+
          '<span class="'+(hot?'hot':(due==='not sized'?'nosize':''))+'">'+esc(due)+'</span>'+
          (isBlocked(t)?'<span class="bl">waiting</span>':'')+
          (t.doing&&!t.done?'<span class="doingtag">doing</span>':'')+
          freshTag(t)+phaseTag(t)+
        '</div>')+
      '</div>'+
      '<button class="chev'+(opn?' up':'')+'" type="button" data-open="'+t.id+'" aria-expanded="'+opn+'" aria-label="'+(opn?'hide detail':'show detail')+'"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="M3.5 6L8 10.5 12.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'+
    '</div>'+
    '<div class="body"'+(opn?'':' hidden')+'>'+
      (bare&&chips.length?'<div class="chips inside">'+chips.join('')+'</div>':'')+
      '<p class="det" data-edit="m" tabindex="0">'+(t.m?linky(t.m):'No notes yet. Press Edit to add some, or a link.')+'</p>'+
      saidBy(t)+
      phasePick(t)+
      (t.done?'':needInfoForm(t.id))+
      assignBlock(t)+
      (bare?'<p class="who2">'+esc(due==='not sized'?'no estimate and no date':due+' from today')+'</p>':'')+
      (isBlocked(t)?'<div class="wait">'+blockedByText(t)+'</div>':'')+
      blocksDetail(t)+
      (unchecked?'<div class="check">A tool suggested this. Check it before anyone works on it. '+
        '<button class="mini ok" data-ok="'+t.id+'" type="button">confirm</button>'+
        '<button class="mini no" data-no="'+t.id+'" type="button">remove</button></div>':'')+
      (t.source==='ai'&&t.checkedBy?'<p class="lanenote">'+esc('checked by '+t.checkedBy+(t.checkedOn?' on '+t.checkedOn:''))+'</p>':'')+
      (overlong(t)?'<p class="mismatch">Scheduled across '+overlong(t)+' days but estimated at '+
        esc(estText(t.est))+'. Tighten the dates or raise the estimate.</p>':'')+
      (t.tools&&t.tools.length?'<div class="src tools"><span class="lb">Open</span>'+toolLinks(t.tools)+'</div>':'')+
      (t.notes&&t.notes.length?'<div class="src">'+noteLinks(t.notes)+'</div>':'')+
      (t.url&&/^https:\/\//.test(t.url)?'<div class="src"><a class="nl web repo" target="_blank" rel="noopener" href="'+esc(t.url)+'">'+(/github\.com\/treedeerheart\/NAO_Shared/.test(t.url)?'Open in the repo':'Open the source')+'</a></div>':'')+
      (function(){ var c=callOf(t.id); return c&&c.url?'<div class="src"><a class="nl web repo" target="_blank" rel="noopener" href="'+esc(c.url)+
        '">Open the call this came from</a> <span class="wvnote">'+esc([c.title,c.date?dateWords(c.date):''].filter(Boolean).join(', '))+'</span></div>':''; })()+
      talkBlock(t)+
      (EDITON===t.id&&!mine0(t)?'<p class="wvnote">Now '+esc(ownerText(t))+'. It leaves this view when you press Done editing.</p>':'')+
      '<button class="mini markdone" type="button" data-toggle="'+t.id+'">'+
        (t.done?'Mark not done':'Mark done')+'</button>'+
      /* "Rather than just checking it done, it could be like, okay, now let's
         advance it to the next step." Done ends a job. Advance ends it and raises the
         next one behind it, waiting on this one, so nothing quietly stops here. */
      (t.done?'':'<button class="mini doingbtn'+(t.doing?' on':'')+'" type="button" data-doing="'+t.id+'">'+
        (t.doing?'Not started after all':'I am on it')+'</button>')+
      (t.done?'':'<button class="mini adv" type="button" data-adv="'+t.id+'">Advance</button>')+
      '<button class="mini pribtn'+(isPriority(t)?' on':'')+'" type="button" data-pritoggle="'+t.id+'">'+
        (isPriority(t)?'Priority':'Make it a priority')+'</button>'+
      '<button class="mini attach" type="button" title="Link a document from the NAO repo">Attach a repo document</button>'+
      '<button class="mini edit'+(EDITON===t.id?' on':'')+'" type="button" data-edittoggle="'+t.id+
        '" aria-expanded="'+(EDITON===t.id)+'">'+(EDITON===t.id?'Done editing':'Edit')+'</button>'+
      '<button class="mini del" type="button" data-del="'+t.id+'">Delete</button>'+
      '<div class="editpane"'+(EDITON===t.id?'':' hidden')+'>'+
        '<p class="edsaved">Every change here is kept as you make it. Add as many people as you '+
          'like, then press Done editing.</p>'+
        '<label class="fld"><span class="lb">Title</span>'+
          '<input class="ti" type="text" data-set="t" value="'+esc(t.t).replace(/"/g,"&quot;")+'"></label>'+
        '<label class="fld"><span class="lb">Notes</span>'+
          '<textarea class="ti" rows="4" data-set="m" placeholder="More context, or paste a link to a document">'+esc(t.m||'')+'</textarea></label>'+
        '<div class="fold"><button type="button" class="foldb" data-fold="who" aria-expanded="'+
            (EDITON===t.id&&EDITFOLD==='who')+'">'+
            '<span class="lb">Who</span>'+esc(ownerText(t))+'</button>'+
          '<div class="foldbody owners"'+(EDITON===t.id&&EDITFOLD==='who'?'':' hidden')+'>'+
            PEOPLE.filter(function(p){ return p!=='unassigned'; }).map(function(p){
              var on=ownersOf(t).indexOf(p)>=0;
              return '<button type="button" class="own'+(on?' on':'')+'" data-own="'+p+
                '" aria-pressed="'+on+'">'+esc(p)+'</button>'; }).join('')+
            '</div></div>'+
        '<div class="fold"><button type="button" class="foldb" data-fold="est" aria-expanded="'+
            (EDITON===t.id&&EDITFOLD==='est')+'">'+
            '<span class="lb">How long</span>'+esc(t.est?estText(t.est):'not estimated')+'</button>'+
          '<div class="foldbody est"'+(EDITON===t.id&&EDITFOLD==='est'?'':' hidden')+'>'+
            SIZES.map(function(z){ var on=t.est===z[0];
              return '<button type="button" class="sz'+(on?' on':'')+'" data-est="'+z[0]+
                '" aria-pressed="'+on+'">'+z[1]+'</button>'; }).join('')+
            (t.est?'<button type="button" class="sz clear" data-est="0">clear</button>':'')+
            (t.est&&t.estBy?'<span class="by">'+esc(t.estBy+"\u2019s estimate")+'</span>':'')+
          '</div></div>'+
        '<div class="meta">'+
          '<select class="sel" data-set="track" aria-label="column">'+
            TRACKS.map(function(x){return '<option value="'+x.id+'"'+(x.id===t.track?' selected':'')+'>'+esc(x.name)+'</option>';}).join('')+
            '<option value="__newtrack">Add a new category…</option></select>'+
          '<select class="sel" data-set="kind" aria-label="kind">'+
            KINDS.map(function(k){return '<option value="'+k[0]+'"'+(k[0]===t.kind?' selected':'')+'>'+k[1]+'</option>';}).join('')+'</select>'+
          '<select class="sel" data-set="lane" aria-label="lane">'+
            [['','no lane'],['1','Lane 1'],['2','Lane 2'],['3','Lane 3']].map(function(l){
              return '<option value="'+l[0]+'"'+(String(t.lane||'')===l[0]?' selected':'')+'>'+l[1]+'</option>';}).join('')+'</select>'+
          '<input class="dt" type="date" data-set="start" value="'+(t.start||'')+'" aria-label="starts">'+
          '<input class="dt" type="date" data-set="end" value="'+(t.end||'')+'" aria-label="due">'+
        '</div>'+
        '<div class="more">'+
          '<button class="mini waits" type="button">waits on</button>'+
          '<button class="mini edit on" type="button" data-edittoggle="'+t.id+'" aria-expanded="true">Done editing</button>'+
        '</div>'+
      '</div>'+
    '</div></article>';
}
function toolLinks(ids){
  if(!ids||!ids.length) return '';
  return ids.map(function(k){ var x=TOOLS[k]; if(!x) return '';
    return '<a class="tl2" href="'+x.url+'" title="'+esc(x.what)+'">'+esc(x.name)+'</a>'; })
    .filter(Boolean).join('');
}
function toolStrip(){
  return Object.keys(TOOLS).map(function(k){ var x=TOOLS[k], n=TASKS.filter(function(t){
      return (t.tools||[]).indexOf(k)>=0 && !t.done; }).length;
    return '<a class="tool" href="'+x.url+'"><b>'+esc(x.name)+'</b>'+
      '<span class="n">'+(n?n+' open task'+(n>1?'s':''):'nothing open')+'</span>'+
      '<span class="w">'+esc(x.what)+'</span></a>'; }).join('');
}
function dashLink(){ return ''; }

function render(){
  /* The priority band is yours, not the team's. Jay, 12 September: 18 is too much, and
     they are not mine. But an empty band looked like the tasks had been deleted, so when
     the person showing has none it says whose they are and offers them in one press. */
  /* Jay, 12 September: eight, maybe ten at most. A band you have to scroll is a list. */
  var PRICAP=10;
  var priTeam=TASKS.filter(function(t){ return isPriority(t) && !t.triage; });
  var pri=TASKS.filter(function(t){ return isPriority(t)&&priMine(t); })
    /* Soonest first. A long blocking chain does not beat a deadline this week: on the
       a deadline this week comes first.
       Undated work sorts last, and the blocking chain only breaks ties. */
    .sort(function(a,b){
      var da=a.end||'9999-12-31', db=b.end||'9999-12-31';
      if(da!==db) return da.localeCompare(db);
      var ba=blockInfo(a), bb=blockInfo(b);
      var wa=(ba.gated.length?100:0)+ba.all.length, wb=(bb.gated.length?100:0)+bb.all.length;
      return wb-wa; });
  document.getElementById('priority').innerHTML = pri.length
    ? pri.slice(0,PRICAP).map(function(t){ return card(t,true); }).join('')+
      (pri.length>PRICAP ? '<p class="primore">The '+PRICAP+' due soonest. The other '+
        (pri.length-PRICAP)+' are in their phases below.</p>' : '')
    : '<p class="empty">Nothing is a priority for '+esc(who==='*'?'anyone':(who==='unassigned'?'work nobody owns':who))+'. '+
      (priTeam.length && who!=='*'
        ? 'The team has '+priTeam.length+'. <button type="button" class="mini" id="priteam">Show the team’s</button>'
        : 'Make one a priority on its own card, or from Transcripts to harvest.')+
      ' Every open task is in the phases below.</p>';
  document.getElementById('pricount').textContent = Math.min(pri.length, PRICAP);
  paintFlags();
  var pw=document.getElementById('priwhy');
  if(pw) pw.textContent = pri.length
    ? 'What somebody on the team marked as a priority.'
    : '';

  /* The rest of the work, as a headline per phase. The columns used to cut the
     board by track, which is a second grammar nobody asked for: the plan above is
     already organised by phase, so this is the same spine, opened where you want it. */
  var cols=document.getElementById('cols');
  function section(id, name, ts, note, others){
    others = others || [];
    var othersWho=[];
    others.forEach(function(t){ ownersOf(t).forEach(function(o){ if(othersWho.indexOf(o)<0) othersWho.push(o); }); });
    if(!othersWho.length && others.length) othersWho=['nobody in particular'];
    var isOpen = SECOPEN.hasOwnProperty(id) ? !!SECOPEN[id] : true;
    var late=ts.filter(function(t){ return t.end && t.end<TODAY; }).length;
    var soon=ts.filter(function(t){ return t.end && t.end>=TODAY && days(TODAY,t.end)<=7; }).length;
    return '<section class="sec'+(isOpen?' open':'')+'" data-sec="'+esc(id)+'">'+
      '<button type="button" class="sechead" data-sectoggle="'+esc(id)+'" aria-expanded="'+isOpen+'">'+
        '<span class="tw">'+(isOpen?'▾':'▸')+'</span>'+
        '<b>'+esc(name)+'</b>'+
        '<span class="n">'+ts.length+'</span>'+
        (late?'<span class="secflag late">'+late+' overdue</span>':'')+
        (soon?'<span class="secflag soon">'+soon+' this week</span>':'')+
        (!ts.length && others.length?'<span class="secflag">'+others.length+' not yours</span>':'')+
        (note?'<span class="secnote">'+esc(note)+'</span>':'')+
      '</button>'+
      (isOpen ? '<div class="secbody prigrid">'+(ts.length
          ? ts.map(function(t){ return card(t,true); }).join('')
          : '<p class="empty">'+(others.length
              ? 'Nothing here is yours. '+others.length+' open for '+esc(othersWho.join(' and '))+
                '. <button type="button" class="mini" id="showall-'+esc(id)+'" data-showeveryone="1">Show everyone’s</button>'
              : 'Nothing open in this one.')+'</p>')+'</div>' : '')+
    '</section>';
  }
  var out2='';
  /* Alex, 17 Nov: to do / doing / done, instead of lists by workstream. */
  if(GROUPBY==='status'){
    var byEnd=function(a,b){ return (a.end||'9999').localeCompare(b.end||'9999'); };
    var openS=TASKS.filter(function(t){ return !t.done && !t.triage && !t.deleted; });
    [['s_todo','To do',function(t){ return !t.doing; },'not started yet'],
     ['s_doing','Doing',function(t){ return !!t.doing; },'somebody is on it']].forEach(function(s){
      var all=openS.filter(s[2]).sort(byEnd);
      out2+=section(s[0], s[1], all.filter(function(t){ return mine(t); }), s[3],
                    all.filter(function(t){ return !mine(t); }));
    });
    var doneS=TASKS.filter(function(t){ return t.done && !t.triage && !t.deleted && mine(t); })
      .sort(function(a,b){ return String(b.checkedOn||b.at||'').localeCompare(String(a.checkedOn||a.at||'')); });
    out2+=section('s_done','Done', doneS.slice(0,30), doneS.length>30?'the 30 most recent':'');
  } else
  if(GROUPBY==='col'){
    COLUMNS.forEach(function(c){
      var openAll=TASKS.filter(function(t){ return !t.done && !t.triage && c.tracks.indexOf(t.track)>=0; })
        .sort(function(a,b){ return (a.end||'9999').localeCompare(b.end||'9999'); });
      out2+=section('c_'+c.id, c.label, openAll.filter(function(t){ return mine(t); }), c.sub,
                    openAll.filter(function(t){ return !mine(t); }));
    });
    var known={}; COLUMNS.forEach(function(c){ c.tracks.forEach(function(k){ known[k]=1; }); });
    var stray=TASKS.filter(function(t){ return !t.done && mine(t) && !known[t.track]; });
    if(stray.length) out2+=section('c__none','Not in any column', stray, 'choose a column in Edit');
  } else livePhases().forEach(function(p){
    var openAll=phaseTasks(p).filter(function(t){ return !t.done; })
      .sort(function(a,b){ return (a.end||'9999').localeCompare(b.end||'9999'); });
    var ts=openAll.filter(function(t){ return mine(t); });
    var sp=phaseSpan(p);
    out2+=section(p.id, phaseName(p), ts, sp.end?('ends '+dateWords(sp.end)):'',
                  openAll.filter(function(t){ return !mine(t); }));
  });
  var orphans=GROUPBY!=='phase' ? [] : TASKS.filter(function(t){ return !t.done && mine(t) && !phaseOf(t.id); })
    .sort(function(a,b){ return (a.end||'9999').localeCompare(b.end||'9999'); });
  if(orphans.length) out2+=section('__none','Not in any phase', orphans, 'put them somewhere');
  cols.innerHTML=out2;

  /* Done rail: a scoreboard, not a list of jobs, and not filtered.
     "Showing" chooses whose work you look at in the columns. Applying it here made
     two finished jobs read as one and the team's six read as four. What the team
     has finished is the same number whoever is looking at it. */
  /* No team total. Jay: it is not necessary, and it kept disagreeing with the rows. Each
     person's own number is the whole scoreboard. */
  var done=TASKS.filter(function(t){ return t.done && !t.triage; });
  /* Alex: only people who are on the board belong on the scoreboard, so a name shows once it
     has a task here. A task for the Team counts for each of them, not for a "Team" row. */
  var tally={}, nobody=[], onBoard={};
  TASKS.forEach(function(t){ if(t.deleted||t.triage) return; ownersOf(t).forEach(function(n){ onBoard[n]=1; }); });
  var crew=PEOPLE.filter(function(n){ return n!=='unassigned' && n!=='Team' && onBoard[n]; });
  crew.forEach(function(n){ tally[n]=[]; });
  done.forEach(function(t){
    var o=ownersOf(t);
    /* Alex, 3 Dec: "Team" credited Andrew with tasks he never saw. A task still owned by the
       old Team name counts for whoever ticked it. */
    o=isWholeTeam(t)?[]:o.filter(function(n){ return n!=='Team'; });
    if(!o.length && (t.checkedBy||t.by) && PEOPLE.indexOf(t.checkedBy||t.by)>0) o=[t.checkedBy||t.by];
    if(!o.length){ nobody.push(t); return; }
    /* Two names on a task means two people finished it. Both get the credit. */
    o.forEach(function(n){ if(tally[n]) tally[n].push(t); else (tally[n]=[t]); });
  });
  var rows=Object.keys(tally).map(function(n){ return {who:n, list:tally[n]}; })
    .sort(function(a,b){ return b.list.length-a.list.length || a.who.localeCompare(b.who); });
  if(nobody.length) rows.push({who:'nobody owned these', list:nobody});
  /* A task with two names on it credits both, so the rows can add up to more than the
     number of tasks. Say so, rather than letting the arithmetic look broken. */
  var credits=rows.reduce(function(a,r){ return a+r.list.length; },0);
  var shared=done.filter(function(t){ return ownersOf(t).length>1; });
  document.getElementById('done').innerHTML = done.length
    ? rows.map(function(r){
        var open=SCORE[r.who];
        return '<div class="score'+(r.list.length?'':' zero')+(open?' open':'')+'" data-who="'+esc(r.who)+'">'+
          '<button type="button" class="scorehead" data-score="'+esc(r.who)+'" aria-expanded="'+(!!open)+'">'+
            '<b>'+esc(r.who)+'</b>'+(function(k){ return k?'<span class="freshtag">'+k+' just done</span>':''; })(r.list.filter(freshOf).length)+
            '<span class="n">'+r.list.length+'</span></button>'+
          (open? '<div class="scorelist">'+r.list.map(function(t){ var tr=trackOf(t.track);
              var others=ownersOf(t).filter(function(n){ return n!==r.who; });
              return '<article class="dcard'+(freshOf(t)?' fresh':'')+'" data-id="'+t.id+'">'+freshTag(t)+' '+esc(t.t)+
                '<span class="dm">'+esc(tr?tr.name:'')+(t.end?' &#183; '+t.end:'')+
                  (others.length?' &#183; with '+esc(others.join(' and ')):'')+'</span>'+
                '<button class="mini undo" data-toggle="'+t.id+'" type="button">undo</button></article>';
            }).join('')+'</div>' : '')+
        '</div>'; }).join('')
    : '<p class="empty">Nothing finished yet. Tick something.</p>';

  paintRepo();

  updateStrip();

  renderPlan();
  paintFresh();

  renderTimeline();
}

function renderTimeline(){
  /* Every task gets a row, including undated ones, so nothing is silently missing.
     Dependencies are drawn afterwards as dashed elbows between the actual bars, because
     a follow-on task is only understandable next to the thing it is waiting for. */
  var start='2026-08-25', end='2026-11-14', span=days(start,end), COLS=12, LBL=270;
  function pct(d){ return Math.max(0,Math.min(100,days(start,d)/span*100)); }
  var grid='grid-template-columns:'+LBL+'px repeat('+COLS+',1fr);';
  var out='<div class="tlhead" style="'+grid+'"><div>Task</div>';
  for(var i=0;i<COLS;i++){
    var wk=new Date(new Date(start).getTime()+i*7*86400000);
    out+='<div>'+wk.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})+'</div>';
  }
  out+='</div>';

  var drawn=[];
  COLUMNS.forEach(function(c){
    var ts=TASKS.filter(function(t){ return c.tracks.indexOf(t.track)>=0 && mine(t); })
      .sort(function(a,b){ return (a.start||a.end||'9999').localeCompare(b.start||b.end||'9999'); });
    if(!ts.length) return;
    out+='<div class="tlrow grp" style="'+grid+'"><div class="lbl">'+esc(c.label)+
         '<div class="m">'+ts.length+' task'+(ts.length>1?'s':'')+'</div></div>'+
         '<div class="track" style="grid-column:2 / span '+COLS+'"></div></div>';
    ts.forEach(function(t){
      var bar, cls, ps, pe, l, r;
      if(t.start&&t.end){
        l=pct(t.start); r=pct(t.end);
        cls=t.done?'done':t.kind;
        bar='<div class="bar2 '+cls+(overlong(t)?' loose':'')+'" data-bar="'+t.id+
          '" title="'+esc(t.t+' \u00b7 '+t.start+' to '+t.end+(t.est?' \u00b7 estimated '+estText(t.est):''))+
          '" style="left:'+l+'%;width:'+Math.max(2,r-l)+'%"></div>';
      } else {
        /* No fixed dates. Show where it would land: start when its blockers finish,
           run for the estimate. Hatched, because it is a projection not a commitment. */
        ps=projStart(t); pe=projEnd(t);
        l=pct(ps); r=pct(pe);
        cls=t.est?'proj':'noest';
        bar='<div class="bar2 '+cls+'" data-bar="'+t.id+'" title="'+
          esc(t.t+' \u00b7 no fixed dates. '+(t.est?'Estimated '+estText(t.est)+', so it would run '+ps+' to '+pe
              :'Nobody has estimated this, so five days is assumed: '+ps+' to '+pe))+
          '" style="left:'+l+'%;width:'+Math.max(2,r-l)+'%"></div>';
      }
      var blocked=isBlocked(t);
      out+='<div class="tlrow'+(blocked?' blockedrow':'')+'" data-row="'+t.id+'" style="'+grid+'">'+
        '<div class="lbl">'+esc(t.t)+
          '<div class="m">'+esc(ownerText(t))+(blocked?' <b class="wt">waiting</b>':'')+'</div></div>'+
        '<div class="track" style="grid-column:2 / span '+COLS+'">'+bar+'</div></div>';
      drawn.push(t.id);
    });
  });
  if(!drawn.length) out+='<p class="empty">No tasks match that filter.</p>';
  out+='<div class="today" style="left:calc('+LBL+'px + (100% - '+LBL+'px) * '+(pct(TODAY)/100)+')"><span>today</span></div>'+
       '<div class="dlline" style="left:calc('+LBL+'px + (100% - '+LBL+'px) * '+(pct('2026-11-24')/100)+')"><span>24 Nov</span></div>'+
       '<svg class="deps" id="deps" aria-hidden="true"></svg>';
  var el=document.getElementById('tl');
  if(!el) return;                       /* timeline is off the board for now */
  el.innerHTML=out;
  drawDeps._tries=0; drawDeps();
}

/* Draw the connectors once the bars exist and have real positions. An elbow from the end
   of the blocker to the start of the task that waits on it, dashed, red while unfinished. */
function drawDeps(){
  var tl=document.getElementById('tl'), svg=document.getElementById('deps');
  if(!tl||!svg) return;
  if(!tl||!svg) return;
  /* If the view was hidden a moment ago the bars may still have no size. Rather than
     guess at timing, retry until they do, then draw once. */
  var w=tl.scrollWidth, h=tl.scrollHeight;
  if(!w || !h){
    if(drawDeps._tries=(drawDeps._tries||0)+1, drawDeps._tries<60) setTimeout(drawDeps,60);
    return;
  }
  drawDeps._tries=0;
  var box=tl.getBoundingClientRect();
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox','0 0 '+w+' '+h);
  var parts=['<defs>'+
    '<marker id="ah" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">'+
    '<path d="M0,0 L8,4 L0,8 z" fill="#8B0000"/></marker>'+
    '<marker id="ahg" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">'+
    '<path d="M0,0 L8,4 L0,8 z" fill="#555"/></marker></defs>'];
  function centre(id){
    var b=tl.querySelector('[data-bar="'+id+'"]');
    if(!b) return null;
    var r=b.getBoundingClientRect();
    return {l:r.left-box.left+tl.scrollLeft, r:r.right-box.left+tl.scrollLeft,
            y:r.top-box.top+tl.scrollTop+r.height/2};
  }
  TASKS.forEach(function(t){
    (t.after||[]).forEach(function(bid){
      var from=centre(bid), to=centre(t.id), blocker=taskById(bid);
      if(!from||!to||!blocker) return;
      var hot=!blocker.done;
      /* Always approach the waiting task from its left edge, so the arrowhead points
         rightwards into the bar. When the waiting task starts before its blocker ends,
         the line drops to a lane between the two rows and comes back, rather than
         drawing an arrow that appears to point backwards. */
      var x1=from.r, y1=from.y, x2=to.l, y2=to.y;
      var app=x2-16, out=x1+12, mid=(y1+y2)/2;
      var d='M'+x1+','+y1+' H'+out+' V'+mid+' H'+app+' V'+y2+' H'+(x2-3);
      parts.push('<path d="'+d+'" fill="none" stroke="'+(hot?'#8B0000':'#555')+'" stroke-width="1.6" '+
        'stroke-dasharray="5 4" marker-end="url(#'+(hot?'ah':'ahg')+')"><title>'+
        esc(t.t+' is waiting on '+blocker.t)+'</title></path>');
      parts.push('<circle cx="'+x1+'" cy="'+y1+'" r="3" fill="'+(hot?'#8B0000':'#555')+'"/>');
    });
  });
  svg.innerHTML=parts.join('');
}
window.addEventListener('resize', function(){ if(view==='time' && document.getElementById('tl')) drawDeps(); });

