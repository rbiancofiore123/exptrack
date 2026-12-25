const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup, oldExpense } = require("./harness.js");

/* Ann, Bo, Cy. Ann paid for Ann+Bo, so Ann and Bo have expenses and Cy has none. */
const seed = seedGroup(oldExpense({ id: "e1", desc: "Lunch", amount: 3000, cur: "EUR", fx: { PLN: 1, EUR: 4.4 }, payer: "a", w: { a: 1, b: 1 }, date: "2026-12-10" }));

test("managing people", async (t) => {
  const app = await launch("ann@x.com", { seed });
  const { page, text, dialog, click } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");
  const open = async () => { await click("People"); await page.waitForSelector("dialog .person"); };
  const row = (name) => page.locator("dialog .person").filter({ has: page.locator(`input[value="${name}"]`) });
  const names = async () => (await app.db()).groups[0].members.map((m) => m.name).join();

  await t.test("each person has a row; those with expenses show 'Has expenses' instead of Delete", async () => {
    await open();
    assert.equal(await page.locator("dialog .person").count(), 3);
    assert.match(await row("Ann").textContent(), /Has expenses/);
    assert.match(await row("Bo").textContent(), /Has expenses/);
    assert.equal(await row("Cy").locator('button:has-text("Delete")').count(), 1);
    assert.equal(await row("Ann").locator('button:has-text("Delete")').count(), 0);
  });

  await t.test("renaming: Save name appears only after a change, keeps the id, and updates the page", async () => {
    assert.equal(await row("Bo").locator('button:has-text("Save name")').isVisible(), false);
    await row("Bo").locator("input").fill("Bobby");
    assert.equal(await row("Bo").locator('button:has-text("Save name")').isVisible(), true);
    await row("Bo").locator('button:has-text("Save name")').click(); await page.waitForTimeout(300);
    const m = (await app.db()).groups[0].members;
    assert.deepEqual([m[1].id, m[1].name], ["b", "Bobby"]);
    assert.ok(await page.locator("dialog").evaluate((d) => d.open), "the People sheet stays open, refreshed");
    await page.keyboard.press("Escape");
    assert.match(await text(), /Bobby/); assert.doesNotMatch(await text(), /\bBo\b/);
  });

  await t.test("renaming to a name that exists is refused with the reason", async () => {
    await open();
    await row("Cy").locator("input").fill("ann");
    await row("Cy").locator('button:has-text("Save name")').click(); await page.waitForTimeout(300);
    assert.match(await text(), /already in the group/);
    assert.equal(await names(), "Ann,Bobby,Cy");
    await page.keyboard.press("Escape");
  });

  await t.test("hiding someone: marked hidden, kept in balances, left out of new expenses", async () => {
    await open();
    await row("Cy").locator('button:has-text("Hide")').click(); await page.waitForTimeout(300);
    assert.match(await row("Cy").textContent(), /Hidden from new expenses/);
    assert.equal(await row("Cy").locator('button:has-text("Show")').count(), 1);
    await page.keyboard.press("Escape");
    assert.match(await text(), /Cy/, "still listed in balances");
    await click("+ Add expense"); await page.waitForSelector("#ea");
    assert.equal(await page.locator("#cc").count(), 0, "no tick box for Cy");
    assert.equal(await page.$$eval("#ep option", (o) => o.map((x) => x.textContent).join()), "Ann,Bobby", "and not in Paid by");
    await click("Cancel");
  });

  await t.test("an existing expense that involves a hidden person still shows them", async () => {
    await open();
    await row("Bobby").locator('button:has-text("Hide")').click(); await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await page.click('.list button.card:has-text("Lunch")'); await page.waitForSelector("#ea");
    assert.equal(await page.locator("#cb").count(), 1, "Bobby is hidden but is in this expense");
    await click("Cancel");
  });

  await t.test("showing someone again puts them back in new expenses", async () => {
    await open();
    await row("Cy").locator('button:has-text("Show")').click(); await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await click("+ Add expense"); await page.waitForSelector("#ea");
    assert.equal(await page.locator("#cc").count(), 1);
    await click("Cancel");
  });

  await t.test("deleting someone with no expenses needs two taps; with two people left nobody can be deleted", async () => {
    await open();
    await row("Cy").locator('button:has-text("Delete")').click();
    assert.equal(await names(), "Ann,Bobby,Cy", "first tap only arms it");
    await row("Cy").locator('button:has-text("Tap again to delete")').click(); await page.waitForTimeout(300);
    assert.equal(await names(), "Ann,Bobby");
    assert.equal(await page.locator('dialog .person button:has-text("Delete")').count(), 0);
    await page.keyboard.press("Escape");
  });

  await t.test("adding goes through the database function and validates; the list is never rewritten wholesale", async () => {
    await open();
    await page.fill("#pn", "ann"); await page.click("dialog button.pri");
    assert.match(await dialog(), /already in the group/);
    await page.fill("#pn", "   "); await page.click("dialog button.pri"); assert.match(await dialog(), /Type a name/);
    await page.fill("#pn", "Dora"); await page.click("dialog button.pri"); await page.waitForTimeout(300);
    assert.equal(await names(), "Ann,Bobby,Dora");
    const log = (await app.db()).log;
    const fns = log.filter((l) => l[0] === "rpc").map((l) => l[1]);
    for (const f of ["add_person", "rename_person", "archive_person", "remove_person"]) assert.ok(fns.includes(f), f);
    assert.ok(!log.some((l) => l[0] === "update" && l[1] === "groups"));
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});
