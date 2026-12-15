/* Signing in, as the rest of the page sees it. The sign-in itself is a GitHub token, kept in this
 * browser by repo-mode.js, which also draws the sign-in form (wvSignIn). This file only says who
 * is signed in, carries every call to the board, and runs the sign-out button.
 * (The wv names are from the Weave board this one was forked from.) */
function wvIn(){ return !!(window.NAO_REPO && NAO_REPO.signedIn); }
function wvWho(){ return wvIn() ? NAO_REPO.label : ''; }
/* Every call to the board goes through here; repo-mode.js answers it from the data repo. */
function wvFetch(url,opts){
  if(!wvIn()) return Promise.reject(new Error('not signed in'));
  return fetch(url,opts||{});
}
var wvBtn=document.getElementById('signin');
function wvPaint(){
  if(!wvBtn) return;
  wvBtn.textContent = wvIn() ? (wvWho()+' · sign out') : 'Sign in';
  wvBtn.classList.toggle('in', wvIn());
}
if(wvBtn) wvBtn.addEventListener('click',function(){
  if(!wvIn()){ wvSignIn(); return; }
  if(confirm('Sign out of the board in this browser? Your GitHub token is forgotten here; you can paste it again any time.')){
    try{ localStorage.removeItem('nao_board_key'); }catch(_){}
    naoForget();
    location.reload();
  }
});
wvPaint();
