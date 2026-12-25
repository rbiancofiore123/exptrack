const test = require("node:test");
const assert = require("node:assert/strict");
const { launch } = require("./harness.js");

test("sign-in and creating a group", async (t) => {
  const app = await launch("");
  const { page, text, dialog, click, db } = app;
  t.after(() => app.close());
  await page.waitForSelector("#em");

  await t.test("signed out: login form, no groups", async () => {
    assert.match(await text(), /Email me a sign-in link/);
    assert.equal(await page.$(".fab"), null);
    assert.equal(await page.$eval("#em", (e) => e.autocomplete), "email");
  });

  await t.test("an auth error is shown; success tells the user to check email; the link returns to this page", async () => {
    await page.fill("#em", "bad@x.com"); await click("Email me a sign-in link"); await page.waitForTimeout(100);
    assert.match(await text(), /Email address is invalid/);
    await page.fill("#em", "ann@x.com"); await click("Email me a sign-in link"); await page.waitForTimeout(100);
    assert.match(await text(), /Check your email/);
    const otp = (await db()).log.find((l) => l[0] === "otp" && l[1] === "ann@x.com");
    assert.match(otp[2], /localhost:\d+\//);
  });

  await t.test("after sign-in: empty state with the email on Sign out", async () => {
    await page.evaluate(() => window.__signIn("ann@x.com")); await page.waitForTimeout(150);
    assert.match(await text(), /No groups yet/);
    assert.match(await text(), /Sign out ann@x\.com/);
  });

  await t.test("new group: validation, duplicates removed, owner and currency", async () => {
    await click("New group"); await page.waitForSelector("#gn");
    await page.fill("#gn", "Trip"); await page.fill("#gp", "Ann"); await click("Create");
    assert.match(await dialog(), /at least two different people/);
    await page.fill("#gp", "Ann, Bo, Ann , Cy"); await page.fill("#gn", "  "); await click("Create");
    assert.match(await dialog(), /Give the group a name/);
    await page.fill("#gn", "Trip");
    assert.ok((await page.$$eval("#gc option", (o) => o.length)) >= 6);
    assert.equal(await page.$eval("#gc", (s) => s.options[0].value), "EUR", "favourites first");
    await click("Create"); await page.waitForTimeout(250);
    const g = (await db()).groups[0];
    assert.deepEqual([g.members.length, g.base, g.owner], [3, "EUR", "ann@x.com"]);
    assert.match(await text(), /Trip/);
    assert.doesNotMatch(await text(), /EUR = /, "no rate footer");
  });

  await t.test("signing out returns to the login form and leaves no group data on the page", async () => {
    await page.click('button:has-text("‹ Groups")'); await click("Sign out"); await page.waitForTimeout(300);
    assert.match(await text(), /Email me a sign-in link/);
    assert.doesNotMatch(await page.evaluate(() => document.body.textContent), /Trip/);
  });

  assert.deepEqual(app.errors, [], "no page or console errors");
});
