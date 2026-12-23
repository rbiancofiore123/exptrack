const DEF_RATE=4.4383, KEY="splitpot-rate";
const $=s=>document.querySelector(s);
function h(tag,attrs={},...kids){const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k.startsWith("on"))e[k]=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?"":v)}e.append(...kids.flat().filter(k=>k!=null&&k!==false));return e}
const uid=()=>Math.random().toString(36).slice(2,10);
let S={groups:[],rate:DEF_RATE,rateDate:"18 Dec 2026 (ECB)",cur:null},me="",msg="",db=null;
try{Object.assign(S,JSON.parse(localStorage.getItem(KEY))||{})}catch{}
const local=()=>{try{localStorage.setItem(KEY,JSON.stringify({rate:S.rate,rateDate:S.rateDate,cur:S.cur}))}catch{}};
const save=()=>{local();render()};

/* official NBP average rate (table A), no key needed */
async function updateRate(){msg="Updating rate…";render();
 try{const r=(await(await fetch("https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json")).json()).rates[0];S.rate=r.mid;S.rateDate=`NBP, ${r.effectiveDate}`;msg="";local()}
 catch{msg="Couldn't reach NBP. Tap the rate to type it in."}render()}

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
const delItem=(g,id)=>write(db.from("expenses").delete().match({group_id:g.id,id}));
function addPerson(g,m){const f=fresh(g);if(f)write(db.from("groups").update({members:[...f.members,m]}).eq("id",g.id))}
const delGroup=g=>{S.cur=null;local();write(db.from("groups").delete().eq("id",g.id))};

const G=()=>S.groups.find(g=>g.id===S.cur);
const name=(g,id)=>g.members.find(m=>m.id===id)?.name||"?";
const fmt=(c,cur)=>new Intl.NumberFormat("en-GB",{style:"currency",currency:cur}).format(c/100);
const conv=(c,from,to,rate)=>from===to?c:Math.round(from==="EUR"?c*rate:c/rate);
const parse=v=>{const n=Number(String(v).trim().replace(",","."));return Number.isFinite(n)?n:NaN};
/* largest remainder: parts always add up to total */
function allot(total,w){const sum=Object.values(w).reduce((a,b)=>a+b,0);const out={},rem=[];let used=0;for(const[k,v]of Object.entries(w)){const x=total*v/sum;out[k]=Math.floor(x);used+=out[k];rem.push([k,x-out[k]])}rem.sort((a,b)=>b[1]-a[1]);for(let i=0;i<total-used;i++)out[rem[i%rem.length][0]]++;return out}
function balances(g){const b={};g.members.forEach(m=>b[m.id]=0);for(const e of g.items){const t=conv(e.amount,e.cur,g.base,e.rate);if(e.type==="pay"){b[e.payer]+=t;b[e.to]-=t;continue}b[e.payer]+=t;const p=allot(t,e.w);for(const k in p)b[k]-=p[k]}return b}
function simplify(b){const d=[],c=[];for(const k in b){if(b[k]<0)d.push([k,-b[k]]);if(b[k]>0)c.push([k,b[k]])}d.sort((a,b)=>b[1]-a[1]);c.sort((a,b)=>b[1]-a[1]);const r=[];let i=0,j=0;while(i<d.length&&j<c.length){const x=Math.min(d[i][1],c[j][1]);r.push({from:d[i][0],to:c[j][0],c:x});d[i][1]-=x;c[j][1]-=x;if(!d[i][1])i++;if(!c[j][1])j++}return r}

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
 const rows=[["Date","Type","Description","Category","Note","Amount","Currency","Paid by","Split between","Rate (PLN per EUR)","Amount in "+g.base]];
 for(const e of list){const base=(conv(e.amount,e.cur,g.base,e.rate)/100).toFixed(2);
  rows.push(e.type==="pay"
   ?[e.date,"Payment","","","",((e.paid??e.amount)/100).toFixed(2),e.paidCur||e.cur,name(g,e.payer),name(g,e.to),e.rate,base]
   :[e.date,"Expense",e.desc,catName(e.cat),e.note||"",(e.amount/100).toFixed(2),e.cur,name(g,e.payer),Object.keys(e.w).map(k=>name(g,k)).join("; "),e.rate,base])}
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

function newGroup(){const n=h("input",{id:"gn",placeholder:"Trip to Kraków"}),p=h("input",{id:"gp",placeholder:"Roberto, Anna, Piotr"}),c=select("gc",[["EUR","EUR"],["PLN","PLN"]],"EUR");
 sheet("New group",[field("Group name",n),field("People, separated by commas",p),field("Balances are kept in",c)],()=>{const names=[...new Set(p.value.split(",").map(s=>s.trim()).filter(Boolean))];if(!n.value.trim())return"Give the group a name.";if(names.length<2)return"Add at least two different people.";
  db.rpc("create_group",{p_name:n.value.trim(),p_base:c.value,p_members:names.map(x=>({id:uid(),name:x}))}).then(async({data,error})=>{if(error)msg="Not saved: "+error.message;else{S.cur=data;local();await load()}render()})},"Create")}
