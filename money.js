/* money logic: pure functions, no DOM. Amounts are integer cents.
   Loaded by index.html before app.js; also require()d by the tests in test/. */
/* fx = PLN per 1 unit of each currency (PLN itself is 1). Any pair converts through PLN.
   Items saved before multi-currency only have rate (PLN per EUR), which fxOf turns into the same thing. */
const fxOf=e=>e.fx||{EUR:e.rate,PLN:1};
const convert=(c,from,to,fx)=>from===to?c:Math.round(c*fx[from]/fx[to]);
/* the user's own calendar day as "YYYY-MM-DD". toISOString() would give the UTC day, which is
   yesterday for anyone shortly after local midnight (or this evening, west of Greenwich). */
const localDay=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
/* NBP publishes one table per business day. For any date we want the last table on or before it,
   so a weekend or holiday uses the previous business day. Dates are "YYYY-MM-DD" strings. */
const validDay=d=>{if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;const x=new Date(d+"T12:00:00Z");return!isNaN(x)&&x.toISOString().slice(0,10)===d};
/* [from, to] to ask NBP for: `back` days up to the date (never later than today, NBP rejects the future) */
function rateRange(date,today,back=10){if(!validDay(date)||!validDay(today))return null;
 const to=date>today?today:date,f=new Date(to+"T12:00:00Z");f.setUTCDate(f.getUTCDate()-back);return[f.toISOString().slice(0,10),to]}
function lastTable(tables,date){let best=null;for(const t of tables||[])if(t&&t.effectiveDate<=date&&(!best||t.effectiveDate>best.effectiveDate))best=t;return best}
/* a table of {code, mid} rows becomes fx: PLN per 1 unit of each currency (XDR is not a real currency) */
function fxFromTable(t){const fx={PLN:1};for(const r of t.rates||[])if(r.code!=="XDR"&&r.mid>0)fx[r.code]=r.mid;return fx}
/* "12,5" and "12.5" both work; empty or non-numeric text is NaN (Number("") would be 0) */
const parse=v=>{const t=String(v).trim().replace(",",".");if(t==="")return NaN;const n=Number(t);return Number.isFinite(n)?n:NaN};
/* largest remainder: parts always add up to total */
function allot(total,w){const sum=Object.values(w).reduce((a,b)=>a+b,0);const out={},rem=[];let used=0;for(const[k,v]of Object.entries(w)){const x=total*v/sum;out[k]=Math.floor(x);used+=out[k];rem.push([k,x-out[k]])}rem.sort((a,b)=>b[1]-a[1]);for(let i=0;i<total-used;i++)out[rem[i%rem.length][0]]++;return out}
function balances(g){const b={};g.members.forEach(m=>b[m.id]=0);for(const e of g.items){const t=convert(e.amount,e.cur,g.base,fxOf(e));if(e.type==="pay"){b[e.payer]+=t;b[e.to]-=t;continue}b[e.payer]+=t;const p=allot(t,e.w);for(const k in p)b[k]-=p[k]}return b}
function simplify(bal){const d=[],c=[];for(const k in bal){if(bal[k]<0)d.push([k,-bal[k]]);if(bal[k]>0)c.push([k,bal[k]])}d.sort((a,b)=>b[1]-a[1]);c.sort((a,b)=>b[1]-a[1]);const r=[];let i=0,j=0;while(i<d.length&&j<c.length){const x=Math.min(d[i][1],c[j][1]);r.push({from:d[i][0],to:c[j][0],c:x});d[i][1]-=x;c[j][1]-=x;if(!d[i][1])i++;if(!c[j][1])j++}return r}
if(typeof module!=="undefined")module.exports={convert,fxOf,localDay,validDay,rateRange,lastTable,fxFromTable,parse,allot,balances,simplify};
