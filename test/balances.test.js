const test=require("node:test");
const assert=require("node:assert/strict");
const{balances,simplify}=require("../money.js");

const sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
const group=(ids,items,base="EUR")=>({members:ids.map(id=>({id,name:id.toUpperCase()})),items,base});
const exp=o=>({type:"exp",cur:"EUR",rate:4.4,...o});
function rng(seed){let s=seed>>>0;return()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/2**32}

test("balances: payer is owed the others' shares",()=>{
 const g=group(["a","b","c"],[exp({id:1,amount:3000,payer:"a",w:{a:1,b:1,c:1}})]);
 assert.deepEqual(balances(g),{a:2000,b:-1000,c:-1000});
});
test("balances: someone left out of the split owes nothing",()=>{
 const g=group(["a","b","c"],[exp({id:1,amount:2000,payer:"a",w:{a:1,b:1}})]);
 assert.deepEqual(balances(g),{a:1000,b:-1000,c:0});
});
test("balances: a payment reduces what the payer owes",()=>{
 const g=group(["a","b","c"],[
  exp({id:1,amount:3000,payer:"a",w:{a:1,b:1,c:1}}),
  {type:"pay",id:2,payer:"b",to:"a",amount:1000,cur:"EUR",rate:4.4}]);
 assert.deepEqual(balances(g),{a:1000,b:0,c:-1000});
});
test("balances: an expense in the other currency is converted at its own rate",()=>{
 const g=group(["a","b"],[exp({id:1,amount:4438,cur:"PLN",rate:4.4383,payer:"a",w:{a:1,b:1}})]);
 assert.deepEqual(balances(g),{a:500,b:-500});
});
test("balances: different rates per expense are not mixed up",()=>{
 const g=group(["a","b"],[
  exp({id:1,amount:4000,cur:"PLN",rate:4,payer:"a",w:{b:1}}),
  exp({id:2,amount:5000,cur:"PLN",rate:5,payer:"a",w:{b:1}})]);
 assert.deepEqual(balances(g),{a:2000,b:-2000});
});
test("balances: PLN base group converts EUR expenses to PLN",()=>{
 const g=group(["a","b"],[exp({id:1,amount:1000,cur:"EUR",rate:4.5,payer:"a",w:{a:1,b:1}})],"PLN");
 assert.deepEqual(balances(g),{a:2250,b:-2250});
});
test("balances: exact amounts and shares are honoured",()=>{
 const exact=group(["a","b"],[exp({id:1,amount:1000,payer:"a",mode:"exact",w:{a:300,b:700}})]);
 assert.deepEqual(balances(exact),{a:700,b:-700});
 const shares=group(["a","b"],[exp({id:1,amount:1000,payer:"a",mode:"shares",w:{a:1,b:3}})]);
 assert.deepEqual(balances(shares),{a:750,b:-750});
});
test("balances: no items means everyone is at zero",()=>{
 assert.deepEqual(balances(group(["a","b"],[])),{a:0,b:0});
});
test("balances: always sum to zero, with odd splits and mixed currencies (random cases)",()=>{
 const r=rng(7),ids=["a","b","c","d","e"],pick=()=>ids[Math.floor(r()*5)];
 for(let n=0;n<500;n++){
  const items=[],count=1+Math.floor(r()*8);
  for(let i=0;i<count;i++){
   const w={};for(const id of ids)if(r()<0.6)w[id]=1+Math.floor(r()*5);
   if(!Object.keys(w).length)w.a=1;
   if(r()<0.2)items.push({type:"pay",id:i,payer:pick(),to:pick(),amount:1+Math.floor(r()*5000),cur:"EUR",rate:4.4});
   else items.push({type:"exp",id:i,amount:1+Math.floor(r()*100000),cur:r()<0.5?"EUR":"PLN",rate:4+r(),payer:pick(),w});
  }
  const b=balances(group(ids,items,r()<0.5?"EUR":"PLN"));
  assert.equal(sum(b),0,JSON.stringify({items,b}));
 }
});

test("simplify: nothing to do when everyone is even",()=>{
 assert.deepEqual(simplify({a:0,b:0}),[]);
});
test("simplify: one debtor, one creditor",()=>{
 assert.deepEqual(simplify({a:500,b:-500}),[{from:"b",to:"a",c:500}]);
});
test("simplify: two debtors pay the one creditor",()=>{
 const t=simplify({a:2000,b:-1000,c:-1000});
 assert.equal(t.length,2);
 assert.ok(t.every(x=>x.to==="a"&&x.c===1000));
});
test("simplify: pairs the largest debt with the largest credit first",()=>{
 assert.deepEqual(simplify({a:700,b:300,c:-600,d:-400}),
  [{from:"c",to:"a",c:600},{from:"d",to:"a",c:100},{from:"d",to:"b",c:300}]);
});
test("simplify: does not change the object it is given",()=>{
 const b={a:500,b:-500},copy={...b};simplify(b);
 assert.deepEqual(b,copy);
});
test("simplify: transfers settle everyone with at most n-1 payments (random cases)",()=>{
 const r=rng(99);
 for(let n=0;n<1000;n++){
  const k=2+Math.floor(r()*6),b={};let total=0;
  for(let i=0;i<k-1;i++){b["p"+i]=Math.floor((r()-0.5)*20000);total+=b["p"+i]}
  b["p"+(k-1)]=-total;
  const left={...b},t=simplify(b);
  for(const x of t){assert.ok(x.c>0);left[x.from]+=x.c;left[x.to]-=x.c}
  for(const v of Object.values(left))assert.equal(v,0,JSON.stringify({b,t}));
  assert.ok(t.length<=k-1,`${t.length} transfers for ${k} people`);
 }
});

test("end to end: balances then simplify leaves nobody owing anything",()=>{
 const g=group(["a","b","c"],[
  exp({id:1,amount:10000,payer:"a",w:{a:1,b:1,c:1}}),
  exp({id:2,amount:4438,cur:"PLN",rate:4.4383,payer:"b",w:{a:1,b:1}}),
  exp({id:3,amount:777,payer:"c",w:{a:2,b:1,c:1}})]);
 const b=balances(g),left={...b};
 for(const x of simplify(b)){left[x.from]+=x.c;left[x.to]-=x.c}
 assert.deepEqual(Object.values(left),[0,0,0]);
});
