"use strict";
const $=id=>document.getElementById(id);
const faces=["1798242549536","1798242554060","1798242595102","1798242603893","1798242610268","1798242616107"];
const tones=["#73ebc2","#ffae75","#aff","#ff7c99","#ffda58","#ba98ff","#9fd976","#ff9ede","#7faeff","#f0f2ff","#4edbdf","#eeb4a1"];
const labels=["Mint","Orange","Ice","Rose","Gold","Lilac","Lime","Pink","Blue","Pearl","Turquoise","Peach"];
const costumes=["Cap","Frog","Dragon","Glasses","Space","Cat"];
let mode,avatar=0,colour=0,watching=false,socket,seat,state,retry,deadline,attempt=0,managing=false;
const slot="bet.multiplayer.tab.1";
const storage={
 read(){try{return JSON.parse(sessionStorage.getItem(slot))}catch{return null}},
 save(){try{sessionStorage.setItem(slot,JSON.stringify({code:seat.code,token:seat.token}))}catch{}},
 clear(){try{sessionStorage.removeItem(slot)}catch{}}
};
function image(i){
 const img=document.createElement("img");
 img.src="assets/"+faces[i]+".png";img.alt="";return img;
}
function element(tag,txt,cls){
 const el=document.createElement(tag);el.textContent=txt||"";if(cls)el.className=cls;return el;
}
function control(txt,fn,cls){
 const b=element("button",txt,cls);b.type="button";b.onclick=fn;return b;
}
function view(id){
 for(const name of ["home","setup","lobby","game"])$(name).hidden=name!==id;
 window.scrollTo(0,0);
}
function message(txt){$("message").textContent=txt;$("message").hidden=!txt}
function badge(txt){$("badge").textContent=txt}
function choices(){
 for(const [id,items,current] of [["avatars",costumes,avatar],["colours",labels,colour]]){
  Array.from($(id).children).forEach((b,i)=>{
   b.setAttribute("aria-pressed",String(current===i));
   b.style.setProperty("--tone",tones[id==="avatars"?colour:i]);
  });
 }
 $("play").setAttribute("aria-pressed",String(!watching));
 $("watch").setAttribute("aria-pressed",String(watching));
}
for(const i of [1,4,5]){
 const card=element("div");card.append(image(i));$("cards").append(card);
}
for(const [id,items] of [["avatars",costumes],["colours",labels]]){
 items.forEach((label,i)=>{
  const b=control("",()=>{if(id==="avatars")avatar=i;else colour=i;choices()});
  b.setAttribute("aria-label",label);if(id==="avatars")b.append(image(i));$(id).append(b);
 });
}
function setup(kind,code=""){
 mode=kind;watching=false;
 const create=kind==="create";
 $("title").textContent=create?"Create a room":"Join a room";
 $("submit").textContent=create?"Create room":"Join room";
 $("codeLabel").hidden=$("code").disabled=$("roles").hidden=create;
 $("code").value=code;
 choices();message("");view("setup");
}
$("create").onclick=()=>setup("create");
$("join").onclick=()=>setup("join");
$("back").onclick=()=>reset("");
$("play").onclick=()=>{watching=false;choices()};
$("watch").onclick=()=>{watching=true;choices()};
$("profile").onsubmit=evt=>{
 evt.preventDefault();
 const code=$("code").value.replace(/\s/g,"");
 if(mode==="join"&&!/^\d{6}$/.test(code))return message("Enter all six digits.");
 if(!$("name").value.trim())return message("Enter a nickname.");
 connect({op:mode,code,name:$("name").value,avatar,colour,watching});
};
function reset(reason){
 stopGame();
 clearTimeout(retry);clearTimeout(deadline);
 const ws=socket;socket=null;ws?.close();storage.clear();seat=state=null;attempt=0;
 $("modal").close();$("submit").disabled=false;$("roster").replaceChildren();
 $("digits").textContent="";$("panel").replaceChildren();
 managing=false;badge("MULTIPLAYER");view("home");message(reason);
}
function send(op,fields={}){
 if(socket?.readyState!==WebSocket.OPEN||!seat){message("Waiting for a connection…");return}
 socket.send(JSON.stringify({op,...fields}));
}
function connect(handshake){
 if(socket&&socket.readyState<=1)return; if(handshake.op!=="resume")storage.clear();
 clearTimeout(retry);$("submit").disabled=true;
 badge("CONNECTING");message(handshake.op==="resume"?"Restoring your seat…":"Opening the lobby…");
 const uri=new URL("/live",location.href);uri.protocol=location.protocol==="https:"?"wss:":"ws:";
 let ws;
 try{ws=socket=new WebSocket(uri)}catch{return reset("Multiplayer is unavailable. Check your connection.")}
 deadline=setTimeout(()=>{if(ws===socket)ws.close()},15000);
 ws.onopen=()=>ws.send(JSON.stringify(handshake));
 ws.onmessage=evt=>{
  if(socket!==ws)return;
  const data=JSON.parse(evt.data);
  if(data.type==="pong"){latency=Math.min(500,(performance.now()-probe)/2);return}
  if(data.type==="warning"){$("modal").close();return message(data.message);}
  if(data.type==="error"){
   if(handshake.op==="resume")return reset(data.message);
   socket=null;ws.close();$("submit").disabled=false;message(data.message);badge("TRY AGAIN");return;
  }
  if(data.type==="welcome"){
   const first=!seat;
   seat=data;storage.save();clearTimeout(deadline);attempt=0;
   if(first)view("lobby");
   probe=performance.now();send("ping");
   return;
  }
  if(data.type==="room"){
   const before=state;state=data;
   if(!before)applyStudio(data);
   message("");badge(data.locked?"LOCKED":"● LIVE");
   render();
   if(before&&before.host!==state.host)message(state.host===seat.id?"You’re the new host.":person(state.host)?.name+" is now hosting.");
   if(!before&&selfSeat()?.colour!==colour&&handshake.op!=="resume")message("That colour was taken. You’re "+labels[selfSeat().colour]+".");
  }
 };
 ws.onclose=evt=>{
  if(socket!==ws)return;
  socket=null;stopGame();clearTimeout(deadline);$("submit").disabled=false;
  const ended={4000:"You left the room.",4002:"Room closed or expired.",4003:"The host removed you.",4004:"This seat is open in another tab."};
  if(ended[evt.code])return reset(ended[evt.code]);
  const auth=storage.read()||seat;
  if(!auth){badge("OFFLINE");message("Couldn’t reach the lobby. Check your connection and try again.");return}
  if(++attempt>Math.ceil((state?.limits?.seatGrace??120)/4)+5)return reset("Couldn’t reconnect. Join again using the room code.");
  $("modal").close();badge("RECONNECTING");message("Reconnecting… Your seat is held temporarily.");
  $("ready").disabled=true;
  retry=setTimeout(()=>connect({op:"resume",code:auth.code,token:auth.token}),Math.min(4000,500*attempt));
 };
}
const person=id=>state?.seats.find(p=>p.id===id);
const selfSeat=()=>person(seat?.id);
function render(){
 const me=selfSeat();if(!me)return;
 if(state.stage!=="lobby"){renderGame();return}
 if(!$("game").hidden){stopGame();view("lobby")}
 const host=state.host===me.id, players=state.seats.filter(p=>!p.watching);
 $("digits").textContent=state.code.slice(0,3)+" "+state.code.slice(3);
 $("codeTitle").textContent=state.locked?"LOCKED ROOM":"ROOM CODE";
 $("count").textContent="Players · "+players.length+" / "+(state.limits?.players??12);
 $("manage").hidden=$("close").hidden=!host;
 $("ready").hidden=me.watching;
 $("ready").disabled=false;
 $("ready").textContent=me.ready?"✓ Ready · Tap to undo":"I'm ready";
 $("ready").classList.toggle("done",me.ready);
 const list=$("roster");list.replaceChildren();
 const row=p=>{
  const el=element("div","","seat");el.style.setProperty("--tone",tones[p.colour]);
  const identity=element("div");identity.append(element("strong",p.name),element("small",[p.id===me.id?"You":"",p.id===state.host?"Host":""].filter(Boolean).join(" · ")));
  const tag=!p.online?"Reconnecting":p.watching?"Watching":p.ready?"✓ Ready":"Waiting";
  el.append(image(p.avatar),identity,element("span",tag,!p.online?"lost":p.ready?"ok":""));
  list.append(el);
 };
 players.forEach(row);
 if(state.seats.length>players.length){
  list.append(element("small","WATCHING · "+(state.seats.length-players.length)));
  state.seats.filter(p=>p.watching).forEach(row);
 }
 $("status").textContent=!person(state.host)?.online?"Waiting for the host to reconnect…":state.allReady?"Everyone’s ready!":players.length<2?"Invite another player to test the room.":players.filter(p=>p.ready&&p.online).length+" of "+players.length+" ready";
 $("choose").hidden=!host||!state.allReady;
 firstVisit();
 if(managing&&$("modal").open){if(host)manage();else $("modal").close()}
}
function dialog(title,...nodes){
 $("dialogTitle").textContent=title;$("panel").replaceChildren(...nodes);
 if(!$("modal").open)$("modal").showModal();
}
$("dismiss").onclick=()=>$("modal").close();
$("modal").onclose=()=>{managing=false};
function confirmAction(title,copy,fn){
 managing=false;
 dialog(title,element("p",copy),control("Cancel",()=>$("modal").close()),control(title,()=>{$("modal").close();fn()},"gold"));
}
function manage(){
 managing=true;
 const lock=control(state.locked?"Unlock room":"Lock new joins",()=>send("lock",{value:!state.locked}),"gold");
 const rows=state.seats.map(p=>{
  const box=element("div","","admin");
  box.append(element("strong",p.name+(p.id===seat.id?" · You":"")));
  if(state.stage==="lobby")box.append(control(p.watching?"Make player":"Move to watch",()=>send("role",{id:p.id})));
  if(p.id!==seat.id){
   if(p.online)box.append(control("Make host",()=>confirmAction("Transfer host","Give "+p.name+" room controls?",()=>send("transfer",{id:p.id}))));
   box.append(control("Remove",()=>confirmAction("Remove player","Remove "+p.name+"? Lock the room first to prevent rejoining.",()=>send("remove",{id:p.id})),"danger"));
  }
  return box;
 });
 dialog("Manage room",lock,element("p","Locking keeps current seats open for reconnects."),...rows);
}
$("manage").onclick=manage;
$("ready").onclick=()=>send("ready",{value:!selfSeat().ready});
$("close").onclick=()=>confirmAction("Close room","Everyone will leave this lobby.",()=>send("close"));
$("leave").onclick=()=>confirmAction("Leave room","Your seat will be released.",()=>send("leave"));
async function copy(value,btn){
 try{await navigator.clipboard.writeText(value);const old=btn.textContent;btn.textContent="Copied!";setTimeout(()=>{if(btn.textContent==="Copied!")btn.textContent=old},1250)}
 catch{window.prompt("Copy this invitation",value)}
}
$("digits").onclick=()=>copy(state.code,$("digits"));
$("invite").onclick=()=>{
 managing=false;
 const qr=element("img","","qr");qr.alt="Scan to join";qr.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(seat.qr);
 const button=control("Copy link",()=>copy(seat.link,button));
 const share=control("Share invitation",async()=>{
  try{await navigator.share({title:"Bet On It!",text:"Join my room "+state.code,url:seat.link})}
  catch(e){if(e.name!=="AbortError")copy(seat.link,share)}
 },"gold");
 dialog("Invite friends",qr,element("h2",state.code),element("p",state.locked?"The host must unlock before anyone new can join.":"Scan or share this link to join."),...(navigator.share?[share]:[]),button);
};
const saved=storage.read(),invite=location.hash.match(/^#join=(\d{6})$/);
if(invite)history.replaceState(null,"",location.pathname);
if(saved&&(!invite||saved.code===invite[1]))connect({op:"resume",code:saved.code,token:saved.token});
else if(invite)setup("join",invite[1]);

// Beat the Bet. Only server snapshots change gameplay.
function applyStudio(data){
 const pref=data.preferences;if(!pref)return;
 const a=pref.appearance,au=pref.audio;
 if(a.custom){for(const [k,v] of Object.entries({background:a.background,surface:a.surface,button:a.button,radius:a.radius+"px",scale:a.textScale/100}))document.documentElement?.style.setProperty("--studio-"+k,v);document.body?.classList.add("studio-custom")}
 for(const k of ["easy","medium","hard","extreme"])document.documentElement?.style.setProperty("--level-"+k,a[k]);
 sound=au.music||au.effects;
 if(music)music.volume=au.volume/100;
 if(!au.motion)document.body?.classList.add("studio-still");
}
let draft=null,screenKey="",latency=0,probe=0,clockId,lastAlert="",lastWin="",sound=true,track=null;
const music=typeof Audio==="undefined"?null:new Audio();
if(music){music.loop=true;music.volume=.23}
function playTrack(key){
 if(!music)return;
 if(!sound||state?.preferences?.audio?.music===false||!state||state.host!==seat?.id||document.hidden||state.game?.paused||!key){
  music.pause();return;
 }
 const a=state.preferences?.audio;key=a?.[{challenge:"lobbyTrack",round:"roundTrack",rush:"rushTrack"}[key]]||key;
 if(track!==key){music.src="assets/"+key+".mp3";track=key}
 if(music.paused)music.play().catch(()=>{});
}
function stopGame(){
 clearInterval(clockId);playTrack(null);screenKey="";draft=null;
 $("game").replaceChildren();
}
document.addEventListener?.("visibilitychange",()=>{if(document.hidden)playTrack(null);else if(state?.game&&socket?.readyState===WebSocket.OPEN){send("sync");renderGame(true)}});
function notifyTurn(){
 if(sound&&typeof navigator!=="undefined")navigator.vibrate?.([90,50,90]);
}
$("choose").onclick=()=>{playTrack("challenge");send("choose")};
function turn(op,fields={}){send(op,{turn:state.game.key,...fields})}
function playButton(text,op,css="",fields={}){
 const key=state.game?.key;
 return control(text,()=>send(op,{turn:key,...fields}),css);
}
function block(cls,...nodes){const e=element("div","",cls);e.append(...nodes);return e}
const heading=t=>element("h2",t),detail=t=>element("p",t),label=t=>element("small",t,"kicker");
const gameHost=()=>state.host===seat.id;
function navButtons(){
 const btns=[control("Invite",$("invite").onclick,"link")];
 if(state.game)btns.push(control("How to play",showRules,"link"));
 if(gameHost())btns.push(control("Manage",manage,"link"));
 btns.push(control(sound?"Sound on":"Sound off",()=>{sound=!sound;if(sound&&gameHost())playTrack("challenge");renderGame(true)},"link"));
 return block("row matchNav",...btns)
}
function rulesCopy(){return [
 detail("The player chooses their bet before seeing the category. Say the answers out loud before time runs out."),
 detail("The judge reads the card, counts correct answers without repeats, and decides whether the player succeeded."),
 detail("Accept: earn "+state.beat.acceptWin+" points on success or lose "+state.beat.acceptLoss+". Double Down: a bigger target (or less time for a Wild task), earn "+state.beat.doubleWin+" or lose "+state.beat.doubleLoss+"."),
 detail("Special cards change a rule. Wild cards replace the usual naming challenge with a surprise task. Personal cards can be swapped with no penalty."),
 detail(state.preferences?.tutorials?.rules||"The roles rotate after each turn. Everyone else watches or helps if the card asks them to.")
]}
function showRules(){if(state.mode==="classic")return classicHelp();dialog("How to play Beat the Bet",...rulesCopy(),...helpOptions(),control("Got it",()=>$("modal").close(),"gold"))}
function lobbyButton(){
 return control("Return to lobby",()=>{
  if(state.game&&state.game.phase!=="final")confirmAction("Return to lobby","End this game for everyone and clear its scores?",()=>send("lobby"));
  else send("lobby");
 },"link")
}
function configure(box){
 const regular=state.packs.map((p,i)=>p.adult?-1:i).filter(i=>i>=0);
 const n=state.seats.filter(p=>!p.watching).length;
 const classic=state.mode==="classic",pref=classic?state.classic:state.beat;
 const title=classic?"Classic":"Beat the Bet";
 const d=draft??={mode:"standard",goal:pref.goal,rounds:classic?0:n>=5?pref.largeRounds:pref.rounds,seconds:30,wild:10,specials:15,personal:true,extreme:true,adult:false,packs:regular.slice()};
 const refresh=()=>renderGame(true);
 const option=(name,on,fn)=>{
  const b=control(name,()=>{fn();refresh()},on?"opt selected":"opt");
  b.setAttribute("aria-pressed",String(on));return b;
 };
 const choices=(title,key,pairs)=>block("field",heading(title),block("choices",...pairs.map(([value,name])=>option(name,d[key]===value,()=>{d[key]=value}))));
 box.append(label(title.toUpperCase()+" · "+n+" PLAYERS"),element("h1","Set up the game"),control("How to play",showRules,"link"),
  choices("How would you like to play?","mode",[["standard","Standard"],["wild","With Wild cards"],["custom","Customise"]]),
  detail(d.mode==="custom"?"Choose your packs, time and twists.":"All regular packs. "+pref.seconds+" seconds per turn. "+(pref.extreme?"Includes Extreme. ":"")+"No 18+ cards. "+(d.mode==="wild"?"Wild tasks can replace a normal bet.":"Special cards can change one rule.")),
  classic?d.mode==="custom"?choices("Winning score","goal",Array.from(new Set([10,20,30,pref.goal,0])).map(x=>[x,x?"First to "+x:"Endless"])):detail("First to "+pref.goal+(pref.roundBudget?" or highest score after "+n*Math.max(2,Math.ceil(pref.roundBudget/n))+" rounds.":"."))
  :choices("Turns each","rounds",[...new Set([1,3,5,8,pref.rounds,pref.largeRounds,0])].sort((a,b)=>(a||99)-(b||99)).map(n=>[n,n?String(n):"Endless"])));
 if(d.mode==="custom"){
  const packList=block("packs");
  state.packs.forEach((p,i)=>{
   if(p.adult&&!d.adult)return;
   const on=d.packs.includes(i);
   packList.append(option(p.icon+" "+p.theme+(p.adult?" · 18+":""),on,()=>{d.packs=on?d.packs.filter(x=>x!==i):[...d.packs,i]}))
  });
  box.append(choices("Seconds per turn","seconds",[[30,"30"],[45,"45"],[60,"60"]]),
   heading("Categories · "+d.packs.length),
   option("18+ categories · "+(d.adult?"Shown":"Hidden"),d.adult,()=>{
    d.adult=!d.adult;if(!d.adult)d.packs=d.packs.filter(i=>!state.packs[i].adult);
   }),
   block("row",control("Add all",()=>{d.packs=d.adult?state.packs.map((_,i)=>i):regular.slice();refresh()},"link"),
   control("Clear",()=>{d.packs=[];refresh()},"link")),packList,
   ...[["extreme","Extreme difficulty"],["personal","Personalised prompts"]].map(([key,name])=>option(name+" · "+(d[key]?"On":"Off"),d[key],()=>{d[key]=!d[key]})),
   choices("Special cards · change a rule","specials",[[0,"Off"],[15,"15%"],[30,"30%"]]),
   choices("Wild cards · replace the bet","wild",[[0,"Off"],[10,"10%"],[20,"20%"]]));
 }
 const adult=d.mode==="custom"&&d.packs.some(i=>state.packs[i].adult);
 const start=control(adult?"Start with 18+ cards":"Start "+title,()=>{
  const submit=()=>{playTrack("challenge");send("start",{config:d})};
  if(adult)confirmAction("Start with 18+ cards","Confirm everyone in the room is 18 or over.",submit);else submit();
 },"gold");
 start.disabled=!state.allReady||d.mode==="custom"&&!d.packs.length;
 box.append(start,control("Change game",()=>send("choose"),"link"));
}
function leaderboard(g){
 const board=block("rankings");
 let previous=null,rank=0;
 Object.keys(g.scores).sort((a,b)=>g.scores[b]-g.scores[a]).forEach((id,i)=>{
  const points=g.scores[id];if(points!==previous)rank=i+1;previous=points;
  const row=block("seat",label("#"+rank),element("strong",g.names[id]),element("b",points+" pts"));
  row.style.setProperty("--tone",tones[person(id)?.colour??0]);board.append(row);
 });
 return board;
}
function winner(g){
 const best=Math.max(...Object.values(g.scores));
 return Object.keys(g.scores).filter(id=>g.scores[id]===best).map(id=>g.names[id]).join(" & ");
}
function betButton(g,double){
 const title=double?"Double Down":"Accept",target=double?g.raised:g.base;
 const count=g.kind==="wild"?(double?g.seconds/2:g.seconds)+"s":"Name "+target;
 const b=playButton(title+" · "+count,"bet",double?"risk":"gold",{double});
 b.append(element("small","Win "+g.stakes[double?"doubleWin":"acceptWin"]+" points · Lose "+g.stakes[double?"doubleLoss":"acceptLoss"]+" points"));
 return b;
}
// Classic: only the controller records the winning spoken bid.
let bidDraft=null;
function classicHelp(){
 dialog("How to play Classic",
  detail("The controller chooses a difficulty. Everyone bids aloud on how many different answers they can give before time runs out."),
  detail("The controller selects the highest bidder and enters their number. The named judge starts the clock and taps once per valid answer. No repeats."),
  detail("Hit the bid to earn the card’s points. Miss it to lose the displayed penalty. Keep answering for the bonus."),
  detail("Special cards change one rule. A Wild task replaces bidding if accepted. On personal cards the named subject judges, or the group agrees together."),
  detail("Control rotates after every round. Reach the goal or lead at the round limit. Tied leaders share first place."),
  ...helpOptions(),control("Got it",()=>$("modal").close(),"gold"));
}
function classicHeader(box,g){
 const goal=g.goal?"First to "+g.goal:"Endless";
 box.append(block("row",label("CLASSIC · ROUND "+g.round+(g.rounds?" / "+g.rounds:"")+(g.adult?" · 18+":"")),
  control("🏆 Scores",()=>dialog("Scores",leaderboard(g)),"link")));
 const owner=g.names[g.owner],mine=g.owner===seat.id;
 if(mine&&lastAlert!==g.key){lastAlert=g.key;notifyTurn()}
 const who=block("role "+(mine?"active":"watch"),image(person(g.owner).avatar),
   block("",label(mine?"YOU’RE IN CONTROL":"CONTROLLER"),heading(owner+" is in control"),detail(goal+" · "+g.scores[g.owner]+" pts")));
 who.style.setProperty("--who",tones[person(g.owner).colour]);box.append(who);
}
function classicStakes(g){
 return "Hit +"+g.win+" pts · Miss "+(g.loss?"−"+g.loss:"0")+" pts"+
   (g.bonus?" · "+g.gap+" extra answers for +"+g.bonus:"");
}
function classicOffer(box,g){
 classicHeader(box,g);
 const mine=g.owner===seat.id,owner=g.names[g.owner];
 if(g.phase==="pick"){
  box.append(heading(mine?"Pick a difficulty":owner+" is choosing a difficulty"));
  const grid=block("classicLevels");
  for(const [level,s] of Object.entries(g.levels)){
   const tile=mine?playButton(level,"difficulty","classicTile",{level}):element("div",level,"classicTile");
   tile.style.setProperty("--tile","var(--level-"+level.toLowerCase()+", "+({Easy:"#73ebc2",Medium:"#ffbf6e",Hard:"#ff8799",Extreme:"#cd94ff"})[level]+")");
   tile.append(element("small","Win "+s.win+" · Lose "+s.loss));grid.append(tile);
  }
  box.append(grid,detail("When the card appears, bid out loud. The highest bidder plays."));
  return;
 }
 if(g.phase==="wild"){
  box.append(block("table",label("WILD CARD · "+g.seconds+"s"),element("h1",g.modifier),detail(g.rule),
   heading(owner+" plays · "+g.names[g.judge]+" judges"),detail(classicStakes(g))));
  if(mine)box.append(playButton("Take the challenge","acceptWild","gold"),playButton("Pass and choose difficulty","swap","link"));
  else box.append(detail(owner+" decides whether to take the challenge."));
  return;
 }
 const face=block("table",label(g.theme+" · "+g.level+" · "+g.seconds+"s"));
 if(g.modifier)face.append(element("b",g.modifier,"twist "+g.kind),detail(g.rule));
 face.append(element("h1",g.prompt||"Bid on the theme"),detail(g.twist==="duel"?"Most answers wins "+g.win+" points":classicStakes(g)));
 face.style.borderColor="var(--level-"+g.level.toLowerCase()+", #657dac)";
 box.append(face,heading("Bid out loud"));
 const ids=Object.keys(g.names).filter(id=>id!==g.subject);
 if(!mine){
  box.append(detail(seat.id===g.subject?"You judge this card. Let the others bid.":ids.includes(seat.id)?owner+" will enter the winning bid.":"Watch while the players bid."));
  return;
 }
 if(bidDraft?.key!==g.key)bidDraft={key:g.key,bidder:"",target:"",helper:"",word:""};
 const d=bidDraft;
 function names(choices,key){
  const list=block("classicNames");
  for(const id of choices){
   const b=control(g.names[id],()=>{
    d[key]=id;if(d.helper===d.bidder)d.helper="";
    renderGame(true);
   },"opt"+(d[key]===id?" selected":""));
   b.style.setProperty("--who",tones[person(id).colour]);b.setAttribute("aria-pressed",String(d[key]===id));list.append(b);
  }
  return list;
 }
 box.append(label("Who bid highest?"),names(ids,"bidder"));
 if(d.bidder){
  const bid=element("input");bid.type="number";bid.inputMode="numeric";bid.min=1;bid.max=999;bid.placeholder="Winning bid";bid.value=d.target;
  bid.setAttribute("aria-label","Winning bid for "+g.names[d.bidder]);
  const lock=control("Lock in bid",null,"gold");
  function refresh(){
   const valid=/^[1-9]\d{0,2}$/.test(d.target);
   lock.disabled=!valid||g.twist==="team"&&!d.helper||g.twist==="ban"&&!d.word.trim();
   lock.textContent=valid?"Lock in "+g.names[d.bidder]+" · "+d.target:"Lock in bid";
  }
  bid.oninput=()=>{d.target=bid.value;refresh()};
  const bump=n=>{d.target=String(Math.min(999,Math.max(1,(parseInt(d.target,10)||0)+n)));bid.value=d.target;refresh()};
  box.append(label("Winning bid for "+g.names[d.bidder]),block("classicBid",control("−",()=>bump(-1)),bid,control("+",()=>bump(1))));
  if(g.twist==="team")box.append(label("Who will help "+g.names[d.bidder]+"?"),names(ids.filter(id=>id!==d.bidder),"helper"));
  if(g.twist==="ban"){
   const word=element("input");word.placeholder="Word chosen by the group";word.maxLength=30;word.value=d.word;
   word.setAttribute("aria-label","Forbidden word");word.oninput=()=>{d.word=word.value;refresh()};
   box.append(label("Forbidden word"),word);
  }
  lock.onclick=()=>send("lockBid",{turn:g.key,bidder:d.bidder,target:Number(d.target),word:d.word,helper:d.helper});
  refresh();box.append(lock);
 }
 box.append(playButton("Change category","swap","link"));
}
function classicReady(box,g,card,judging){
 card.append(label(g.kind==="wild"?"WILD CHALLENGE":g.theme+" · "+g.level),
  element("h1",g.kind==="wild"?g.modifier:g.prompt||"Topic revealed at Go"),
  heading(g.kind==="wild"?g.seconds+" seconds":g.names[g.player]+" · Name "+g.target+" in "+g.seconds+"s"),
  detail(g.twist==="duel"?"Most answers wins "+g.win+" points":classicStakes(g)));
 box.append(card);
 if(g.kind==="wild")card.append(detail(g.rule));
 if(judging)box.append(detail("Start when everyone is ready. "+(g.kind==="wild"?"Check the task.":"Tap once for each correct answer.")),playButton("Start countdown","go","gold"));
 else box.append(detail(g.names[g.judge]+" starts the countdown."));
}
function classicCount(box,g,judging){
 const count=g.count+" / "+g.target;
 if(!judging){box.append(heading(count+" correct"),detail(g.names[g.judge]+" is counting."));return}
 const review=g.phase==="judge";
 const add=playButton(count+(review?" · Correct +1":" · Count answer"),"count","counter",{change:1,correct:review});
 const undo=playButton("Undo","count","undo",{change:-1,correct:review});undo.disabled=!g.count;
 box.append(block("row",add,undo),detail(review?"Check the count before confirming.":"Count each different correct answer once."));
 if(g.twist==="sudden"||g.twist==="ban")box.append(playButton(g.twist==="sudden"?"Mistake · End turn":"Forbidden word said · Score zero","mark","no",{mistake:true}));
 const finish=control(review?"Confirm "+g.count+" answers":"Finish early",()=>{
  const key=g.key;
  confirmAction("Confirm count",g.names[g.player]+" gave "+g.count+" valid answers. Record this result?",()=>send("mark",{turn:key,expected:g.count}));
 },"gold");
 box.append(finish);
}

function gameCard(box,g){
 const classic=g.mode==="classic";
 if(classic&&!g.paused&&["pick","bid","wild"].includes(g.phase))return classicOffer(box,g);
 const playing=g.player===seat.id,judging=g.judge===seat.id,host=gameHost();
 const player=g.names[g.player],judge=g.names[g.judge];
 const phase=g.phase,live=["live","study","judge"].includes(phase);
 const helping=g.helper===seat.id;
 const role=playing?"YOU’RE PLAYING":judging?"YOU’RE JUDGING":helping?"YOU’RE HELPING":"WATCHING";
 const labelLine=block("row",label((classic?"CLASSIC · ":"")+"ROUND "+g.round+(g.rounds?" / "+g.rounds:classic?"":" / ∞")+(g.adult?" · 18+":"")),
 control("🏆 Scores",()=>dialog("Scores",leaderboard(g)),"link"));
 box.append(labelLine);
 if(phase==="final"){
  box.append(label("FINAL STANDINGS"),element("h1",winner(g),"winner"),leaderboard(g));
  if(host)box.append(playButton("Play again","replay","gold"));
  else box.append(detail("Waiting for the host to choose the next game."));
  return;
 }
 const roleId=judging?g.judge:helping?g.helper:g.player;
 if(classic&&g.paused&&["pick","bid","wild"].includes(phase))box.append(heading(g.names[g.owner]+" is in control"));
 else {
 const tag=block("role "+(playing?"active":judging?"judge":"watch"),image(person(roleId).avatar),
 block("",label(role),heading(judging?judge+" is judging":helping?g.names[g.helper]+" is helping":player+"’s turn"),detail(judging?"Playing · "+player:helping?"Playing · "+player+" · Judge · "+judge:"Judge · "+judge)));
 tag.style.setProperty("--who",tones[person(roleId).colour]);box.append(tag);
 }
 if(g.paused){
  const missing=g.missing.map(id=>g.names[id]).join(" and ");
  box.append(block("table",label("GAME PAUSED"),heading(missing?"Waiting for "+missing:"Paused by the host"),
   detail(missing?"Their seat is reserved for "+state.limits.seatGrace+" seconds. The clock is frozen.":"The host can resume when everyone is ready.")));
  if(host&&missing)box.append(control("Skip this turn",()=>confirmAction("Skip this turn",g.phase==="result"?"Keep the recorded result and move on.":"Move on without awarding points.",()=>turn("skip"))));
  return;
 }
 const alertKey=g.key+":"+phase;
 if(lastAlert!==alertKey&&(playing&&phase==="bet"||judging&&["ready","live","judge"].includes(phase))){
  lastAlert=alertKey;notifyTurn();
 }
 const card=block("table");
 if(g.modifier&&!(classic&&phase==="ready"&&g.kind==="wild"))card.append(element("b",g.modifier,"twist "+g.kind),detail(g.rule));
 if(classic){
  if(g.word)card.append(heading("Don’t say “"+g.word+"”"));
  if(g.helper)card.append(heading("Helper · "+g.names[g.helper]));
  if(g.rival)card.append(detail(g.names[g.rival]+" gave "+g.previous+" answers."));
  if(phase==="ready")return classicReady(box,g,card,judging);
  if(live&&g.kind!=="wild")card.append(detail(g.twist==="duel"?"Most answers wins "+g.win+" points":classicStakes(g)));
 }
 if(phase==="bet"){
  card.append(label(g.kind==="wild"?"WILD CHALLENGE":playing?"CAN YOU NAME":"CAN "+player.toUpperCase()+" NAME"),
    element("strong",g.kind==="wild"?g.seconds+"s":String(g.base),"bigNumber"),
    heading(g.kind==="wild"?"Double Down halves the time":"in "+g.seconds+" seconds?"));
  box.append(card);
  if(playing)box.append(betButton(g,false),betButton(g,true));
  else box.append(heading(player+" is choosing a bet"),detail(judging?"You decide whether "+player+" succeeds. Wait for the reveal.":helping?"You and "+player+" take turns giving answers.":"Watch the countdown for the reveal."));
 }else if(phase==="countdown"){
  card.append(label(g.double?"DOUBLE DOWN!":"BET LOCKED IN!"),heading(g.kind==="wild"?g.seconds+" seconds":"Name "+g.target+" in "+g.seconds+"s"));
  box.append(card);
 }else if(live){
  card.append(label(g.theme+" · "+g.level),
   element("b",(g.double?"DOUBLE DOWN · ":"")+(g.kind==="wild"?"WILD CARD":"NAME "+g.target),"target"),
   element("h1",g.prompt),detail(g.hint));
  card.style.borderColor="var(--level-"+g.level?.toLowerCase()+", #556c9e)";
  box.append(card);
 }else if(phase==="result"){
  const key=g.key+"result";
  if(lastWin!==key){
   lastWin=key;
   if(host&&sound&&state.preferences.audio.effects&&typeof Audio!=="undefined"){const cue=new Audio("assets/"+(g.success?"success":"fail")+".mp3");cue.volume=state.preferences.audio.effectVolume/100;cue.play().catch(()=>{})}
  }
  box.append(block("table",label(classic?(g.note||(g.success?"SUCCESS":"MISSED")):g.success?"BET BEATEN!":"BET LOST"),element("strong",(g.delta>0?"+":"")+g.delta,g.delta>0?"win":"miss"),
   heading(player+" · "+g.scores[g.player]+" points"),...(classic&&g.kind!=="wild"?[detail(g.count+" valid answers")]:[]),detail(g.upNext?"Up next · "+g.names[g.upNext]:"Last turn complete")));
  if(judging)box.append(playButton(g.upNext?(g.follow?"Next challenger":classic?"Next round":"Next turn"):"See final scores","next","gold"));
  else box.append(detail(judge+" moves the game on."));
 }
 if(["countdown","live","study"].includes(phase)){
  const time=element("strong","","clock"),bar=element("progress");
  bar.max=phase==="countdown"?g.countdown:g.seconds;
  card.append(time,bar);
  const end=performance.now()+g.remaining-latency;
  function tick(){
   const sec=Math.max(0,(end-performance.now())/1000);
   time.textContent=phase==="countdown"?String(Math.ceil(sec)||"Go!"):phase==="study"?"Study · "+Math.max(0,Math.ceil(sec-g.seconds+6))+"s":Math.ceil(sec)+"s";
   bar.value=sec;
   if(phase==="study"&&sec<=g.seconds-6&&playing)card.querySelector("h1").textContent="Say the list in order";
   if(live&&sec<=10)playTrack("rush");
  }
  tick();clockId=setInterval(tick,100);
 }
 if(phase==="judge")box.append(label(g.memory?"CHECK THE LIST":"TIME’S UP"));
 if(classic&&live&&g.kind!=="wild")return classicCount(box,g,judging);
 if(live&&g.kind!=="wild"){
  const count=g.count+" / "+g.target;
  if(judging){
   box.append(detail("Count each correct answer. No repeats."));
   const add=playButton(count+" · Count answer","count","counter",{change:1});
   add.disabled=phase==="judge"||g.count>=g.target;
   const undo=playButton("Undo","count","undo",{change:-1});undo.disabled=!g.count;
   box.append(block("row",add,undo));
  }else box.append(heading(count+" correct"));
 }
 if(live&&judging){
  if(g.memory&&phase==="live")box.append(playButton("Check list","check","gold"));
  if(!g.memory||phase==="judge")box.append(heading("Did "+player+(g.kind==="wild"?" complete the task?":" name "+g.target+"?")),
   block("row",playButton("No","mark","no",{success:false}),playButton("Yes","mark","yes",{success:true})));
 }else if(phase==="judge")box.append(detail(judge+" is checking the result."));
 if(!classic&&g.kind==="personal"&&(playing||judging)&&["live","bet"].includes(phase))
  box.append(playButton("Swap card · No penalty","swap","link"));
}
function renderGame(local=false){
 const box=$("game"),g=state.game,host=gameHost();
 clearInterval(clockId);
 if(!local&&g)g.received=performance.now();
 if(local&&g){const t=performance.now();if(!g.paused)g.remaining=Math.max(0,g.remaining-(t-g.received));g.received=t}
 const key=state.stage+(g?g.key+g.phase+g.paused+(state.guide?.step||"")+!!state.guide?.mine:"");
 if(key!==screenKey){
  if(state.stage==="setup"||state.stage==="choose")draft=null;
  if($("modal").open)$("modal").close();
  view("game");screenKey=key;
 }
 if(managing&&$("modal").open){if(host)manage();else $("modal").close()}
 playTrack(!host||g?.paused||g?.phase==="final"?null:["live","study"].includes(g?.phase)?g.remaining<=10000?"rush":"round":"challenge");
 box.replaceChildren(navButtons());
 if(g)guidedGame(box,g);
 else if(!host)box.append(block("table",label("PARTY LOBBY"),heading(person(state.host)?.name+" is setting up the game"),detail("You’ll see your role here when play starts.")));
 else if(state.stage==="choose"){
  const beatMode=control(state.beat.enabled?"Beat the Bet →":"Beat the Bet · Unavailable",()=>send("setup"),"gold");beatMode.disabled=!state.beat.enabled;box.append(element("h1","Choose a game"),beatMode);
  const classicMode=control(state.classic.enabled?"Classic →":"Classic · Unavailable",()=>send("setup",{mode:"classic"}),"classicMode");
  classicMode.disabled=!state.classic.enabled;box.append(classicMode);
  for(const n of ["Improv","Quickfire","Just for Kids"]){
   const b=control(n+" · Coming soon");b.disabled=true;box.append(b)
  }
 }else configure(box);
 if(host){
  if(g&&g.phase!=="final")box.append(block("row",playButton(g.manual?"Resume":"Pause","pause","link",{value:!g.manual}),
   control("End game",()=>confirmAction("End game","Show scores for completed turns?",()=>turn("end")),"link danger")));
  box.append(lobbyButton());
 }
 box.append(control("Leave room",$("leave").onclick,"link danger"));
}

// Guides use the game's own colours and text so there are no screenshot URLs to load.
let welcomed=false, bookKey="", pageIndex=0;
function roomGuide(){
 const close=()=>$("modal").close();
 dialog("One phone each",block("lessonArt",label("YOUR DEVICE"),heading(selfSeat().name),detail(selfSeat().watching?"You’re watching this game.":"Keep your phone with you.")),
 detail("The host chooses the game. Your phone tells you when to act. When someone else has control, follow along here."),
 detail("Say answers and Classic bids out loud. Only the person with the controls needs to tap."),
 control(selfSeat().watching?"Watch the room":"Got it · Back to lobby",close,"gold"),control("Skip tutorial",close,"lessonSkip"));
}
$("roomHelp").onclick=roomGuide;
function firstVisit(){
 if(welcomed||!state.preferences?.tutorials?.welcome||$("modal").open)return;
 welcomed=true;
 try{
  if(localStorage.getItem("bet.room.welcome.1"))return;
  localStorage.setItem("bet.room.welcome.1","yes");
 }catch{}
 roomGuide();
}
function pages(){
 const s=state.beat;
 return state.mode==="classic"?[
 ["Pick a difficulty","The controller picks a card. Look at the points you could win or lose before choosing.",["Easy","Medium",state.game?.levels?.Extreme?"Hard · Extreme":"Hard"]],
 ["Bid out loud","Say how many different answers you can give. The controller taps the highest bidder’s name and enters their bid.",["Name fruits","“I can name 5!”","“I can do 7!”"]],
 ["Beat the clock","The judge starts the timer and taps once per correct answer. No repeats. The bidder earns points for reaching the bid or loses the shown penalty for missing it.",["Target · 7","Apple, pear, plum…","3 / 7 · Count answer"]],
 ["Watch for twists","Special cards change one rule. A Wild card offers a surprise task instead of bidding. Control rotates each round. Reach the goal or finish with the most points.",["Wild card","Take the challenge","Or pass"]]
 ]:[
 ["Choose before the reveal","The player decides how many answers to risk before seeing the topic. Everyone else watches the choice.",["Name 5 in 30s","Accept","Double Down"]],
 ["Weigh the risk","Double Down raises the target, or halves the time on a Wild task. Only the player gains or loses points.",["Accept · win "+s.acceptWin+" or lose "+s.acceptLoss+" pts","Double Down · win "+s.doubleWin+" or lose "+s.doubleLoss+" pts"]],
 ["Answer out loud","After the countdown the player gives different answers. The judge taps once for each correct answer and confirms the result.",["Name fruits","Apple, pear, plum…","3 / 5 · Count answer"]],
 ["Roles rotate","A special changes one rule. A Wild card replaces naming with a task. Follow your role on screen. The highest score at the end wins.",["Tag Team","Take turns answering","Only the player scores"]]
 ];
}
function illustrated(index,move,finish){
 const all=pages(),[title,copy,items]=all[index];
 const art=block("lessonArt",label("EXAMPLE"),...items.map((t,i)=>element("div",t,"sample sample"+i)));
 const nav=block("row");
 if(index)nav.append(control("Back",()=>move(index-1),"link"));
 nav.append(control(index===all.length-1?"I’m ready":"Next →",index===all.length-1?finish:()=>move(index+1),"gold"));
 return block("table lesson",label((state.mode==="classic"?"CLASSIC":"BEAT THE BET")+" · "+(index+1)+" / "+all.length),heading(title),art,detail(copy),nav,control("Skip tutorial",finish,"lessonSkip"));
}
function reviewPage(i=0){
 dialog("How to play",illustrated(i,reviewPage,()=>$("modal").close()));
}
function helpOptions(){
 const v=state.guide;
 const items=[control("View illustrated guide",()=>reviewPage())];
 if(["live","countdown","study"].includes(state.game?.phase))items.unshift(detail("The shared timer keeps running while you read."));
 if(v?.available)items.push(control(v.enabled?"Skip guided playthrough":"Restart guided playthrough",()=>{
  $("modal").close();turn("guidance",{value:!v.enabled});
 }));
 return items;
}
function coach(g,role){
 const name=id=>g.names[id], wild=g.kind==="wild",owner=name(g.owner);
 const instructions={
  controller:["You’re in control","Choose a difficulty. Read the card aloud and invite bids."],
  wild:["You decide","Take the task yourself or pass to pick a difficulty."],
  caller:["Record the bid",(seat.id===g.subject?"You judge. Let the others bid. ":"Bid aloud with the group. ")+"Select the highest bidder, enter their number and lock it in."],
  bidder:["Bid out loud","Say how many different answers you can name. "+owner+" enters the winning bid."],
  subject:["You’re judging","Sit out the bidding. You decide which answers about you are true."],
  player:["You’re playing",g.phase==="bet"?"Choose Accept or Double Down. The countdown starts as soon as you tap.":name(g.judge)+" starts the clock. "+(wild?"Do the task when it appears.":"Give different answers out loud.")],
  judge:["You’re judging",(g.phase==="ready"?"Start the countdown when ready. ":name(g.player)+" chooses the bet. ")+(wild?"Check the task and confirm the result.":"Tap once for each valid answer. Ignore repeats and confirm the result.")],
  helper:["You’re helping","Alternate answers with "+name(g.player)+". Only "+name(g.player)+" scores."],
  observer:["Follow along",["pick","wild"].includes(g.phase)?owner+" chooses first. Watch for the next instruction.":name(g.player)+" plays and "+name(g.judge)+" judges. Watch the round on your phone."]
 };
 const [title,copy]=instructions[role];
 const panel=block("table coach",label("GUIDED PLAY · "+selfSeat().name),heading(title),detail(copy));
 if(g.modifier)panel.append(element("b",g.modifier,"twist "+g.kind),detail(g.rule));
 return panel;
}
function guidedGame(box,g){
 const v=state.guide;
 if(!v?.step)return gameCard(box,g);
 const done=playButton("Got it","learn","gold",{step:v.step});
 if(v.step==="intro"&&v.mine){
  if(bookKey!==g.key){bookKey=g.key;pageIndex=0}
  box.append(illustrated(pageIndex,i=>{pageIndex=i;renderGame(true);window.scrollTo(0,0)},done.onclick));
 }else if(v.step==="role"&&v.mine){
  const stage=block("lessonStage "+g.phase);
  stage.inert=true;
  gameCard(stage,g);
  box.append(coach(g,v.role),stage,done,playButton("Skip guided playthrough","guidance","lessonSkip",{value:false}));
 }else {
  box.append(block("table",label(selfSeat().watching?"WATCHING":"YOU’RE READY"),heading("Waiting for "+v.waiting.map(id=>g.names[id]).join(", ")),detail("The clock stays off while they read.")));
 }
 if(gameHost()){
  const title=v.step==="intro"?"Skip introduction for everyone":"Continue for everyone";
  const turnKey=g.key;
  box.append(control(title,()=>confirmAction(title,"Close this step on every phone? Future tips stay on.",()=>send("learn",{turn:turnKey,step:v.step,everyone:true})),"link"));
 }
}
