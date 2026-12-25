const test = require("node:test");
const assert = require("node:assert/strict");
const { launch, seedGroup } = require("./harness.js");

const seed = seedGroup("", [["a", "Ann"], ["b", "Bo"]], ["ann@x.com", "bo@x.com"]);

/* 00:30 on 24 December in Poland is still 23 December in UTC. The app must use the user's own calendar day. */
test("dates use the user's local day, not UTC's", async (t) => {
  const app = await launch("ann@x.com", { seed, tz: "Europe/Warsaw", now: "2026-12-23T23:30:00Z" });
  const { page } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab");
  const local = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
  assert.equal(local, "2026-12-24", "sanity: the browser's local day");

  await t.test("a new expense defaults to the local day and is saved on it", async () => {
    await app.click("+ Add expense"); await page.waitForSelector("#ea");
    assert.equal(await page.$eval("#edt", (e) => e.value), "2026-12-24");
    await page.fill("#ed", "Midnight snack"); await page.fill("#ea", "10"); await app.save();
    assert.equal((await app.expenses()).find((e) => e.desc === "Midnight snack").date, "2026-12-24");
  });

  await t.test("a payment recorded now and the CSV file name carry the local day", async () => {
    await app.click("Settle"); await page.waitForSelector("#sa"); await app.save();
    assert.equal((await app.expenses()).find((e) => e.type === "pay").date, "2026-12-24");
    const [dl] = await Promise.all([page.waitForEvent("download"), app.click("Export CSV")]);
    assert.match(dl.suggestedFilename(), /-2026-12-24\.csv$/);
  });
});

test("when NBP cannot be reached, the app keeps working with the last rates and says so", async (t) => {
  const app = await launch("ann@x.com", { seed, nbpDown: true });
  const { page } = app;
  t.after(() => app.close());
  await page.waitForSelector(".fab"); await page.waitForTimeout(300);
  assert.match(await app.text(), /Couldn't reach NBP, using the last saved rates/);
  await app.click("+ Add expense"); await page.waitForSelector("#ea");
  await page.selectOption("#ec", "USD").catch(() => {});
  await page.fill("#ed", "Offline"); await page.fill("#ea", "5"); await app.save();
  assert.ok((await app.expenses()).some((e) => e.desc === "Offline"), "can still add an expense");
  assert.equal(app.errors.filter((e) => !/503/.test(e)).length, 0);
});
