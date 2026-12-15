/* The gate before sign-in, and the board's fixed structure: people, groups, columns, dates. */
/* ---- the gate ----
   Nothing on this board shows until the server has accepted the sign-in. The tasks are not in
   this file at all; they come from /api/nao-board, which answers only the team list. */
function wvFixVaultLinks(){}      /* the Weave board repointed Obsidian links; there are none here */
function naoForget(){
  /* Signing out leaves nothing of the board behind in this browser. */
  try{ ["nao.board.v1","nao.phases.v1","nao.triage.v1","nao.board.me"].forEach(function(k){ localStorage.removeItem(k); }); }catch(e){}
}
function naoGate(msg){
  var app=document.getElementById("app"), gate=document.getElementById("gate"), m=document.getElementById("gatemsg");
  if(app) app.hidden=true;
  if(gate) gate.hidden=false;
  if(m && msg) m.innerHTML=msg;
  var nu=document.getElementById("nextup"); if(nu) nu.hidden=true;
}
function naoOpen(){
  var app=document.getElementById("app"), gate=document.getElementById("gate");
  if(gate) gate.hidden=true;
  if(app) app.hidden=false;
}
document.addEventListener("click",function(e){
  if(e.target.closest && e.target.closest("#gatesignin")){
    if(WV.user){ firebase.auth().signOut().then(function(){ naoForget(); location.reload(); }); return; }
    wvSignIn();
  }
});

/* Structure only. No task, note or transcript text is baked into this page: every task
   arrives from /api/nao-board, and only after a sign-in the server accepts. */
var D={
 notes:{}, tools:{}, pathways:[], transcripts:[], tasks:[],
 tracks:[
  {id:'story',      name:'Storytelling'},
  {id:'fund',       name:'Fundraising'},
  {id:'treasury',   name:'Treasury & patronage'},
  {id:'portal',     name:'Portal'},
  {id:'governance', name:'Governance'},
  {id:'opening',    name:'Mariposa opening'},
  {id:'ops',        name:'Operations'}
 ],
 phases:[
  {id:'chrysalis', name:'Chrysalis close', start:'2026-11-07', end:'2026-11-30',
   what:'Closing the Chrysalis season with the remuneration game, now planned for 20 and 30 November (moved from 10 and 19 November).',
   tasks:[], pages:[], notes:[], after:[]},
  {id:'mariposa', name:'Mariposa opening', start:'2026-11-20', end:'2026-11-24',
   what:'Opening the Mariposa rhythm on 24 November, without the fundraising push, which is proposed for 7 January.',
   tasks:[], pages:[], notes:[], after:[]},
  {id:'portaltrial', name:'Portal trial', start:'2026-11-25', end:'2026-12-08',
   what:'A small trial of the portal, up to the new moon on 8 December.',
   tasks:[], pages:[], notes:[], after:['mariposa']},
  {id:'seasonclose', name:'Season close', start:'2026-12-09', end:'2026-12-21',
   what:'Closing the season, by 21 December.',
   tasks:[], pages:[], notes:[], after:['portaltrial']},
  {id:'fundlaunch', name:'Fundraising launch', start:'2026-12-22', end:'2027-01-07',
   what:'The proposed fundraising launch on 7 January 2027.', proposed:true, goal:true,
   tasks:[], pages:[], notes:[], after:['seasonclose']}
 ]
};
var NOTES=D.notes, TOOLS=D.tools||{}, PHASES=D.phases||[], TRACKS=D.tracks, TASKS=D.tasks;
var PEOPLE=['unassigned','Jay','Ruben','Alex','Tree','Simon','Andrew','Day','Viktoria','Jonathan','Paul','Nesma','Claude'];
/* The six who hold the board. "Everyone on it" means these six, not every name in the list. */
var CORE=['Jay','Ruben','Alex','Tree','Simon','Andrew'];
/* Groups from the team's chats, offered in the Showing menu beside the people. */
var GROUPS={'Fundraising team':['Jay','Ruben','Alex','Tree','Simon']};
var DECISIONS={}, AWAY={};
var KINDS=[['blocking','others are waiting on it'],['gated','a gate we cannot pass yet'],
           ['needed','needed'],['craft','writing or thinking'],['done','done']];
var LANES={1:['Lane 1','move, no permission needed','lane1'],
           2:['Lane 2','move and flag, 48 hours to object','lane2'],
           3:['Lane 3','stop, we decide together','lane3']};
/* Dates on this board are plain calendar days, drawn in UTC so nobody sees them a day early
   (Alex, 18 Nov: west of Europe every date read one day before). Today is the viewer's own day. */
var TODAY=(function(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); })();
var STORE='nao.board.v1';             /* this browser keeps only the list of deletions, never task text */
var VAULT=[], FLAGS=[], VAULTP=null, VAULTWAIT=0;
var ME=''; try{ ME=localStorage.getItem('nao.board.me')||''; }catch(e){}

/* the columns of the board, left to right */
var COLUMNS=[
 {id:'story', label:'Storytelling', sub:'', tracks:['story']},
 {id:'fund', label:'Fundraising', sub:'', tracks:['fund']},
 {id:'treasury', label:'Treasury & patronage', sub:'', tracks:['treasury']},
 {id:'portal', label:'Portal', sub:'', tracks:['portal']},
 {id:'governance', label:'Governance', sub:'', tracks:['governance']},
 {id:'opening', label:'Mariposa opening', sub:'', tracks:['opening']},
 {id:'ops', label:'Operations', sub:'', tracks:['ops']}
];
/* The board can be read by column or by phase. Columns first: most open work sits in the
   current phase, so phases alone put nearly everything in one heap. */
var GROUPBY='col'; try{ GROUPBY=localStorage.getItem('nao.board.group')||'col'; }catch(e){}

/* How a pathway is described to somebody who has not been on the calls. `live` means a
   named person and a real door. `watch` means the opposite, and is on the board only so
   nobody rediscovers it and calls it pipeline. */
var STATES={
 live:   ['live','a door is open'],
 shut:   ['shut','we are not eligible yet'],
 mandate:['mandate fits','we could apply, nobody has decided to'],
 watch:  ['watch only','no door. not a target']
};
var STATE_ORDER=['live','shut','mandate','watch'];

