/* The shared store: reading the board, saving each change, holding and retrying failed saves. */
/* ---------------- the shared store ----------------
   Sign in once and every page on
   this site can write. Without it the board still works, but only for you, and it says so. */
var SHARED = {on:false, actor:'', err:''};
function regKey(){ return (typeof WV!=='undefined' && WV.key) || ''; }
function signedIn(){ return typeof wvIn==='function' && wvIn(); }
var LAST={tasks:{}, phases:{}};
function sig(o){ try{ return JSON.stringify(o); }catch(e){ return ''; } }

/* Fields the board owns. Anything the dataset supplies and nobody edits is left alone. */
var TFIELDS=['done','t','m','chip','kind','track','owner','owners','lane','start','end',
             'est','estBy','after','notes','unscheduled','checkedBy','checkedOn','triage',
             'pri','priBy','priOn','doing','doingOn'];
function taskShape(t){
  var o={}; TFIELDS.forEach(function(f){ if(t[f]!==undefined) o[f]=t[f]; }); return o;
}

var UNSENT={};
function paintUnsent(){
  var n=Object.keys(UNSENT).length, el=document.getElementById('unsent');
  if(!el) return;
  el.hidden = n===0;
  if(n) el.innerHTML='<b>'+n+' change'+(n>1?'s have':' has')+' not reached the team.</b> '+
    'It is saved in this browser only. '+
    '<button type="button" class="mini" id="retrysend">Try again</button>';
}
/* A failed write used to vanish into a variable. Now it is held, retried, and counted on
   screen, because a tick that looks done and is not is worse than no tick at all. */
function pushChange(body, attempt){
  if(!signedIn()) return Promise.resolve(null);
  attempt = attempt||1;
  var tag = body.id || body.action;
  return wvFetch('/api/nao-board',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body)}).then(function(r){ return r.json(); })
    .then(function(j){
      if(j&&j.error) throw new Error(j.error);
      delete UNSENT[tag]; paintUnsent();
      if(j&&j.task&&!j.unchanged&&(body.action==='task'||body.action==='add')){
        var lt=taskById(body.id||(body.task&&body.task.id)); if(lt){ lt.by=j.task.by||lt.by; lt.at=j.task.at||lt.at; } }
      if(SHARED.err){ SHARED.err=''; paintShared(); }
      return j;
    })
    .catch(function(e){
      if(attempt<3){
        return new Promise(function(res){
          setTimeout(function(){ res(pushChange(body, attempt+1)); }, attempt*1200);
        });
      }
      UNSENT[tag]={body:body, why:(e&&e.message)||'no answer from the shared board'};
      /* Forget the baseline for this one so the next save tries it again. */
      if(body.id) delete LAST.tasks[body.id];
      paintUnsent();
      return null;
    });
}
function retryUnsent(){
  var pending=Object.keys(UNSENT).map(function(k){ return UNSENT[k].body; });
  UNSENT={}; paintUnsent();
  pending.forEach(function(b){ pushChange(b); });
}

/* Push whatever actually changed since the last push, rather than the whole board. */
function syncUp(){
  if(!SHARED.on) return;
  TASKS.forEach(function(t){
    var sg=sig(taskShape(t));
    if(LAST.tasks[t.id]===sg) return;
    LAST.tasks[t.id]=sg;
    pushChange(t.id.charAt(0)==='u' && !LAST.tasks['__seen_'+t.id]
      ? (LAST.tasks['__seen_'+t.id]=1, {action:'add', task:Object.assign({id:t.id},taskShape(t))})
      : {action:'task', id:t.id, fields:taskShape(t)});
  });
}
function syncPhases(){
  if(!SHARED.on) return;
  Object.keys(PEDIT).forEach(function(id){
    var sg=sig(PEDIT[id]);
    if(LAST.phases[id]===sg) return;
    LAST.phases[id]=sg;
    pushChange({action:'phase', id:id, fields:PEDIT[id]});
  });
}

function paintShared(){
  var el=document.getElementById('shared'); if(!el) return;
  if(SHARED.on && !SHARED.err){ el.hidden=true; return; }
  el.hidden=false; el.className='sharedbar off';
  el.innerHTML = SHARED.on ? '<i class="warn">'+esc(SHARED.err)+'</i>'
    : '<b>Not signed in.</b> Press <b>Sign in</b>, top right.'+
      (SHARED.err?' <i class="warn">'+esc(SHARED.err)+'</i>':'');
}

/* What the server says about its copy of the NAO_Shared repo: which commit, when it was read,
   and whether the last read failed, so a stale board says so rather than looking current. */
var REPO={}, INTAKE=[], RECORDERS=[];
function paintRepo(){
  var el=document.getElementById('reposync'); if(!el) return;
  if(!REPO || !REPO.read){ el.innerHTML=REPO&&REPO.err?'<i class="warn">'+esc(REPO.err)+'</i>':''; return; }
  el.innerHTML='From the team’s action list and transcripts in the NAO_Shared repo'+
    (REPO.commit?', commit '+esc(String(REPO.commit).slice(0,7)):'')+', read '+esc(String(REPO.read).slice(0,16).replace('T',' '))+'.'+
    (REPO.err?' <i class="warn">The last read failed, so this may be out of date: '+esc(REPO.err)+'</i>':'');
}

