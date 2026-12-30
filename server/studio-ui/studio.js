"use strict";
const $=id=>document.getElementById(id),clone=x=>structuredClone(x);
const h=(tag,txt="",cls="")=>{const e=document.createElement(tag);e.textContent=txt;e.className=cls;return e};
const button=(txt,fn,cls="")=>{const e=h("button",txt,cls);e.type="button";e.onclick=fn;return e};
const box=(cls,...nodes)=>{const e=h("div","",cls);e.append(...nodes);return e};
const panel=(title,...nodes)=>box("panel",...(title?[h("h2",title)]:[]),...nodes);
const titles={fast:"Half time",extra:"Time bonus",ban:"Forbidden word",sudden:"Sudden death",team:"Tag Team",double:"Double Down",risk:"Double or nothing",duel:"Head to head",steal:"Steal",blind:"Blind bid",lock:"One shot",classic:"Classic",beat:"Beat the Bet",quickfire:"Quickfire",improv:"Improv",kids:"Just for Kids",multiplayer:"Room and connections",appearance:"Appearance",audio:"Audio and motion",tutorials:"Rules and tutorials",packs:"Categories",topics:"Naming cards",personal:"Personalised cards",wild:"Wild cards",surprises:"Kids surprises"};
let edition="offline",record,draft,spec,page="overview",collection="topics",filter={text:"",level:"",pack:"",active:""},offset=0,dirty=false,meta={},timer=null,saveTimer;
const drafts=new Map();
const LEVELS=["Easy","Medium","Hard","Extreme"], TIMES=[30,45,60];
let selected=new Set(),bulkUndo=null;
function clearSelection(){selected.clear()}
function resetFilters(){filter={text:"",level:"",pack:"",active:""};offset=0;clearSelection()}
function goPage(key){page=key;status();render();window.scrollTo?.(0,0)}

