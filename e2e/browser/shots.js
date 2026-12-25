/* Not a test: renders screens to PNG files so a person can look at them. Usage: node e2e/browser/shots.js [outdir] */
const path = require("path");
const { launch, seedGroup, oldExpense } = require("./harness.js");

const out = process.argv[2] || "/tmp/shots";
require("fs").mkdirSync(out, { recursive: true });
const seed = (owner) => seedGroup(
  oldExpense({ id: "e1", desc: "Lunch", amount: 3000, cur: "EUR", fx: { PLN: 1, EUR: 4.4 }, payer: "a", w: { a: 1, b: 1 }, date: "2026-12-10" }) +
  `DB.groups[0].owner = ${JSON.stringify(owner)};`,
  [["a", "Paula"], ["b", "Roberto"], ["c", "Cy"], ["d", "Alexandrina-Maria Konstantynopolitanczykiewiczowna"]],
  ["paula@x.com", "roberto@x.com"],
);
const SCREENS = [
  { name: "ipad-dark", viewport: { width: 1180, height: 820 }, dark: true, mobile: false },
  { name: "s26-light", viewport: { width: 412, height: 915 }, dark: false, mobile: true },
  { name: "iphone-dark", viewport: { width: 390, height: 844 }, dark: true, mobile: true },
];

(async () => {
  for (const s of SCREENS) {
    for (const who of ["roberto@x.com", "paula@x.com"]) {      /* member view, then owner view */
      const app = await launch(who, { seed: seed("paula@x.com"), viewport: s.viewport, dark: s.dark, mobile: s.mobile });
      await app.page.waitForSelector(".fab");
      await app.click("People"); await app.page.waitForSelector("dialog .person");
      await app.page.locator('dialog .person').first().locator("input").fill("Paulina");
      await app.page.waitForTimeout(200);
      await app.page.screenshot({ path: path.join(out, `${s.name}-${who.split("@")[0]}.png`) });
      await app.close();
    }
  }
  console.log("done", out);
})().catch((e) => { console.error(e); process.exit(1); });
