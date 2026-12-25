const DEF_RATE=4.4383, KEY="splitpot-rate";
const $=s=>document.querySelector(s);
function h(tag,attrs={},...kids){const e=document.createElement(tag);
 /* inputs never offer saved entries or autocorrect, unless asked (the sign-in email keeps its own autocomplete) */
 if(tag==="input"){e.setAttribute("autocomplete","off");e.setAttribute("autocorrect","off");e.setAttribute("autocapitalize","off");e.spellcheck=false}
 for(const[k,v]of Object.entries(attrs)){if(k.startsWith("on"))e[k]=v;else if(v!==false&&v!==null&&v!==undefined)e.setAttribute(k,v===true?"":v)}e.append(...kids.flat().filter(k=>k!==null&&k!==undefined&&k!==false));return e}
/* ids of expenses and people. Saving an expense is an upsert, so two equal ids would silently overwrite each other:
   use the browser's cryptographic generator (secure contexts, i.e. https) and fall back to Math.random elsewhere */
const uid=()=>typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID().slice(0,18):Math.random().toString(36).slice(2,10)+Math.random().toString(36).slice(2,6);
/* fx = PLN per 1 unit of each currency (from NBP table A). favs stay on this device. */
const S={groups:[],fx:{EUR:DEF_RATE,PLN:1},favs:["EUR","PLN"],rateDate:"18 Dec 2026 (ECB)",cur:null};
let me="",msg="",db=null;
try{Object.assign(S,JSON.parse(localStorage.getItem(KEY))||{})}catch{}
/* older saves kept a single PLN-per-EUR rate in S.rate */
if(S.rate>0)S.fx={...S.fx,EUR:S.rate};delete S.rate;
if(!S.fx||typeof S.fx!=="object"||!(S.fx.EUR>0))S.fx={EUR:DEF_RATE};S.fx.PLN=1;
if(!Array.isArray(S.favs))S.favs=["EUR","PLN"];delete S.edited;
const local=()=>{try{localStorage.setItem(KEY,JSON.stringify({fx:S.fx,favs:S.favs,rateDate:S.rateDate,cur:S.cur}))}catch{}};

/* official NBP average rate (table A), no key needed */
/* the whole table (about 30 currencies) is fetched on page load and when you come back to the app
   (at most hourly; NBP publishes once a business day). */
let rateAt=0;const RATE_FAIL="Couldn't reach NBP, using the last saved rates. You can still type a rate when adding an expense.";
async function updateRate(){rateAt=Date.now();
 try{const res=await fetch("https://api.nbp.pl/api/exchangerates/tables/a/?format=json");if(!res.ok)throw 0;
  const t=(await res.json())[0],fx={PLN:1};
  for(const r of t.rates)if(r.code!=="XDR"&&r.mid>0)fx[r.code]=r.mid;
  if(!(fx.EUR>0))throw 0;
  S.fx=fx;S.rateDate=`NBP, ${t.effectiveDate}`;if(msg===RATE_FAIL)msg="";local()}
 catch{rateAt=0;msg=RATE_FAIL}render()}
const rateStale=()=>Date.now()-rateAt>36e5;

/* rates for a past date: the NBP table of that day, or of the last business day before it (weekends, holidays).
   Today and later use the live rates above. Answers are cached for the session; null means NBP could not be reached. */
const dayCache={};
async function ratesFor(date){
 const today=localDay();
 if(date>=today)return{fx:S.fx,day:null};
 if(dayCache[date])return dayCache[date];
 const rg=rateRange(date,today);if(!rg)return null;
 try{const res=await fetch(`https://api.nbp.pl/api/exchangerates/tables/a/${rg[0]}/${rg[1]}/?format=json`);if(!res.ok)throw 0;
  const t=lastTable(await res.json(),date);if(!t)throw 0;
  return dayCache[date]={fx:fxFromTable(t),day:t.effectiveDate}}
 catch{return null}}

