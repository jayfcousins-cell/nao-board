/* Signing in: the pasted key, Google and Weave. On this board people sign in with GitHub (repo-mode.js). */
/* ---- sign in ---- */
var WV={user:null, key:''};
try{ var qk=new URLSearchParams(location.search).get('key');
  if(qk){ localStorage.setItem('nao_board_key',qk); history.replaceState(null,'',location.pathname+location.hash); }
  WV.key=localStorage.getItem('nao_board_key')||''; }catch(e){}
function wvWho(){ if(window.NAO_REPO&&NAO_REPO.signedIn) return NAO_REPO.label; return WV.weave?WV.weave.label:WV.user?((WV.user.displayName||WV.user.email).split(' ')[0]):(WV.key?'signed in with a key':''); }
function wvIn(){ return !!(WV.weave||WV.user||WV.key); }
/* Every shared call goes through here, so a Google session and a pasted key behave the same. */
function wvFetch(url,opts){
  opts=opts||{};
  var join=url.indexOf('?')>=0?'&':'?';
  if(WV.weave){
    opts.headers=Object.assign({},opts.headers||{},{'Authorization':'Weave '+WV.weave.token});
    return fetch(url,opts);
  }
  if(WV.user){
    return WV.user.getIdToken().then(function(t){
      opts.headers=Object.assign({},opts.headers||{},{'Authorization':'Bearer '+t});
      return fetch(url,opts); });
  }
  if(WV.key){
    if(opts.method==='POST'){
      try{ var b=JSON.parse(opts.body||'{}'); b.key=WV.key; opts.body=JSON.stringify(b); }catch(e){}
      return fetch(url,opts);
    }
    return fetch(url+join+'key='+encodeURIComponent(WV.key),opts);
  }
  return Promise.reject(new Error('not signed in'));
}
var wvBtn=document.getElementById('signin');
function wvPaint(){
  if(!wvBtn) return;
  wvBtn.textContent = wvIn() ? (wvWho()+' \u00b7 sign out') : 'Sign in';
  wvBtn.classList.toggle('in', wvIn());
}
/* These pages are also panes inside the dashboard, and a pane runs in the dashboard's own
   page, which has already started Firebase. Starting it twice throws, and the throw took the
   listener below with it, so the pane never heard that you were signed in and behaved as a
   stranger while the shell around it knew your name. Join the app that is already running. */
/* Google sign-in only when this copy is set up with its own Firebase project (config.js). */
try{ if(!(firebase.apps && firebase.apps.length) && (window.NAO_CONFIG||{}).firebase)
    firebase.initializeApp(window.NAO_CONFIG.firebase);
}catch(e){}
try{
  firebase.auth().onAuthStateChanged(function(u){ WV.user=u; wvPaint(); if(window.wvOnAuth) window.wvOnAuth(); });
  /* Already signed in when this pane arrived? Nothing will fire, so read it now. */
  var wvNow=firebase.auth().currentUser;
  if(wvNow){ WV.user=wvNow; wvPaint(); }
}catch(e){}
if(wvBtn) wvBtn.addEventListener('click',function(){
  if(WV.weave){
    if(confirm('Sign out '+WV.weave.label+'? Your account code signs you back in.'))
      window.WeaveWallet.signOut().catch(function(){}).then(function(){ try{ localStorage.setItem(NAO_OUT,'1'); }catch(e){} naoForget(); location.reload(); });
    return;
  }
  if(WV.user){ if(confirm('Sign out '+(WV.user.email||'')+'?')) firebase.auth().signOut().then(function(){ if(window.naoForget) naoForget(); location.reload();}); return; }
  if(WV.key && !WV.user){
    if(confirm('You are signed in with a shared key. Sign out?')){
      try{ localStorage.removeItem('nao_board_key'); if(window.naoForget) naoForget(); }catch(_){}
      location.reload();
    }
    return;
  }
  wvSignIn();
});

