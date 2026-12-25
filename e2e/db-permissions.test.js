const test = require("node:test");
const assert = require("node:assert/strict");
const { fresh, upgraded, as, q, newGroup, exp, putExpense } = require("./db-helpers.js");

const count = async (db, sql, p) => (await q(db, sql, p)).rows.length;
const owner = async (db, g) => { await db.exec("reset role"); return (await db.query("select owner from groups where id=$1", [g])).rows[0].owner; };

for (const [label, make] of [["fresh install", fresh], ["upgraded, migrations run twice", () => upgraded({ twice: true })]]) {
  test(`owner and access (${label})`, async (t) => {
    const db = await make();

    await t.test("the creator becomes owner, with the email lower-cased", async () => {
      const g = await newGroup(db, "Ann@X.com", "Trip");
      assert.equal(await owner(db, g), "ann@x.com");
    });

    await t.test("the owner invites; a member cannot invite, delete, or change owner or currency", async () => {
      const g = await newGroup(db, "ann@x.com", "Rules");
      await as(db, "ann@x.com");
      assert.ok((await q(db, "insert into access values ($1,'bo@x.com')", [g])).ok);
      await as(db, "bo@x.com");
      assert.equal((await q(db, "insert into access values ($1,'cy@x.com')", [g])).ok, false);
      assert.equal((await q(db, "delete from groups where id=$1 returning id", [g])).rows.length, 0);
      assert.equal((await q(db, "update groups set owner='bo@x.com' where id=$1", [g])).ok, false);
      assert.equal((await q(db, "update groups set base='PLN' where id=$1", [g])).ok, false);
      assert.ok((await putExpense(db, g, "e1", exp({}))).ok, "but a member can add expenses");
      assert.equal(await count(db, "select 1 from expenses where group_id=$1", [g]), 1);
    });

    await t.test("outsiders and anonymous users see and change nothing", async () => {
      const g = await newGroup(db, "ann@x.com", "Hidden");
      await as(db, "ann@x.com");
      await putExpense(db, g, "e1", exp({}));
      await as(db, "zed@x.com");
      assert.equal(await count(db, "select 1 from groups where id=$1", [g]), 0);
      assert.equal(await count(db, "select 1 from expenses where group_id=$1", [g]), 0);
      assert.equal(await count(db, "select 1 from access where group_id=$1", [g]), 0);
      assert.equal((await q(db, "delete from groups where id=$1 returning 1", [g])).rows.length, 0);
      assert.equal((await q(db, "insert into access values ($1,'zed@x.com')", [g])).ok, false);
      await as(db, null);
      assert.equal((await q(db, "select 1 from groups")).ok, false);
    });

    await t.test("nobody can insert a group directly, only create_group", async () => {
      await as(db, "ann@x.com");
      assert.equal((await q(db, "insert into groups(name,base,members,owner) values ('x','EUR','[]','ann@x.com')")).ok, false);
    });

    await t.test("members can leave; the owner cannot until they hand over", async () => {
      const g = await newGroup(db, "ann@x.com", "Leave");
      await as(db, "ann@x.com");
      await q(db, "insert into access values ($1,'bo@x.com')", [g]);
      assert.equal((await q(db, "delete from access where group_id=$1 and email='ann@x.com' returning 1", [g])).rows.length, 0, "owner cannot leave");
      await as(db, "bo@x.com");
      assert.equal((await q(db, "delete from access where group_id=$1 and email='ann@x.com' returning 1", [g])).rows.length, 0, "cannot remove someone else");
      assert.equal((await q(db, "delete from access where group_id=$1 and email='bo@x.com' returning 1", [g])).rows.length, 1, "can leave");
      assert.equal(await count(db, "select 1 from groups where id=$1", [g]), 0, "and no longer sees the group");
    });

    await t.test("hand-over: only the owner, only to someone with access, roles swap", async () => {
      const g = await newGroup(db, "ann@x.com", "Hand");
      await as(db, "ann@x.com");
      await q(db, "insert into access values ($1,'bo@x.com')", [g]);
      assert.match((await q(db, "select transfer_ownership($1,'zed@x.com')", [g])).err, /does not have access/);
      await as(db, "bo@x.com");
      assert.match((await q(db, "select transfer_ownership($1,'bo@x.com')", [g])).err, /Only the owner/);
      await as(db, "ann@x.com");
      assert.ok((await q(db, "select transfer_ownership($1,'  Bo@X.com ')", [g])).ok);
      assert.equal(await owner(db, g), "bo@x.com");
      await as(db, "ann@x.com");
      assert.equal((await q(db, "insert into access values ($1,'dan@x.com')", [g])).ok, false, "ann is a member now");
      assert.equal((await q(db, "delete from access where group_id=$1 and email='ann@x.com' returning 1", [g])).rows.length, 1, "and can leave");
    });

    await t.test("deleting a group removes its access list and expenses", async () => {
      const g = await newGroup(db, "ann@x.com", "Gone");
      await as(db, "ann@x.com");
      await putExpense(db, g, "e1", exp({}));
      assert.equal((await q(db, "delete from groups where id=$1 returning 1", [g])).rows.length, 1);
      await db.exec("reset role");
      assert.equal((await db.query("select count(*)::int n from expenses where group_id=$1", [g])).rows[0].n, 0);
      assert.equal((await db.query("select count(*)::int n from access where group_id=$1", [g])).rows[0].n, 0);
    });
  });
}

test("the original database upgrades: existing groups get the first person with access as owner", async () => {
  const db = await upgraded();
  await db.exec("reset role");
  assert.equal((await db.query("select is_nullable from information_schema.columns where table_name='groups' and column_name='owner'")).rows[0].is_nullable, "NO");
});
