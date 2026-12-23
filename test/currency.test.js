const test=require("node:test");
const assert=require("node:assert/strict");
const{convert,fxOf,balances,simplify}=require("../money.js");

const sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
const group=(ids,items,base="EUR")=>({members:ids.map(id=>({id,name:id.toUpperCase()})),items,base});
function rng(seed){let s=seed>>>0;return()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/2**32}

test("fxOf: old items only have a PLN-per-EUR rate",()=>{
 assert.deepEqual(fxOf({rate:4.4}),{EUR:4.4,PLN:1});
});
test("fxOf: new items use the rates saved on them",()=>{
 const fx={USD:4,EUR:4.4,PLN:1};
 assert.equal(fxOf({fx,rate:9}),fx);
});

test("convert: any pair goes through PLN",()=>{
 const fx={USD:4,EUR:4.4,PLN:1};
 assert.equal(convert(1000,"USD","PLN",fx),4000);
 assert.equal(convert(4000,"PLN","USD",fx),1000);
 assert.equal(convert(1100,"USD","EUR",fx),1000);
 assert.equal(convert(1000,"EUR","USD",fx),1100);
 assert.equal(convert(500,"USD","USD",fx),500);
});
test("convert: currencies worth less than one grosz keep their precision",()=>{
 const fx={HUF:0.012093,EUR:4.4388,PLN:1};
 assert.equal(convert(100000,"HUF","PLN",fx),1209);
 assert.equal(convert(1000000,"HUF","EUR",fx),2724);
});
test("convert: a round trip through a third currency stays within a cent or two",()=>{
 const fx={GBP:5.3042,CHF:4.7951,PLN:1};
 for(const c of [100,5000,123456]){
  const back=convert(convert(c,"GBP","CHF",fx),"CHF","GBP",fx);
  assert.ok(Math.abs(back-c)<=2,`${c} came back as ${back}`);
 }
});

test("balances: a USD expense in a EUR group uses the rates saved on it",()=>{
 const g=group(["a","b"],[{type:"exp",id:1,amount:1100,cur:"USD",fx:{USD:4,EUR:4.4,PLN:1},payer:"a",w:{a:1,b:1}}]);
 assert.deepEqual(balances(g),{a:500,b:-500});
});
test("balances: old and new style items can sit in the same group",()=>{
 const g=group(["a","b"],[
  {type:"exp",id:1,amount:4000,cur:"PLN",rate:4,payer:"a",w:{b:1}},
  {type:"exp",id:2,amount:1000,cur:"GBP",fx:{GBP:5,EUR:4,PLN:1},payer:"b",w:{a:1}}]);
 assert.deepEqual(balances(g),{a:-250,b:250});
});
test("balances: a payment made in another currency is recorded in the group currency",()=>{
 const fx={USD:4,EUR:4.4,PLN:1};
 const g=group(["a","b"],[
  {type:"exp",id:1,amount:2000,cur:"EUR",fx,payer:"a",w:{a:1,b:1}},
  {type:"pay",id:2,payer:"b",to:"a",amount:1000,cur:"EUR",fx,paid:1100,paidCur:"USD"}]);
 assert.deepEqual(balances(g),{a:0,b:0});
});

test("balances: sum to zero and settle fully with many currencies (random cases)",()=>{
 const r=rng(2026),ids=["a","b","c","d"],codes=["EUR","PLN","USD","HUF","JPY","GBP"];
 const pick=()=>ids[Math.floor(r()*4)];
 for(let n=0;n<500;n++){
  const base=r()<0.5?"EUR":"PLN",items=[],count=1+Math.floor(r()*8);
  for(let i=0;i<count;i++){
   const cur=codes[Math.floor(r()*codes.length)];
   const fx={PLN:1,EUR:4+r(),[cur]:cur==="PLN"?1:0.001+r()*6};
   const w={};for(const id of ids)if(r()<0.6)w[id]=1+Math.floor(r()*4);
   if(!Object.keys(w).length)w.a=1;
   items.push({type:"exp",id:i,amount:1+Math.floor(r()*200000),cur,fx,payer:pick(),w});
  }
  const b=balances(group(ids,items,base));
  assert.equal(sum(b),0,JSON.stringify({items,b}));
  const left={...b};
  for(const x of simplify(b)){left[x.from]+=x.c;left[x.to]-=x.c}
  for(const v of Object.values(left))assert.equal(v,0);
 }
});
