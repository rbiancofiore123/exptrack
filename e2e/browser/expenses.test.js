const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { launch, seedGroup } = require("./harness.js");

test("expenses, balances, search and CSV", async (t) => {
  const app = await launch("ann@x.com", { seed: seedGroup() });
  const { page, text, dialog, click } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");

  const ids = { Ann: "a", Bo: "b", Cy: "c" };
  const add = async (desc, amt, o = {}) => {
    await click("+ Add expense"); await page.waitForSelector("#ea");
    await page.fill("#ed", desc); await page.fill("#ea", amt);
    if (o.cur) await page.selectOption("#ec", o.cur);
    if (o.payer) await page.selectOption("#ep", ids[o.payer]);
    if (o.cat) await page.selectOption("#ecat", o.cat);
    if (o.note) await page.fill("#en", o.note);
    for (const u of o.untick || []) await page.uncheck("#c" + ids[u]);
    await page.click("dialog button.pri"); await page.waitForTimeout(250);
  };

  await t.test("the form refuses empty, negative, text and nobody-ticked input", async () => {
    await click("+ Add expense"); await page.waitForSelector("#ea"); await page.click("dialog button.pri");
    assert.match(await dialog(), /Say what it was for/);
    await page.fill("#ed", "x"); await page.click("dialog button.pri"); assert.match(await dialog(), /amount above zero/);
    await page.fill("#ea", "-5"); await page.click("dialog button.pri"); assert.match(await dialog(), /amount above zero/);
    await page.fill("#ea", "abc"); await page.click("dialog button.pri"); assert.match(await dialog(), /amount above zero/);
    for (const v of Object.values(ids)) await page.uncheck("#c" + v);
    await page.fill("#ea", "9"); await page.click("dialog button.pri"); assert.match(await dialog(), /at least one person/);
    await click("Cancel");
  });

  await t.test("three expenses: comma decimals, category, another currency, a split of two", async () => {
    await add("Dinner", "90,00", { cat: "food", note: "late night" });
    await add("Taxi", "40", { payer: "Bo", untick: ["Cy"] });
    await add("Museum", "100", { cur: "USD", payer: "Cy" });
    const ex = await app.expenses();
    const dn = ex.find((e) => e.desc === "Dinner"), mu = ex.find((e) => e.desc === "Museum");
    assert.deepEqual([dn.amount, dn.cat, dn.note, dn.cur], [9000, "food", "late night", "EUR"]);
    assert.deepEqual([mu.cur, mu.fx.USD, mu.fx.EUR, mu.fx.PLN], ["USD", 4, 4.4, 1], "keeps its own rates");
  });

  await t.test("totals and balances match a hand calculation", async () => {
    const txt = await text();
    assert.match(txt, /€220\.91/, "90 + 40 + 100 USD (= 90.91 EUR)");
    assert.match(txt, /about PLN 972\.00/);
    const bal = (await page.$$eval(".bal .row", (rs) => rs.map((r) => r.textContent.replace(/\s+/g, " ").trim()))).join("|");
    assert.match(bal, /Ann.*gets €9\.69/); assert.match(bal, /Bo.*owes €40\.30/); assert.match(bal, /Cy.*gets €30\.61/);
    assert.match(txt, /Ann paid €90\.00/);
    assert.ok((await page.$$eval("button", (b) => b.filter((x) => x.textContent === "Settle").length)) >= 1);
  });

  await t.test("activity list: search (all words, any field), category filter, focus kept", async () => {
    const rows = () => page.$$eval(".list .card b", (bs) => bs.map((b) => b.textContent).join());
    assert.equal((await rows()).split(",").length, 3);
    await page.fill("#sq", "dinner"); assert.equal(await rows(), "Dinner");
    await page.fill("#sq", "late"); assert.equal(await rows(), "Dinner", "finds the note");
    await page.fill("#sq", "bo taxi"); assert.equal(await rows(), "Taxi", "payer and description");
    await page.fill("#sq", "zzz"); assert.match(await text(), /Nothing matches your search/);
    await page.fill("#sq", ""); await page.selectOption("#sf", "food"); assert.equal(await rows(), "Dinner");
    await page.selectOption("#sf", ""); assert.equal((await rows()).split(",").length, 3);
    await page.fill("#sq", "a"); assert.equal(await page.evaluate(() => document.activeElement.id), "sq");
    await page.fill("#sq", "");
  });

  await t.test("CSV honours the filter and has a BOM, header, converted amount and a dated file name", async () => {
    await page.selectOption("#sf", "food");
    const [dl] = await Promise.all([page.waitForEvent("download"), click("Export CSV")]);
    const csv = fs.readFileSync(await dl.path(), "utf8");
    assert.equal(csv.trim().split("\r\n").length, 2, "header + the one filtered row");
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    assert.match(csv, /Amount in EUR/); assert.match(csv, /Dinner/); assert.match(csv, /90\.00/);
    assert.equal(dl.suggestedFilename(), "trip-2026-12-23.csv");
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});
