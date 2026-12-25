const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup } = require("./harness.js");

/* A database that has not had migrations/2026-12-26-people.sql run: the functions do not exist. */
test("when the people update has not been run on the database, the app says so and changes nothing", async (t) => {
  const app = await launch("ann@x.com", { seed: "window.__noPeopleFns = true;" + seedGroup() });
  t.after(() => app.close());
  const { page } = app;
  await page.waitForSelector(".fab");
  await app.click("People"); await page.waitForSelector("dialog .person");
  await page.fill("#pn", "Dora"); await page.click("dialog button.pri"); await page.waitForTimeout(300);
  assert.match(await app.text(), /needs the latest database update/);
  assert.match(await app.text(), /2026-12-26-people\.sql/);
  assert.equal((await app.db()).groups[0].members.length, 3);
  assert.deepEqual(app.errors, []);
});