const draftKey=e=>"betonit.studio.draft."+e;
const status=(txt="",bad=false)=>{$("status").textContent=txt;$("status").hidden=!txt;$("status").classList.toggle("error",bad)};
async function api(path,body){
 const result=await fetch("/studio/api/"+path,{method:body?"POST":"GET",credentials:"same-origin",headers:body?{"Content-Type":"application/json"}:{},...(body?{body:JSON.stringify(body)}:{})});
 const type=result.headers.get("Content-Type")||"";
 const data=type.includes("json")?await result.json():{error:await result.text()};
 if(!result.ok)throw Error(data.error||"Request failed");
 return data;
}
function stash(){
 if(!record||!draft)return;
 drafts.set(edition,{base:record.revision,config:clone(draft)});
 try{localStorage.setItem(draftKey(edition),JSON.stringify({base:record.revision,config:draft}))}catch{}
}
function changed(){
 bulkUndo=null;dirty=true;$("dirty").textContent="Unpublished edits";clearTimeout(saveTimer);saveTimer=setTimeout(stash,350);
}
window.addEventListener?.("beforeunload",()=>{if(dirty)stash()});
function clean(){
 dirty=false;$("dirty").textContent="No unpublished edits";stash();
}
function download(name,data,type="application/json"){
 const url=URL.createObjectURL(new Blob([typeof data==="string"?data:JSON.stringify(data,null,2)],{type}));
 const a=h("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportConfig(){try{validateStudio(draft,spec,record.config);download(edition==="offline"?"studio-config.json":"multiplayer-default.json",draft);status("Configuration exported. No live game has been changed.")}catch(e){status(e.message,true)}}
function includeClassic(data,base){
 if(data?.edition==="multiplayer"&&data.settings?.tutorials&&typeof data.settings.tutorials==="object"&&!Array.isArray(data.settings.tutorials)){
  for(const [key,value] of Object.entries(base.settings.tutorials||{})){
   if(typeof value==="boolean"&&!Object.hasOwn(data.settings.tutorials,key))data.settings.tutorials[key]=value;
  }
 }
 if(data?.edition==="multiplayer"&&data.settings&&base.settings.classic&&!Object.hasOwn(data.settings,"classic"))data.settings.classic=clone(base.settings.classic);
 return data;
}
async function openEdition(e,restore=true){
 clearInterval(timer);status("Loading "+e+" settings…");
 clearTimeout(saveTimer);if(record&&dirty)stash();
 const data=await api(e);
 edition=e;record=data;spec=data.schema;
 let saved=restore?drafts.get(e):null;
 if(!saved&&restore)try{saved=JSON.parse(localStorage.getItem(draftKey(e)))}catch{}
 draft=clone(data.config);dirty=false;
 if(saved&&saved.base===data.revision){
  try{if(saved.config.edition===e&&saved.config.schema===1&&saved.config.settings&&saved.config.cards){draft=includeClassic(saved.config,data.config);dirty=JSON.stringify(draft)!==JSON.stringify(data.config)}}catch{}
 }else if(saved&&saved.base!==data.revision)status("A newer version exists. The previous draft was not applied.",true);
 $("edition").value=edition;$("version").textContent="Published revision "+data.revision;$("dirty").textContent=dirty?"Unpublished edits":"No unpublished edits";
 page="overview";collection="topics";resetFilters();bulkUndo=null;render();status();
}
function dialog(title,...nodes){
 $("dialogTitle").textContent=title;$("dialogBody").replaceChildren(...nodes);if(!$("dialog").open)$("dialog").showModal();
}
$("dialogClose").onclick=()=>$("dialog").close();
function confirm(title,copy,action){
 dialog(title,h("p",copy),box("row",button("Cancel",()=>$("dialog").close()),button(title,async()=>{try{$("dialog").close();await action()}catch(e){status(e.message,true)}},"primary")));
}
$("edition").onchange=()=>openEdition($("edition").value).catch(e=>status(e.message,true));
$("export").onclick=exportConfig;
$("publish").onclick=()=>{
 try{validateStudio(draft,spec,record.config)}catch(e){return status(e.message,true)}
 const note=h("input");note.placeholder="What changed?";note.maxLength=160;
 dialog("Publish "+(edition==="offline"?"single-phone":"multiplayer")+" update",
 h("p","Only this edition will change. Connected rooms and games already in progress keep their current settings."),
 ...(meta.persistentPathConfigured?[]:[h("p","This service has no configured durable data path. Export a backup before publishing; the host may clear revisions when it restarts.","callout")]),
 note,box("row",button("Export backup",exportConfig),button("Publish now",async()=>{
  try{
   await api(edition,{op:"publish",base:record.revision,config:draft,note:note.value.trim()});$("dialog").close();
   drafts.delete(edition);try{localStorage.removeItem(draftKey(edition))}catch{};dirty=false;await openEdition(edition,false);status("Published revision "+record.revision+". New sessions will use it.");
  }catch(e){$("dialogBody").append(h("p",e.message,"danger"))}
 },"primary")));
};
$("logout").onclick=()=>confirm("Sign out","Any draft left in this browser will be cleared. Export it first if you need it.",async()=>{
 await api("logout",{});for(const e of ["offline","multiplayer"])try{localStorage.removeItem(draftKey(e))}catch{};location.reload()
});
$("loginForm").onsubmit=async e=>{
 e.preventDefault();$("loginMessage").textContent="Signing in…";
 try{await api("login",{password:$("password").value});$("password").value="";await start()}catch(e){$("loginMessage").textContent=e.message}
};
async function start(){
 meta=await api("status");
 $("environment").textContent=location.hostname==="localhost"||location.hostname==="127.0.0.1"?"LOCAL WORKSPACE":"OWNER AREA";
 $("signin").hidden=meta.logged;$("studio").hidden=!meta.logged;$("logout").hidden=!meta.logged;
 if(!meta.configured){$("loginForm").hidden=true;$("loginMessage").textContent="Studio access is disabled. Set STUDIO_PASSWORD to a password of at least 16 characters in your hosting service, then redeploy. For local use, launch the Studio with the included Python launcher.";return}
 if(meta.logged)await openEdition(edition);
}
function label(txt,input){const l=h("label",txt);l.append(input);return l}
function inputFor(field,value,save){
 const type=field.type;
 if(type==="bool"){const e=h("input");e.type="checkbox";e.checked=value;e.onchange=()=>save(e.checked);const l=h("label","","toggle");l.append(h("span",field.label),e);return l}
 if(type==="multi"){
  const area=box("checklist");for(const item of field.choices){const e=h("input");e.type="checkbox";e.checked=value.includes(item);e.onchange=()=>{if(e.checked)value=[...value,item];else value=value.filter(x=>x!==item);save(value.slice())};const l=h("label");l.append(e,h("span",titles[item]||item));area.append(l)}return box("",h("label",field.label),area);
 }
 if(type==="bounds")return box("",h("label",field.label),...value.map((range,i)=>{
  const group=rangeFields(TIMES[i],range,(pair)=>{const updated=clone(value);updated[i]=pair;value=updated;save(clone(updated))});
  return group.node;
 }));
 if(type==="numbers"){
  const group=box("numbers"),v=clone(value);
  const a=v;
  a.forEach((n,i)=>{const e=h("input");e.type="number";e.min=field.min;e.max=field.max;e.value=n;e.setAttribute("aria-label",field.label+" "+(i+1));e.onchange=()=>{a[i]=Number(e.value);save(a.slice())};group.append(e)});
  return box("",h("label",field.label),group);
 }
 let e;
 if(type==="select"||type==="pack"){
  e=h("select");const opts=type==="pack"?draft.cards.packs.map((p,i)=>[i,p.theme+(p.adult?" · 18+":"")]):field.choices.map(c=>[c,c]);
  for(const [v,name] of opts){const o=h("option",name);o.value=v;e.append(o)}e.value=String(value);
  e.onchange=()=>save(type==="pack"?Number(e.value):e.value);
 }else{
  e=h(type==="text"&&field.max>200?"textarea":"input");
  if(e.tagName==="INPUT")e.type=type==="int"?"number":type==="color"?"color":"text";
  if(type==="int"){e.min=field.min;e.max=field.max}
  if(type==="text")e.maxLength=field.max;
  e.value=value??"";e.oninput=()=>save(type==="int"?Number(e.value):e.value);
 }
 return label(field.label,e);
}
function render(){
 clearInterval(timer);const nav=$("navigation");nav.replaceChildren();
 const pages=[["overview","Overview"],...Object.keys(spec.settings).map(k=>[k,titles[k]]),["targets","Naming targets"],["cards","Card library"],["test","Test sandbox"],["versions","Versions & publishing"]];
 const mobile=$("mobileSection");mobile.replaceChildren();
 for(const [key,title] of pages){
  nav.append(button(title,()=>goPage(key),key===page?"active":""));
  const option=h("option",title);option.value=key;mobile.append(option);
 }
 mobile.value=page;mobile.onchange=()=>goPage(mobile.value);
 const content=$("section");content.replaceChildren();
 const header=(title,copy)=>{$("pageTitle").textContent=title;$("subtitle").textContent=copy};
 if(page==="overview"){
  header("Overview","Manage your game without editing its code.");
  const stats=box("statgrid");
  for(const [c,rows] of Object.entries(draft.cards))stats.append(box("stat",h("strong",String(rows.filter(x=>x.enabled!==false).length)),h("span",titles[c]||c)));
  content.append(stats,panel("Manage changes",h("p","Choose a section to change settings. All changes are local drafts until published. The single-phone and multiplayer editions have separate configurations."),box("row",button("Import JSON",()=>$("importFile").click()),button("Validate draft",validateDraft),button("Discard draft",()=>confirm("Discard draft","Restore the configuration currently published for this edition?",async()=>{drafts.delete(edition);try{localStorage.removeItem(draftKey(edition))}catch{};dirty=false;await openEdition(edition,false)}),"danger"))),panel("Single-phone publishing",h("p","Export studio-config.json and replace that file in the single-phone repository, or connect it once to this Studio for future automatic updates."),
  button("Download connection file",()=>{if(location.protocol!=="https:")return status("Deploy Studio over HTTPS to link the public single-phone game.",true);download("studio-link.json",{url:location.origin+"/studio/offline.json"});status("Upload studio-link.json beside studio-config.json in the single-phone repository.")})));
 }else if(page==="targets"){
  header("Naming targets","Set naming-card target ranges by difficulty, in one place.");renderTargets(content);
 }else if(page==="cards"){
  header("Card library","Search, select and edit cards individually or in bulk.");renderCards(content);
 }else if(page==="versions"){
  header("Versions & publishing","Export a backup or restore an earlier published revision.");
  const list=box("history");for(const v of record.history){list.append(h("article"));list.lastChild.append(box("",h("strong","Revision "+v.revision),h("p",v.note||"Configuration update"),h("small",v.created?new Date(v.created*1000).toLocaleString():"Original release")),button("Restore",()=>confirm("Restore revision "+v.revision,"This creates a new publication from the chosen earlier settings. Your current draft will be replaced.",async()=>{await api(edition,{op:"restore",base:record.revision,revision:v.revision});drafts.delete(edition);try{localStorage.removeItem(draftKey(edition))}catch{};dirty=false;await openEdition(edition,false);page="versions";render();status("Restored as revision "+record.revision+".")})))}
  content.append(panel("Published history",...(meta.persistentPathConfigured?[]:[h("p","No durable data directory was configured. Hosting restarts may erase this history. Keep exported JSON backups.","callout")]),list));
 }else if(page==="test"){
  header("Test sandbox","Try settings, card types, counts and scores without creating a public room.");renderTester(content);
 }else{
  header(titles[page],"Adjust the controls below. Player-level choices and saved preferences still work.");
  const group=draft.settings[page],fields=spec.settings[page];
  content.append(panel("Settings",box("grid",...Object.entries(fields).map(([k,f])=>inputFor(f,group[k],v=>{group[k]=v;changed();if(page==="appearance")paintThemePreview()})))));
  if(page==="appearance"){content.append(panel("Theme preview",box("grid",h("div","","themeOriginal"),...(edition==="offline"?[h("div","","themePixel")]:[]))));paintThemePreview()}
  if(page==="tutorials"&&edition==="offline")renderTutorials(content);
  if(page==="beat")content.append(panel("Naming targets",h("p","Manage target ranges for all naming cards across the four difficulties."),button("Set naming targets",()=>goPage("targets"))));
 }
}
function paintThemePreview(){
 const a=draft.settings.appearance;
 for(const cl of ["themeOriginal","themePixel"]){const root=document.querySelector("."+cl);if(!root)continue;
  const c=box("game-card "+(cl.endsWith("Pixel")?"pixel":""),h("small","Easy · Around the world"),h("strong","Things in a suitcase"),h("p","Name different answers."));
  c.style.setProperty("--accent",a.easy);if(a.custom){c.style.background=a.surface;c.style.borderRadius=a.radius+"px";c.style.fontSize=a.textScale+"%"}
  const b=button("Start timer",()=>{}, "primary");if(a.custom){b.style.background=a.button;b.style.borderRadius=a.radius+"px"}
  root.replaceChildren(h("h3",cl.endsWith("Pixel")?"Pixel Party":"Premium"),c,b)
 }
}
function renderTutorials(content){
 for(const [mode,pages] of Object.entries(draft.lessons)){
  const details=h("details");details.append(h("summary",(titles[mode]||mode)+" · illustrated guide"));
  pages.forEach((row,i)=>{const group=panel("Step "+(i+1)+" · "+row[0]);for(let k=1;k<row.length;k++)group.append(inputFor({type:"text",label:["","Heading","Explanation","Action label","Extra note"][k],max:2000},row[k],v=>{row[k]=v;changed()}));details.append(group)});
  details.append(panel("Quick rules",...draft.shortRules[mode].map((text,i)=>inputFor({type:"text",label:"Rule "+(i+1),max:2000},text,v=>{draft.shortRules[mode][i]=v;changed()}))));
  content.append(panel("",details))
 }
 const formats=h("details");formats.append(h("summary","Improv format instructions"));
 for(const [type,values] of Object.entries(draft.formats))formats.append(panel(type,...values.map((v,i)=>inputFor({type:"text",label:["Lead role","Partner role","Before starting","Live instructions"][i],max:2000},v,x=>{values[i]=x;changed()}))));
 content.append(panel("",formats))
}
const rowTitle=(r,c)=>r.title||r.topic||r.text||r.theme||r.line||c;
function rowGroup(r){return r.pack!==undefined?draft.cards.packs[r.pack]?.theme||"Unknown":r.group||r.type||r.theme||""}
// Bulk editing uses the existing config schema and keeps every untouched field intact.
function rangeFields(seconds,initial=null,onChange=null,current=""){
 const a=h("input"),b=h("input");
 for(const el of [a,b]){el.type="number";el.step=1;el.inputMode="numeric"}
 a.min=1;a.max=99;b.min=2;b.max=100;
 a.placeholder="Unchanged";b.placeholder="Unchanged";
 a.value=initial?initial[0]:"";b.value=initial?initial[1]:"";
 const read=()=>{
  if(a.value===""&&b.value==="")return null;
  const lo=Number(a.value),hi=Number(b.value);
  if(a.value===""||b.value===""||!Number.isInteger(lo)||!Number.isInteger(hi)||lo<1||hi>100||lo>=hi)throw Error(seconds+" seconds: enter both whole numbers, with a minimum of at least 1 and a larger maximum of at most 100.");
  return [lo,hi];
 };
 if(onChange){a.oninput=b.oninput=()=>onChange([Number(a.value),Number(b.value)])}
 const node=box("range-row",box("range-time",h("strong",seconds+" seconds"),...(current?[h("p",current,"legend")]:[])),box("range-inputs",label("Min",a),label("Max",b)));
 return {node,read,inputs:[a,b]};
}
function rangeSummary(rows,i){
 const singles=new Set(rows.map(r=>r.bounds[i].join("–")));
 return singles.size===1?"Current: "+[...singles][0]:singles.size?"Current: mixed ("+singles.size+" ranges)":"No cards";
}
function undoControl(){
 if(!bulkUndo)return [];
 return [button("Undo last bulk edit",()=>{
  const previous=bulkUndo;
  draft.cards[previous.collection]=previous.rows;
  changed();render();status("Last bulk edit undone.");$("status").scrollIntoView?.({block:"nearest"});
 },"quiet")];
}
function commitBulk(c,next,message){
 const before=draft.cards[c];
 const candidate={...draft,cards:{...draft.cards,[c]:next}};
 let warning="";
 try{validateStudio(candidate,spec,record.config)}catch(e){warning=e.message}
 draft=candidate;changed();bulkUndo={collection:c,rows:before};
 render();status(message+(warning?"\nDraft needs attention before export or publishing: "+warning:""),!!warning);$("status").scrollIntoView?.({block:"nearest"});
}
function renderTargets(content){
 const rows=draft.cards.topics,groups=[];
 const list=box("target-grid");
 for(const level of LEVELS){
  const matching=rows.filter(r=>r.difficulty===level);
  const fields=TIMES.map((time,i)=>rangeFields(time,null,null,rangeSummary(matching,i)));
  groups.push({level,matching,fields});
  const useAll=button("Copy 30s range to 45s and 60s",()=>{
   for(const f of fields.slice(1))f.inputs.forEach((el,i)=>el.value=fields[0].inputs[i].value);
  },"quiet");
  list.append(panel("",box("panel-title",h("h2",level,"level "+level.toLowerCase()),h("span",matching.length+" cards","legend")),...fields.map(f=>f.node),useAll));
 }
 const error=h("p","","danger");error.setAttribute("role","alert");
 const apply=button("Review target changes",()=>{
  try{
   const updates=new Map();
   for(const {level,fields} of groups){
    let pairs;
    try{pairs=fields.map(f=>f.read())}catch(e){throw Error(level+" · "+e.message)}
    if(pairs.some(Boolean))updates.set(level,pairs);
   }
   if(!updates.size)throw Error("Enter a minimum and maximum for at least one difficulty and time.");
   const next=rows.map(r=>{
    const pairs=updates.get(r.difficulty);
    return pairs?{...r,bounds:r.bounds.map((range,i)=>pairs[i]||range)}:r;
   });
   const total=next.filter((r,i)=>JSON.stringify(r.bounds)!==JSON.stringify(rows[i].bounds)).length;
   if(!total)throw Error("These ranges are already set. No changes needed.");
   error.textContent="";
   const summary=[...updates].map(([level,pairs])=>level+" — "+pairs.map((v,i)=>v?TIMES[i]+"s: "+v.join("–"):null).filter(Boolean).join(" · ")).join("\n");
   confirm("Apply target changes",total+" naming cards will change in the "+(edition==="offline"?"single-phone":"multiplayer")+" draft. Includes disabled cards and all categories. Existing card-specific limits for the entered times will be replaced.\n\n"+summary,()=>{
    commitBulk("topics",next,"Updated naming targets on "+total+" cards.");
   });
  }catch(e){error.textContent=e.message}
 },"primary");
 content.append(panel("Difficulty-wide editing",h("p","Enter both numbers for any time and difficulty you want to change. Leave both blank to keep existing card-specific ranges. The normal bet uses the minimum up to one below the maximum. Double Down can reach the maximum; modifiers may adjust the target."),h("p","These values affect generated naming targets, such as Beat the Bet. Classic bidding and the manual Quickfire timer keep their existing rules. Personal, Wild, Improv and Kids tasks keep their own target rules."),h("p","Some narrow topics have fewer possible answers. Replacing their ranges can make them harder to complete; use the card library for exceptions.","callout"),box("row",button("Open card library",()=>{collection="topics";resetFilters();goPage("cards")}),...undoControl())),list,panel("",error,apply));
}
function renderCards(content){
 const sel=h("select");for(const c of Object.keys(draft.cards)){const o=h("option",(titles[c]||c)+" · "+draft.cards[c].length);o.value=c;sel.append(o)}sel.value=collection;sel.onchange=()=>{collection=sel.value;resetFilters();render()};
 const controls=box("library-tools",label("Card collection",sel),box("row",button("Add "+(collection==="packs"?"category":"card"),()=>editCard(-1),"primary"),button("Export CSV",exportCSV),button("Import CSV",()=>$("csvFile").click())));
 const search=h("input");search.type="search";search.placeholder="Search cards";search.value=filter.text;
 const select=(values,current,fn)=>{const s=h("select");for(const [v,n] of values){const o=h("option",n);o.value=v;s.append(o)}s.value=current;s.onchange=()=>{fn(s.value);offset=0;draw()};return s};
 const fields=spec.cards[collection];
 const level=select([["","All difficulties"],...LEVELS.map(x=>[x,x])],filter.level,v=>filter.level=v);
 const pack=select([["","All groups"],...[...new Set(draft.cards[collection].map(rowGroup))].filter(Boolean).map(x=>[x,x])],filter.pack,v=>filter.pack=v);
 const state=select([["","All statuses"],["on","Enabled"],["off","Disabled"]],filter.active,v=>filter.active=v);
 const output=box("library-results");
 const filters=box("filters",label("Search",search),...(fields.difficulty?[label("Difficulty",level)]:[]),label("Group",pack),...(fields.enabled?[label("Status",state)]:[]));
 const canSelect=!!fields.enabled; // Categories are indexed references and remain individually editable.
 content.append(panel("",controls,filters,box("row",...(fields.bounds?[button("Edit targets by difficulty",()=>goPage("targets"))]:[]),...undoControl()),output));
 search.oninput=()=>{filter.text=search.value;offset=0;draw()};
 function draw(){
  const rows=draft.cards[collection].map((row,i)=>({row,i})).filter(({row})=>(!filter.level||row.difficulty===filter.level)&&(!filter.pack||rowGroup(row)===filter.pack)&&(!filter.active||(row.enabled===false?"off":"on")===filter.active)&&JSON.stringify(row).toLowerCase().includes(filter.text.toLowerCase()));
  offset=Math.max(0,Math.min(offset,Math.floor(Math.max(0,rows.length-1)/25)*25));
  const visible=rows.slice(offset,offset+25),selectionInfo=h("strong"),list=box("card-list"),checks=[];
  const edit=button("Edit selected",()=>bulkEdit([...selected]),"primary");
  const selectPage=button("Select page",()=>{visible.forEach(({i})=>selected.add(i));sync()});
  const selectAll=button("Select all "+rows.length+" matches",()=>{rows.forEach(({i})=>selected.add(i));sync()});
  const clear=button("Clear selection",()=>{clearSelection();sync()},"quiet");
  function sync(){
   const matching=rows.filter(({i})=>selected.has(i)).length;
   selectionInfo.textContent=selected.size+" selected"+(selected.size>matching?" · "+(selected.size-matching)+" outside current filters":"");
   edit.disabled=!selected.size;clear.disabled=!selected.size;
   selectPage.disabled=!visible.some(({i})=>!selected.has(i));selectAll.disabled=!rows.some(({i})=>!selected.has(i));
   for(const [i,check,item] of checks){check.checked=selected.has(i);item.classList.toggle("selected",check.checked)}
  }
  for(const {row,i} of visible){
   const item=box("library-card");
   const title=h("strong",rowTitle(row,collection),"library-title");
   if(canSelect){
    const check=h("input");check.type="checkbox";check.setAttribute("aria-label","Select "+rowTitle(row,collection));check.onchange=()=>{if(check.checked)selected.add(i);else selected.delete(i);sync()};
    const l=h("label","","card-pick");l.append(check,title);item.append(l);checks.push([i,check,item]);
   }else item.append(title);
   const details=box("card-meta",h("span",String(rowGroup(row)),"muted"),...(row.difficulty?[h("span",row.difficulty,"level "+row.difficulty.toLowerCase())]:[]),...(row.bounds?[h("span","30s: "+row.bounds[0].join("–"),"muted")]:[]));
   const adult=row.adult||draft.cards.packs[row.pack]?.adult;
   item.append(details,box("card-state",h("span",row.enabled===false?"Disabled":"Enabled",row.enabled===false?"muted":"positive"),...(adult?[h("span","18+","adult-mark")]:[])),button("Edit",()=>editCard(i),"quiet edit-one"));list.append(item);
  }
  if(!visible.length)list.append(h("p","No cards match these filters. Try a different search.","empty-list"));
  const prev=button("Previous",()=>{offset-=25;draw();output.scrollIntoView?.({block:"start"})}),next=button("Next",()=>{offset+=25;draw();output.scrollIntoView?.({block:"start"})});prev.disabled=offset===0;next.disabled=offset+25>=rows.length;
  const pagination=()=>box("pagination",prev,h("span",(rows.length?offset+1:0)+"–"+Math.min(rows.length,offset+25)+" of "+rows.length),next);
  output.replaceChildren(...(canSelect?[box("selection-panel",box("selection-top",selectionInfo,edit),box("selection-actions",selectPage,selectAll,clear),h("p","Selections stay checked when you change page or filters.","legend"))]:[]),list,pagination());sync();
 }
 draw()
}
function bulkEdit(indices){
 const c=collection,rows=draft.cards[c],fields=spec.cards[c],ids=new Set(indices.filter(i=>rows[i]));
 if(!ids.size)return;
 const chosen={},controls=[];
 for(const key of ["enabled","difficulty","pack","modes"]){
  if(!fields[key])continue;
  const active=h("input");active.type="checkbox";
  let value=clone(rows[indices[0]][key]);
  const editor=inputFor(fields[key],value,v=>{value=v});
  const name=h("label","","bulk-toggle");name.append(active,h("strong","Change "+({enabled:"card status",difficulty:"difficulty",pack:"category",modes:"available game modes"}[key])));
  editor.hidden=true;active.onchange=()=>editor.hidden=!active.checked;
  controls.push(box("bulk-field",name,editor));chosen[key]=()=>active.checked?{value}:null;
 }
 let bounds=null;
 if(fields.bounds){
  const matching=indices.map(i=>rows[i]),ranges=TIMES.map((t,i)=>rangeFields(t,null,null,rangeSummary(matching,i)));
  bounds=()=>ranges.map(f=>f.read());
  controls.push(box("bulk-field",h("h3","Naming targets"),h("p","Enter both values for any time to replace. Leave both blank to keep each card’s range."),...ranges.map(f=>f.node)));
 }
 const error=h("p","","danger");error.setAttribute("role","alert");
 const review=button("Review changes",()=>{
  try{
   const patch=Object.fromEntries(Object.entries(chosen).map(([k,f])=>[k,f()]).filter(([,v])=>v).map(([k,v])=>[k,v.value]));
   const pairs=bounds?.();
   if(!Object.keys(patch).length&&!pairs?.some(Boolean))throw Error("Choose at least one field to change.");
   if(patch.pack!==undefined&&!draft.cards.packs[patch.pack]?.adult&&[...ids].some(i=>draft.cards.packs[rows[i].pack]?.adult))throw Error("To keep family play safe, review 18+ cards individually before moving them into a family category.");
   const next=rows.map((r,i)=>ids.has(i)?{...r,...patch,...(pairs?.some(Boolean)?{bounds:r.bounds.map((range,j)=>pairs[j]||range)}:{})}:r);
   const count=next.filter((r,i)=>JSON.stringify(r)!==JSON.stringify(rows[i])).length;
   if(!count)throw Error("The selected cards already have these values.");
   const preview=Object.entries(patch).map(([k,v])=>fields[k].label+": "+(k==="pack"?draft.cards.packs[v].theme:Array.isArray(v)?v.join(", "):typeof v==="boolean"?(v?"Enabled":"Disabled"):v));
   if(pairs)preview.push(...pairs.map((v,i)=>v?TIMES[i]+"s: "+v.join("–"):null).filter(Boolean));
   error.textContent="";
   confirm("Apply bulk edit",count+" of "+ids.size+" selected cards will change in this edition’s draft. All other cards and fields stay unchanged.\n\n"+preview.join("\n"),()=>{
    clearSelection();commitBulk(c,next,"Updated "+count+" selected cards.");
   });
  }catch(e){error.textContent=e.message}
 },"primary");
 dialog("Edit "+ids.size+" selected cards",h("p","Only the fields you choose will change. Unchecked options and blank target ranges keep their current values."),...controls,error,box("row",button("Cancel",()=>$("dialog").close()),review));
}
function editCard(index){
 const c=collection,fields=spec.cards[c],rows=draft.cards[c];
 let row=index<0?Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,clone(f.default)])):clone(rows[index]);
 const edit=box("grid"),preview=box("preview");
 function update(){
  const p=row.pack!==undefined?draft.cards.packs[row.pack]:null;
  const title=(rowTitle(row,c)||"Card").replaceAll("@","Sam").replaceAll("#","Alex").replaceAll("%","Jamie");
  const sample=box("game-card",h("small",String(p?.theme||rowGroup(row))+" · "+(row.difficulty||"")),h("strong",title),h("p",row.hint||row.instruction||row.task||row.line||row.examples||""));
  sample.style.setProperty("--accent",draft.settings.appearance[(row.difficulty||"Easy").toLowerCase()]||"#78e6c6");preview.replaceChildren(h("h3","Card preview"),sample);
  if(row.bounds)preview.append(h("p","Naming target range (30s): "+row.bounds[0].join("–")));
 }
 for(const [k,f] of Object.entries(fields))edit.append(inputFor(f,row[k],v=>{row[k]=v;if(c==="wild"&&k==="type")row.memory=v==="🧠 Memory";update()}));
 update();
 const apply=(copy=false)=>{
  if(c==="wild")row.memory=row.type==="🧠 Memory";
  if(c==="personal"&&row.group==="After hours")row.adult=true;
  if(c==="improv"&&row.type==="After Dark")row.adult=true;
  if(index<0||copy)rows.push(clone(row));else rows[index]=clone(row);
  changed();$("dialog").close();render();status("Draft card saved. Validate before publishing.")
 };
 const actions=[button("Save card",()=>apply(),"primary")];
 if(index>=0&&c!=="packs"){actions.push(button("Duplicate",()=>apply(true)),button("Delete from draft",()=>{if(window.confirm("Delete this card from the draft?")){rows.splice(index,1);clearSelection();changed();$("dialog").close();render()}},"danger"))}
 dialog(index<0?"Add to "+(titles[c]||c):"Edit "+(titles[c]||c),box("editor",edit,preview),box("row",...actions));
}
function csvQuote(v){let x=String(typeof v==="object"?JSON.stringify(v):v??"");if(typeof v==="string"&&/^[=+@\-\t\r]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"'}
function exportCSV(){
 const fields=Object.keys(spec.cards[collection]);download(collection+".csv",[fields.join(","),...draft.cards[collection].map(r=>fields.map(k=>csvQuote(r[k])).join(","))].join("\r\n"),"text/csv");
}
function parseCSV(raw){
 const rows=[];let row=[],cell="",quoted=false;
 for(let i=0;i<raw.length;i++){const ch=raw[i];if(quoted){if(ch==='"'&&raw[i+1]==='"'){cell+='"';i++}else if(ch==='"')quoted=false;else cell+=ch}else if(ch==='"'&&!cell)quoted=true;else if(ch===","){row.push(cell);cell=""}else if(ch==="\n"){row.push(cell.replace(/\r$/,""));rows.push(row);row=[];cell=""}else cell+=ch}
 if(quoted)throw Error("Unclosed quoted CSV value");if(row.length||cell){row.push(cell.replace(/\r$/,""));rows.push(row)}return rows;
}
$("csvFile").onchange=async()=>{
 try{
  const file=$("csvFile").files[0];if(!file)return;if(file.size>4000000)throw Error("CSV too large.");
  const [head,...lines]=parseCSV((await file.text()).replace(/^\uFEFF/,"")),fields=spec.cards[collection];
  if(head.length!==Object.keys(fields).length||head.some(k=>!Object.hasOwn(fields,k))||new Set(head).size!==head.length)throw Error("Use the exact columns from that collection’s CSV export.");
  const rows=lines.filter(r=>r.some(Boolean)).map((r,i)=>{if(r.length!==head.length)throw Error("Row "+(i+2)+" has missing columns");return Object.fromEntries(head.map((k,j)=>{const type=fields[k].type;let v=r[j];if(/^'[=+@\-\t\r]/.test(v))v=v.slice(1);if(["int","pack"].includes(type))v=Number(v);if(type==="bool"){if(!["true","false"].includes(v.toLowerCase()))throw Error("Use true or false for "+k);v=v.toLowerCase()==="true"}if(["multi","bounds","numbers"].includes(type))v=JSON.parse(v);return [k,v]}))});
  if(collection==="packs"&&(rows.length!==draft.cards.packs.length||rows.some((r,i)=>r.theme!==draft.cards.packs[i].theme)))throw Error("Category CSV must keep names and order to preserve card references. Edit category names in Studio.");
  const test=clone(draft);test.cards[collection]=rows;validateStudio(test,spec,record.config);
  confirm("Replace "+rows.length+" draft rows","This replaces the selected collection in your draft only.",()=>{draft=test;clearSelection();changed();render();status("Imported "+rows.length+" rows.")})
 }catch(e){status(e.message,true)}finally{$("csvFile").value=""}
};
$("importFile").onchange=async()=>{
 try{const file=$("importFile").files[0];if(!file)return;if(file.size>4000000)throw Error("File too large.");const incoming=includeClassic(JSON.parse(await file.text()),record.config);validateStudio(incoming,spec,record.config);await api(edition,{op:"validate",config:incoming});confirm("Import configuration","Replace the draft for this edition? The published version stays unchanged.",()=>{draft=incoming;clearSelection();changed();render();status("Imported configuration.")})}catch(e){status(e.message,true)}finally{$("importFile").value=""}
};
async function validateDraft(){
 try{validateStudio(draft,spec,record.config);await api(edition,{op:"validate",config:draft});status("Draft is valid and ready to publish.")}catch(e){status(e.message,true)}
}
function renderTester(content){
 const mode=h("select");for(const m of edition==="offline"?["classic","beat","quickfire","improv","kids"]:["beat","classic"]){const o=h("option",titles[m]);o.value=m;mode.append(o)}
 const col=h("select"),card=h("select"),special=h("select"),risk=h("input");risk.type="checkbox";
 const target=h("input");target.type="number";target.min=1;target.max=100;target.value=5;
 const pts=h("input");pts.type="number";pts.min=-1000;pts.max=1000;pts.value=0;
 const people=h("select");for(const i of [2,3,4,6,12]){const o=h("option",i+" players");o.value=i;people.append(o)}
 const result=box("tester-score"),clock=h("div","Ready","timer"),face=box("preview"),rule=h("p"),count=h("strong","0 correct");
 let current=null,seconds=30,remaining=0,phase="ready",counted=0,score=0,index=0;
 function chooseCollection(){
  const m=mode.value;col.replaceChildren();
  for(const key of m==="improv"?["improv"]:m==="kids"?["kids","surprises"]:m==="quickfire"?["topics","personal"]:["topics","personal","wild"]){let o=h("option",titles[key]||key);o.value=key;col.append(o)}
  special.replaceChildren();for(const v of ["None",...(mode.value==="classic"?draft.settings.classic.modifiers:mode.value==="beat"?draft.settings.beat.modifiers:[])]){const o=h("option",v);o.value=v;special.append(o)}special.value="None";chooseRows();
 }
 function chooseRows(){card.replaceChildren();draft.cards[col.value].forEach((c,i)=>{const o=h("option",rowTitle(c,col.value)+(c.enabled===false?" · disabled":""));o.value=i;card.append(o)});reset()}
 function reset(){
  clearInterval(timer);current=draft.cards[col.value][+card.value];if(!current)return;
  phase="ready";counted=0;score=Number(pts.value)||0;const m=mode.value,a=draft.settings;
  seconds=m==="beat"?a.beat.seconds:m==="classic"?a.classic.seconds:m==="quickfire"?a.quickfire.times[0]:m==="kids"?a.kids.seconds:["Starring You","After Dark","Questions Only","Sound Effects","Switch It Up","One Word at a Time","Press Conference"].includes(current.type)?a.improv.pairSeconds:a.improv.soloSeconds;
  if(col.value!=="wild"&&["fast","Lightning"].includes(special.value))seconds=Math.ceil(seconds/2);if(col.value!=="wild"&&["extra","Time Bonus"].includes(special.value))seconds+=m==="classic"?a.classic.bonusSeconds:a.beat.bonusSeconds;
  if(m==="beat"&&risk.checked&&col.value==="wild")seconds=Math.floor(seconds/2);
  if(current.bounds)target.value=current.bounds[seconds<45?0:seconds<60?1:2][0];
  if(m==="beat"&&risk.checked&&col.value!=="wild")target.value=Math.min(current.bounds?.[seconds<45?0:seconds<60?1:2][1]||99,Math.ceil(+target.value*(1+a.beat.raisePercent/100)));
  if(m==="kids")target.value=a.kids.targets[0];
  remaining=seconds;paint();
 }
 function paint(){
  const m=mode.value;const role=edition==="multiplayer"?"Player "+(index%+people.value+1)+" plays · Player "+((index+1)%+people.value+1)+" judges":"Player "+(index%+people.value+1)+" in control";
  const revealed=phase!=="ready"&&phase!=="countdown",secret=col.value==="wild"&&current.memory&&phase==="live"&&remaining<=seconds-6;
  face.replaceChildren(box("game-card",h("small",role),h("strong",revealed?(secret?"Say the list in order":rowTitle(current,col.value).replaceAll("@","Sam").replaceAll("#","Alex")):"Ready?"),h("p",revealed?(secret?"List hidden until check":current.task||current.hint||current.instruction||current.line||""):"Preview target · "+target.value)));
  result.replaceChildren(h("strong","Score · "+score),h("strong","Turn "+(index+1)));count.textContent=counted+" / "+target.value+" correct";
  clock.textContent=phase==="ready"?"Ready":phase==="countdown"?String(remaining):phase==="result"?"Turn complete":remaining+"s";
  rule.textContent=phase==="result"?(m==="classic"&&score>=draft.settings.classic.goal?"Goal reached! This score would be a winning score.":"Result recorded. Next turn rotates the role."):"Sandbox only · "+(special.value!=="None"?"Forced modifier: "+special.value+". ":"")+"No room or live scores are changed.";
 }
 function start(skip=false){clearInterval(timer);phase=skip?"live":"countdown";remaining=skip?seconds:mode.value==="beat"?draft.settings.beat.countdown:mode.value==="improv"?draft.settings.improv.countdown:3;paint();timer=setInterval(()=>{if(--remaining<=0){if(phase==="countdown"){phase="live";remaining=seconds}else{clearInterval(timer);remaining=0;phase="judge"}}paint()},1000)}
 function mark(win){
  if(phase!=="live"&&phase!=="judge")return;clearInterval(timer);const m=mode.value,a=draft.settings;let delta=0;
  if(m==="beat"){const b=a.beat,key=risk.checked?"double":"accept";delta=win?b[key+"Win"]:-b[key+"Loss"]}
  if(m==="classic"){const c=a.classic,i=Math.max(0,["Easy","Medium","Hard","Extreme"].indexOf(current.difficulty));delta=col.value==="wild"?win?c.wildWin:-c.wildLoss:win?c.win[i]+(counted>=+target.value+c.bonusGaps[i]?c.bonus:0):-c.loss[i]}
  if(m==="classic"&&col.value!=="wild"){if(win&&["double","risk"].includes(special.value))delta=delta*2-(counted>=+target.value+a.classic.bonusGaps[Math.max(0,["Easy","Medium","Hard","Extreme"].indexOf(current.difficulty))]?a.classic.bonus:0);if(!win&&special.value==="risk")delta*=2;if(!win&&special.value==="lock")delta=0}
  if(m==="kids")delta=win?+target.value:counted;
  score+=delta;if(m==="beat"&&edition==="multiplayer"&&!a.beat.negative)score=Math.max(0,score);phase="result";paint()
 }
 mode.onchange=chooseCollection;col.onchange=chooseRows;card.onchange=reset;risk.onchange=reset;special.onchange=reset;pts.onchange=reset;people.onchange=paint;target.oninput=paint;
 content.append(panel("Set up a test",box("grid",label("Game mode",mode),label("Card type",col),label("Force a specific card",card),label("Force a modifier",special),label("Player count",people),label("Starting score",pts),label("Target",target),label("Double Down",risk)),button("Reset preview",reset)),panel("Playtest",face,clock,count,result,rule,box("row",button("Start countdown",()=>start()),button("Reveal now",()=>start(true)),button("+1 answer",()=>{if(phase==="live"){counted++;paint()}}),button("Undo",()=>{counted=Math.max(0,counted-1);paint()})),box("row",button("Time’s up",()=>{clearInterval(timer);remaining=0;phase="judge";paint()}),button("Success",()=>mark(true),"primary"),button("Miss",()=>mark(false),"danger"),button("Next turn",()=>{index++;pts.value=score;reset()}))));
 chooseCollection()
}
start().catch(e=>{$("loginMessage").textContent=e.message});