function invite(g){const i=h("input",{id:"iv",type:"email",placeholder:"name@example.com"});
 sheet("Invite to this group",[field("Their email",i),h("div",{class:"mute"},"Then send them the link to this site. They sign in with that email and see only the groups they were invited to.")],()=>{const email=i.value.trim().toLowerCase();if(!email.includes("@"))return"Enter an email address.";
  write(db.from("access").upsert({group_id:g.id,email},{onConflict:"group_id,email",ignoreDuplicates:true}))},"Give access")}

function expense(g,old){const e=old||{cur:g.base,mode:"equal",payer:g.members[0].id,w:Object.fromEntries(g.members.map(m=>[m.id,1])),raw:{},date:new Date().toISOString().slice(0,10),rate:S.rate};
 const desc=h("input",{id:"ed",value:e.desc||"",placeholder:"Groceries"}),amt=h("input",{id:"ea",inputmode:"decimal",value:old?(e.amount/100).toFixed(2):"",placeholder:"0.00"}),cur=select("ec",[["EUR","EUR"],["PLN","PLN"]],e.cur),payer=select("ep",g.members.map(m=>[m.id,m.name]),e.payer),mode=select("em",[["equal","Equally"],["exact","Exact amounts"],["percent","Percentages"],["shares","Shares"]],e.mode),date=h("input",{id:"edt",type:"date",value:e.date}),cat=select("ecat",CATS,e.cat||""),note=h("input",{id:"en",value:e.note||"",placeholder:"Optional",maxlength:200}),rate=h("input",{id:"er",inputmode:"decimal",value:e.rate});
 const box=h("div",{style:"display:grid;gap:8px"});let rows=[];
 const draw=()=>{const md=mode.value;rows=g.members.map(m=>{const on=h("input",{type:"checkbox",id:"c"+m.id,checked:m.id in e.w});const v=h("input",{class:"v",inputmode:"decimal",id:"v"+m.id,"aria-label":m.name,value:md===e.mode?(e.raw[m.id]??""):md==="shares"?"1":""});return{m,on,v,el:h("div",{class:"part"},md==="equal"&&on,h("label",{class:"grow",for:(md==="equal"?"c":"v")+m.id},m.name),md!=="equal"&&v)}});box.replaceChildren(...rows.map(r=>r.el))};
 mode.onchange=draw;draw();
 sheet(old?"Edit expense":"Add expense",[field("What for",desc),h("div",{class:"row"},h("div",{class:"grow"},field("Amount",amt)),field("Currency",cur)),field("Category",cat),field("Note",note),field("Paid by",payer),field("Split",mode),box,h("div",{class:"mute"},"Equally: untick anyone who is not part of it."),field("Date",date),field("Rate, PLN per 1 EUR",rate),old&&twoTap("Delete expense",()=>{dlg.close();delItem(g,old.id)})],()=>{
  const total=Math.round(parse(amt.value)*100),r=parse(rate.value),md=mode.value,w={},raw={};
  if(!desc.value.trim())return"Say what it was for.";if(!(total>0))return"Enter an amount above zero.";if(!(r>0))return"Enter a valid exchange rate.";
  for(const x of rows){if(md==="equal"){if(x.on.checked)w[x.m.id]=1;continue}const t=x.v.value.trim();if(!t)continue;const n=parse(t);if(!(n>=0))return"Check the value for "+x.m.name+".";if(n>0){w[x.m.id]=md==="exact"?Math.round(n*100):n;raw[x.m.id]=t}}
  const sum=Object.values(w).reduce((a,b)=>a+b,0);if(!sum)return"Include at least one person.";
  if(md==="exact"&&sum!==total)return`Amounts add up to ${fmt(sum,cur.value)}, not ${fmt(total,cur.value)}.`;
  if(md==="percent"&&Math.abs(sum-100)>0.01)return`Percentages add up to ${+sum.toFixed(2)}, not 100.`;
  const it={id:old?old.id:uid(),type:"exp",desc:desc.value.trim(),cat:cat.value,note:note.value.trim(),amount:total,cur:cur.value,rate:r,payer:payer.value,mode:md,w,raw,date:date.value};
  putItem(g,it)})}