/* data: every row carries group_id (the tenant id); the database checks access */
let seq=0;
async function load(){const n=++seq;
 const[g,e,a]=await Promise.all([db.from("groups").select("*").order("name"),db.from("expenses").select("*"),db.from("access").select("*")]);
 if(n!==seq||!me)return;
 if(g.error||e.error||a.error){msg="Couldn't load: "+(g.error||e.error||a.error).message;render();return}
 S.groups=g.data.map(x=>({...x,items:e.data.filter(r=>r.group_id===x.id).map(r=>r.data),emails:a.data.filter(r=>r.group_id===x.id).map(r=>r.email).sort()}));render()}
/* the owner is set by the database (groups.owner). Until the owner migration is run there is no owner column, and everyone keeps full rights as before. */
const isOwner=g=>!g.owner||g.owner===me.toLowerCase();
/* the owner hands the group to someone who already has access (the database checks both); the old owner stays on as a member */
async function makeOwner(g,email){const{error}=await db.rpc("transfer_ownership",{p_group:g.id,p_new_owner:email});
 msg=error?"Not handed over: "+error.message:"";await load();render();if(!error)toast(`${email} is now the owner`)}
/* a member leaves: only their own access goes. Their name and expenses stay in the group. */
async function leaveGroup(g){S.cur=null;local();await write(db.from("access").delete().match({group_id:g.id,email:me.toLowerCase()}))}
async function write(q){const{error}=await q;msg=error?"Not saved: "+error.message:"";await load();render()}
const fresh=g=>S.groups.find(x=>x.id===g.id);
function putItem(g,it){const old=fresh(g)?.items.find(x=>x.id===it.id);write(db.from("expenses").upsert({group_id:g.id,id:it.id,data:{...it,t:old?.t??Date.now()}}))}
/* short-lived bar with an Undo button (used after deleting an expense or payment) */
let toastTimer;
function toast(text,undo){$(".toast")?.remove();clearTimeout(toastTimer);
 const t=h("div",{class:"toast",role:"status"},h("span",{class:"grow"},text),undo&&h("button",{onclick:()=>{t.remove();clearTimeout(toastTimer);undo()}},"Undo"));
 document.body.append(t);toastTimer=setTimeout(()=>t.remove(),8000)}
async function delItem(g,id){const it=fresh(g)?.items.find(x=>x.id===id);
 await write(db.from("expenses").delete().match({group_id:g.id,id}));
 if(it&&!msg)toast(`Deleted ${it.type==="pay"?"a payment":"“"+it.desc+"”"}`,()=>write(db.from("expenses").upsert({group_id:g.id,id:it.id,data:it})))}
/* people are changed by database functions that edit one person at a time (so two edits at once cannot overwrite each other).
   Until the people migration is run the functions do not exist; the app then says so instead of failing silently. */
const NEEDS_UPDATE="This needs the latest database update (migrations/2026-12-26-people.sql).";
async function personCall(fn,args){const{error}=await db.rpc(fn,args);
 msg=error?(/Could not find the function|schema cache/i.test(error.message)?NEEDS_UPDATE:"Not saved: "+error.message):"";await load();render();return error}
const addPerson=(g,m)=>personCall("add_person",{p_group:g.id,p_id:m.id,p_name:m.name});
const renamePerson=(g,id,name)=>personCall("rename_person",{p_group:g.id,p_id:id,p_name:name});
const hidePerson=(g,id,hide)=>personCall("archive_person",{p_group:g.id,p_id:id,p_archived:hide});
const deletePerson=(g,id)=>personCall("remove_person",{p_group:g.id,p_id:id});
/* does an expense or payment mention this person (payer, receiver or in a split)? Then they can only be hidden. */
const personUsed=(g,id)=>g.items.some(e=>e.payer===id||e.to===id||(e.w&&id in e.w));
const delGroup=g=>{S.cur=null;local();write(db.from("groups").delete().eq("id",g.id))};