/* Everything a popup can do wrong, and none of it is the person's fault. Any of these means
   try the other way rather than telling somebody their own window closed. */
function wvPopupFailed(c){
  return c==='auth/popup-blocked' || c==='auth/popup-closed-by-user' ||
         c==='auth/cancelled-popup-request' || c==='auth/internal-error' ||
         c==='auth/web-storage-unsupported' ||
         c==='auth/operation-not-supported-in-this-environment';
}
function wvSaysWhy(c, e){
  if(c==='auth/unauthorized-domain')
    return 'This address is not on the Firebase authorised list, so Google will not sign anybody in here.';
  if(c==='auth/operation-not-allowed')
    return 'Google sign-in is switched off for this Firebase project.';
  if(c==='auth/network-request-failed')
    return 'No connection to the auth service. A VPN or captive wifi will do this.';
  return 'Google sign-in failed'+(c?' ['+c+']':'')+'. '+((e&&e.message)||'');
}
function wvOfferKey(msg){
  if(!confirm(msg+' Press OK to paste the shared edit key instead, or Cancel to close.')) return;
  var k=prompt('Paste the edit key:');
  if(k&&k.trim()){ try{localStorage.setItem('nao_board_key',k.trim());}catch(_){} location.reload(); }
}
/* The popup first, because it keeps you on the page. If the browser will not have it, go the
   redirect way, which needs no popup at all and is what works in a browser with them off. */
function wvSignIn(){
  var prov;
  try{ prov=new firebase.auth.GoogleAuthProvider(); }
  catch(e){ wvOfferKey('The sign-in library did not load.'); return; }
  try{
    firebase.auth().signInWithPopup(prov).catch(function(e){
      var c=(e&&e.code)||'';
      if(wvPopupFailed(c)){
        try{ sessionStorage.setItem('wv_redirecting','1'); }catch(_){}
        firebase.auth().signInWithRedirect(prov).catch(function(e2){
          try{ sessionStorage.removeItem('wv_redirecting'); }catch(_){}
          wvOfferKey(wvSaysWhy((e2&&e2.code)||'', e2));
        });
        return;
      }
      wvOfferKey(wvSaysWhy(c, e));
    });
  }catch(e){
    try{ firebase.auth().signInWithRedirect(prov); }
    catch(e2){ wvOfferKey('This browser will not open the Google sign-in.'); }
  }
}
/* Coming back from the redirect. Nothing is thrown here if nobody went anywhere, so this is
   safe on an ordinary load; it only has something to say when a sign-in has just happened, or
   just failed on the way back, which is the one case that used to vanish without a word. */
try{
  firebase.auth().getRedirectResult().then(function(r){
    try{ sessionStorage.removeItem('wv_redirecting'); }catch(_){}
    if(r && r.user){ WV.user=r.user; wvPaint(); if(window.wvOnAuth) window.wvOnAuth(); return; }
    /* Came back from Google with nobody signed in and no error. That is the quiet failure:
       the browser would not keep what the sign-in needed, usually because it is set to block
       cookies set by other sites. Say so, rather than returning you to a page that looks
       exactly as it did before you started. */
    var went=false;
    try{ went=sessionStorage.getItem('wv_redirecting')==='1'; sessionStorage.removeItem('wv_redirecting'); }catch(_){}
    if(went && !firebase.auth().currentUser){
      wvOfferKey('You came back from Google but the sign-in did not take. This browser is '+
        'most likely set to block cookies from other sites, which the Google step needs.');
    }
  }).catch(function(e){
    var was=false;
    try{ was=sessionStorage.getItem('wv_redirecting')==='1'; sessionStorage.removeItem('wv_redirecting'); }catch(_){}
    if(was) wvOfferKey(wvSaysWhy((e&&e.code)||'', e));
  });
}catch(e){}
wvPaint();

