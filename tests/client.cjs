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
 const ctxt=vm.createContext({console,document:{getElementById:$,createElement:()=>new Element()},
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
 a.$('manage').onclick();a.$('panel').children.at(-1).children[2].onclick();a.$('panel').children.at(-1).onclick();
 await until(()=>!b.$('manage').hidden,'host migration');
 b.$('close').onclick();b.$('panel').children.at(-1).onclick();
 await until(()=>a.$('message').textContent==='Room closed or expired.'&&b.$('message').textContent==='Room closed or expired.','close');
 console.log('Client script with live server passed. Create, join link, ready, lock, reconnect, transfer, close.');
})().catch(e=>{console.error(e);process.exit(1)});
