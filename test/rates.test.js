const test=require("node:test");
const assert=require("node:assert/strict");
const{localDay,validDay,rateRange,lastTable,fxFromTable}=require("../money.js");

/* dates are built from local parts, so these hold in any time zone the tests run in */
test("localDay: the local calendar day, zero-padded",()=>{
 assert.equal(localDay(new Date(2026,0,5,10,0)),"2026-01-05");
 assert.equal(localDay(new Date(2026,11,31,23,59,59)),"2026-12-31");
 assert.equal(localDay(new Date(2028,1,29,12,0)),"2028-02-29");
});
test("localDay: just after local midnight is the new day, not yesterday (the UTC bug)",()=>{
 assert.equal(localDay(new Date(2026,11,24,0,30)),"2026-12-24");
 assert.equal(localDay(new Date(2027,0,1,0,0,1)),"2027-01-01");
});
test("localDay: defaults to now and is always a valid day",()=>{
 assert.ok(validDay(localDay()));
});

test("validDay: accepts real dates only",()=>{
 for(const d of ["2026-12-23","2028-02-29","2026-01-01"])assert.ok(validDay(d),d);
 for(const d of ["2026-02-30","2026-13-01","26-12-23","","2026-12-23T10:00",null,undefined,20261223])assert.ok(!validDay(d),String(d));
});

test("rateRange: asks for the 10 days up to the date",()=>{
 assert.deepEqual(rateRange("2026-12-20","2026-12-23"),["2026-12-10","2026-12-20"]);
});
test("rateRange: a date today or in the future is capped at today (NBP rejects the future)",()=>{
 assert.deepEqual(rateRange("2026-12-23","2026-12-23"),["2026-12-13","2026-12-23"]);
 assert.deepEqual(rateRange("2027-05-01","2026-12-23"),["2026-12-13","2026-12-23"]);
});
test("rateRange: crosses month and year boundaries and leap days",()=>{
 assert.deepEqual(rateRange("2027-01-03","2027-06-01"),["2026-12-24","2027-01-03"]);
 assert.deepEqual(rateRange("2028-03-05","2028-06-01"),["2028-02-24","2028-03-05"]);
});
test("rateRange: a custom window and bad input",()=>{
 assert.deepEqual(rateRange("2026-12-20","2026-12-23",3),["2026-12-17","2026-12-20"]);
 assert.equal(rateRange("nope","2026-12-23"),null);
 assert.equal(rateRange("2026-12-20","nope"),null);
});

const T=(d,eur)=>({effectiveDate:d,rates:[{code:"EUR",mid:eur}]});
test("lastTable: weekend uses the Friday table",()=>{
 const tables=[T("2026-12-17",4.41),T("2026-12-18",4.447),T("2026-12-21",4.43)];
 assert.equal(lastTable(tables,"2026-12-19").effectiveDate,"2026-12-18");
 assert.equal(lastTable(tables,"2026-12-20").effectiveDate,"2026-12-18");
});
test("lastTable: a business day uses its own table, a later one is ignored",()=>{
 const tables=[T("2026-12-18",4.447),T("2026-12-21",4.43)];
 assert.equal(lastTable(tables,"2026-12-21").effectiveDate,"2026-12-21");
 assert.equal(lastTable(tables,"2026-12-18").effectiveDate,"2026-12-18");
});
test("lastTable: order does not matter, and nothing before the date gives null",()=>{
 assert.equal(lastTable([T("2026-12-21",1),T("2026-12-18",2)],"2026-12-20").effectiveDate,"2026-12-18");
 assert.equal(lastTable([T("2026-12-21",1)],"2026-12-20"),null);
 assert.equal(lastTable([],"2026-12-20"),null);
 assert.equal(lastTable(undefined,"2026-12-20"),null);
});

test("fxFromTable: PLN per unit, PLN itself is 1, XDR and bad rows are left out",()=>{
 const fx=fxFromTable({effectiveDate:"2026-12-23",rates:[{code:"EUR",mid:4.4388},{code:"USD",mid:4.1542},{code:"XDR",mid:5.5},{code:"BAD",mid:0},{code:"NEG",mid:-1}]});
 assert.deepEqual(fx,{PLN:1,EUR:4.4388,USD:4.1542});
});
test("fxFromTable: an empty table still has PLN",()=>{
 assert.deepEqual(fxFromTable({effectiveDate:"2026-12-23"}),{PLN:1});
});
