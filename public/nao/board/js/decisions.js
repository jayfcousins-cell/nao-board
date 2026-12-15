/* Decisions: the questions to settle and where each stands. */
/* ---- decisions ----
   The questions the team has to settle, and where each one stands. Kept on the server
   beside the tasks, so nothing about them is in this file. */
(function(){
  var ST=[['open','Open'],['leaning','Leaning, not yet decided'],['decided','Decided'],['dropped','Dropped']];
  var DAREAS=['Fundraising','Naming','Member journey','Treasury','Portal','Governance','Legal','Story','Place','Operations'];
  function save(id, fields){
    DECISIONS[id]=Object.assign(DECISIONS[id]||{}, fields);
    paint(); paintCountdown();
    return pushChange({action:'decision', id:id, fields:fields});
  }
  function item(id){
    var d=DECISIONS[id], s=d.status||'open';
    return '<article class="dec st-'+s+'" data-dec="'+esc(id)+'">'+
      '<div class="dechead"><h3>'+esc(d.q)+'</h3>'+
        '<select data-dset="status" aria-label="where it stands">'+ST.map(function(x){
          return '<option value="'+x[0]+'"'+(x[0]===s?' selected':'')+'>'+x[1]+'</option>'; }).join('')+'</select></div>'+
      '<p class="decmeta">'+[d.area?'<span class="deca">'+esc(d.area)+'</span>':'',
        (d.who&&d.who.length)?'with '+esc(d.who.join(', ')):'',
        d.due?'settle by '+dateWords(d.due):'',
        d.by?'last changed by '+esc(d.by)+(d.at?' on '+dateWords(d.at):''):''].filter(Boolean).join(' · ')+'</p>'+
      (d.source?'<p class="decsrc">Where it came from: '+esc(d.source)+'</p>':'')+
      '<label class="decnote"><span class="lb">Where it stands, in words</span>'+
        '<textarea data-dset="note" rows="2">'+esc(d.note||'')+'</textarea></label>'+
      '<p class="decx"><label>settle by <input type="date" data-dset="due" value="'+esc(d.due||'')+'"></label> '+
        '<button type="button" class="mini" data-ddel="'+esc(id)+'">Remove</button></p>'+
    '</article>';
  }
  function paint(){
    var el=document.getElementById('pane-decisions'); if(!el) return;
    var ids=Object.keys(DECISIONS).filter(function(k){ return DECISIONS[k].q; });
    var live=ids.filter(function(k){ var s=DECISIONS[k].status||'open'; return s==='open'||s==='leaning'; });
    var tab=document.getElementById('dectab'); if(tab) tab.textContent=live.length;
    if(el.hidden) return;
    if(!SHARED.on){ el.innerHTML='<p class="wvnote">Signing you in…</p>'; return; }
    function by(s){ return ids.filter(function(k){ return (DECISIONS[k].status||'open')===s; })
      .sort(function(a,b){ return (DECISIONS[a].due||'9')<(DECISIONS[b].due||'9')?-1:1; }); }
    el.innerHTML='<p class="helpline">Questions the team has to settle. Change where one stands, '+
        'say why in words, or add one. Nothing here is decided until it says Decided.</p>'+
      '<div class="decadd"><input id="decq" type="text" placeholder="A question we have to settle" aria-label="new question">'+
        '<select id="deca" aria-label="area"><option value="">area</option>'+DAREAS.map(function(a){
          return '<option>'+a+'</option>'; }).join('')+'</select>'+
        '<button type="button" class="go" id="decgo">Add</button></div>'+
      ST.map(function(x){ var list=by(x[0]); if(!list.length) return '';
        var body='<div class="decl">'+list.map(item).join('')+'</div>';
        return (x[0]==='decided'||x[0]==='dropped')
          ? '<details class="decgrp"><summary><h2>'+x[1]+' <span class="n">'+list.length+'</span></h2></summary>'+body+'</details>'
          : '<section class="decgrp"><h2>'+x[1]+' <span class="n">'+list.length+'</span></h2>'+body+'</section>';
      }).join('')+(ids.length?'':'<p class="empty">No questions yet.</p>');
  }
  document.addEventListener('change',function(e){
    var f=e.target.closest('[data-dset]'); if(!f) return;
    var card=f.closest('[data-dec]'); if(!card) return;
    var o={}; o[f.getAttribute('data-dset')]=f.value; save(card.getAttribute('data-dec'), o);
  });
  document.addEventListener('click',function(e){
    var del=e.target.closest('[data-ddel]');
    if(del){ var id=del.getAttribute('data-ddel'); delete DECISIONS[id]; paint(); paintCountdown();
      pushChange({action:'decision', id:id, fields:{deleted:true}}); return; }
    if(e.target.closest('#decgo')){
      var q=document.getElementById('decq').value.trim(); if(!q) return;
      var id2='d'+Date.now().toString(36);
      save(id2, {q:q, area:document.getElementById('deca').value, status:'open', who:[], source:'added on the board by '+(SHARED.actor||'someone')});
    }
  });
  window.naoPaintDecisions=paint;
})();
