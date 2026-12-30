// Node 24. Real sockets and actual browser script with a minimal DOM stand-in.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const url=process.argv[2]||'http://127.0.0.1:8080/';
const code=fs.readFileSync(__dirname+'/../web/app.js','utf8');
class Element{
 constructor(){this.style={setProperty(){}};this.classList={toggle(){}};this.children=[];this.value=''}
 append(...arr){this.children.push(...arr)}
 replaceChildren(...arr){this.children=arr}
 setAttribute(k,v){this[k]=v}
 showModal(){this.open=true}
 close(){if(this.open){this.open=false;this.onclose?.()}}
}
const delay=n=>new Promise(r=>setTimeout(r,n));
async function until(f,desc){
 for(let i=0;i<120;i++){if(f())return;await delay(50)}
 throw Error("Timeout "+desc)
}
function tab(hash=''){
 const elements={};
 const $=id=>elements[id]??=new Element();
 const cache={};
 const ctxt=vm.createContext({console,performance,setInterval,clearInterval,document:{getElementById:$,createElement:()=>new Element()},
 location:new URL(url+hash),history:{replaceState(){}},sessionStorage:{getItem:k=>cache[k],setItem:(k,v)=>cache[k]=v,removeItem:k=>delete cache[k]},
 window:{scrollTo(){}},URL,setTimeout,clearTimeout,WebSocket:class extends WebSocket{constructor(path){super(path,{headers:{Origin:new URL(url).origin}})}}});
 vm.runInContext(code,ctxt);
 const submit=async name=>{
   $('name').value=name;$('profile').onsubmit({preventDefault(){}});
   await until(()=>$('digits').textContent,'join '+name)
 };
 return {$,submit,get:key=>vm.runInContext(key,ctxt)}
}
(async()=>{
 const a=tab();a.$('create').onclick();await a.submit('Poppy');
 const b=tab(new URL(a.get('seat.link')).hash);
 assert.equal(b.$('code').value,a.get('state.code'));
 await b.submit("Max");await until(()=>a.get('state.seats.length===2'),'roster');
 a.$('ready').onclick();b.$('ready').onclick();
 await until(()=>b.get('state.allReady'),'ready');
 a.$('manage').onclick();a.$('panel').children[0].onclick();
 await until(()=>b.get('state.locked'),'lock');
 a.$('dismiss').onclick();
 b.get('socket.close()');
 await until(()=>b.$('badge').textContent==='RECONNECTING','offline');
 await until(()=>b.$('badge').textContent==='LOCKED','resume');
 assert(b.get('selfSeat().ready'));
 a.$('choose').onclick();
 await until(()=>a.get('state.stage==="choose"'),'choose screen');
 function controls(t){
  const list=[];
  function visit(el){if(el.onclick)list.push(el);el.children.forEach(visit)}
  visit(t.$('game'));return list
 }
 function find(t,start){return controls(t).find(x=>x.textContent.startsWith(start))}
 function tap(t,start){const btn=find(t,start);assert(btn&&!btn.disabled,start);btn.onclick()}
 tap(a,'Beat the Bet');
 await until(()=>find(a,'Standard'),'setup');
 tap(a,'Customise');tap(a,'1');tap(a,'Personalised');tap(a,'Off');tap(a,'Clear');
 // Both optional card types off keeps this test deterministic.
 a.get('draft.wild=0;draft.packs=[1];renderGame(true)');
 tap(a,'Start Beat');
 await until(()=>find(a,'Accept')&&b.get('state.stage==="play"'),'first offer');
 for(const [actor,judge] of [[a,b],[b,a]]){
  await until(()=>find(actor,'Double Down'),'role change');
  assert(!find(judge,'Accept'));
  tap(actor,'Double Down');
  await until(()=>find(judge,'0 /')&&actor.get('state.game.phase==="live"'),'countdown');
  assert(!find(actor,'Yes'));assert(!find(actor,'0 /'));
  tap(judge,'0 /');
  await until(()=>actor.get('state.game.count===1'),'sync count');
  tap(judge,'Yes');
  await until(()=>judge.get('state.game.phase==="result"'),'result');
  tap(judge,judge===b?'Next turn':'See final');
 }
 await until(()=>find(a,'Play again'),'podium');
 assert.deepEqual(Object.values(a.get('state.game.scores')),[4,4]);
 tap(a,'Play again');await until(()=>find(a,'Accept'),'replay');
 assert.deepEqual(Object.values(a.get('state.game.scores')),[0,0]);
 tap(a,'End game');a.$('panel').children.at(-1).onclick();
 await until(()=>find(a,'Play again'),'early end');
 tap(a,'Return to lobby');await until(()=>a.get('state.stage==="lobby"'),'lobby');
 console.log("Two browser scripts finished a live match, tied, replayed and returned to lobby.");
 a.$('manage').onclick();a.$('panel').children.at(-1).children[2].onclick();a.$('panel').children.at(-1).onclick();
 await until(()=>!b.$('manage').hidden,'host migration');
 b.$('close').onclick();b.$('panel').children.at(-1).onclick();
 await until(()=>a.$('message').textContent==='Room closed or expired.'&&b.$('message').textContent==='Room closed or expired.','close');
 console.log('Client script with live server passed. Create, join link, ready, lock, reconnect, transfer, close.');
})().catch(e=>{console.error(e);process.exit(1)});
