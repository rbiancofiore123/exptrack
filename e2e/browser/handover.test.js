const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup } = require("./harness.js");

const seed = seedGroup("", [["a", "Ann"], ["b", "Bo"]], ["ann@x.com", "bo@x.com"]);

test("owner hands the group over, then the new roles apply", async (t) => {
  const app = await launch("ann@x.com", { seed });
  const { page, click, db } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");
  const buttons = () => page.$$eval("#app button", (b) => b.map((x) => x.textContent.trim()));

  await t.test("Make owner needs two taps and calls the database function with the group and the email", async () => {
    await click("Invite"); await page.waitForSelector("#iv");
    await page.locator('dialog .row:has-text("bo@x.com") button:has-text("Make owner")').click();
    assert.ok(!(await db()).log.some((l) => l[1] === "transfer_ownership"), "first tap sends nothing");
    await page.click('dialog button:has-text("Tap again to confirm")'); await page.waitForTimeout(300);
    const call = (await db()).log.find((l) => l[1] === "transfer_ownership");
    assert.deepEqual(JSON.parse(call[2]), { p_group: "g1", p_new_owner: "bo@x.com" });
    assert.match(await page.$eval(".toast", (x) => x.textContent), /bo@x\.com is now the owner/);
    assert.equal(await page.$$eval(".toast button", (b) => b.length), 0, "no useless Undo button");
  });

  await t.test("ann is now a member: no Invite, sees who owns the group, can leave", async () => {
    assert.ok(!(await buttons()).includes("Invite"));
    await click("People"); await page.waitForSelector("dialog .person");
    const d = await page.$eval("dialog", (x) => x.textContent.replace(/\s+/g, " "));
    assert.match(d, /Only the owner \(bo@x\.com\)/); assert.match(d, /Leave this group/); assert.doesNotMatch(d, /Delete this group/);
  });

  await t.test("leaving needs two taps, removes only her own access and returns to the group list", async () => {
    await page.click('dialog button:has-text("Leave this group")');
    assert.ok((await db()).access.some((a) => a.email === "ann@x.com"), "first tap only arms it");
    await page.click('dialog button:has-text("Tap again to leave")'); await page.waitForTimeout(400);
    const del = (await db()).log.filter((l) => l[0] === "delete" && l[1] === "access").pop();
    assert.deepEqual(JSON.parse(del[2]), [["group_id", "g1"], ["email", "ann@x.com"]]);
    assert.equal(await page.locator(".fab").count(), 0);
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});

test("the owner has no Leave button and is told how to leave", async (t) => {
  const app = await launch("ann@x.com", { seed });
  t.after(() => app.close());
  await app.page.waitForSelector(".fab");
  await app.click("People"); await app.page.waitForSelector("dialog .person");
  const d = await app.dialog();
  assert.doesNotMatch(d, /Leave this group/);
  assert.match(d, /To leave, use Invite > Make owner first/);
});

test("a database that refuses the hand-over: the reason is shown and nothing changes", async (t) => {
  const app = await launch("ann@x.com", { seed: seed + `
    const rpc = window.supabase.createClient; window.supabase.createClient = () => { const c = rpc(); c.rpc = () => Promise.resolve({ error: { message: "That person does not have access to this group" } }); return c; };` });
  t.after(() => app.close());
  const { page } = app;
  await page.waitForSelector(".fab");
  await app.click("Invite"); await page.waitForSelector("#iv");
  await page.locator('dialog .row:has-text("bo@x.com") button:has-text("Make owner")').click();
  await page.click('dialog button:has-text("Tap again to confirm")'); await page.waitForTimeout(300);
  assert.match(await app.text(), /Not handed over: That person does not have access/);
  assert.ok((await page.$$eval("#app button", (b) => b.map((x) => x.textContent.trim()))).includes("Invite"), "ann is still the owner");
});

test("before the owner update has been run, everyone keeps full rights and no owner buttons appear", async (t) => {
  const app = await launch("bo@x.com", { seed: seed + "DB.groups[0].owner = undefined; delete DB.groups[0].owner;" });
  t.after(() => app.close());
  const { page } = app;
  await page.waitForSelector(".fab");
  assert.ok((await page.$$eval("#app button", (b) => b.map((x) => x.textContent.trim()))).includes("Invite"));
  await app.click("Invite"); await page.waitForSelector("#iv");
  assert.equal(await page.$$eval("dialog button", (b) => b.filter((x) => /Make owner|Remove/.test(x.textContent)).length), 0);
});
