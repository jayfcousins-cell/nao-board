/* Start-up: what runs when a sign-in lands, and the note index for search. */
/* Every part of this page wants to know when a sign-in lands, and each used to claim this
   by assignment, so the last one to load won and the others went quiet. Chain instead.
   loadDash belongs here: Google resolves a moment after the page does, and the outreach
   numbers were read once, at load, so without this they were never read at all. */
(function(){
  var prev=window.wvOnAuth;
  window.wvOnAuth=function(){
    if(prev) try{ prev(); }catch(e){}
    pullShared().then(function(){ render(); });
    loadDash();
  };
})();
/* AI/Transcribed Tasks writes to the same store from inside its own pane. Without this the
   board behind it keeps showing what it read at load, so keeping a task or making it a
   priority looked like it had done nothing. */
window.wvBoardRefresh=function(){ return pullShared().then(function(){ render(); }); };
/* There is no intake file here. The transcripts lane is built by the server from the repo
   and arrives with the tasks, so one read brings everything, and only after sign-in. */
pullShared().then(function(){ render(); });
/* Every note in NAO_Shared, fetched once when somebody first searches (Jay, 22 Nov). */
function vaultReady(){
  if(VAULTP) return VAULTP;
  if(!signedIn()) return Promise.resolve(VAULT);
  VAULTP=wvFetch('/api/nao-board?part=notes').then(function(r){ return r.json(); })
    .then(function(j){ VAULT=(j&&j.notes)||[]; VAULTWAIT=(j&&j.waiting)||0; return VAULT; })
    .catch(function(){ VAULTP=null; return VAULT; });
  return VAULTP;
}
/* The plan is simply present. It can still be folded away for a session. */
var planShut=false; try{ planShut=!!localStorage.getItem('nao.plan.shut.v1'); }catch(e){}
(function(){
  var band=document.getElementById('planview'), btn=document.getElementById('foldplan');
  if(!band||!btn) return;
  function paint(){
    band.classList.toggle('shut',planShut);
    btn.textContent=planShut?'show':'hide';
    btn.setAttribute('aria-expanded',String(!planShut));
  }
  btn.addEventListener('click',function(e){
    e.stopPropagation();
    planShut=!planShut;
    try{ planShut?localStorage.setItem('nao.plan.shut.v1','1'):localStorage.removeItem('nao.plan.shut.v1'); }catch(x){}
    paint();
  });
  paint();
})();

