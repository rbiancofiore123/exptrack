const test = require("node:test");
const assert = require("node:assert/strict");
const https = require("https");
const crypto = require("crypto");
const { launch, seedGroup } = require("./harness.js");

const html = require("fs").readFileSync(require("path").join(__dirname, "..", "..", "index.html"), "utf8");
const SCRIPT_URL = html.match(/<script src="(https:\/\/cdn\.jsdelivr\.net[^"]+)"/)[1];
const PINNED = html.match(/integrity="(sha384-[^"]+)"/)[1];

const fetchOnce = (url) => new Promise((res, rej) => https.get(url, (r) => { const c = []; r.on("data", (d) => c.push(d)); r.on("end", () => res(Buffer.concat(c))); }).on("error", rej));

/* the hash in index.html must match what the CDN really serves, otherwise the browser would refuse the script and
   nobody could sign in. Skipped (not failed) when the network is unavailable. */
test("the pinned integrity hash matches the real supabase-js file", async (t) => {
  let body;
  try { body = await fetchOnce(SCRIPT_URL); } catch { return t.skip("no network"); }
  const sum = "sha384-" + crypto.createHash("sha384").update(body).digest("base64");
  assert.equal(sum, PINNED);
});

test("a browser accepts the file with the right hash and refuses a modified copy", async (t) => {
  let real;
  try { real = (await fetchOnce(SCRIPT_URL)).toString("utf8"); } catch { return t.skip("no network"); }
  const ok = await launch("", { noStub: true, keepSri: true, sriBody: real });
  await ok.page.waitForTimeout(500);
  const okErrors = ok.errors.filter((e) => /digest/.test(e));
  await ok.close();
  assert.deepEqual(okErrors, [], "the genuine file loads");

  const bad = await launch("", { noStub: true, keepSri: true, sriBody: real + "\nwindow.__evil = 1;" });
  await bad.page.waitForTimeout(500);
  const evil = await bad.page.evaluate(() => window.__evil);
  const digest = bad.errors.some((e) => /valid digest/.test(e));
  await bad.close();
  assert.equal(evil, undefined, "the modified code never runs");
  assert.ok(digest, "the browser reports the mismatch");
});

test("the Content-Security-Policy lets every feature work and blocks everything else", async (t) => {
  const app = await launch("ann@x.com", { seed: seedGroup("", [["a", "Ann"], ["b", "Bo"]], ["ann@x.com", "bo@x.com"]) });
  const { page } = app;
  t.after(() => app.close());
  const violations = [];
  await page.exposeFunction("__csp", (v) => violations.push(v));
  await page.evaluate(() => document.addEventListener("securitypolicyviolation", (e) => window.__csp(e.violatedDirective + " " + e.blockedURI)));
  await page.waitForSelector(".fab");
  assert.match(await page.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content), /^default-src 'none'/);

  await app.click("+ Add expense"); await page.waitForSelector("#ea");
  await page.selectOption("#ec", "USD"); await page.fill("#edt", "2026-12-14"); await page.dispatchEvent("#edt", "change"); await page.waitForTimeout(250);
  await page.fill("#ed", "CSP"); await page.fill("#ea", "5"); await app.save();
  await app.click("Settle"); await page.waitForSelector("#sa"); await app.save();
  const [dl] = await Promise.all([page.waitForEvent("download"), app.click("Export CSV")]);
  await app.click("Summary"); await page.waitForSelector("#sum"); await page.keyboard.press("Escape");
  await app.click("People"); await page.waitForSelector("dialog .person"); await page.keyboard.press("Escape");
  assert.ok(dl, "download works");
  assert.deepEqual(violations, [], "nothing the app does is blocked");
  assert.ok(app.net.nbp.length >= 2, "NBP calls are allowed");
  const blocked = await page.evaluate(async () => { try { await fetch("https://evil.example/x"); return "allowed"; } catch { return "blocked"; } });
  assert.equal(blocked, "blocked", "an unlisted site is refused");
  app.errors.length = 0;   // the blocked request above logs one console error on purpose
});
