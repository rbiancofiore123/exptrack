/* money logic: pure functions, no DOM. Amounts are integer cents.
   Loaded by index.html before app.js; also require()d by the tests in test/. */
const conv=(c,from,to,rate)=>from===to?c:Math.round(from==="EUR"?c*rate:c/rate);
const parse=v=>{const n=Number(String(v).trim().replace(",","."));return Number.isFinite(n)?n:NaN};
/* largest remainder: parts always add up to total */
function allot(total,w){const sum=Object.values(w).reduce((a,b)=>a+b,0);const out={},rem=[];let used=0;for(const[k,v]of Object.entries(w)){const x=total*v/sum;out[k]=Math.floor(x);used+=out[k];rem.push([k,x-out[k]])}rem.sort((a,b)=>b[1]-a[1]);for(let i=0;i<total-used;i++)out[rem[i%rem.length][0]]++;return out}
function balances(g){const b={};g.members.forEach(m=>b[m.id]=0);for(const e of g.items){const t=conv(e.amount,e.cur,g.base,e.rate);if(e.type==="pay"){b[e.payer]+=t;b[e.to]-=t;continue}b[e.payer]+=t;const p=allot(t,e.w);for(const k in p)b[k]-=p[k]}return b}
function simplify(b){const d=[],c=[];for(const k in b){if(b[k]<0)d.push([k,-b[k]]);if(b[k]>0)c.push([k,b[k]])}d.sort((a,b)=>b[1]-a[1]);c.sort((a,b)=>b[1]-a[1]);const r=[];let i=0,j=0;while(i<d.length&&j<c.length){const x=Math.min(d[i][1],c[j][1]);r.push({from:d[i][0],to:c[j][0],c:x});d[i][1]-=x;c[j][1]-=x;if(!d[i][1])i++;if(!c[j][1])j++}return r}
if(typeof module!=="undefined")module.exports={conv,parse,allot,balances,simplify};