/* ---- Weave sign-in ----
   The One Button way: the link Jay sends is the invitation, opening it is joining, and this
   browser stays signed in until you sign out. Your account code is shown once, for any other
   device. Whoever invited you is your first trusted person, so recovery works from day one. */
var NAO_COMMUNITY='nao-team', NAO_OUT='nao.weave.out', NAO_CODE='nao.weave.code';
var NAO_INVITE=new URLSearchParams(location.search).get('invite');
function wvNice(agent){ var b=String(agent||'').split('/@').pop(); return b.charAt(0).toUpperCase()+b.slice(1); }
function wvSet(W){
  var me=W.me(); if(!me||!W.token()) return false;
  /* the fast way in already asked the board with this same session: do not ask twice */
  var same=WV.weave&&WV.weave.fast&&WV.weave.token===W.token();
  WV.weave={token:W.token(), agent:me.agentName, label:wvNice(me.agentName)};
  try{ localStorage.removeItem(NAO_OUT); }catch(e){}
  var cb=document.getElementById('circlebtn'); if(cb) cb.hidden=false;
  if(NAO_INVITE){ try{ W.markInvite(NAO_INVITE,'opened'); }catch(e){} history.replaceState(null,'',location.pathname+location.hash); NAO_INVITE=null; }
  wvPaint(); if(!same && window.wvOnAuth) window.wvOnAuth();
  return true;
}
function wvMsg(t){ var m=document.getElementById('gatemsg'); if(m) m.innerHTML=t; }
function wvErr(t){ var e=document.getElementById('wv-e'); if(e) e.textContent=t||''; }
function wvStale(){ if(!(WV.weave&&WV.weave.fast)) return; WV.weave=null; wvPaint();
  wvMsg('Your sign-in on this device has run out. Open your own link again, the one Jay sent you, and you are back in.'); }
/* Fast way in: a browser that already holds a Weave session asks the board straight away, while
   the wallet loads, instead of checking the session first and asking second. The board's server
   checks the same session anyway, so nothing is skipped. If it is refused, the wallet path below
   signs in again with the key this browser holds. */
