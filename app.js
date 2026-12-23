const DEF_RATE=4.4383, KEY="splitpot-rate";
const $=s=>document.querySelector(s);
function h(tag,attrs={},...kids){const e=document.createElement(tag);
 /* inputs never offer saved entries or autocorrect, unless asked (the sign-in email keeps its own autocomplete) */
 if(tag==="input"){e.setAttribute("autocomplete","off");e.setAttribute("autocorrect","off");e.setAttribute("autocapitalize","off");e.spellcheck=false}
 for(const[k,v]of Object.entries(attrs)){if(k.startsWith("on"))e[k]=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?"":v)}e.append(...kids.flat().filter(k=>k!=null&&k!==false));return e}
const uid=()=>Math.random().toString(36).slice(2,10);
/* fx = PLN per 1 unit of each currency (from NBP table A). favs and edited stay on this device. */
let S={groups:[],fx:{EUR:DEF_RATE,PLN:1},favs:["EUR","PLN"],edited:[],rateDate:"18 Dec 2026 (ECB)",cur:null},me="",msg="",db=null;
try{Object.assign(S,JSON.parse(localStorage.getItem(KEY))||{})}catch{}
/* older saves kept a single PLN-per-EUR rate in S.rate */
if(S.rate>0)S.fx={...S.fx,EUR:S.rate};delete S.rate;
if(!S.fx||typeof S.fx!=="object"||!(S.fx.EUR>0))S.fx={EUR:DEF_RATE};S.fx.PLN=1;
if(!Array.isArray(S.favs))S.favs=["EUR","PLN"];if(!Array.isArray(S.edited))S.edited=[];
const local=()=>{try{localStorage.setItem(KEY,JSON.stringify({fx:S.fx,favs:S.favs,edited:S.edited,rateDate:S.rateDate,cur:S.cur}))}catch{}};
const save=()=>{local();render()};

/* official NBP average rate (table A), no key needed */
/* the whole table (about 30 currencies) is fetched on page load and when you come back to the app
   (at most hourly; NBP publishes once a business day). Rates typed by hand are kept until the next page load. */
let rateAt=0;const RATE_FAIL="Couldn't reach NBP, using the last rates. Tap the rate to type it in.";
async function updateRate(){rateAt=Date.now();
 try{const res=await fetch("https://api.nbp.pl/api/exchangerates/tables/a/?format=json");if(!res.ok)throw 0;
  const t=(await res.json())[0],fx={PLN:1};
  for(const r of t.rates)if(r.code!=="XDR"&&r.mid>0)fx[r.code]=r.mid;
  if(!(fx.EUR>0))throw 0;
  S.fx=fx;S.rateDate=`NBP, ${t.effectiveDate}`;S.edited=[];if(msg===RATE_FAIL)msg="";local()}
 catch{rateAt=0;msg=RATE_FAIL}render()}
const rateStale=()=>!S.edited.length&&Date.now()-rateAt>36e5;

/* data: every row carries group_id (the tenant id); the database checks access */
let seq=0;
async function load(){const n=++seq;
 const[g,e]=await Promise.all([db.from("groups").select("*").order("name"),db.from("expenses").select("*")]);
 if(n!==seq||!me)return;
 if(g.error||e.error){msg="Couldn't load: "+(g.error||e.error).message;render();return}
 S.groups=g.data.map(x=>({...x,items:e.data.filter(r=>r.group_id===x.id).map(r=>r.data)}));render()}
async function write(q){const{error}=await q;msg=error?"Not saved: "+error.message:"";await load();render()}
const fresh=g=>S.groups.find(x=>x.id===g.id);
function putItem(g,it){const old=fresh(g)?.items.find(x=>x.id===it.id);write(db.from("expenses").upsert({group_id:g.id,id:it.id,data:{...it,t:old?.t??Date.now()}}))}
/* short-lived bar with an Undo button (used after deleting an expense or payment) */
let toastTimer;
function toast(text,undo){$(".toast")?.remove();clearTimeout(toastTimer);
 const t=h("div",{class:"toast",role:"status"},h("span",{class:"grow"},text),h("button",{onclick:()=>{t.remove();clearTimeout(toastTimer);undo()}},"Undo"));
 document.body.append(t);toastTimer=setTimeout(()=>t.remove(),8000)}
