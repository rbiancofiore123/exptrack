/* In-page fake of Supabase, part 1: a small in-memory database where each user only sees the groups they have
   access to. Everything the app sends is recorded in window.__db.log. This is a string injected into the page. */
module.exports = (email) => `
window.SPLITPOT = { url: "https://x.supabase.co", key: "k" };
const DB = { groups: [], access: [], expenses: [], log: [], email: ${JSON.stringify(email)} };
window.__db = DB;
let authCb, channelCb = [];
const sess = () => (DB.email ? { user: { email: DB.email } } : null);
const clone = (x) => JSON.parse(JSON.stringify(x));
const mine = () => new Set(DB.access.filter((a) => a.email === DB.email).map((a) => a.group_id));
const ping = () => setTimeout(() => channelCb.forEach((f) => f()), 5);

function run(st) {
  const T = DB[st.t], ok = (gid) => mine().has(gid), own = (r) => (st.t === "groups" ? r.id : r.group_id);
  const sel = () => T.filter((r) => ok(own(r)) && st.filters.every(([c, v]) => r[c] === v));
  DB.log.push([st.op, st.t, JSON.stringify(st.filters), st.payload ? JSON.stringify(st.payload).slice(0, 300) : ""]);
  if (!DB.email) return { data: null, error: { message: "not signed in" } };
  if (st.op === "select") {
    const r = clone(sel());
    if (st.ord) r.sort((a, b) => String(a[st.ord]).localeCompare(String(b[st.ord])));
    return { data: r, error: null };
  }
  if (st.op === "delete") {
    const del = sel();
    for (const r of del) T.splice(T.indexOf(r), 1);
    if (st.t === "groups") for (const r of del) {
      DB.expenses = DB.expenses.filter((e) => e.group_id !== r.id);
      DB.access = DB.access.filter((a) => a.group_id !== r.id);
    }
    ping();
    return { data: null, error: null };
  }
  if (st.op === "upsert") {
    const p = clone(st.payload);
    if (!ok(p.group_id)) return { data: null, error: { message: "new row violates row-level security policy" } };
    const key = st.t === "expenses" ? (r) => r.group_id === p.group_id && r.id === p.id : (r) => r.group_id === p.group_id && r.email === p.email;
    const ex = T.find(key);
    if (ex) { if (!(st.opts && st.opts.ignoreDuplicates)) Object.assign(ex, p); } else T.push(p);
    ping();
    return { data: null, error: null };
  }
  return { data: null, error: { message: "unsupported" } };
}
const q = (t) => {
  const st = { t, filters: [], op: null, payload: null, opts: null, ord: null };
  const api = {
    select() { st.op = "select"; return api; }, order(c) { st.ord = c; return api; }, delete() { st.op = "delete"; return api; },
    upsert(p, o) { st.op = "upsert"; st.payload = p; st.opts = o; return api; },
    match(m) { st.filters.push(...Object.entries(m)); return api; }, eq(c, v) { st.filters.push([c, v]); return api; },
    then(res, rej) { return Promise.resolve().then(() => run(st)).then(res, rej); },
  };
  return api;
};
const chan = { on(_, __, cb) { channelCb.push(cb); return chan; }, subscribe() { return chan; } };
const fail = (m) => Promise.resolve({ data: null, error: { message: m } });
const done = (data) => { ping(); return Promise.resolve({ data: data ?? null, error: null }); };
`;
