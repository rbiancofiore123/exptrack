const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup, oldExpense } = require("./harness.js");

/* an expense saved by an older version of the app: a single rate (PLN per EUR) and no fx object */
const legacy = oldExpense({ id: "old", desc: "Legacy lunch", amount: 3000, cur: "PLN", rate: 4, payer: "a", w: { a: 1, b: 1, c: 1 }, date: "2026-12-10" });

test("old expenses, editing, delete with undo and every split mode", async (t) => {
  const app = await launch("ann@x.com", { seed: seedGroup(legacy) });
  const { page, text, dialog } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");
  const open = async (title) => { await page.click(`.list button.card:has-text("${title}")`); await page.waitForSelector("#ea"); };
  const val = (s) => page.$eval(s, (e) => e.value);

  await t.test("an expense saved by an older version displays and counts: 30 PLN at its rate of 4 = 7.50 EUR", async () => {
    assert.match(await text(), /PLN 30\.00/);
    assert.match(await text(), /€7\.50/);
  });

  await t.test("editing opens pre-filled with its own saved rate; saving untouched keeps rates, amount and time", async () => {
    await open("Legacy lunch");
    assert.deepEqual([await val("#ed"), await val("#ea"), await val("#ec")], ["Legacy lunch", "30.00", "PLN"]);
    assert.ok(Math.abs(Number(await val("#er")) - 0.25) < 1e-9, "1 PLN = 0.25 EUR at its saved rate");
    await page.fill("#en", "edited note"); await app.save();
    const ex = (await app.expenses()).find((e) => e.id === "old");
    assert.deepEqual([ex.amount, ex.fx.EUR, ex.fx.PLN, ex.note, ex.t], [3000, 4, 1, "edited note", 1]);
    assert.equal((await app.expenses()).filter((e) => e.desc === "Legacy lunch").length, 1, "same id, no duplicate");
  });

  await t.test("changing the amount updates it: 60 PLN = 15.00 EUR", async () => {
    await open("Legacy lunch"); await page.fill("#ea", "60"); await app.save();
    assert.equal((await app.expenses()).find((e) => e.id === "old").amount, 6000);
    assert.match(await text(), /€15\.00/);
  });

  await t.test("delete needs two taps, offers Undo, and Undo restores everything", async () => {
    await open("Legacy lunch");
    await page.click('dialog button:has-text("Delete expense")');
    assert.equal((await app.expenses()).length, 1, "first tap only arms it");
    await page.click('dialog button:has-text("Tap again to delete")'); await page.waitForTimeout(300);
    assert.equal((await app.expenses()).length, 0);
    assert.match(await page.$eval(".toast", (x) => x.textContent), /Deleted .Legacy lunch./);
    assert.match(await text(), /No expenses yet/);
    assert.equal(await page.$('button:has-text("Export CSV")'), null);
    await page.click('.toast button:has-text("Undo")'); await page.waitForTimeout(300);
    const back = (await app.expenses())[0];
    assert.deepEqual([back.amount, back.fx.EUR, back.note], [6000, 4, "edited note"]);
    assert.equal(await page.$(".toast"), null);
  });

  const add = async (desc, amt, fill) => {
    await app.click("+ Add expense"); await page.waitForSelector("#ea");
    await page.fill("#ed", desc); await page.fill("#ea", amt); await fill();
    await page.click("dialog button.pri"); await page.waitForTimeout(250);
    return (await app.expenses()).find((e) => e.desc === desc);
  };

  await t.test("exact amounts are stored in cents; amounts that do not add up are refused with the numbers", async () => {
    const ex = await add("Exact", "100", async () => { await page.selectOption("#em", "exact"); await page.fill("#va", "50"); await page.fill("#vb", "30"); await page.fill("#vc", "20"); });
    assert.deepEqual([ex.mode, ex.w.a, ex.w.b, ex.w.c], ["exact", 5000, 3000, 2000]);
    await app.click("+ Add expense"); await page.waitForSelector("#ea");
    await page.fill("#ed", "Bad"); await page.fill("#ea", "100"); await page.selectOption("#em", "exact");
    await page.fill("#va", "50"); await page.fill("#vb", "30"); await page.click("dialog button.pri");
    assert.match(await dialog(), /Amounts add up to .*80\.00.* not .*100\.00/);
  });

  await t.test("percentages must add up to 100", async () => {
    await page.selectOption("#em", "percent"); await page.fill("#va", "50"); await page.fill("#vb", "30"); await page.fill("#vc", "10");
    await page.click("dialog button.pri"); assert.match(await dialog(), /Percentages add up to 90, not 100/);
    await page.fill("#vc", "20"); await page.click("dialog button.pri"); await page.waitForTimeout(250);
    const pc = (await app.expenses()).find((e) => e.desc === "Bad");
    assert.deepEqual([pc.mode, pc.w.a, pc.w.c], ["percent", 50, 20]);
  });

  await t.test("shares 1:2:3 are accepted, and re-opening restores the mode and values", async () => {
    const sh = await add("Shares", "90", async () => { await page.selectOption("#em", "shares"); await page.fill("#va", "1"); await page.fill("#vb", "2"); await page.fill("#vc", "3"); });
    assert.deepEqual([sh.mode, sh.w.b, sh.w.c], ["shares", 2, 3]);
    await open("Shares");
    assert.deepEqual([await val("#em"), await val("#vc")], ["shares", "3"]);
    await page.selectOption("#em", "equal");
    assert.equal(await page.locator("#ca").count(), 1, "tick boxes are back");
    await app.click("Cancel");
  });

  await t.test("after all of that the balances still add up to zero", async () => {
    const bal = await page.$$eval(".bal .row", (rs) => rs.map((r) => r.textContent.replace(/\s+/g, " ").trim()));
    const n = (s) => Number(s.match(/([\d.]+)$/)[1]) * (/gets/.test(s) ? 1 : /owes/.test(s) ? -1 : 0);
    assert.ok(Math.abs(bal.reduce((a, s) => a + n(s), 0)) < 0.011, bal.join(" | "));
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});