/* Pull at boot and after every sign-in. The server's version is the only version: there is no
   copy of the tasks in this file or in this browser. A refusal closes the board again. */
function pullShared(){
  if(!signedIn()){ SHARED.on=false; naoGate(); paintShared(); return Promise.resolve(); }
  return wvFetch('/api/nao-board')
    .then(function(r){ return r.json().then(function(j){ return {status:r.status, j:j}; }); })
    .then(function(res){
      var j=res.j;
      if(!j || j.error){
        SHARED.on=false; SHARED.err=(j&&j.error)||'sign-in not accepted';
        TASKS=[]; INTAKE=[];
        naoGate(WV.weave&&WV.weave.fast ? 'Checking your sign-in, one moment.' : res.status===403
          ? (WV.user ? 'Signed in as <b>'+esc(WV.user.email||'')+'</b>, which is not on the NAO team list. '+
            'Sign in with the account the team knows you by, or ask Jay to add this one.'
            : 'That key was not accepted. Sign in with Google instead.')
          : '<span class="warn">The board did not answer: '+esc(SHARED.err)+'</span>');
        var gb=document.getElementById('gatesignin'); if(gb && WV.user) gb.textContent='Sign out and try another account';
        paintShared(); return;
      }
      SHARED.on=true; SHARED.actor=j.actor||''; SHARED.err='';
      naoOpen();
      var seen={};
      TASKS.forEach(function(t){ seen[t.id]=t; });
      Object.keys(j.tasks||{}).forEach(function(id){
        var rec=j.tasks[id], t=seen[id];
        if(!t){
          if(rec.deleted || !rec.t) return;
          t={id:id, track:rec.track||'ops', kind:rec.kind||'needed', chip:rec.chip||'added',
             source:rec.source||'human', owner:'unassigned', owners:[], notes:[], tools:[]};
          TASKS.push(t); seen[id]=t;
        }
        TFIELDS.forEach(function(f){ if(rec[f]!==undefined) t[f]=rec[f]; });
        ['source','url','date','ownerRaw','createdAt','addedBy','talk'].forEach(function(f){ if(rec[f]!==undefined) t[f]=rec[f]; });
        if(rec.deleted) t.deleted=true;
        t.by=rec.by||''; t.at=rec.at||'';
        LAST.tasks[id]=sig(taskShape(t));
      });
      TASKS=TASKS.filter(function(t){ return !t.deleted; });
      /* A delete whose post never landed would come straight back on this read. Anything on
         this browser's list of deletions still standing is deleted again now. */
      (function(){
        var gone=[];
        try{ gone=(JSON.parse(localStorage.getItem(STORE)||'{}').deleted)||[]; }catch(e){}
        if(!gone.length) return;
        var still=gone.filter(function(id){
          var rec=(j.tasks||{})[id];
          return rec && !rec.deleted;
        });
        TASKS=TASKS.filter(function(t){ return gone.indexOf(t.id)<0; });
        still.forEach(function(id){ pushChange({action:'delete', id:id}); });
      })();
      Object.keys(j.phases||{}).forEach(function(id){
        var rec=j.phases[id], e={};
        ['name','what','made','after','start','end','drop','add','deleted'].forEach(function(f){
          if(rec[f]!==undefined) e[f]=rec[f]; });
        PEDIT[id]=e; LAST.phases[id]=sig(e);
        /* Somebody made this phase on another machine. Take it. */
        if(rec.made && !PHASES.some(function(q){ return q.id===id; })){
          PHASES.push({id:id, name:rec.name||'New phase', what:rec.what||'',
                       pages:[], notes:[], tasks:[], after:rec.after||[], made:true});
        }
      });
      /* Categories somebody added on any machine become columns here too. */
      Object.keys(j.tracks||{}).forEach(function(id){ addTrackLocal(id, j.tracks[id].name); });
      /* Everything on this page is now the agreed baseline, so the first edit pushes one
         task, not the whole board. */
      TASKS.forEach(function(t){ LAST.tasks[t.id]=sig(taskShape(t)); });
      TRIAGE=j.triage||{};
      INTAKE=j.intake||[];
      RECORDERS=j.recorders||[];
      FLAGS=j.flags||[];
      DECISIONS=j.decisions||{}; AWAY=j.away||{};
      if(window.naoPaintDecisions) window.naoPaintDecisions();
      REPO=j.repo||{};
      paintShared(); paintRepo();
      if(window.naoPaintTriage) window.naoPaintTriage();
    })
    .catch(function(){ SHARED.on=false; SHARED.err='could not reach the shared board';
      naoGate('<span class="warn">Could not reach the board. Check the connection and reload.</span>'); paintShared(); });
}
var TRIAGE={};
