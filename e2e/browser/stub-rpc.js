/* In-page fake of Supabase, part 2: the database functions the app calls, with the same rules as schema.sql,
   and the client object itself. Injected into the page after stub-db.js. */
module.exports = `
const memberOf = (g, id) => g.members.find((m) => m.id === id);
const grp = (id) => { const g = DB.groups.find((x) => x.id === id); return g && mine().has(g.id) ? g : null; };
const RPC = {
  create_group(a) {
    const id = "g" + (DB.groups.length + 1);
    DB.groups.push({ id, name: a.p_name, base: a.p_base, members: a.p_members, owner: DB.email });
    DB.access.push({ group_id: id, email: DB.email });
    return done(id);
  },
  transfer_ownership(a) {
    const g = DB.groups.find((x) => x.id === a.p_group);
    if (!g || g.owner !== DB.email) return fail("Only the owner can hand over the group");
    g.owner = a.p_new_owner;
    return done();
  },
  add_person(a) {
    const g = grp(a.p_group);
    if (!g) return fail("No access to this group");
    const nm = a.p_name.trim();
    if (!nm || nm.length > 60) return fail("A name needs 1 to 60 characters");
    if (g.members.some((m) => m.id === a.p_id || m.name.toLowerCase() === nm.toLowerCase())) return fail("That name is already in the group");
    g.members.push({ id: a.p_id, name: nm });
    return done();
  },
  rename_person(a) {
    const g = grp(a.p_group);
    if (!g) return fail("No access to this group");
    const m = memberOf(g, a.p_id), nm = a.p_name.trim();
    if (!m) return fail("No such person in this group");
    if (!nm || nm.length > 60) return fail("A name needs 1 to 60 characters");
    if (g.members.some((x) => x.id !== a.p_id && x.name.toLowerCase() === nm.toLowerCase())) return fail("That name is already in the group");
    m.name = nm;
    return done();
  },
  archive_person(a) {
    const g = grp(a.p_group), m = g && memberOf(g, a.p_id);
    if (!g) return fail("No access to this group");
    if (!m) return fail("No such person in this group");
    if (a.p_archived) m.archived = true; else delete m.archived;
    return done();
  },
  remove_person(a) {
    const g = grp(a.p_group);
    if (!g) return fail("No access to this group");
    if (!memberOf(g, a.p_id)) return fail("No such person in this group");
    if (DB.expenses.some((e) => e.group_id === g.id && (e.data.payer === a.p_id || e.data.to === a.p_id || (e.data.w && a.p_id in e.data.w)))) return fail("This person has expenses, hide them instead of deleting");
    if (g.members.length <= 2) return fail("A group needs at least two people");
    g.members = g.members.filter((m) => m.id !== a.p_id);
    return done();
  },
};
window.supabase = {
  createClient: () => ({
    from: q, channel: () => chan, removeAllChannels() { channelCb = []; },
    rpc: (n, a) => {
      DB.log.push(["rpc", n, JSON.stringify(a), ""]);
      if (!DB.email) return fail("Sign in first");
      if (window.__noPeopleFns && /_person$/.test(n)) return fail("Could not find the function public." + n + " in the schema cache");
      return RPC[n] ? RPC[n](a) : fail("unknown rpc");
    },
    auth: {
      onAuthStateChange: (cb) => { authCb = cb; setTimeout(() => cb(sess() ? "SIGNED_IN" : "SIGNED_OUT", sess()), 30); },
      signOut() { DB.email = ""; authCb("SIGNED_OUT", null); return Promise.resolve(); },
      signInWithOtp: (o) => { DB.log.push(["otp", o.email, JSON.stringify(o.options), ""]); return Promise.resolve({ error: o.email.includes("bad") ? { message: "Email address is invalid" } : null }); },
    },
  }),
};
window.__signIn = (e) => { DB.email = e; authCb("SIGNED_IN", sess()); };
`;