function settle(g,s){const cur=select("sc",[["EUR","EUR"],["PLN","PLN"]],g.base),amt=h("input",{id:"sa",inputmode:"decimal"}),rate=S.rate;
 const fill=()=>amt.value=(conv(s.c,g.base,cur.value,rate)/100).toFixed(2);cur.onchange=fill;fill();
 sheet("Settle up",[h("div",{},`${name(g,s.from)} pays ${name(g,s.to)}`),field("Paid in",cur),field("Amount",amt)],()=>{const c=Math.round(parse(amt.value)*100);if(!(c>0))return"Enter an amount above zero.";
  const full=c===conv(s.c,g.base,cur.value,rate);
  putItem(g,{id:uid(),type:"pay",payer:s.from,to:s.to,amount:full?s.c:conv(c,cur.value,g.base,rate),cur:g.base,rate,paid:c,paidCur:cur.value,date:new Date().toISOString().slice(0,10)})},"Record payment")}

function people(g){const n=h("input",{id:"pn",placeholder:"Name"});
 sheet("People",[h("div",{},g.members.map(m=>m.name).join(", ")),field("Add a person",n),twoTap("Delete this group for everyone",()=>{dlg.close();delGroup(g)})],()=>{const v=n.value.trim();if(!v)return"Type a name.";if(g.members.some(m=>m.name.toLowerCase()===v.toLowerCase()))return"That name is already in the group.";addPerson(g,{id:uid(),name:v})},"Add")}

function summary(g){const lines=[g.name,""];const s=simplify(balances(g));
 if(!s.length)lines.push("All settled up.");else{lines.push("Who pays whom:");s.forEach(x=>lines.push(`• ${name(g,x.from)} → ${name(g,x.to)}: ${fmt(x.c,g.base)} (about ${fmt(conv(x.c,g.base,g.base==="EUR"?"PLN":"EUR",S.rate),g.base==="EUR"?"PLN":"EUR")})`))}
 lines.push("","Expenses:");g.items.filter(e=>e.type==="exp").forEach(e=>lines.push(`• ${e.date} ${e.desc}: ${fmt(e.amount,e.cur)}, paid by ${name(g,e.payer)}, for ${Object.keys(e.w).map(k=>name(g,k)).join(", ")}`));
 const t=h("textarea",{id:"sum",rows:12,readonly:true,style:"width:100%;font:13px ui-monospace,monospace;background:var(--bg);color:var(--fg)"});t.value=lines.join("\n");
 const b=h("button",{type:"button",class:"pri",onclick:async()=>{try{await navigator.clipboard.writeText(t.value);b.textContent="Copied"}catch{t.select();b.textContent="Selected, copy it now"}}},"Copy text");
 sheet("Send to the group",[h("div",{class:"mute"},"Paste into WhatsApp, Messenger or email. Nobody else needs the app."),t,b])}

function editRate(){const r=h("input",{id:"gr",inputmode:"decimal",value:S.rate});sheet("Exchange rate",[field("PLN per 1 EUR",r),h("div",{class:"mute"},"Used for new expenses and payments. Saved expenses keep their own rate.")],()=>{const n=parse(r.value);if(!(n>0))return"Enter a number above zero.";S.rate=n;S.rateDate="set by you";msg="";save()})}

