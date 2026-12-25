const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup, oldExpense } = require("./harness.js");

/* a PLN group: Ann paid 100 PLN for Ann+Bo, so Bo owes Ann 50 PLN */
const seed = (extra = "") => `window.__seed0 = 1;` + seedGroup(oldExpense({ id: "e1", desc: "Food", cat: "food", amount: 10000, cur: "PLN", fx: { PLN: 1, EUR: 4.4 }, payer: "a", w: { a: 1, b: 1 }, date: "2026-12-10" }) + `DB.groups[0].base = "PLN"; DB.groups[0].members = DB.groups[0].members.slice(0, 2);` + extra);

test("settling up, favourites and rates in a PLN group", async (t) => {
  const app = await launch("ann@x.com", { seed: seed() });
  const { page, text, dialog, click } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");
  const val = (s) => page.$eval(s, (e) => e.value);
  const groups = () => page.$$eval("#ec optgroup", (g) => g.map((x) => x.label + ":" + [...x.children].map((o) => o.value).join("|")));

  await t.test("shows PLN with the EUR equivalent, and who owes whom", async () => {
    assert.match(await text(), /PLN 100\.00/);
    assert.match(await text(), /about €22\.73/);
    assert.match(await text(), /Bo.*owes PLN 50\.00/);
  });

  await t.test("settling in another currency: amount converts, zero is refused, payment keeps both currencies and the rates", async () => {
    await click("Settle"); await page.waitForSelector("#sa");
    assert.deepEqual([await val("#sc"), await val("#sa")], ["PLN", "50.00"]);
    await page.selectOption("#sc", "EUR"); assert.equal(await val("#sa"), "11.36");
    await page.fill("#sa", "0"); await page.click("dialog button.pri"); assert.match(await dialog(), /above zero/);
    await page.fill("#sa", "11.36"); await app.save();
    const p = (await app.expenses()).find((e) => e.type === "pay");
    assert.deepEqual([p.cur, p.paidCur, p.paid, p.amount, p.fx.EUR], ["PLN", "EUR", 1136, 5000, 4.4]);
    assert.match(await text(), /Everyone is even/, "a full payment settles exactly, no 1-cent leftovers");
    assert.match(await text(), /€11\.36/);
  });

  await t.test("a payment can be deleted (two taps), reopening the debt, and Undo restores it", async () => {
    const del = page.locator('.list .card:has-text("Bo paid Ann") button');
    await del.click(); await del.click(); await page.waitForTimeout(300);
    assert.match(await text(), /Bo.*owes PLN 50\.00/);
    assert.match(await page.$eval(".toast", (x) => x.textContent), /Deleted a payment/);
    await page.click('.toast button:has-text("Undo")'); await page.waitForTimeout(300);
    assert.match(await text(), /Everyone is even/);
  });

  await t.test("favourites: EUR and PLN first; starring moves a currency up and relabels the star", async () => {
    await click("+ Add expense"); await page.waitForSelector("#ea");
    assert.match((await groups())[0], /^★ Favourites:EUR\|PLN$/);
    await page.selectOption("#ec", "CHF");
    assert.equal(await val("#er"), "4.8", "pre-filled from NBP");
    assert.match(await page.$eval("#er", (e) => e.parentElement.textContent), /Rate: 1 CHF = \? PLN/);
    await page.click('button[aria-label^="Add CHF"]');
    assert.match((await groups())[0], /EUR\|PLN\|CHF/); assert.equal(await val("#ec"), "CHF");
    assert.equal(await page.$eval('button[aria-pressed="true"]', (b) => b.getAttribute("aria-label")), "Remove CHF from favourites");
    await page.selectOption("#ec", "PLN"); assert.equal(await page.$eval("#er", (e) => e.parentElement.style.display), "none", "no rate for the group's own currency");
    await click("Cancel");
  });

  await t.test("favourites survive a reload and can be removed", async () => {
    await page.reload(); await page.waitForSelector(".fab");
    await click("+ Add expense"); await page.waitForSelector("#ea");
    assert.match((await groups())[0], /EUR\|PLN\|CHF/);
    await page.selectOption("#ec", "CHF"); await page.click('button[aria-label^="Remove CHF"]');
    assert.doesNotMatch((await groups())[0], /CHF/);
    await click("Cancel");
  });

  await t.test("a weekend date uses the last business day's rate and says so; the expense is saved on that date", async () => {
    await click("+ Add expense"); await page.waitForSelector("#ea"); await page.selectOption("#ec", "EUR");
    assert.equal(await val("#er"), "4.4");
    await page.fill("#edt", "2026-12-20"); await page.dispatchEvent("#edt", "change"); await page.waitForTimeout(300);
    assert.match(await page.$eval("#er", (e) => e.parentElement.textContent), /last business day before 20 Dec/);
    await page.fill("#ed", "Back dated"); await page.fill("#ea", "10"); await app.save();
    assert.equal((await app.expenses()).find((e) => e.desc === "Back dated").date, "2026-12-20");
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});
