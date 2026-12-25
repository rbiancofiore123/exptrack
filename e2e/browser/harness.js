/* Browser test harness: serves the real site, runs it in headless Chromium, and replaces Supabase and the NBP
   exchange-rate service with fakes. Nothing here touches the network. */
const { chromium } = require("playwright-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const stubDb = require("./stub-db.js");
const stubRpc = require("./stub-rpc.js");

const root = path.join(__dirname, "..", "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/json" };
const NBP = { EUR: 4.4, USD: 4, GBP: 5, HUF: 0.012, CHF: 4.8 };
const table = (d) => ({ effectiveDate: d, rates: Object.entries(NBP).map(([code, mid]) => ({ code, mid })) });
const isBusinessDay = (d) => { const w = new Date(d + "T12:00:00Z").getUTCDay(); return w !== 0 && w !== 6; };
const NBP_LAST_DAY = "2026-12-23";

function serve(opts) {
  return http.createServer((req, res) => {
    let p = req.url.split("?")[0];
    if (p === "/") p = "/index.html";
    fs.readFile(path.join(root, p), (e, d) => {
      if (e) { res.writeHead(404); res.end(); return; }
      /* the real library is replaced by the fake, so its integrity hash would never match */
      if (p === "/index.html" && !opts.keepSri) d = Buffer.from(String(d).replace(/ integrity="[^"]*" crossorigin="anonymous"/, ""));
      res.writeHead(200, { "content-type": types[path.extname(p)] || "text/plain" });
      res.end(d);
    });
  });
}

function nbpResponse(url, route) {
  const m = url.match(/tables\/a\/(\d{4}-\d\d-\d\d)(?:\/(\d{4}-\d\d-\d\d))?\//);
  if (!m) return route.fulfill({ contentType: "application/json", body: JSON.stringify([table(NBP_LAST_DAY)]) });
  const from = m[1], to = m[2] || m[1], out = [];
  if (to > NBP_LAST_DAY) return route.fulfill({ status: 400, body: "bad range" });
  for (let d = new Date(from + "T12:00:00Z"); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const s = d.toISOString().slice(0, 10);
    if (isBusinessDay(s)) out.push(table(s));
  }
  return out.length ? route.fulfill({ contentType: "application/json", body: JSON.stringify(out) }) : route.fulfill({ status: 404, body: "none" });
}

let nextPort = 9100;
/* opts: seed (JS run after the fake is installed), viewport, dark, mobile, tz, now, nbpDown, keepSri, sriBody, noStub */
async function launch(email, opts = {}) {
  const port = nextPort++;
  const srv = serve(opts);
  await new Promise((r) => srv.listen(port, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: opts.viewport || { width: 390, height: 800 }, isMobile: !!opts.mobile, hasTouch: !!opts.mobile,
    acceptDownloads: true, colorScheme: opts.dark ? "dark" : "light", timezoneId: opts.tz || undefined,
  });
  const page = await ctx.newPage();
  const errors = [], net = { nbp: [] };
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.route("**/*", (route) => {
    const u = route.request().url();
    if (u.includes("supabase.js")) return route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: opts.sriBody || "/*stub*/" });
    if (u.includes("api.nbp.pl")) {
      net.nbp.push(u.replace(/.*exchangerates\//, ""));
      return opts.nbpDown ? route.fulfill({ status: 503, body: "down" }) : nbpResponse(u, route);
    }
    if (u.startsWith("http://localhost")) return route.continue();
    return route.fulfill({ status: 204, body: "" });
  });
  const inject = opts.noStub ? "" : stubDb(email) + stubRpc;
  await page.addInitScript(`if (location.hostname === "localhost") { ${inject} ${opts.seed || ""} }`);
  await page.clock.install({ time: new Date(opts.now || "2026-12-23T12:00:00Z") });
  await page.goto(`http://localhost:${port}/`);

  const app = {
    page, errors, net, port,
    text: () => page.$eval("#app", (a) => a.textContent.replace(/\s+/g, " ")),
    dialog: () => page.$eval("dialog", (d) => d.textContent.replace(/\s+/g, " ")),
    click: (t) => page.click(`button:has-text("${t}")`),
    db: () => page.evaluate(() => window.__db),
    expenses: async () => (await page.evaluate(() => window.__db.expenses)).map((e) => e.data),
    save: async () => { await page.click("dialog button.pri"); await page.waitForTimeout(250); },
    close: async () => { await browser.close(); srv.close(); },
  };
  return app;
}

/* a seeded group "Trip" (EUR, owner ann@x.com) opened straight away. extra: more seed code. */
const seedGroup = (extra = "", members = [["a", "Ann"], ["b", "Bo"], ["c", "Cy"]], access = ["ann@x.com", "bo@x.com"]) => `
window.__seed = () => {
  DB.groups.push({ id: "g1", name: "Trip", base: "EUR", owner: "ann@x.com", members: ${JSON.stringify(members.map(([id, name]) => ({ id, name })))} });
  for (const e of ${JSON.stringify(access)}) DB.access.push({ group_id: "g1", email: e });
  ${extra}
};
if (!localStorage.getItem("splitpot-rate")) localStorage.setItem("splitpot-rate", JSON.stringify({ cur: "g1" }));
window.__seed();`;

const oldExpense = (o) => `DB.expenses.push({ group_id: "g1", id: ${JSON.stringify(o.id)}, data: ${JSON.stringify({ type: "exp", cat: "", note: "", mode: "equal", raw: {}, t: 1, ...o })} });`;

module.exports = { launch, seedGroup, oldExpense, NBP };