async function delItem(g,id){const it=fresh(g)?.items.find(x=>x.id===id);
 await write(db.from("expenses").delete().match({group_id:g.id,id}));
 if(it&&!msg)toast(`Deleted ${it.type==="pay"?"a payment":"“"+it.desc+"”"}`,()=>write(db.from("expenses").upsert({group_id:g.id,id:it.id,data:it})))}
function addPerson(g,m){const f=fresh(g);if(f)write(db.from("groups").update({members:[...f.members,m]}).eq("id",g.id))}
const delGroup=g=>{S.cur=null;local();write(db.from("groups").delete().eq("id",g.id))};

const G=()=>S.groups.find(g=>g.id===S.cur);
const name=(g,id)=>g.members.find(m=>m.id===id)?.name||"?";
const fmt=(c,cur)=>new Intl.NumberFormat("en-GB",{style:"currency",currency:cur}).format(c/100);
/* convert, fxOf, parse, allot, balances and simplify live in money.js (loaded first) */
const otherCur=g=>g.base==="PLN"?"EUR":"PLN";
const approx=(c,g)=>{const o=otherCur(g);return S.fx[g.base]>0&&S.fx[o]>0?fmt(convert(c,g.base,o,S.fx),o):null};

/* currency picker: favourites on top, then every currency. The star button adds or removes a favourite. */
const curName=(()=>{try{const dn=new Intl.DisplayNames(["en"],{type:"currency"});return c=>dn.of(c)||c}catch{return c=>c}})();
function curOpts(sel,keep){const codes=Object.keys(S.fx);if(!codes.includes(keep))codes.push(keep);
 const favs=S.favs.filter(c=>codes.includes(c)),rest=codes.filter(c=>!favs.includes(c)).sort();
 const opt=c=>h("option",{value:c,selected:c===keep},`${c} · ${curName(c)}`);
 sel.replaceChildren(...(favs.length?[h("optgroup",{label:"★ Favourites"},favs.map(opt))]:[]),h("optgroup",{label:"All currencies"},rest.map(opt)));sel.value=keep}
function curPick(id,val){const sel=h("select",{id}),star=h("button",{type:"button",style:"align-self:flex-end;padding:10px 12px;line-height:1.2"});
 const paint=()=>{const on=S.favs.includes(sel.value);star.textContent=on?"★":"☆";star.setAttribute("aria-pressed",String(on));star.setAttribute("aria-label",(on?"Remove ":"Add ")+sel.value+(on?" from favourites":" to favourites"))};
 star.onclick=()=>{const c=sel.value;S.favs=S.favs.includes(c)?S.favs.filter(x=>x!==c):[...S.favs,c];local();curOpts(sel,c);paint()};
 sel.addEventListener("change",paint);curOpts(sel,val);paint();return{sel,star}}

/* categories and the activity filter (view state only, not saved) */
const CATS=[["","No category"],["food","Food & drink"],["groceries","Groceries"],["transport","Transport"],["lodging","Lodging"],["fun","Activities"],["shopping","Shopping"],["bills","Bills"],["other","Other"]];
const catName=c=>CATS.find(x=>x[0]===c)?.[1]||"";
const Q={q:"",cat:"",gid:null};
/* newest first, narrowed by the search text and category */
function shown(g){const q=Q.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return [...g.items].reverse().sort((a,b)=>b.date.localeCompare(a.date)||(b.t||0)-(a.t||0)).filter(e=>{
  if(Q.cat&&(e.type==="pay"||e.cat!==Q.cat))return false;
  const hay=(e.type==="pay"?["payment",name(g,e.payer),name(g,e.to),e.date]:[e.desc,e.note,catName(e.cat),name(g,e.payer),...Object.keys(e.w).map(k=>name(g,k)),e.date]).join(" ").toLowerCase();
  return q.every(t=>hay.includes(t))})}