const TINT=["#2a1810","#F3E6D3","#6B4A3B","#F7C7A5","#8f3f17"];
function paidBar(g){const p=g.members.map((m,i)=>({n:m.name,c:TINT[i%TINT.length],v:g.items.filter(e=>e.type==="exp"&&e.payer===m.id).reduce((a,e)=>a+conv(e.amount,e.cur,g.base,e.rate),0)})).filter(x=>x.v>0);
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
 const foot=h("div",{class:"mute"},h("button",{onclick:editRate},`1 EUR = ${S.rate} PLN`),h("button",{class:"on",style:"margin-left:8px",onclick:updateRate},"↻ Update rate"),` ${S.rateDate}. `,h("span",{role:"status"},msg));
 if(!me){app.replaceChildren(loginView(foot));return}
 if(!g){app.replaceChildren(h("div",{class:"hero"},h("div",{class:"big"},"Splitpot"),h("div",{},"Split costs in EUR and PLN. Shared with the people you invite.")),
  ...(S.groups.length?[h("h2",{},"Your groups")]:[h("div",{class:"card"},"No groups yet. Create one and add people by name.")]),
  h("div",{class:"list"},S.groups.map(x=>h("button",{class:"card row",style:"text-align:left",onclick:()=>{S.cur=x.id;local();render()}},h("span",{class:"grow"},h("b",{},x.name),h("div",{class:"mute"},x.members.map(m=>m.name).join(", "))),h("span",{},"›")))),
  h("button",{class:"pri",onclick:newGroup},"New group"),h("button",{onclick:()=>db.auth.signOut()},"Sign out "+me),foot);return}
 const b=balances(g),s=simplify(b),other=g.base==="EUR"?"PLN":"EUR";
 if(Q.gid!==g.id){Q.gid=g.id;Q.q="";Q.cat=""}
 const list=h("div",{class:"list"},actRows(g));
 const spent=g.items.filter(e=>e.type==="exp").reduce((a,e)=>a+conv(e.amount,e.cur,g.base,e.rate),0);
 app.className="two";
 app.replaceChildren(
  h("div",{class:"row bar"},h("button",{onclick:()=>{S.cur=null;local();render()}},"‹ Groups"),h("span",{class:"grow"}),h("button",{onclick:()=>people(g)},"People"),h("button",{onclick:()=>summary(g)},"Summary"),h("button",{class:"on",onclick:()=>invite(g)},"Invite")),
  h("div",{class:"col"},h("div",{class:"hero"},h("h1",{},g.name),h("div",{class:"big"},fmt(spent,g.base)),h("div",{},`total spent, about ${fmt(conv(spent,g.base,other,S.rate),other)}`),paidBar(g)),
  h("h2",{},"Balances"),h("div",{class:"card bal",style:"display:grid;gap:12px"},g.members.map(m=>h("div",{class:"row"},h("span",{class:"av"},m.name[0].toUpperCase()),h("span",{class:"grow"},m.name),h("span",{class:"amt "+(b[m.id]>0?"pos":b[m.id]<0?"neg":"mute")},b[m.id]>0?"gets "+fmt(b[m.id],g.base):b[m.id]<0?"owes "+fmt(-b[m.id],g.base):"settled")))),
  h("h2",{},"Settle up"),h("div",{class:"list"},s.length?s.map(x=>h("div",{class:"card row"},h("span",{class:"grow"},`${name(g,x.from)} pays ${name(g,x.to)}`,h("div",{class:"amt"},fmt(x.c,g.base))),h("button",{onclick:()=>settle(g,x)},"Settle"))):h("div",{class:"card mute"},"Everyone is even."))),
  h("div",{class:"col"},h("div",{class:"row"},h("h2",{class:"grow"},"Activity"),g.items.length>0&&h("button",{onclick:()=>exportCsv(g)},"Export CSV")),
   ...(g.items.length?[h("div",{class:"row"},h("input",{id:"sq",type:"search",class:"grow",placeholder:"Search expenses","aria-label":"Search expenses",value:Q.q,oninput:ev=>{Q.q=ev.target.value;list.replaceChildren(...actRows(g))}}),h("select",{id:"sf","aria-label":"Filter by category",style:"width:auto",onchange:ev=>{Q.cat=ev.target.value;list.replaceChildren(...actRows(g))}},[["","All categories"],...CATS.slice(1)].map(([v,t])=>h("option",{value:v,selected:v===Q.cat},t))))]:[]),
   list,
  foot),h("button",{class:"pri fab",onclick:()=>expense(g)},"+ Add expense"));
 if(keep){const q=$("#sq");if(q){q.focus();try{q.setSelectionRange(...keep)}catch{}}}}
function loginView(foot){const i=h("input",{id:"em",type:"email",autocomplete:"email",required:true,placeholder:"name@example.com"}),note=h("div",{class:"mute",role:"status"});
 return h("div",{style:"display:grid;gap:12px"},h("div",{class:"hero"},h("div",{class:"big"},"Splitpot"),h("div",{},"Split costs in EUR and PLN.")),
  h("form",{class:"card",style:"display:grid;gap:10px",onsubmit:async ev=>{ev.preventDefault();if(!db){note.textContent="Fill in config.js first.";return}note.textContent="Sending…";
   const{error}=await db.auth.signInWithOtp({email:i.value.trim(),options:{emailRedirectTo:location.origin+location.pathname}});note.textContent=error?error.message:"Check your email and open the sign-in link on this device."}},
   field("Your email",i),h("button",{class:"pri"},"Email me a sign-in link"),note))}
render();updateRate();
const cfg=window.SPLITPOT;
if(cfg&&window.supabase&&!cfg.url.includes("YOUR-")){
 db=window.supabase.createClient(cfg.url,cfg.key);
 db.auth.onAuthStateChange((_,session)=>{const next=session?.user?.email||"";if(next===me)return;me=next;S.groups=[];render();if(me)setTimeout(()=>{load();
  db.channel("changes").on("postgres_changes",{event:"*",schema:"public"},()=>load()).subscribe()});else db.removeAllChannels()});
 document.addEventListener("visibilitychange",()=>{if(!document.hidden&&me)load()});
}