(function(){
  if(window.NAO_REPO) return; // no-server mode signs in with GitHub instead
  try{
    var w=JSON.parse(localStorage.getItem('weave.wallet.v2')||'null');
    if(NAO_INVITE){ wvMsg('<b>Welcome.</b> Opening the board for you, one moment.'); return; }
    if(!w||!w.token||!w.agentName||localStorage.getItem(NAO_OUT)==='1') return;
    WV.weave={token:w.token, agent:w.agentName, label:wvNice(w.agentName), fast:true};
    wvMsg('Opening the board for <b>'+String(wvNice(w.agentName)).replace(/</g,'&lt;')+'</b>, one moment.');
  }catch(e){}
})();
(function(){
  if(window.NAO_REPO) return;
  window.WEAVE_NET=location.origin+'/api/weave-trust';
  var s=document.createElement('script'); s.src='/api/weave-trust/wallet.js?v=circle1';
  s.onerror=function(){ wvErr('The Weave sign-in did not load. Reload, or use Google below.'); };
  s.onload=function(){
    var W=window.WeaveWallet;
    /* With a link in hand, an old key in this browser that no longer signs in is never a dead
       end: the link sets this browser up afresh instead (fallback). */
    function enter(name, fallback){
      function fail(){ if(fallback) return fallback();
        wvMsg('You are signed in as <b>'+esc(wvNice(name))+'</b>, but not yet on the NAO team. Ask Jay for a link.'); }
      return (NAO_INVITE?W.acceptInvite(NAO_INVITE).catch(function(){return null;}):Promise.resolve())
        .then(function(){ return W.login({name:name, requireCommunity:NAO_COMMUNITY}); })
        .then(function(r){ if(r&&r.ok&&wvSet(W)) return true; return fail(); }, fail);
    }
    function showCode(name,code){
      wvMsg('<b>You are in. Keep this code.</b> It signs you in on any other phone or computer, and it is shown only once. '+
        'Save it in your password manager or a note to yourself.<br><span style="font:600 20px ui-monospace,Menlo,monospace;letter-spacing:.05em;word-break:break-all">'+esc(code)+'</span>'+
        '<br>Your name: '+esc(name)+'<br><button type="button" class="go" id="wv-copy">Copy the code</button> <button type="button" class="go" id="wv-open">Open the board</button>');
      document.getElementById('wvform').hidden=true;
      document.getElementById('wv-copy').onclick=function(){ try{ navigator.clipboard.writeText(code); this.textContent='Copied'; }catch(e){} };
      document.getElementById('wv-open').onclick=function(){ enter(name); };
    }
    function join(){
      W.inviteInfo(NAO_INVITE).then(function(i){
        if(!i||!i.found||i.expired||(i.communityId&&i.communityId!==NAO_COMMUNITY))
          return wvMsg('This link has stopped working. Ask Jay for your new one.');
        if(i.spent) return wvMsg('You have already joined. Sign in with your name and account code.');
        var name=String(i.forName||'').trim().toLowerCase(), label=i.forLabel||wvNice(name);
        /* This browser already holds that person's Weave key: accept with it, nothing to type. */
        var held=W.me(); if(held&&held.agentName&&held.agentName.split('/@').pop()===name) return enter(name, go);
        /* The link is enough: no button, no form. The code for other devices is kept quietly. */
        function go(){
          document.getElementById('wvform').hidden=true;
          wvMsg('<b>Welcome, '+esc(label)+'.</b> Setting you up on this device, one moment.');
          return W.redeemInvite(NAO_INVITE,name,label).then(function(res){
              /* Marked after the sign-in, not during it: the two write the same record on the
                 server and queued behind each other, which cost several seconds. */
              var opened=NAO_INVITE;
              history.replaceState(null,'',location.pathname+location.hash); NAO_INVITE=null;
              if(res&&res.accountCode){ try{ localStorage.setItem(NAO_CODE,JSON.stringify({code:res.accountCode,name:name})); }catch(e){} }
              return enter(name).then(function(x){ setTimeout(function(){ try{ W.markInvite(opened,'opened'); }catch(e){} },4000); return x; }); })
            .catch(function(e){ wvMsg('That did not work: '+esc(String((e&&e.message)||e))+'. Reload, or ask Jay for a new link.'); });
        }
        if(i.addDevice) return go();
        return W.resolve(name).catch(function(){return null;}).then(function(r){
          if(r&&r.found){ document.getElementById('wv-n').value=name;
            return wvMsg('Welcome back, '+esc(label)+'. You already have a Weave sign-in: use your account code once and the NAO board is added to it.'); }
          return go();
        });
      }).catch(function(){ wvMsg('This link could not be checked. Reload the page.'); });
    }
    document.getElementById('wv-go').onclick=function(){
      var n=document.getElementById('wv-n').value.trim().toLowerCase(), c=document.getElementById('wv-c').value.trim();
      if(!n||!c){ wvErr('Fill in both.'); return; }
      var b=this; b.disabled=true; wvErr('Signing in…');
      W.useAccountCode(n,c,{device:W.describeDevice()})
        .then(function(r){ if(!r||!r.ok) throw new Error((r&&r.reason)||'sign-in failed'); return enter(n); })
        .catch(function(e){ b.disabled=false; wvErr('That did not work: '+String((e&&e.message)||e)+'.'); });
    };
    var out=false; try{ out=localStorage.getItem(NAO_OUT)==='1'; }catch(e){}
    W.check(NAO_COMMUNITY).then(function(r){
      if(r&&r.ok) return NAO_INVITE?enter(W.me().agentName, join):wvSet(W);
      var me=W.me();
      if(me&&me.agentName&&(!out||NAO_INVITE))
        return W.login({name:me.agentName, requireCommunity:NAO_COMMUNITY})
          .then(function(x){ if(x&&x.ok) return wvSet(W); if(NAO_INVITE) join(); else wvStale(); }, function(){ if(NAO_INVITE) join(); else wvStale(); });
      if(NAO_INVITE) join(); else wvStale();
    }).catch(function(){ wvErr('Could not reach the Weave sign-in. Check the connection and reload.'); });

    /* Your trusted people: tap who is yours. */
    var LEVELS=[['trusted','Trusted'],['connected','Known, not yet'],['none','Not mine']];
    function paintCircle(){
      var list=document.getElementById('circlelist'), note=document.getElementById('circlenote');
      list.textContent='Loading…';
      W.circle().then(function(c){
        if(!c||c.withheld){ list.textContent='Sign in again to see this.'; return; }
        note.textContent=c.note||'';
        if(!c.people.length){ list.textContent='Nobody else is on the team yet.'; return; }
        list.innerHTML=c.people.map(function(p){
          return '<div class="crow" data-name="'+esc(p.name)+'"><b>'+esc(p.label||wvNice(p.name))+(p.via==='invited you'?' <span class="wvnote">invited you</span>':'')+'</b>'+
            LEVELS.map(function(l){ return '<button type="button" data-l="'+l[0]+'" aria-pressed="'+(p.level===l[0])+'">'+l[1]+'</button>'; }).join('')+'</div>';
        }).join('');
      }).catch(function(e){ list.textContent='Could not load: '+String((e&&e.message)||e); });
    }
    document.getElementById('circlelist').addEventListener('click',function(e){
      var b=e.target.closest('button[data-l]'); if(!b) return;
      var row=b.closest('.crow'), name=row.getAttribute('data-name').split('/@').pop();
      row.querySelectorAll('button').forEach(function(x){ x.disabled=true; });
      W.setTrust(name,b.getAttribute('data-l')).then(paintCircle)
        .catch(function(err){ document.getElementById('circlenote').textContent='Not saved: '+String((err&&err.message)||err); paintCircle(); });
    });
    document.getElementById('circlebtn').onclick=function(){
      document.getElementById('circle').showModal(); paintCircle();
      var kept=null; try{ kept=JSON.parse(localStorage.getItem(NAO_CODE)||'null'); }catch(e){}
      document.getElementById('mycode').hidden=!(kept&&kept.code);
      if(kept&&kept.code){ document.getElementById('mycodev').textContent=kept.code;
        document.getElementById('mycodecopy').onclick=function(){ try{ navigator.clipboard.writeText(kept.code); this.textContent='copied'; }catch(e){} }; }
    };
    document.getElementById('circleclose').onclick=function(){ document.getElementById('circle').close(); };
    document.getElementById('inv-go').onclick=function(){
      var n=document.getElementById('inv-n').value.trim().toLowerCase().replace(/[^a-z0-9-]/g,''), o=document.getElementById('inv-out'), b=this;
      if(!n){ o.textContent='Type their name first.'; return; }
      b.disabled=true; o.textContent='Making the link…';
      W.createInvite(NAO_COMMUNITY,'NAO team board',n,wvNice(n)).then(function(r){
        var link=location.origin+location.pathname+'?invite='+r.inviteId;
        o.innerHTML='Send this to '+esc(wvNice(n))+' (works once, for 7 days):<br><a href="'+esc(link)+'">'+esc(link)+'</a> <button type="button" class="linkish" id="inv-copy">copy</button>';
        document.getElementById('inv-copy').onclick=function(){ try{ navigator.clipboard.writeText(link); this.textContent='copied'; }catch(e){} };
      }).catch(function(e){ o.textContent='Could not make it: '+String((e&&e.message)||e); }).then(function(){ b.disabled=false; });
    };
  };
  document.head.appendChild(s);
})();