const G=()=>S.groups.find(g=>g.id===S.cur);
const nameOf=(g,id)=>g.members.find(m=>m.id===id)?.name||"?";
/* money text. Formatters are cached per currency, and a bad currency code (data comes from the database)
   falls back to plain text instead of throwing and blanking the whole page */
const nf={};
const fmt=(c,cur)=>{try{return(nf[cur]??=new Intl.NumberFormat("en-GB",{style:"currency",currency:cur})).format(c/100)}catch{return`${(c/100).toFixed(2)} ${cur}`}};
/* convert, fxOf, localDay, validDay, rateRange, lastTable, fxFromTable, parse, allot, balances and simplify live in money.js (loaded first) */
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
  const hay=(e.type==="pay"?["payment",nameOf(g,e.payer),nameOf(g,e.to),e.date]:[e.desc,e.note,catName(e.cat),nameOf(g,e.payer),...Object.keys(e.w).map(k=>nameOf(g,k)),e.date]).join(" ").toLowerCase();
  return q.every(t=>hay.includes(t))})}
const csvCell=v=>{let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return/[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}
function exportCsv(g){const list=shown(g).reverse();if(!list.length){msg="Nothing to export.";render();return}
 const rows=[["Date","Type","Description","Category","Note","Amount","Currency","Paid by","Split between","Rate (PLN per 1 unit)","Amount in "+g.base]];
 for(const e of list){const f=fxOf(e),base=(convert(e.amount,e.cur,g.base,f)/100).toFixed(2);
  rows.push(e.type==="pay"
   ?[e.date,"Payment","","","",((e.paid??e.amount)/100).toFixed(2),e.paidCur||e.cur,nameOf(g,e.payer),nameOf(g,e.to),f[e.paidCur||e.cur]??"",base]
   :[e.date,"Expense",e.desc,catName(e.cat),e.note||"",(e.amount/100).toFixed(2),e.cur,nameOf(g,e.payer),Object.keys(e.w).map(k=>nameOf(g,k)).join("; "),f[e.cur]??"",base])}
 const blob=new Blob(["\ufeff"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
 const slug=g.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"splitpot";
 const a=h("a",{href:URL.createObjectURL(blob),download:`${slug}-${localDay()}.csv`});
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);msg=""; render()}

const dlg=$("#dlg");
function sheet(title,body,onOk,okText="Save"){const err=h("div",{class:"neg",role:"alert"});
 dlg.replaceChildren(h("form",{onsubmit:ev=>{ev.preventDefault();const m=onOk();if(m)err.textContent=m;else dlg.close()}},h("h1",{},title),body,err,h("div",{class:"row"},h("span",{class:"grow"}),h("button",{type:"button",onclick:()=>dlg.close()},onOk?"Cancel":"Close"),onOk&&h("button",{class:"pri"},okText))));
 if(!dlg.open)dlg.showModal()}
const field=(label,el)=>h("label",{},label,el);
const select=(id,opts,val)=>h("select",{id},opts.map(([v,t])=>h("option",{value:v,selected:v===val},t)));
function twoTap(text,fn,again="Tap again to delete",cls="neg"){let armed=false;const b=h("button",{type:"button",class:cls,onclick:()=>{if(armed)fn();else{armed=true;b.textContent=again}}},text);return b}

function newGroup(){const n=h("input",{id:"gn",placeholder:"Trip to Kraków"}),p=h("input",{id:"gp",placeholder:"Roberto, Anna, Piotr"}),pick=curPick("gc","EUR"),c=pick.sel;
 sheet("New group",[field("Group name",n),field("People, separated by commas",p),h("div",{class:"row"},h("div",{class:"grow"},field("Balances are kept in",c)),pick.star)],()=>{const names=[...new Set(p.value.split(",").map(s=>s.trim()).filter(Boolean))];if(!n.value.trim())return"Give the group a name.";if(names.length<2)return"Add at least two different people.";
  db.rpc("create_group",{p_name:n.value.trim(),p_base:c.value,p_members:names.map(x=>({id:uid(),name:x}))}).then(async({data,error})=>{if(error)msg="Not saved: "+error.message;else{S.cur=data;local();await load()}render()})},"Create")}
function invite(g){const i=h("input",{id:"iv",type:"email",placeholder:"name@example.com"});
 const who=(g.emails||[]).map(em=>h("div",{class:"row"},h("span",{class:"grow"},em,em===g.owner&&h("span",{class:"mute"}," · owner")),
  g.owner&&em!==g.owner&&twoTap("Make owner",()=>{dlg.close();makeOwner(g,em)},"Tap again to confirm","on"),
  g.owner&&em!==g.owner&&twoTap("Remove",async()=>{await write(db.from("access").delete().match({group_id:g.id,email:em}));invite(fresh(g)||g)})));
 sheet("Invite to this group",[field("Their email",i),h("div",{class:"mute"},"Then send them the link to this site. They sign in with that email and see only the groups they were invited to."),
  who.length>0&&h("h2",{},"Who has access"),...who,
  g.owner&&who.length>1&&h("div",{class:"mute"},"Make owner hands the whole group over: you stay in it as a normal member, and only the new owner can invite, remove people or delete it. You can't leave until you've done that.")],()=>{const email=i.value.trim().toLowerCase();if(!email.includes("@"))return"Enter an email address.";
  write(db.from("access").upsert({group_id:g.id,email},{onConflict:"group_id,email",ignoreDuplicates:true}))},"Give access")}

function expense(g,old){
 /* hidden (archived) people are left out of new expenses, but stay when an existing expense involves them */
 const inUse=m=>old&&(m.id===old.payer||m.id in(old.w||{})),mem=g.members.filter(m=>!m.archived||inUse(m));
 const e=old||{cur:g.base,mode:"equal",payer:mem[0].id,w:Object.fromEntries(mem.map(m=>[m.id,1])),raw:{},date:localDay()};
 const desc=h("input",{id:"ed",value:e.desc||"",placeholder:"Groceries"}),amt=h("input",{id:"ea",inputmode:"decimal",value:old?(e.amount/100).toFixed(2):"",placeholder:"0.00"}),pick=curPick("ec",e.cur),cur=pick.sel,payer=select("ep",mem.map(m=>[m.id,m.name]),e.payer),mode=select("em",[["equal","Equally"],["exact","Exact amounts"],["percent","Percentages"],["shares","Shares"]],e.mode),date=h("input",{id:"edt",type:"date",value:e.date}),cat=select("ecat",CATS,e.cat||""),note=h("input",{id:"en",value:e.note||"",placeholder:"Optional",maxlength:200}),rate=h("input",{id:"er",inputmode:"decimal"});
 const box=h("div",{style:"display:grid;gap:8px"});let rows=[];
 const draw=()=>{const md=mode.value;rows=mem.map(m=>{const on=h("input",{type:"checkbox",id:"c"+m.id,checked:m.id in e.w});const v=h("input",{class:"v",inputmode:"decimal",id:"v"+m.id,"aria-label":m.name,value:md===e.mode?(e.raw[m.id]??""):md==="shares"?"1":""});return{m,on,v,el:h("div",{class:"part"},md==="equal"&&on,h("label",{class:"grow",for:(md==="equal"?"c":"v")+m.id},m.name),md!=="equal"&&v)}});box.replaceChildren(...rows.map(r=>r.el))};
 mode.onchange=draw;draw();
 /* one rate field: how many group-currency units one unit of the expense currency is worth.
    Saved expenses keep their own rates; an untouched field leaves them exactly as they were. */
 const rateLab=h("span"),rateNote=h("div",{class:"mute"}),rateBox=h("label",{},rateLab,rate,rateNote);let shownRate="",shownFx=null,shownFrom="table";
 const ratioOf=(fx,c)=>fx[c]>0&&fx[g.base]>0?fx[c]/fx[g.base]:NaN;
 /* the field starts from the saved rates of an existing expense; once the date changes it follows that day's NBP table */
 let tableFx=S.fx,tableDay=null,tableMsg="",useOld=!!old,rseq=0;
 const noteText=()=>tableMsg||(tableDay?(tableDay===date.value?`NBP rate of ${day(tableDay)}.`:`NBP rate of ${day(tableDay)}, the last business day before ${day(date.value)}.`):"");
 const fillRate=()=>{const c=cur.value;if(c===g.base){rateBox.style.display="none";return}
  rateBox.style.display="";rateLab.textContent=`Rate: 1 ${c} = ? ${g.base}`;
  const fromOld=useOld&&c===old.cur&&ratioOf(fxOf(old),c)>0;
  shownFrom=fromOld?"old":"table";shownFx=fromOld?fxOf(old):tableFx;
  const r=ratioOf(shownFx,c);shownRate=Number.isFinite(r)?String(+r.toPrecision(6)):"";rate.value=shownRate;
  rateNote.textContent=fromOld?"":noteText()};
 cur.addEventListener("change",fillRate);fillRate();
 date.addEventListener("change",async()=>{const d=date.value,n=++rseq;if(!validDay(d))return;
  useOld=false;const typed=rate.value.trim()!==shownRate;/* a rate you typed yourself is never overwritten */
  rateNote.textContent="Looking up the rate…";
  const r=await ratesFor(d);if(n!==rseq||!dlg.open)return;
  if(r){tableFx=r.fx;tableDay=r.day;tableMsg=""}else{tableFx=S.fx;tableDay=null;tableMsg="Couldn't get the rate for that day, using the latest one."}
  if(typed)rateNote.textContent="Keeping the rate you typed.";else fillRate()});
 sheet(old?"Edit expense":"Add expense",[field("What for",desc),h("div",{style:"display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr) auto;gap:8px;align-items:end"},field("Amount",amt),field("Currency",cur),pick.star),field("Category",cat),field("Note",note),field("Paid by",payer),field("Split",mode),box,h("div",{class:"mute"},"Equally: untick anyone who is not part of it."),field("Date",date),rateBox,old&&twoTap("Delete expense",()=>{dlg.close();delItem(g,old.id)})],()=>{
  const total=Math.round(parse(amt.value)*100),c=cur.value,md=mode.value,w={},raw={};
  if(!desc.value.trim())return"Say what it was for.";if(!(total>0))return"Enter an amount above zero.";
  let fx;
  const untouched=rate.value.trim()===shownRate;
  if(c===g.base)fx=old?fxOf(old):{PLN:1,[c]:S.fx[c]};
  else if(untouched&&shownFrom==="old")fx=fxOf(old);
  else if(untouched&&shownFx&&shownFx[c]>0&&shownFx[g.base]>0)fx={PLN:1,[g.base]:shownFx[g.base],[c]:shownFx[c]};
  else{const r=parse(rate.value);if(!(r>0)||!(tableFx[g.base]>0))return"Enter a valid exchange rate.";fx={PLN:1,[g.base]:tableFx[g.base],[c]:+(r*tableFx[g.base]).toPrecision(8)}}
  for(const x of rows){if(md==="equal"){if(x.on.checked)w[x.m.id]=1;continue}const t=x.v.value.trim();if(!t)continue;const n=parse(t);if(!(n>=0))return"Check the value for "+x.m.name+".";if(n>0){w[x.m.id]=md==="exact"?Math.round(n*100):n;raw[x.m.id]=t}}
  const sum=Object.values(w).reduce((a,b)=>a+b,0);if(!sum)return"Include at least one person.";
  if(md==="exact"&&sum!==total)return`Amounts add up to ${fmt(sum,cur.value)}, not ${fmt(total,cur.value)}.`;
  if(md==="percent"&&Math.abs(sum-100)>0.01)return`Percentages add up to ${+sum.toFixed(2)}, not 100.`;
  const it={id:old?old.id:uid(),type:"exp",desc:desc.value.trim(),cat:cat.value,note:note.value.trim(),amount:total,cur:c,fx,payer:payer.value,mode:md,w,raw,date:date.value};
  putItem(g,it)})}

function settle(g,s){const pick=curPick("sc",g.base),cur=pick.sel,amt=h("input",{id:"sa",inputmode:"decimal"});
 const fx=S.fx;/* rates are frozen when the sheet opens, so the payment is recorded with what you saw */
 const fill=()=>amt.value=(convert(s.c,g.base,cur.value,fx)/100).toFixed(2);cur.addEventListener("change",fill);fill();
 sheet("Settle up",[h("div",{},`${nameOf(g,s.from)} pays ${nameOf(g,s.to)}`),h("div",{class:"row"},h("div",{class:"grow"},field("Paid in",cur)),pick.star),field("Amount",amt)],()=>{const c=Math.round(parse(amt.value)*100);if(!(c>0))return"Enter an amount above zero.";
  if(!(fx[cur.value]>0)||!(fx[g.base]>0))return"No exchange rate for "+cur.value+" yet.";
  const full=c===convert(s.c,g.base,cur.value,fx);
  putItem(g,{id:uid(),type:"pay",payer:s.from,to:s.to,amount:full?s.c:convert(c,cur.value,g.base,fx),cur:g.base,fx:{PLN:1,[g.base]:fx[g.base],[cur.value]:fx[cur.value]},paid:c,paidCur:cur.value,date:localDay()})},"Record payment")}

function people(g){const n=h("input",{id:"pn",placeholder:"Name"});
 const reopen=async fn=>{const err=await fn();if(!err)people(fresh(g)||g);else dlg.close()};
 /* one block per person: the name (editable) on top, then its status on the left and its actions on the right */
 const rows=g.members.map(m=>{const used=personUsed(g,m.id),name=h("input",{value:m.name,"aria-label":"Name of "+m.name,maxlength:60});
  const save=h("button",{type:"button",class:"on",style:"display:none",onclick:()=>reopen(()=>renamePerson(g,m.id,name.value))},"Save name");
  name.oninput=()=>{save.style.display=name.value.trim()&&name.value.trim()!==m.name?"":"none"};
  name.onkeydown=ev=>{if(ev.key==="Enter"&&save.style.display!=="none"){ev.preventDefault();ev.stopPropagation();save.click()}};
  const status=[m.archived&&"Hidden from new expenses",used&&"Has expenses"].filter(Boolean).join(" \u00b7 ");
  return h("div",{class:"person"},h("div",{class:"pline"},name,save),
   h("div",{class:"pmeta"},h("span",{class:"mute"},status),
    h("div",{class:"pact"},h("button",{type:"button",onclick:()=>reopen(()=>hidePerson(g,m.id,!m.archived))},m.archived?"Show":"Hide"),
     !used&&g.members.length>2&&twoTap("Delete",()=>reopen(()=>deletePerson(g,m.id))))))});
 sheet("People",[h("div",{class:"mute"},"Rename anyone, hide someone who is no longer part of new expenses (their past expenses stay), or delete someone who has none."),h("div",{class:"plist"},...rows),field("Add a person",n),
  h("div",{class:"pgroup"},
   isOwner(g)&&twoTap("Delete this group for everyone",()=>{dlg.close();delGroup(g)}),!isOwner(g)&&h("div",{class:"mute"},`Only the owner (${g.owner}) can delete this group or invite people.`),
   !isOwner(g)&&twoTap("Leave this group",()=>{dlg.close();leaveGroup(g)},"Tap again to leave"),
   !isOwner(g)&&h("div",{class:"mute"},"Leaving removes your access. Your name and expenses stay in the group, and the owner can invite you again."),
   isOwner(g)&&g.owner&&h("div",{class:"mute"},"You are the owner. To leave, use Invite > Make owner first."))],()=>{const v=n.value.trim();
  if(!v)return"Type a name.";if(g.members.some(m=>m.name.toLowerCase()===v.toLowerCase()))return"That name is already in the group.";addPerson(g,{id:uid(),name:v})},"Add")}

function summary(g){const lines=[g.name,""];const s=simplify(balances(g));
 if(!s.length)lines.push("All settled up.");else{lines.push("Who pays whom:");s.forEach(x=>lines.push(`• ${nameOf(g,x.from)} → ${nameOf(g,x.to)}: ${fmt(x.c,g.base)}${approx(x.c,g)?` (about ${approx(x.c,g)})`:""}`))}
 const t=h("textarea",{id:"sum",rows:6,readonly:true,style:"width:100%;font:13px ui-monospace,monospace;background:var(--bg);color:var(--fg)"});t.value=lines.join("\n");
 const b=h("button",{type:"button",class:"pri",onclick:async()=>{try{await navigator.clipboard.writeText(t.value);b.textContent="Copied"}catch{t.select();b.textContent="Selected, copy it now"}}},"Copy text");
 sheet("Send to the group",[h("div",{class:"mute"},"Paste into WhatsApp, Messenger or email. Nobody else needs the app."),t,b])}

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
  ?h("div",{class:"card row"},h("span",{class:"grow"},`${nameOf(g,e.payer)} paid ${nameOf(g,e.to)}`,h("div",{class:"mute"},`${fmt(e.paid,e.paidCur)} on ${day(e.date)}`)),twoTap("Delete",()=>{delItem(g,e.id)}))
  :h("button",{class:"card row",style:"text-align:left",onclick:()=>expense(g,e)},h("span",{class:"grow"},h("b",{},e.desc),h("div",{class:"mute"},`${catName(e.cat)?catName(e.cat)+" · ":""}${nameOf(g,e.payer)} paid on ${day(e.date)} for ${Object.keys(e.w).map(k=>nameOf(g,k)).join(", ")}`),e.note&&h("div",{class:"mute",style:"font-style:italic"},e.note)),h("span",{class:"amt"},fmt(e.amount,e.cur))))}

