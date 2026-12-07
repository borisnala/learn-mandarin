// State, merge and sync. The learner's progress is one JSON document: kept in this browser, and for a signed-in learner
// also on the server (PUT /api/progress). Two devices merge, never overwrite (merge below), so nothing learned is lost.
// Each account has its own copy here (lm-state-v3:<name>) plus a small cache (lm-cache:<name>: the account, the server
// version last synced, unsent changes, the league). The app opens signed in and offline from them, and a second
// account on the same browser never mixes with the first.
"use strict";
(() => {
const KEY = "lm-state-v3", OLD = "lu-chinese-v2", WHO = "lm-who";
const stateKey = (name) => (name ? `${KEY}:${name.toLowerCase()}` : KEY), cacheKey = (name) => `lm-cache:${name.toLowerCase()}`;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: memory only */ } };
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; } };
const fresh = () => ({ v: 3, ts: 0, onboarded: false, track: "everyday", goal: 20, pinyin: true, sound: true,
  done: {}, tested: {}, xp: {}, lessons: {}, streak: 0, best: 0, last: "", freezes: 0, frozen: [], words: {}, right: 0, tries: 0,
  quests: { day: "", combo: 0, claimed: false }, summary: {},
  boost: 0, perfect: 0, times: {}, installed: false, speak: true, speakOff: 0, installLater: 0, achieved: {},
  settings: { remind: false, smart: true, time: "19:00", tz: zone(), notify: { daily: true, risk: true, tests: true, away: true, weekly: true } } });

function upgrade(s) {
  if (!s || typeof s !== "object") return fresh();
  const base = fresh();
  const out = { ...base, ...s, v: 3, settings: { ...base.settings, ...(s.settings || {}), notify: { ...base.settings.notify, ...((s.settings || {}).notify || {}) } } };
  for (const k of ["done", "tested", "xp", "lessons", "words", "times", "achieved"]) if (!out[k] || typeof out[k] !== "object") out[k] = {};
  if (!Array.isArray(out.frozen)) out.frozen = [];
  return out;
}
// this browser's copy: the signed-in account's, else the guest's (the first version's progress carries over)
function load(name) {
  const now = read(stateKey(name));
  if (now) return upgrade(now);
  const old = name ? null : read(OLD);
  return old ? upgrade(old) : fresh();
}

// Union of two learners' records: what either device learned stays learned
function merge(a, b) {
  if (!b) return upgrade(a);
  a = upgrade(a); b = upgrade(b);
  const newer = (a.ts || 0) >= (b.ts || 0) ? a : b, older = newer === a ? b : a;
  const out = { ...newer };
  out.done = { ...older.done, ...newer.done };
  out.tested = { ...older.tested };
  for (const [k, v] of Object.entries(newer.tested)) out.tested[k] = Math.max(v, out.tested[k] || 0);
  for (const k of ["xp", "lessons"]) { out[k] = { ...older[k] }; for (const [d, v] of Object.entries(newer[k])) out[k][d] = Math.max(v, out[k][d] || 0); }
  out.words = { ...older.words };
  for (const [h, r] of Object.entries(newer.words)) if (!out.words[h] || r.t >= out.words[h].t) out.words[h] = r;
  // the streak of whichever device practised last; the same day keeps the longer one
  const sa = [a.last || "", a.streak || 0], sb = [b.last || "", b.streak || 0];
  const lead = sa[0] > sb[0] || (sa[0] === sb[0] && sa[1] >= sb[1]) ? a : b;
  out.last = lead.last; out.streak = lead.streak; out.best = Math.max(a.best || 0, b.best || 0, out.streak);
  out.frozen = [...new Set([...a.frozen, ...b.frozen])].sort();
  out.right = Math.max(a.right, b.right); out.tries = Math.max(a.tries, b.tries);
  out.boost = Math.max(a.boost || 0, b.boost || 0); out.perfect = Math.max(a.perfect || 0, b.perfect || 0);
  out.installed = !!(a.installed || b.installed);
  // the first practice minute of each day: the earlier one, the last 14 days only
  out.times = { ...older.times };
  for (const [d, m] of Object.entries(newer.times)) out.times[d] = Math.min(m, out.times[d] ?? m);
  out.times = Object.fromEntries(Object.entries(out.times).sort().slice(-14));
  out.achieved = { ...older.achieved };
  for (const [k, v] of Object.entries(newer.achieved)) out.achieved[k] = Math.max(v, out.achieved[k] || 0);
  if (a.quests.day === b.quests.day) out.quests = { day: a.quests.day, combo: Math.max(a.quests.combo, b.quests.combo), claimed: a.quests.claimed || b.quests.claimed };
  else out.quests = a.quests.day > b.quests.day ? a.quests : b.quests;
  out.onboarded = a.onboarded || b.onboarded;
  out.ts = Math.max(a.ts || 0, b.ts || 0);
  return out;
}
const same = (a, b) => JSON.stringify({ ...a, ts: 0 }) === JSON.stringify({ ...b, ts: 0 });

