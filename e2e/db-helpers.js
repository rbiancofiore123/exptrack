/* Shared helpers for the database tests: a real Postgres engine (PGlite) with a stand-in for Supabase's
   roles and auth.jwt(), so row-level security behaves as it does in production. */
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const { PGlite } = require("@electric-sql/pglite");

const root = path.join(__dirname, "..");
const PRELUDE = `
create role anon nologin; create role authenticated nologin; create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create publication supabase_realtime;
grant usage on schema public, auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;`;

const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const migrations = () => fs.readdirSync(path.join(root, "migrations")).sort();

/* a brand new project built from schema.sql */
async function fresh() {
  const db = new PGlite();
  await db.exec(PRELUDE);
  await db.exec(read("schema.sql"));
  return db;
}

/* a project created with the very first version, then upgraded by every migration in order (optionally twice) */
async function upgraded({ twice = false } = {}) {
  const db = new PGlite();
  await db.exec(PRELUDE);
  await db.exec(cp.execSync("git show 0a57a8d:schema.sql", { cwd: root, encoding: "utf8" }));
  for (let round = 0; round < (twice ? 2 : 1); round++) {
    for (const m of migrations()) await db.exec(read("migrations/" + m));
  }
  return db;
}

/* act as a signed-in user (null = anonymous) */
async function as(db, email) {
  await db.exec("reset role");
  if (email === null) {
    await db.exec("set role anon");
    await db.query("select set_config('request.jwt.claims', '', false)");
    return;
  }
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ email })]);
}

/* run a statement; never throws, returns { ok, rows, err } */
async function q(db, sql, params) {
  try {
    const r = await db.query(sql, params);
    return { ok: true, rows: r.rows };
  } catch (e) {
    return { ok: false, rows: [], err: String(e.message) };
  }
}

async function newGroup(db, email, name, members_) {
  await as(db, email);
  const people = members_ || [{ id: "a", name: "Ann" }, { id: "b", name: "Bo" }];
  const r = await q(db, "select create_group($1, 'EUR', $2::jsonb) as id", [name, JSON.stringify(people)]);
  if (!r.ok) throw new Error(r.err);
  return r.rows[0].id;
}

async function members(db, gid) {
  await db.exec("reset role");
  return (await db.query("select members from groups where id = $1", [gid])).rows[0].members;
}

const exp = (o) => ({ type: "exp", desc: "Lunch", amount: 1000, cur: "EUR", date: "2026-12-10", payer: "a", w: { a: 1, b: 1 }, ...o });
const pay = (o) => ({ type: "pay", amount: 500, cur: "EUR", date: "2026-12-10", payer: "b", to: "a", ...o });
const putExpense = (db, gid, id, data) =>
  q(db, "insert into expenses (group_id, id, data) values ($1, $2, $3::jsonb)", [gid, id, JSON.stringify(data)]);

module.exports = { fresh, upgraded, as, q, newGroup, members, exp, pay, putExpense, migrations };
