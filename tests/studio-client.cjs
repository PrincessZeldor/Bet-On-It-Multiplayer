// The actual browser editor script against a deterministic browser stand-in.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const root=path.join(__dirname,"../server");
const configs=Object.fromEntries(["offline","multiplayer"].map(e=>[e,JSON.parse(fs.readFileSync(path.join(root,e+"-default.json")))]));
const schemas=JSON.parse(fs.readFileSync(path.join(root,"studio-schema.json")));
// The live Studio adds Classic to old multiplayer profiles without changing shipped decks.
schemas.multiplayer.settings.classic=structuredClone(schemas.offline.settings.classic);
configs.multiplayer.settings.classic??=Object.fromEntries(Object.entries(schemas.multiplayer.settings.classic).map(([k,f])=>[k,structuredClone(f.default)]));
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
const els=Object.fromEntries("signin studio logout loginForm loginMessage password environment edition version dirty navigation mobileSection pageTitle subtitle section status dialog dialogTitle dialogBody dialogClose export publish importFile csvFile".split(" ").map(id=>[id,new E()]));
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
 get('page="classic";render()');
 assert.equal(els.pageTitle.textContent,"Classic");
 assert.equal(get("draft.settings.classic.goal"),20);
 get('page="test";render()');
 const old=structuredClone(configs.multiplayer);delete old.settings.classic;
 context.older=old;assert.equal(get("includeClassic(older,record.config).settings.classic.goal"),20);
 // Exercise difficulty-wide editor and the actual bulk dialogs.
 const byText=(el,tag,text)=>recurse(el,e=>e.tagName===tag&&e.textContent===text)[0];
 const byClass=(el,c)=>recurse(el,e=>String(e.className||"").split(" ").includes(c));
 const click=(el,txt)=>{const b=byText(el,"BUTTON",txt);assert(b,txt);return b.onclick()};
 const original=JSON.parse(get("JSON.stringify(draft)"));
 get('page="targets";render()');
 const panels=byClass(els.section,"target-grid")[0].children;
 assert.equal(panels.length,4);
 for(const [i,p] of panels.entries()){
  const inputs=recurse(p,e=>e.tagName==="INPUT");
  inputs[0].value=5-i;inputs[1].value=10-i;
  click(p,"Copy 30s range to 45s and 60s");
 }
 const first=recurse(panels[0],e=>e.tagName==="INPUT");
 first[1].value=1;
 click(els.section,"Review target changes");
 assert.equal(get("JSON.stringify(draft)"),JSON.stringify(original));
 assert.equal(els.dialog.open,false);
 first[1].value=10;
 click(els.section,"Review target changes");
 assert(els.dialog.open);await click(els.dialogBody,"Apply target changes");
 const all=JSON.parse(get("JSON.stringify(draft)"));
 for(const r of all.cards.topics){
  const i=["Easy","Medium","Hard","Extreme"].indexOf(r.difficulty);
  assert.deepEqual(r.bounds,[[5-i,10-i],[5-i,10-i],[5-i,10-i]]);
 }
 assert.deepEqual(all.cards.personal,original.cards.personal);
 assert.deepEqual(all.settings,original.settings);
 get("validateStudio(draft,spec,record.config)");
 click(els.section,"Undo last bulk edit");
 assert.equal(get("JSON.stringify(draft)"),JSON.stringify(original));
 // Apply only one time band, leave every other range intact.
 get('page="targets";render()');
 const easy=byClass(els.section,"target-grid")[0].children[0];
 const inputs=recurse(easy,e=>e.tagName==="INPUT");
 inputs[2].value=6;inputs[3].value=12;
 click(els.section,"Review target changes");await click(els.dialogBody,"Apply target changes");
 const partial=JSON.parse(get("JSON.stringify(draft)"));
 for(const [i,r] of partial.cards.topics.entries()){
  const old=original.cards.topics[i].bounds;
  assert.deepEqual(r.bounds,r.difficulty==="Easy"?[old[0],[6,12],old[2]]:old)
 }
 // Select across pages, retain selection outside changed filters.
 get('page="cards";render()');
 click(els.section,"Select page");
 assert.equal(get("selected.size"),25);
 click(els.section,"Next");
 const second=byClass(els.section,"card-pick")[0].children[0];
 second.checked=true;second.onchange();
 assert.equal(get("selected.size"),26);
 const filter=byClass(els.section,"filters")[0];
 const level=recurse(filter,e=>e.tagName==="SELECT")[0];
 level.value="Extreme";level.onchange();
 assert.equal(get("selected.size"),26);
 const selection=[...get("selected")];
 click(els.section,"Edit selected");
 let ranges=byClass(els.dialogBody,"range-row");
 const target=recurse(ranges[2],e=>e.tagName==="INPUT");
 target[0].value=5;target[1].value=11;
 click(els.dialogBody,"Review changes");await click(els.dialogBody,"Apply bulk edit");
 const bulk=JSON.parse(get("JSON.stringify(draft)"));
 for(const [i,r] of bulk.cards.topics.entries()){
  const old=partial.cards.topics[i];assert.deepEqual(r.bounds,selection.includes(i)?[old.bounds[0],old.bounds[1],[5,11]]:old.bounds);
 }
 assert.equal(get("selected.size"),0);
 assert.deepEqual(bulk.cards.personal,partial.cards.personal);
 get("validateStudio(draft,spec,record.config)");
 // Select all matching and test the explicit status field.
 get('collection="personal";resetFilters();render()');
 click(els.section,"Select page");
 click(els.section,"Edit selected");
 const toggle=byClass(els.dialogBody,"bulk-toggle")[0].children[0];
 toggle.checked=true;toggle.onchange();
 const enabled=byClass(els.dialogBody,"toggle")[0].children[1];
 enabled.checked=false;enabled.onchange();
 click(els.dialogBody,"Review changes");await click(els.dialogBody,"Apply bulk edit");
 assert(get("draft.cards.personal.slice(0,25).every(c=>!c.enabled)"));
 assert(get("draft.cards.personal.slice(25).every((c,i)=>c.enabled===record.config.cards.personal[i+25].enabled)"));
 click(els.section,"Undo last bulk edit");
 get("validateStudio(draft,spec,record.config)");
 // Check selection reset on edition changes and both exports retain the existing schema.
 // Select all results, not just one page; keep hidden selections explicitly.
 get('collection="topics";resetFilters();filter.level="Extreme";render()');
 const extremeCount=get('draft.cards.topics.filter(c=>c.difficulty==="Extreme").length');
 click(els.section,"Select all "+extremeCount+" matches");
 assert.equal(get("selected.size"),extremeCount);
 await get('openEdition("offline")');
 assert.equal(get("selected.size"),0);
 assert.equal(get("draft.cards.topics[0].title"),"Updated topic from editor");
 get("validateStudio(draft,spec,record.config)");
 // Verify the actual Export JSON action sends the validated file with its old filename.
 let savedBlob,pickedName;
 context.Blob=Blob;context.URL={createObjectURL:b=>{savedBlob=b;return "blob:test"},revokeObjectURL(){}};
 E.prototype.click=function(){pickedName=this.download};
 els.export.onclick();
 assert.equal(pickedName,"studio-config.json");
 assert.deepEqual(JSON.parse(await savedBlob.text()),JSON.parse(get("JSON.stringify(draft)")));
 // Run the exported configurations through the original Python runtime validation too.
 const mp=JSON.parse(JSON.stringify(get('drafts.get("multiplayer").config')));
 for(const config of [JSON.parse(await savedBlob.text()),mp]){
  const py=require("node:child_process").spawnSync("python",["-c","import sys,json;sys.path.insert(0,sys.argv[1]);import studio;d=json.load(sys.stdin);studio.validate(d,d['edition'])",root],{input:JSON.stringify(config),encoding:"utf8"});
  assert.equal(py.status,0,py.stderr);
 }
 console.log("All difficulty ranges, partial updates, invalid input, undo, bulk edits across pages and filters, status control, validation and edition isolation passed.");
 console.log("Studio editor, card edit, edition isolation, sandbox and history rendered using the client script.");
}
run().catch(e=>{console.error(e);process.exit(1)});