// ---------- server
async function call(path, method = "GET", body) {
  const r = await fetch(path, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, keepalive: method === "PUT" });
  let data = {};
  try { data = await r.json(); } catch (e) { /* empty */ }
  if (!r.ok) { const err = new Error(data.error || (r.status === 401 ? "Sign in first." : "No connection. Try again.")); err.status = r.status; throw err; }
  return data;
}

const who = read(WHO), cached = who ? read(cacheKey(who)) : null;
if (cached && !read(stateKey(who))) cached.updated = 0; // the copy was cleared: the next pull fetches all of it
const S = {
  // signed in from the cache at once; the first pull confirms the session or signs out
  st: load(cached ? who : ""), user: cached && cached.user ? cached.user : null, status: cached ? "cached" : "local",
  cache: cached || {}, fresh, merge, upgrade, call, timer: 0, pulled: 0,
  saveLocal() { write(stateKey(S.user && S.user.username), S.st); },
  keep() { if (S.user) write(cacheKey(S.user.username), { ...S.cache, user: S.user }); },
  // a named part of the account's cache (the league, the friends): kept with the account, gone at sign-out
  get(name) { return S.user ? S.cache[name] : undefined; },
  put(name, v) { if (!S.user) return; S.cache[name] = v; S.keep(); },
  // the account's copy here and on this browser become one person's; another account's copy is never read
  become(user) {
    if (S.user && S.user.username.toLowerCase() === user.username.toLowerCase()) { S.user = { ...S.user, ...user }; S.keep(); return; }
    const mine = read(stateKey(user.username)), saved = read(cacheKey(user.username));
    // a guest's progress joins the account they sign in to; another account's never does
    const guest = !S.user && S.st.onboarded ? S.st : null;
    S.user = user; S.cache = mine && saved ? saved : {};
    S.st = guest ? merge(mine || fresh(), guest) : mine ? upgrade(mine) : fresh();
    if (guest) { S.cache.dirty = true; write(KEY, null); write(OLD, null); }
    write(WHO, user.username); S.saveLocal(); S.keep();
  },
  // signed out, or the session ended: this browser shows the guest's copy, the account's stays for the next sign-in
  leave(forget) {
    if (S.user && forget) { write(stateKey(S.user.username), null); write(cacheKey(S.user.username), null); }
    write(WHO, null); clearTimeout(S.timer);
    S.user = null; S.cache = {}; S.st = load(""); S.status = "local";
  },
  // every change: this browser at once, the account a moment later (one write for a burst of changes)
  save(summary) {
    S.st.ts = Date.now();
    if (summary) S.st.summary = summary();
    S.saveLocal();
    if (!S.user) return;
    if (!S.cache.dirty) { S.cache.dirty = true; S.keep(); }
    clearTimeout(S.timer);
    S.timer = setTimeout(S.push, 1200);
  },
  // only when something changed since the last write, so a quiet open sends nothing
  async push() {
    clearTimeout(S.timer);
    if (!S.user || !S.cache.dirty) return;
    try {
      const r = await call("/api/progress", "PUT", { data: S.st });
      S.cache.updated = r.updated; S.cache.dirty = false; S.keep(); S.status = "saved";
    } catch (e) {
      if (e.status === 401) S.leave(false); else S.status = "offline"; // unsent changes stay marked for the next try
    }
    S.onstatus && S.onstatus();
  },
  // on start and when the app comes back to the front: the account's copy merged in. The server sends the
  // document only when it changed since this browser's last sync (since=), so most pulls are a few bytes.
  async pull(force) {
    if (!force && Date.now() - S.pulled < 15000) return !!S.user;
    try {
      const since = S.user && S.cache.updated ? S.cache.updated : 0;
      const me = await call(`/api/me?since=${since}`);
      S.pulled = Date.now();
      S.become({ username: me.username, devices: me.devices, public: me.public !== false });
      if (me.data !== undefined) {
        const merged = merge(S.st, me.data);
        if (!same(merged, me.data || {})) S.cache.dirty = true;
        S.st = merged; S.cache.updated = me.updated; S.saveLocal(); S.keep();
      }
      S.status = "saved";
      if (S.cache.dirty) await S.push();
      return true;
    } catch (e) {
      if (e.status === 401) S.leave(false); else S.status = S.user ? "offline" : "local";
      return false;
    }
  },
  async signup(username, password) {
    const r = await call("/api/signup", "POST", { username, password, data: { ...S.st, ts: Date.now() } });
    write(KEY, null); write(OLD, null);
    S.user = { username: r.username, devices: 0, public: true }; S.cache = { updated: r.updated || 0 };
    write(WHO, r.username); S.saveLocal(); S.keep(); S.status = "saved"; S.pulled = Date.now();
    return r;
  },
  async login(username, password) {
    const r = await call("/api/login", "POST", { username, password });
    S.become({ username: r.username, devices: 0, public: true });
    await S.pull(true);
  },
  // a shared phone keeps nothing of the account after sign-out
  async logout() {
    try { await call("/api/logout", "POST", {}); } catch (e) { /* signed out here either way */ }
    S.leave(true); write(KEY, null); S.st = fresh(); S.saveLocal();
  }
};
self.STORE = S;
})();
