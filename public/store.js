// State, merge and sync. The learner's progress is one JSON document: kept in this browser, and for a signed-in learner
// also on the server (PUT /api/progress). Two devices merge, never overwrite (merge below), so nothing learned is lost.
"use strict";
(() => {
const KEY = "lm-state-v3", OLD = "lu-chinese-v2";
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
function load() {
  try {
    const now = JSON.parse(localStorage.getItem(KEY));
    if (now) return upgrade(now);
    const old = JSON.parse(localStorage.getItem(OLD)); // the first version's progress carries over
    if (old) return upgrade(old);
  } catch (e) { /* private window */ }
  return fresh();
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

const S = {
  st: load(), user: null, status: "local", fresh, merge, upgrade, call, timer: 0,
  saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(S.st)); } catch (e) {} },
  // every change: this browser at once, the account a moment later (one write for a burst of changes)
  save(summary) {
    S.st.ts = Date.now();
    if (summary) S.st.summary = summary();
    S.saveLocal();
    if (!S.user) return;
    clearTimeout(S.timer);
    S.timer = setTimeout(S.push, 1200);
  },
  async push() {
    clearTimeout(S.timer);
    if (!S.user) return;
    try { await call("/api/progress", "PUT", { data: S.st }); S.status = "saved"; }
    catch (e) { S.status = e.status === 401 ? "signedout" : "offline"; if (e.status === 401) S.user = null; }
    S.onstatus && S.onstatus();
  },
  // on start and when the app comes back to the front: the account's copy merged in
  async pull() {
    try {
      const me = await call("/api/me");
      S.user = { username: me.username, devices: me.devices, public: me.public !== false };
      const merged = merge(S.st, me.data);
      const changed = !same(merged, me.data || {});
      S.st = merged; S.saveLocal(); S.status = "saved";
      if (changed) await S.push();
      return true;
    } catch (e) {
      if (e.status === 401) { S.user = null; S.status = "local"; } else S.status = S.user ? "offline" : "local";
      return false;
    }
  },
  async signup(username, password) {
    const r = await call("/api/signup", "POST", { username, password, data: { ...S.st, ts: Date.now() } });
    S.user = { username: r.username, devices: 0, public: true }; S.status = "saved";
    return r;
  },
  async login(username, password) {
    await call("/api/login", "POST", { username, password });
    await S.pull();
  },
  async logout() {
    try { await call("/api/logout", "POST", {}); } catch (e) { /* signed out here either way */ }
    S.user = null; S.st = fresh(); S.saveLocal(); S.status = "local";
  }
};
self.STORE = S;
})();
