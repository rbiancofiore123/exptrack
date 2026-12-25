const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup, oldExpense } = require("./harness.js");

/* a second tenant's group, which ann@x.com must never see */
const other = `DB.groups.push({ id: "g2", name: "Secret", base: "PLN", owner: "zed@x.com", members: [{ id: "a", name: "Zed" }, { id: "b", name: "Zoe" }] });
DB.access.push({ group_id: "g2", email: "zed@x.com" });
${oldExpense({ id: "s1", desc: "TOPSECRET", amount: 5000, cur: "PLN", fx: { PLN: 1 }, payer: "a", w: { a: 1 }, date: "2026-12-10" }).replace("group_id: \"g1\"", "group_id: \"g2\"")}`;

test("owner, members and isolation between groups", async (t) => {
  const app = await launch("ann@x.com", { seed: seedGroup(other, [["a", "Ann"], ["b", "Bo"]], ["ann@x.com", "bo@x.com"]) });
  const { page, text, dialog, click, db } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");
  const barButtons = () => page.$$eval("#app button", (b) => b.map((x) => x.textContent.trim()));

  await t.test("another group's name and expenses are nowhere on the page", async () => {
    assert.doesNotMatch(await page.evaluate(() => document.body.textContent), /TOPSECRET|Secret/);
  });

  await t.test("the owner sees Invite, People and Summary", async () => {
    const b = await barButtons();
    for (const x of ["People", "Summary", "Invite"]) assert.ok(b.includes(x), x);
  });

  await t.test("invites: a bad address is stopped by the browser, a good one is stored lower-cased and trimmed, no duplicates", async () => {
    await click("Invite"); await page.waitForSelector("#iv");
    await page.fill("#iv", "notanemail"); await page.click("dialog button.pri"); await page.waitForTimeout(150);
    assert.equal(await page.$eval("#iv", (e) => e.validity.valid), false);
    assert.ok(await page.$eval("dialog", (d) => d.open));
    await page.fill("#iv", "  Cat@X.com "); await page.click("dialog button.pri"); await page.waitForTimeout(300);
    assert.ok((await db()).access.some((a) => a.group_id === "g1" && a.email === "cat@x.com"));
    await click("Invite"); await page.waitForSelector("#iv");
    assert.match(await dialog(), /cat@x\.com/); assert.match(await dialog(), /ann@x\.com · owner/);
    await page.fill("#iv", "cat@x.com"); await page.click("dialog button.pri"); await page.waitForTimeout(300);
    assert.equal((await db()).access.filter((a) => a.email === "cat@x.com").length, 1);
  });

  await t.test("removing someone's access needs two taps; the owner's own row has no buttons", async () => {
    await click("Invite"); await page.waitForSelector("#iv");
    const row = page.locator('dialog .row:has-text("cat@x.com")');
    await row.locator('button:has-text("Remove")').click();
    assert.ok((await db()).access.some((a) => a.email === "cat@x.com"), "first tap only arms it");
    await row.locator("button").last().click(); await page.waitForTimeout(300);
    assert.ok(!(await db()).access.some((a) => a.email === "cat@x.com"));
    assert.equal(await page.locator('dialog .row:has-text("ann@x.com") button').count(), 0);
    await page.keyboard.press("Escape");
  });

  await t.test("a member (bo) has no Invite and no Delete group, but can use People and Summary", async () => {
    await page.evaluate(() => window.__signIn("bo@x.com")); await page.waitForTimeout(300);
    assert.ok(!(await barButtons()).includes("Invite"));
    await click("People"); await page.waitForSelector("dialog .person");
    const d = await dialog();
    assert.doesNotMatch(d, /Delete this group/); assert.match(d, /Only the owner \(ann@x\.com\)/); assert.match(d, /Leave this group/);
    await page.keyboard.press("Escape");
    await click("Summary"); await page.waitForSelector("#sum");
    const s = await page.$eval("#sum", (x) => x.value);
    assert.match(s, /Trip/); assert.doesNotMatch(s, /Expenses:/);
    await page.keyboard.press("Escape");
  });

  await t.test("signing out leaves no group data in the page", async () => {
    await page.click('button:has-text("‹ Groups")'); await click("Sign out"); await page.waitForTimeout(300);
    assert.match(await text(), /Email me a sign-in link/);
    assert.doesNotMatch(await page.evaluate(() => document.body.textContent), /Trip|TOPSECRET/);
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});
