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
 for(const name of ["home","setup","lobby"])$(name).hidden=name!==id;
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
 clearTimeout(retry);clearTimeout(deadline);
 const ws=socket;socket=null;ws?.close();storage.clear();seat=state=null;attempt=0;
 $("modal").close();$("submit").disabled=false;$("roster").replaceChildren();
 $("digits").textContent="";$("panel").replaceChildren();
 managing=false;badge("LOBBY PREVIEW");view("home");message(reason);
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
  if(data.type==="warning"){$("modal").close();return message(data.message);}
  if(data.type==="error"){
   if(handshake.op==="resume")return reset(data.message);
   socket=null;ws.close();$("submit").disabled=false;message(data.message);badge("TRY AGAIN");return;
  }
  if(data.type==="welcome"){
   const first=!seat;
   seat=data;storage.save();clearTimeout(deadline);attempt=0;
   if(first)view("lobby");
   return;
  }
  if(data.type==="room"){
   const before=state;state=data;
   message("");badge(data.locked?"LOCKED":"● LIVE");
   render();
   if(before&&before.host!==state.host)message(state.host===seat.id?"You’re the new host.":person(state.host)?.name+" is now hosting.");
   if(!before&&selfSeat()?.colour!==colour&&handshake.op!=="resume")message("That colour was taken. You’re "+labels[selfSeat().colour]+".");
  }
 };
 ws.onclose=evt=>{
  if(socket!==ws)return;
  socket=null;clearTimeout(deadline);$("submit").disabled=false;
  const ended={4000:"You left the room.",4002:"Room closed or expired.",4003:"The host removed you.",4004:"This seat is open in another tab."};
  if(ended[evt.code])return reset(ended[evt.code]);
  const auth=storage.read()||seat;
  if(!auth){badge("OFFLINE");message("Couldn’t reach the lobby. Check your connection and try again.");return}
  if(++attempt>30)return reset("Couldn’t reconnect. Join again using the room code.");
  $("modal").close();badge("RECONNECTING");message("Reconnecting… Your seat is held for up to two minutes.");
  $("ready").disabled=true;
  retry=setTimeout(()=>connect({op:"resume",code:auth.code,token:auth.token}),Math.min(4000,500*attempt));
 };
}
const person=id=>state?.seats.find(p=>p.id===id);
const selfSeat=()=>person(seat?.id);
function render(){
 const me=selfSeat();if(!me)return;
 const host=state.host===me.id, players=state.seats.filter(p=>!p.watching);
 $("digits").textContent=state.code.slice(0,3)+" "+state.code.slice(3);
 $("codeTitle").textContent=state.locked?"LOCKED ROOM":"ROOM CODE";
 $("count").textContent="Players · "+players.length+" / 12";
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
 $("status").textContent=!person(state.host)?.online?"Waiting for the host to reconnect…":state.allReady?"Everyone’s ready! Lobby test complete.":players.length<2?"Invite another player to test the room.":players.filter(p=>p.ready&&p.online).length+" of "+players.length+" ready";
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
  box.append(control(p.watching?"Make player":"Move to watch",()=>send("role",{id:p.id})));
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
