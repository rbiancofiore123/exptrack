const test = require("node:test");
const assert = require("node:assert/strict");
const { fresh, upgraded, as, q, newGroup, exp, pay, putExpense } = require("./db-helpers.js");

for (const [label, make] of [["fresh install", fresh], ["upgraded, migrations run twice", () => upgraded({ twice: true })]]) {
  test(`expense validation (${label})`, async (t) => {
    const db = await make();

    await t.test("sensible expenses and payments are accepted", async () => {
      const g = await newGroup(db, "ann@x.com", "Valid");
      await as(db, "ann@x.com");
      assert.ok((await putExpense(db, g, "e1", exp({}))).ok);
      assert.ok((await putExpense(db, g, "e2", exp({ cur: "USD", fx: { PLN: 1, USD: 4 }, cat: "food", note: "ok", w: { a: 50, b: 50 }, mode: "percent" }))).ok);
      assert.ok((await putExpense(db, g, "e3", exp({ w: { a: 1 } }))).ok, "split with one person");
      assert.ok((await putExpense(db, g, "p1", pay({}))).ok);
    });

    await t.test("nonsense is refused: amounts, people, splits, dates, currency, shape", async () => {
      const g = await newGroup(db, "ann@x.com", "Invalid");
      await as(db, "ann@x.com");
      const bad = {
        "zero amount": exp({ amount: 0 }), "negative amount": exp({ amount: -5 }), "fractional cents": exp({ amount: 10.5 }),
        "amount as text": exp({ amount: "1000" }), "absurd amount": exp({ amount: 1e15 }), "no amount": exp({ amount: undefined }),
        "payer not in group": exp({ payer: "stranger" }), "no payer": exp({ payer: undefined }),
        "split names a stranger": exp({ w: { a: 1, ghost: 1 } }), "empty split": exp({ w: {} }), "negative share": exp({ w: { a: 1, b: -1 } }),
        "zero share": exp({ w: { a: 0 } }), "split as text": exp({ w: "everyone" }), "no split": exp({ w: undefined }),
        "no description": exp({ desc: "" }), "missing description": exp({ desc: undefined }), "huge description": exp({ desc: "x".repeat(201) }),
        "lower-case currency": exp({ cur: "eur" }), "long currency": exp({ cur: "EURO" }), "no currency": exp({ cur: undefined }),
        "bad date": exp({ date: "yesterday" }), "no date": exp({ date: undefined }),
        "unknown type": exp({ type: "gift" }), "no type": exp({ type: undefined }),
        "payment to a stranger": pay({ to: "ghost" }), "payment to oneself": pay({ to: "b", payer: "b" }), "payment of zero": pay({ amount: 0 }),
        "payment without a receiver": pay({ to: undefined }),
      };
      for (const [what, data] of Object.entries(bad)) {
        const r = await putExpense(db, g, "x", data);
        assert.equal(r.ok, false, `${what} must be refused`);
        assert.match(r.err, /expenses_data_ok|check constraint/i, what);
      }
      assert.equal((await q(db, "select 1 from expenses where group_id=$1", [g])).rows.length, 0);
      assert.equal((await putExpense(db, g, "x", "just text")).ok, false, "a bare string");
      assert.equal((await putExpense(db, g, "x", [1, 2])).ok, false, "an array");
    });

    await t.test("editing an expense is checked too, and a valid edit works", async () => {
      const g = await newGroup(db, "ann@x.com", "Edit");
      await as(db, "ann@x.com");
      await putExpense(db, g, "e1", exp({}));
      assert.equal((await q(db, "update expenses set data = data || '{\"amount\": -1}' where group_id=$1", [g])).ok, false);
      assert.ok((await q(db, "update expenses set data = data || '{\"amount\": 2500}' where group_id=$1", [g])).ok);
    });

    await t.test("a person added later can be used in new expenses straight away", async () => {
      const g = await newGroup(db, "ann@x.com", "Later");
      await as(db, "ann@x.com");
      assert.equal((await putExpense(db, g, "e1", exp({ payer: "c", w: { c: 1 } }))).ok, false, "Cy is not in the group yet");
      await q(db, "select add_person($1,'c','Cy')", [g]);
      assert.ok((await putExpense(db, g, "e1", exp({ payer: "c", w: { a: 1, c: 1 } }))).ok);
    });

    await t.test("a member of another group cannot write here (row-level security still applies)", async () => {
      const g = await newGroup(db, "ann@x.com", "Mine");
      await as(db, "zed@x.com");
      assert.equal((await putExpense(db, g, "e1", exp({}))).ok, false);
    });
  });
}

test("the validation is added NOT VALID so older rows are never blocked from being read", async () => {
  const db = await upgraded();
  await db.exec("reset role");
  const c = (await db.query("select convalidated from pg_constraint where conname='expenses_data_ok'")).rows[0];
  assert.equal(c.convalidated, false);
});

test("a fresh install validates from the start", async () => {
  const db = await fresh();
  await db.exec("reset role");
  const c = (await db.query("select convalidated from pg_constraint where conname='expenses_data_ok'")).rows[0];
  assert.equal(c.convalidated, true);
});
