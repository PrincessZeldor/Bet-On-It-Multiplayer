// The actual browser editor script against a deterministic browser stand-in.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const root=path.join(__dirname,"../server");
const configs=Object.fromEntries(["offline","multiplayer"].map(e=>[e,JSON.parse(fs.readFileSync(path.join(root,e+"-default.json")))]));
const schemas=JSON.parse(fs.readFileSync(path.join(root,"studio-schema.json")));
class E{
 constructor(tag="div"){this.tagName=tag.toUpperCase();this.children=[];this.value="";this.textContent="";this.style={setProperty(){}};this.classList={toggle(){}};}
 append(...nodes){const empty=!this.children.length;this.children.push(...nodes);if(this.tagName==="SELECT"&&empty&&nodes.length)this.value=String(nodes[0].value)}
 replaceChildren(...nodes){this.children=[];if(this.tagName==="SELECT")this.value="";this.append(...nodes)}
 setAttribute(){}
 showModal(){this.open=true}
 close(){this.open=false}
 remove(){}
 get lastChild(){return this.children.at(-1)}
}
const els=Object.fromEntries("signin studio logout loginForm loginMessage password environment edition version dirty navigation pageTitle subtitle section status dialog dialogTitle dialogBody dialogClose export publish importFile csvFile".split(" ").map(id=>[id,new E()]));
const store=new Map(),document={getElementById:id=>els[id],createElement:tag=>new E(tag),body:new E(),querySelector:()=>null};
const context=vm.createContext({console,document,structuredClone,location:{hostname:"localhost",protocol:"http:",origin:"http://localhost"},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout,window:{confirm:()=>true},
 fetch:async url=>{let e=url.split("/").pop();let data=e==="status"?{configured:true,logged:true,persistentPathConfigured:true}:{revision:0,config:configs[e],schema:schemas[e],history:[{revision:0,created:0,note:"Factory settings"}]};return {ok:true,headers:{get:()=>"application/json"},json:async()=>structuredClone(data)}}});
vm.runInContext(fs.readFileSync(root+"/studio-ui/schema.js","utf8"),context);
vm.runInContext(fs.readFileSync(root+"/studio-ui/studio.js","utf8"),context);
const get=code=>vm.runInContext(code,context);
async function run(){
 await new Promise(r=>setTimeout(r,50));
 assert.equal(get("edition"),"offline");
 assert.equal(els.studio.hidden,false);
 assert.equal(get("draft.cards.topics.length"),1299);
 assert.equal(get("validateStudio(draft,spec,record.config).edition"),"offline");
 get('page="cards";render();editCard(0)');
 assert(els.dialog.open);
 const recurse=(el,test)=>[...(test(el)?[el]:[]),...el.children.filter(x=>x instanceof E).flatMap(x=>recurse(x,test))];
 const title=recurse(els.dialogBody,e=>e.tagName==="INPUT"&&e.value==="Countries")[0];
 assert(title);title.value="Updated topic from editor";title.oninput();
 const save=recurse(els.dialogBody,e=>e.tagName==="BUTTON"&&e.textContent==="Save card")[0];save.onclick();
 assert.equal(get("draft.cards.topics[0].title"),"Updated topic from editor");assert(get("dirty"));
 get('page="test";render()');assert(els.section.children.length);
 get('page="versions";render()');assert(els.section.children.length);
 await get('openEdition("multiplayer")');assert.equal(get("edition"),"multiplayer");
 assert.equal(get("draft.cards.topics[0].title"),"Countries");
 assert.equal(get("validateStudio(draft,spec,record.config).edition"),"multiplayer");
 console.log("Studio editor, card edit, edition isolation, sandbox and history rendered using the client script.");
}
run().catch(e=>{console.error(e);process.exit(1)});
