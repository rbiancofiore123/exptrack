const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { launch, seedGroup, oldExpense } = require("./harness.js");

const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const LONG_NAME = "A very long group name that keeps going and going to test wrapping of headings";
/* deliberately awkward data: very long names, emails, descriptions and amounts */
const seed = seedGroup(
  Array.from({ length: 6 }, (_, i) => oldExpense({
    id: "e" + i, desc: "Supercalifragilisticexpialidocious dinner number " + i, cat: "food",
    note: "A note that is also rather long to see how it wraps on a narrow phone screen",
    amount: 123456789, cur: "EUR", fx: { PLN: 1, EUR: 4.4 }, payer: "a", w: { a: 1, b: 1, c: 1 }, date: "2026-12-1" + i,
  })).join("\n") + `DB.groups[0].name = ${JSON.stringify(LONG_NAME)};
  DB.access.push({ group_id: "g1", email: "bo.with.a.really.long.email.address.for.testing@example-company.com" });`,
  [["a", "Alexandrina-Maria Konstantynopolitanczykiewiczowna"], ["b", "Bo"], ["c", "Cy"]],
);

const SCREENS = [
  { name: "320px phone, light", viewport: { width: 320, height: 700 }, mobile: true, dark: false },
  { name: "390px phone, dark", viewport: { width: 390, height: 800 }, mobile: true, dark: true },
  { name: "820px tablet, light", viewport: { width: 820, height: 1100 }, mobile: false, dark: false },
  { name: "1280px desktop, dark", viewport: { width: 1280, height: 800 }, mobile: false, dark: true },
];

for (const s of SCREENS) {
  test(`layout and accessibility: ${s.name}`, async (t) => {
    const app = await launch("ann@x.com", { seed, viewport: s.viewport, mobile: s.mobile, dark: s.dark });
    const { page } = app;
    t.after(() => app.close());
    await page.waitForSelector(".fab"); await page.waitForTimeout(250);
    const wide = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    const axe = async () => {
      await page.evaluate((src) => { if (!window.axe) (0, eval)(src); }, axeSrc);
      const r = await page.evaluate(() => window.axe.run(document, { resultTypes: ["violations"] }));
      return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}(${v.nodes.length})`);
    };

    await t.test("the group page does not scroll sideways and has no serious accessibility problems", async () => {
      const w = await wide(); assert.ok(w.sw <= w.iw + 1, JSON.stringify(w));
      assert.deepEqual(await axe(), []);
      assert.ok(await page.$$eval(".big", (e) => e.every((x) => x.scrollWidth <= x.clientWidth + 1)), "the total fits its card");
      assert.ok(await page.$$eval(".list .card", (e) => e.every((x) => x.scrollWidth <= x.clientWidth + 1)), "rows do not overflow");
    });

    for (const [label, open, ready] of [
      ["expense sheet", () => app.click("+ Add expense"), "#ea"],
      ["people sheet", () => app.click("People"), "dialog .person"],
      ["invite sheet", () => app.click("Invite"), "#iv"],
    ]) {
      await t.test(`the ${label} fits the screen, has no inner scroll sideways and no serious accessibility problems`, async () => {
        await open(); await page.waitForSelector(ready); await page.waitForTimeout(150);
        const w = await wide(); assert.ok(w.sw <= w.iw + 1, JSON.stringify(w));
        const d = await page.$eval("dialog", (x) => { const r = x.getBoundingClientRect(); return { l: r.left, r: r.right, iw: innerWidth, sw: x.scrollWidth, cw: x.clientWidth }; });
        assert.ok(d.l >= 0 && d.r <= d.iw && d.sw <= d.cw + 1, JSON.stringify(d));
        assert.deepEqual(await axe(), []);
        await page.keyboard.press("Escape");
      });
    }
    /* axe fetches the Google Fonts stylesheet itself to measure contrast; the page policy rightly blocks that fetch, so ignore only that */
    assert.deepEqual(app.errors.filter((e) => !/fonts\.googleapis\.com.*Content Security Policy/.test(e)), [], "no page or console errors");
  });
}
