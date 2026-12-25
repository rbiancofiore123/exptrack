const test = require("node:test");
const assert = require("node:assert/strict");
const { fresh, upgraded, as, q, newGroup, members, exp, pay, putExpense } = require("./db-helpers.js");

const names = (m) => m.map((x) => x.name).join(",");
const three = [{ id: "a", name: "Ann" }, { id: "b", name: "Bo" }, { id: "c", name: "Cy" }];

/* each behaviour is checked on a new project and on one upgraded through every migration (run twice) */
for (const [label, make] of [["fresh install", fresh], ["upgraded, migrations run twice", () => upgraded({ twice: true })]]) {
  test(`people (${label})`, async (t) => {
    const db = await make();

    await t.test("a member adds a person; the name is trimmed and the order kept", async () => {
      const g = await newGroup(db, "ann@x.com", "Trip");
      await as(db, "ann@x.com");
      assert.ok((await q(db, "select add_person($1, 'c', '  Cy  ')", [g])).ok);
      assert.equal(names(await members(db, g)), "Ann,Bo,Cy");
    });

    await t.test("duplicate names (any case) and duplicate ids are refused", async () => {
      const g = await newGroup(db, "ann@x.com", "Dups");
      await as(db, "ann@x.com");
      assert.match((await q(db, "select add_person($1, 'x', 'ann')", [g])).err, /already in the group/);
      assert.match((await q(db, "select add_person($1, 'a', 'Other')", [g])).err, /already in the group/);
      assert.equal((await members(db, g)).length, 2);
    });

    await t.test("blank, huge and badly formed input is refused", async () => {
      const g = await newGroup(db, "ann@x.com", "Bad input");
      await as(db, "ann@x.com");
      assert.match((await q(db, "select add_person($1, 'c', '   ')", [g])).err, /1 to 60/);
      assert.match((await q(db, "select add_person($1, 'c', $2)", [g, "x".repeat(61)])).err, /1 to 60/);
      assert.match((await q(db, "select add_person($1, 'bad id!', 'Cy')", [g])).err, /Invalid person id/);
    });

    await t.test("outsiders and anonymous callers cannot touch a group", async () => {
      const g = await newGroup(db, "ann@x.com", "Private");
      await as(db, "zed@x.com");
      for (const sql of ["select add_person($1,'c','Cy')", "select rename_person($1,'a','Hacked')", "select archive_person($1,'a',true)", "select remove_person($1,'a')"])
        assert.match((await q(db, sql, [g])).err, /No access/, sql);
      await as(db, null);
      assert.equal((await q(db, "select add_person($1,'c','Cy')", [g])).ok, false);
      assert.equal(names(await members(db, g)), "Ann,Bo");
    });

    await t.test("members can no longer rewrite the members list directly", async () => {
      const g = await newGroup(db, "ann@x.com", "Direct");
      await as(db, "ann@x.com");
      assert.equal((await q(db, "update groups set members = '[]' where id = $1", [g])).ok, false);
      assert.equal((await members(db, g)).length, 2);
    });

    await t.test("rename keeps id and position and refuses clashes", async () => {
      const g = await newGroup(db, "ann@x.com", "Rename", three);
      await as(db, "ann@x.com");
      assert.ok((await q(db, "select rename_person($1,'b','Bobby')", [g])).ok);
      const m = await members(db, g);
      assert.equal(names(m), "Ann,Bobby,Cy");
      assert.equal(m[1].id, "b");
      assert.match((await q(db, "select rename_person($1,'c','ann')", [g])).err, /already in the group/);
      assert.ok((await q(db, "select rename_person($1,'b','BOBBY')", [g])).ok, "may change the case of one's own name");
      assert.match((await q(db, "select rename_person($1,'zzz','Nobody')", [g])).err, /No such person/);
    });

    await t.test("archive hides, restore shows again, nothing else changes", async () => {
      const g = await newGroup(db, "ann@x.com", "Archive");
      await as(db, "ann@x.com");
      await q(db, "select archive_person($1,'b',true)", [g]);
      let m = await members(db, g);
      assert.equal(m[1].archived, true);
      assert.equal(m[1].name, "Bo");
      assert.equal(m[0].archived, undefined);
      await q(db, "select archive_person($1,'b',false)", [g]);
      m = await members(db, g);
      assert.equal("archived" in m[1], false);
    });

    await t.test("a person with expenses cannot be deleted; an unused one can", async () => {
      const g = await newGroup(db, "ann@x.com", "Remove", three);
      await as(db, "ann@x.com");
      assert.ok((await putExpense(db, g, "e1", exp({ payer: "a", w: { a: 1, b: 1 } }))).ok);
      assert.match((await q(db, "select remove_person($1,'b')", [g])).err, /has expenses/, "in a split");
      assert.match((await q(db, "select remove_person($1,'a')", [g])).err, /has expenses/, "as payer");
      assert.ok((await q(db, "select remove_person($1,'c')", [g])).ok, "Cy has no expenses");
      assert.equal(names(await members(db, g)), "Ann,Bo");
    });

    await t.test("a person who only received a payment counts as having expenses", async () => {
      const g = await newGroup(db, "ann@x.com", "Receiver", three);
      await as(db, "ann@x.com");
      assert.ok((await putExpense(db, g, "p1", pay({ payer: "a", to: "c" }))).ok);
      assert.match((await q(db, "select remove_person($1,'c')", [g])).err, /has expenses/);
    });

    await t.test("a group always keeps at least two people", async () => {
      const g = await newGroup(db, "ann@x.com", "Two");
      await as(db, "ann@x.com");
      assert.match((await q(db, "select remove_person($1,'b')", [g])).err, /at least two/);
    });
  });
}
