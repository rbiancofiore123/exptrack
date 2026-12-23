const test=require("node:test");
const assert=require("node:assert/strict");
const{convert,parse,allot}=require("../money.js");
/* the original EUR/PLN pair as a single rate (PLN per EUR): behaviour must not change */
const conv=(c,from,to,rate)=>convert(c,from,to,{EUR:rate,PLN:1});

const sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
/* small seeded generator so a failure can be reproduced */
function rng(seed){let s=seed>>>0;return()=>(s=(Math.imul(s,1664525)+1013904223)>>>0)/2**32}

test("conv: same currency is untouched",()=>{
 assert.equal(conv(1234,"EUR","EUR",4.4),1234);
 assert.equal(conv(1234,"PLN","PLN",4.4),1234);
});
test("conv: EUR to PLN multiplies, PLN to EUR divides, both round to a cent",()=>{
 assert.equal(conv(1000,"EUR","PLN",4.4383),4438);
 assert.equal(conv(4438,"PLN","EUR",4.4383),1000);
 assert.equal(conv(1,"EUR","PLN",4.4),4);
 assert.equal(conv(0,"EUR","PLN",4.4),0);
});
test("conv: round trip stays within one cent of the original in EUR",()=>{
 for(const c of [1,99,1000,12345,999999]){
  const back=conv(conv(c,"EUR","PLN",4.4383),"PLN","EUR",4.4383);
  assert.ok(Math.abs(back-c)<=1,`${c} came back as ${back}`);
 }
});

test("parse: accepts dot and comma decimals and trims spaces",()=>{
 assert.equal(parse("12.50"),12.5);
 assert.equal(parse(" 12,50 "),12.5);
 assert.equal(parse("0"),0);
 assert.equal(parse(7),7);
});
test("parse: rejects text, Infinity and NaN",()=>{
 for(const v of ["abc","1,2,3","Infinity","NaN","","   ",null,undefined])assert.ok(Number.isNaN(parse(v)),`parse(${JSON.stringify(v)})`);
});

test("allot: even split",()=>{
 assert.deepEqual(allot(900,{a:1,b:1,c:1}),{a:300,b:300,c:300});
});
test("allot: leftover cents are handed out so the parts add up",()=>{
 const p=allot(100,{a:1,b:1,c:1});
 assert.equal(sum(p),100);
 assert.deepEqual(p,{a:34,b:33,c:33});
 assert.equal(sum(allot(1,{a:1,b:1,c:1})),1);
 assert.equal(sum(allot(2,{a:1,b:1,c:1})),2);
});
test("allot: weights are respected and zero totals work",()=>{
 assert.deepEqual(allot(1000,{a:3,b:1}),{a:750,b:250});
 assert.deepEqual(allot(0,{a:1,b:1}),{a:0,b:0});
 assert.deepEqual(allot(500,{a:1}),{a:500});
});
test("allot: fractional weights (percentages) still add up",()=>{
 assert.equal(sum(allot(10001,{a:33.33,b:33.33,c:33.34})),10001);
});
test("allot: always adds up and never goes negative (random cases)",()=>{
 const r=rng(42);
 for(let n=0;n<2000;n++){
  const total=Math.floor(r()*100000),k=1+Math.floor(r()*6),w={};
  for(let i=0;i<k;i++)w["p"+i]=1+Math.floor(r()*10);
  const p=allot(total,w);
  assert.equal(sum(p),total,JSON.stringify({total,w,p}));
  for(const v of Object.values(p))assert.ok(v>=0&&Number.isInteger(v),JSON.stringify({total,w,p}));
 }
});
