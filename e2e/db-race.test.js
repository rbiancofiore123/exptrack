const test = require("node:test");
const assert = require("node:assert/strict");
const { fresh, as, q, newGroup, members } = require("./db-helpers.js");

/* The bug this guards against: the old app read the members list, added one name and wrote the whole list back,
   so two people adding at the same moment could make one name disappear. */
test("many people adding at the same moment all survive", async () => {
  const db = await fresh();
  const g = await newGroup(db, "ann@x.com", "Race");
  await as(db, "ann@x.com");
  const added = ["Cy", "Di", "Ed", "Flo", "Gus", "Hal", "Ivy", "Jo"];
  const results = await Promise.all(added.map((n, i) => q(db, "select add_person($1,$2,$3)", [g, "p" + i, n])));
  assert.ok(results.every((r) => r.ok), results.map((r) => r.err).join());
  assert.equal((await members(db, g)).length, 2 + added.length);
});

/* a statement-level proof that the old read-modify-write pattern really loses data, so the test above is meaningful */
test("control: the old read-modify-write approach does lose a name when two writers overlap", async () => {
  const db = await fresh();
  const g = await newGroup(db, "ann@x.com", "Control");
  await db.exec("reset role");
  const read = async () => (await db.query("select members from groups where id=$1", [g])).rows[0].members;
  const a = await read();
  const b = await read();                       /* both writers read the same list */
  await db.query("update groups set members=$2::jsonb where id=$1", [g, JSON.stringify([...a, { id: "c", name: "Cy" }])]);
  await db.query("update groups set members=$2::jsonb where id=$1", [g, JSON.stringify([...b, { id: "d", name: "Di" }])]);
  assert.equal((await read()).length, 3, "Cy was silently lost: 2 original + only Di");
});