function render(){const app=$("#app"),g=G(),ae=document.activeElement,keep=ae&&ae.id==="sq"?[ae.selectionStart,ae.selectionEnd]:null;
 app.className="";
 const foot=h("div",{class:"mute",role:"status"},msg);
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
  h("div",{class:"row bar"},h("button",{onclick:()=>{S.cur=null;local();render()}},"‹ Groups"),h("span",{class:"grow"}),h("button",{onclick:()=>people(g)},"People"),h("button",{onclick:()=>summary(g)},"Summary"),isOwner(g)&&h("button",{class:"on",onclick:()=>invite(g)},"Invite")),
  h("div",{class:"col"},h("div",{class:"hero"},h("h1",{},g.name),h("div",{class:"big"},fmt(spent,g.base)),h("div",{},approx(spent,g)?`total spent, about ${approx(spent,g)}`:"total spent"),paidBar(g)),
  h("h2",{},"Balances"),h("div",{class:"card bal",style:"display:grid;gap:12px"},g.members.map(m=>h("div",{class:"row"},h("span",{class:"av"},m.name[0].toUpperCase()),h("span",{class:"grow"},m.name),h("span",{class:"amt "+(b[m.id]>0?"pos":b[m.id]<0?"neg":"mute")},b[m.id]>0?"gets "+fmt(b[m.id],g.base):b[m.id]<0?"owes "+fmt(-b[m.id],g.base):"settled")))),
  h("h2",{},"Settle up"),h("div",{class:"list"},s.length?s.map(x=>h("div",{class:"card row"},h("span",{class:"grow"},`${nameOf(g,x.from)} pays ${nameOf(g,x.to)}`,h("div",{class:"amt"},fmt(x.c,g.base))),h("button",{onclick:()=>settle(g,x)},"Settle"))):h("div",{class:"card mute"},"Everyone is even."))),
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