const csvCell=v=>{let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return/[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}
function exportCsv(g){const list=shown(g).reverse();if(!list.length){msg="Nothing to export.";render();return}
 const rows=[["Date","Type","Description","Category","Note","Amount","Currency","Paid by","Split between","Rate (PLN per 1 unit)","Amount in "+g.base]];
 for(const e of list){const f=fxOf(e),base=(convert(e.amount,e.cur,g.base,f)/100).toFixed(2);
  rows.push(e.type==="pay"
   ?[e.date,"Payment","","","",((e.paid??e.amount)/100).toFixed(2),e.paidCur||e.cur,name(g,e.payer),name(g,e.to),f[e.paidCur||e.cur]??"",base]
   :[e.date,"Expense",e.desc,catName(e.cat),e.note||"",(e.amount/100).toFixed(2),e.cur,name(g,e.payer),Object.keys(e.w).map(k=>name(g,k)).join("; "),f[e.cur]??"",base])}
 const blob=new Blob(["\ufeff"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
 const slug=g.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"splitpot";
 const a=h("a",{href:URL.createObjectURL(blob),download:`${slug}-${new Date().toISOString().slice(0,10)}.csv`});
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);msg=""; render()}

const dlg=$("#dlg");
function sheet(title,body,onOk,okText="Save"){const err=h("div",{class:"neg",role:"alert"});
 dlg.replaceChildren(h("form",{onsubmit:ev=>{ev.preventDefault();const m=onOk();if(m)err.textContent=m;else dlg.close()}},h("h1",{},title),body,err,h("div",{class:"row"},h("span",{class:"grow"}),h("button",{type:"button",onclick:()=>dlg.close()},onOk?"Cancel":"Close"),onOk&&h("button",{class:"pri"},okText))));
 if(!dlg.open)dlg.showModal()}
const field=(label,el)=>h("label",{},label,el);
const select=(id,opts,val)=>h("select",{id},opts.map(([v,t])=>h("option",{value:v,selected:v===val},t)));
function twoTap(text,fn){let armed=false;const b=h("button",{type:"button",class:"neg",onclick:()=>{if(armed)fn();else{armed=true;b.textContent="Tap again to delete"}}},text);return b}

function newGroup(){const n=h("input",{id:"gn",placeholder:"Trip to Kraków"}),p=h("input",{id:"gp",placeholder:"Roberto, Anna, Piotr"}),pick=curPick("gc","EUR"),c=pick.sel;
 sheet("New group",[field("Group name",n),field("People, separated by commas",p),h("div",{class:"row"},h("div",{class:"grow"},field("Balances are kept in",c)),pick.star)],()=>{const names=[...new Set(p.value.split(",").map(s=>s.trim()).filter(Boolean))];if(!n.value.trim())return"Give the group a name.";if(names.length<2)return"Add at least two different people.";
  db.rpc("create_group",{p_name:n.value.trim(),p_base:c.value,p_members:names.map(x=>({id:uid(),name:x}))}).then(async({data,error})=>{if(error)msg="Not saved: "+error.message;else{S.cur=data;local();await load()}render()})},"Create")}
function invite(g){const i=h("input",{id:"iv",type:"email",placeholder:"name@example.com"});
 sheet("Invite to this group",[field("Their email",i),h("div",{class:"mute"},"Then send them the link to this site. They sign in with that email and see only the groups they were invited to.")],()=>{const email=i.value.trim().toLowerCase();if(!email.includes("@"))return"Enter an email address.";
  write(db.from("access").upsert({group_id:g.id,email},{onConflict:"group_id,email",ignoreDuplicates:true}))},"Give access")}

function expense(g,old){const e=old||{cur:g.base,mode:"equal",payer:g.members[0].id,w:Object.fromEntries(g.members.map(m=>[m.id,1])),raw:{},date:new Date().toISOString().slice(0,10)};
 const desc=h("input",{id:"ed",value:e.desc||"",placeholder:"Groceries"}),amt=h("input",{id:"ea",inputmode:"decimal",value:old?(e.amount/100).toFixed(2):"",placeholder:"0.00"}),pick=curPick("ec",e.cur),cur=pick.sel,payer=select("ep",g.members.map(m=>[m.id,m.name]),e.payer),mode=select("em",[["equal","Equally"],["exact","Exact amounts"],["percent","Percentages"],["shares","Shares"]],e.mode),date=h("input",{id:"edt",type:"date",value:e.date}),cat=select("ecat",CATS,e.cat||""),note=h("input",{id:"en",value:e.note||"",placeholder:"Optional",maxlength:200}),rate=h("input",{id:"er",inputmode:"decimal"});
 const box=h("div",{style:"display:grid;gap:8px"});let rows=[];
 const draw=()=>{const md=mode.value;rows=g.members.map(m=>{const on=h("input",{type:"checkbox",id:"c"+m.id,checked:m.id in e.w});const v=h("input",{class:"v",inputmode:"decimal",id:"v"+m.id,"aria-label":m.name,value:md===e.mode?(e.raw[m.id]??""):md==="shares"?"1":""});return{m,on,v,el:h("div",{class:"part"},md==="equal"&&on,h("label",{class:"grow",for:(md==="equal"?"c":"v")+m.id},m.name),md!=="equal"&&v)}});box.replaceChildren(...rows.map(r=>r.el))};
 mode.onchange=draw;draw();
 /* one rate field: how many group-currency units one unit of the expense currency is worth.
    Saved expenses keep their own rates; an untouched field leaves them exactly as they were. */
 const rateLab=h("span"),rateBox=h("label",{},rateLab,rate);let shownRate="";
 const ratioOf=(fx,c)=>fx[c]>0&&fx[g.base]>0?fx[c]/fx[g.base]:NaN;
 const fillRate=()=>{const c=cur.value;if(c===g.base){rateBox.style.display="none";return}
  rateBox.style.display="";rateLab.textContent=`Rate: 1 ${c} = ? ${g.base}`;
  const r=old&&c===old.cur&&ratioOf(fxOf(old),c)>0?ratioOf(fxOf(old),c):ratioOf(S.fx,c);
  shownRate=Number.isFinite(r)?String(+r.toPrecision(6)):"";rate.value=shownRate};
 cur.addEventListener("change",fillRate);fillRate();
 sheet(old?"Edit expense":"Add expense",[field("What for",desc),h("div",{style:"display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr) auto;gap:8px;align-items:end"},field("Amount",amt),field("Currency",cur),pick.star),field("Category",cat),field("Note",note),field("Paid by",payer),field("Split",mode),box,h("div",{class:"mute"},"Equally: untick anyone who is not part of it."),field("Date",date),rateBox,old&&twoTap("Delete expense",()=>{dlg.close();delItem(g,old.id)})],()=>{
  const total=Math.round(parse(amt.value)*100),c=cur.value,md=mode.value,w={},raw={};
  if(!desc.value.trim())return"Say what it was for.";if(!(total>0))return"Enter an amount above zero.";
  let fx;
  if(c===g.base)fx=old?fxOf(old):{PLN:1,[c]:S.fx[c]};
  else if(old&&old.cur===c&&rate.value.trim()===shownRate&&ratioOf(fxOf(old),c)>0)fx=fxOf(old);
  else if(rate.value.trim()===shownRate&&!(old&&old.cur===c)&&S.fx[c]>0&&S.fx[g.base]>0)fx={PLN:1,[g.base]:S.fx[g.base],[c]:S.fx[c]};
  else{const r=parse(rate.value);if(!(r>0)||!(S.fx[g.base]>0))return"Enter a valid exchange rate.";fx={PLN:1,[g.base]:S.fx[g.base],[c]:+(r*S.fx[g.base]).toPrecision(8)}}
  for(const x of rows){if(md==="equal"){if(x.on.checked)w[x.m.id]=1;continue}const t=x.v.value.trim();if(!t)continue;const n=parse(t);if(!(n>=0))return"Check the value for "+x.m.name+".";if(n>0){w[x.m.id]=md==="exact"?Math.round(n*100):n;raw[x.m.id]=t}}
  const sum=Object.values(w).reduce((a,b)=>a+b,0);if(!sum)return"Include at least one person.";
  if(md==="exact"&&sum!==total)return`Amounts add up to ${fmt(sum,cur.value)}, not ${fmt(total,cur.value)}.`;
  if(md==="percent"&&Math.abs(sum-100)>0.01)return`Percentages add up to ${+sum.toFixed(2)}, not 100.`;
  const it={id:old?old.id:uid(),type:"exp",desc:desc.value.trim(),cat:cat.value,note:note.value.trim(),amount:total,cur:c,fx,payer:payer.value,mode:md,w,raw,date:date.value};
  putItem(g,it)})}

function settle(g,s){const pick=curPick("sc",g.base),cur=pick.sel,amt=h("input",{id:"sa",inputmode:"decimal"});
 const fx=S.fx;/* rates are frozen when the sheet opens, so the payment is recorded with what you saw */
 const fill=()=>amt.value=(convert(s.c,g.base,cur.value,fx)/100).toFixed(2);cur.addEventListener("change",fill);fill();
 sheet("Settle up",[h("div",{},`${name(g,s.from)} pays ${name(g,s.to)}`),h("div",{class:"row"},h("div",{class:"grow"},field("Paid in",cur)),pick.star),field("Amount",amt)],()=>{const c=Math.round(parse(amt.value)*100);if(!(c>0))return"Enter an amount above zero.";
  if(!(fx[cur.value]>0)||!(fx[g.base]>0))return"No exchange rate for "+cur.value+" yet.";
  const full=c===convert(s.c,g.base,cur.value,fx);
  putItem(g,{id:uid(),type:"pay",payer:s.from,to:s.to,amount:full?s.c:convert(c,cur.value,g.base,fx),cur:g.base,fx:{PLN:1,[g.base]:fx[g.base],[cur.value]:fx[cur.value]},paid:c,paidCur:cur.value,date:new Date().toISOString().slice(0,10)})},"Record payment")}

function people(g){const n=h("input",{id:"pn",placeholder:"Name"});
 sheet("People",[h("div",{},g.members.map(m=>m.name).join(", ")),field("Add a person",n),twoTap("Delete this group for everyone",()=>{dlg.close();delGroup(g)})],()=>{const v=n.value.trim();if(!v)return"Type a name.";if(g.members.some(m=>m.name.toLowerCase()===v.toLowerCase()))return"That name is already in the group.";addPerson(g,{id:uid(),name:v})},"Add")}

function summary(g){const lines=[g.name,""];const s=simplify(balances(g));
 if(!s.length)lines.push("All settled up.");else{lines.push("Who pays whom:");s.forEach(x=>lines.push(`• ${name(g,x.from)} → ${name(g,x.to)}: ${fmt(x.c,g.base)}${approx(x.c,g)?` (about ${approx(x.c,g)})`:""}`))}
 const t=h("textarea",{id:"sum",rows:6,readonly:true,style:"width:100%;font:13px ui-monospace,monospace;background:var(--bg);color:var(--fg)"});t.value=lines.join("\n");
 const b=h("button",{type:"button",class:"pri",onclick:async()=>{try{await navigator.clipboard.writeText(t.value);b.textContent="Copied"}catch{t.select();b.textContent="Selected, copy it now"}}},"Copy text");
 sheet("Send to the group",[h("div",{class:"mute"},"Paste into WhatsApp, Messenger or email. Nobody else needs the app."),t,b])}

function editRate(){const pick=curPick("gc2","EUR"),sel=pick.sel,r=h("input",{id:"gr",inputmode:"decimal"}),lab=h("span");
 const fill=()=>{lab.textContent=`PLN per 1 ${sel.value}`;r.value=sel.value==="PLN"?"1":String(S.fx[sel.value]??"")};sel.addEventListener("change",fill);fill();
 sheet("Exchange rates",[h("div",{class:"row"},h("div",{class:"grow"},field("Currency",sel)),pick.star),h("label",{},lab,r),h("div",{class:"mute"},"Rates come from NBP (the Polish central bank) and refresh by themselves. Anything you type here is kept until the next refresh. It is used for new expenses and payments; saved ones keep their own rates.")],()=>{
  const c=sel.value;if(c==="PLN")return"PLN is the reference currency, its rate is always 1.";
  const n=parse(r.value);if(!(n>0))return"Enter a number above zero.";
  S.fx={...S.fx,[c]:n};if(!S.edited.includes(c))S.edited.push(c);msg="";save()})}

const TINT=["#2a1810","#F3E6D3","#6B4A3B","#F7C7A5","#8f3f17"];
function paidBar(g){const p=g.members.map((m,i)=>({n:m.name,c:TINT[i%TINT.length],v:g.items.filter(e=>e.type==="exp"&&e.payer===m.id).reduce((a,e)=>a+convert(e.amount,e.cur,g.base,fxOf(e)),0)})).filter(x=>x.v>0);
 if(!p.length)return null;
 return h("div",{},h("div",{class:"split","aria-hidden":"true"},p.map(x=>h("i",{style:`flex:${x.v};background:${x.c}`}))),h("div",{class:"key"},p.map(x=>h("span",{},h("i",{style:"background:"+x.c}),`${x.n} paid ${fmt(x.v,g.base)}`))))}
const day=d=>{const x=new Date(d+"T12:00");return isNaN(x)?d:x.toLocaleDateString("en-GB",{day:"numeric",month:"short"})};
/* the activity list: rebuilt alone while typing so the search box keeps focus */
function actRows(g){const list=shown(g);
 if(!g.items.length)return[h("div",{class:"card mute"},"No expenses yet. Add the first one below.")];
 if(!list.length)return[h("div",{class:"card mute"},"Nothing matches your search.")];
 return list.map(e=>e.type==="pay"
  ?h("div",{class:"card row"},h("span",{class:"grow"},`${name(g,e.payer)} paid ${name(g,e.to)}`,h("div",{class:"mute"},`${fmt(e.paid,e.paidCur)} on ${day(e.date)}`)),twoTap("Delete",()=>{delItem(g,e.id)}))
  :h("button",{class:"card row",style:"text-align:left",onclick:()=>expense(g,e)},h("span",{class:"grow"},h("b",{},e.desc),h("div",{class:"mute"},`${catName(e.cat)?catName(e.cat)+" · ":""}${name(g,e.payer)} paid on ${day(e.date)} for ${Object.keys(e.w).map(k=>name(g,k)).join(", ")}`),e.note&&h("div",{class:"mute",style:"font-style:italic"},e.note)),h("span",{class:"amt"},fmt(e.amount,e.cur))))}

function render(){const app=$("#app"),g=G(),ae=document.activeElement,keep=ae&&ae.id==="sq"?[ae.selectionStart,ae.selectionEnd]:null;
 app.className="";
 const foot=h("div",{class:"mute"},h("button",{onclick:editRate},`1 EUR = ${S.fx.EUR} PLN`),` ${S.rateDate}${S.edited.length?", edited by you":""}. `,h("span",{role:"status"},msg));
 if(!me){app.replaceChildren(loginView(foot));return}
 if(!g){app.replaceChildren(h("div",{class:"hero"},h("div",{class:"big"},"Splitpot"),h("div",{},"Split costs in any currency. Shared with the people you invite.")),
  ...(S.groups.length?[h("h2",{},"Your groups")]:[h("div",{class:"card"},"No groups yet. Create one and add people by name.")]),
  h("div",{class:"list"},S.groups.map(x=>h("button",{class:"card row",style:"text-align:left",onclick:()=>{S.cur=x.id;local();render()}},h("span",{class:"grow"},h("b",{},x.name),h("div",{class:"mute"},x.members.map(m=>m.name).join(", "))),h("span",{},"›")))),
  h("button",{class:"pri",onclick:newGroup},"New group"),h("button",{onclick:()=>db.auth.signOut()},"Sign out "+me),foot);return}
 const b=balances(g),s=simplify(b);
 if(Q.gid!==g.id){Q.gid=g.id;Q.q="";Q.cat=""}
 const list=h("div",{class:"list"},actRows(g));
 const spent=g.items.filter(e=>e.type==="exp").reduce((a,e)=>a+convert(e.amount,e.cur,g.base,fxOf(e)),0);
 app.className="two";
 app.replaceChildren(
  h("div",{class:"row bar"},h("button",{onclick:()=>{S.cur=null;local();render()}},"‹ Groups"),h("span",{class:"grow"}),h("button",{onclick:()=>people(g)},"People"),h("button",{onclick:()=>summary(g)},"Summary"),h("button",{class:"on",onclick:()=>invite(g)},"Invite")),
  h("div",{class:"col"},h("div",{class:"hero"},h("h1",{},g.name),h("div",{class:"big"},fmt(spent,g.base)),h("div",{},approx(spent,g)?`total spent, about ${approx(spent,g)}`:"total spent"),paidBar(g)),
  h("h2",{},"Balances"),h("div",{class:"card bal",style:"display:grid;gap:12px"},g.members.map(m=>h("div",{class:"row"},h("span",{class:"av"},m.name[0].toUpperCase()),h("span",{class:"grow"},m.name),h("span",{class:"amt "+(b[m.id]>0?"pos":b[m.id]<0?"neg":"mute")},b[m.id]>0?"gets "+fmt(b[m.id],g.base):b[m.id]<0?"owes "+fmt(-b[m.id],g.base):"settled")))),
  h("h2",{},"Settle up"),h("div",{class:"list"},s.length?s.map(x=>h("div",{class:"card row"},h("span",{class:"grow"},`${name(g,x.from)} pays ${name(g,x.to)}`,h("div",{class:"amt"},fmt(x.c,g.base))),h("button",{onclick:()=>settle(g,x)},"Settle"))):h("div",{class:"card mute"},"Everyone is even."))),
  h("div",{class:"col"},h("div",{class:"row"},h("h2",{class:"grow"},"Activity"),g.items.length>0&&h("button",{onclick:()=>exportCsv(g)},"Export CSV")),
   ...(g.items.length?[h("div",{class:"row"},h("input",{id:"sq",type:"search",class:"grow",placeholder:"Search expenses","aria-label":"Search expenses",value:Q.q,oninput:ev=>{Q.q=ev.target.value;list.replaceChildren(...actRows(g))}}),h("select",{id:"sf","aria-label":"Filter by category",style:"width:auto",onchange:ev=>{Q.cat=ev.target.value;list.replaceChildren(...actRows(g))}},[["","All categories"],...CATS.slice(1)].map(([v,t])=>h("option",{value:v,selected:v===Q.cat},t))))]:[]),
   list,
  foot),h("button",{class:"pri fab",onclick:()=>expense(g)},"+ Add expense"));
 if(keep){const q=$("#sq");if(q){q.focus();try{q.setSelectionRange(...keep)}catch{}}}}
function loginView(foot){const i=h("input",{id:"em",type:"email",autocomplete:"email",required:true,placeholder:"name@example.com"}),note=h("div",{class:"mute",role:"status"});
 return h("div",{style:"display:grid;gap:12px"},h("div",{class:"hero"},h("div",{class:"big"},"Splitpot"),h("div",{},"Split costs in any currency.")),
  h("form",{class:"card",style:"display:grid;gap:10px",onsubmit:async ev=>{ev.preventDefault();if(!db){note.textContent="Fill in config.js first.";return}note.textContent="Sending…";
   const{error}=await db.auth.signInWithOtp({email:i.value.trim(),options:{emailRedirectTo:location.origin+location.pathname}});note.textContent=error?error.message:"Check your email and open the sign-in link on this device."}},
   field("Your email",i),h("button",{class:"pri"},"Email me a sign-in link"),note))}
render();updateRate();
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&rateStale())updateRate()});
const cfg=window.SPLITPOT;
if(cfg&&window.supabase&&!cfg.url.includes("YOUR-")){
 db=window.supabase.createClient(cfg.url,cfg.key);
 db.auth.onAuthStateChange((_,session)=>{const next=session?.user?.email||"";if(next===me)return;me=next;S.groups=[];render();if(me)setTimeout(()=>{load();
  db.channel("changes").on("postgres_changes",{event:"*",schema:"public"},()=>load()).subscribe()});else db.removeAllChannels()});
 document.addEventListener("visibilitychange",()=>{if(!document.hidden&&me)load()});
}
