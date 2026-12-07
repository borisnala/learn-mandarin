// Reminder rules (src/remind.js) and the two-device merge (public/store.js). Run: node tests/logic.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { decide, localParts } from "../src/remind.js";

let n = 0;
const t = (name, fn) => { fn(); n++; };
// 2026-12-07 is a Monday; Jakarta is UTC+7
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+07:00`);
const base = (o = {}) => ({ streak: 0, last: "", freezes: 0, words: {}, summary: {}, ...o,
  settings: { remind: true, time: "19:00", tz: "Asia/Jakarta", notify: {}, ...(o.settings || {}) } });

t("local time follows the learner's zone", () => {
  const p = localParts(new Date("2026-12-07T17:30:00Z"), "Asia/Jakarta");
  assert.deepEqual([p.day, p.min], ["2026-12-08", 30]);
});
t("daily reminder only inside its hour", () => {
  assert.equal(decide(base(), at("2026-12-07", "18:59")), null);
  assert.equal(decide(base(), at("2026-12-07", "19:10")).kind, "daily");
  assert.equal(decide(base(), at("2026-12-07", "20:01")), null);
});
t("reminders off means nothing, even a streak at risk", () => {
  assert.equal(decide(base({ streak: 9, last: "2026-12-06", settings: { remind: false } }), at("2026-12-07", "21:30")), null);
});
t("practised today: no daily reminder", () => {
  assert.equal(decide(base({ last: "2026-12-07", streak: 3 }), at("2026-12-07", "19:10")), null);
});
t("a pending unit test is named, even after practice", () => {
  const n = decide(base({ last: "2026-12-07", summary: { test: "The Unit 2 test" } }), at("2026-12-07", "19:10"));
  assert.equal(n.kind, "tests");
  assert.equal(n.title, "The Unit 2 test is waiting");
});
t("streak at risk at 21:00, and the freeze changes the words", () => {
  const n = decide(base({ streak: 12, last: "2026-12-06" }), at("2026-12-07", "21:15"));
  assert.equal(n.kind, "risk");
  assert.match(n.title, /12 day streak ends at midnight/);
  assert.match(decide(base({ streak: 12, last: "2026-12-06", freezes: 1 }), at("2026-12-07", "21:15")).body, /freeze/);
});
t("days away: nudges on days 2, 3, 5, 7, 14, 30 only", () => {
  const away = (d) => decide(base({ streak: 4, last: d }), at("2026-12-07", "19:10"));
  assert.equal(away("2026-12-05").kind, "away");
  assert.equal(away("2026-12-03"), null); // 4 days
  assert.equal(away("2026-11-30").kind, "away"); // 7 days
});
t("quiet hours hold the daily reminder", () => {
  assert.equal(decide(base({ settings: { time: "06:00" } }), at("2026-12-07", "06:30")), null);
});
t("weekly summary on Sunday, an hour after the reminder time", () => {
  const n = decide(base({ last: "2026-12-13", summary: { week_xp: 140, week_days: 5 } }), at("2026-12-13", "20:10"));
  assert.equal(n.kind, "weekly");
  assert.equal(n.title, "This week: 140 XP");
});
t("a switched-off kind stays silent", () => {
  assert.equal(decide(base({ settings: { notify: { daily: false } } }), at("2026-12-07", "19:10")), null);
});
t("10 or more due words point the daily reminder at Review", () => {
  const words = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`w${i}`, { h: 1, t: Date.parse("2026-12-01") }]));
  const n = decide(base({ words }), at("2026-12-07", "19:10"));
  assert.equal(n.place, "review");
  assert.match(n.body, /12 words are due/);
});

// store.js runs in a browser; give it the two globals it touches
const ctx = { self: {}, localStorage: { getItem: () => null, setItem() {} }, fetch: async () => ({ ok: false, json: async () => ({}) }), Intl, JSON, Date, Math, Object, Array, Set, setTimeout, clearTimeout, console };
vm.runInNewContext(fs.readFileSync(new URL("../public/store.js", import.meta.url), "utf8"), ctx);
const S = ctx.self.STORE;

t("merge keeps everything either device learned", () => {
  const a = { ...S.fresh(), ts: 10, done: { a1: 1 }, tested: { u1: 8 }, xp: { "2026-12-06": 20 }, words: { 你: { h: 2, t: 5 } }, streak: 3, last: "2026-12-06", goal: 30 };
  const b = { ...S.fresh(), ts: 20, done: { b1: 1 }, tested: { u1: 10 }, xp: { "2026-12-06": 15, "2026-12-07": 10 }, words: { 你: { h: 4, t: 9 }, 好: { h: 1, t: 9 } }, streak: 4, last: "2026-12-07", goal: 10 };
  const m = S.merge(a, b);
  assert.deepEqual(Object.keys(m.done).sort(), ["a1", "b1"]);
  assert.equal(m.tested.u1, 10);
  assert.deepEqual({ ...m.xp }, { "2026-12-06": 20, "2026-12-07": 10 });
  assert.equal(m.words["你"].h, 4);
  assert.equal(m.streak, 4);
  assert.equal(m.goal, 10); // settings from the newer copy
  assert.deepEqual(JSON.parse(JSON.stringify(S.merge(b, a))), JSON.parse(JSON.stringify(m)));
});
t("merge with no server copy upgrades the local one", () => {
  const m = S.merge({ done: { x: 1 } }, null);
  assert.equal(m.v, 3);
  assert.equal(m.settings.time, "19:00");
});

console.log(`logic: ${n} checks passed`);
