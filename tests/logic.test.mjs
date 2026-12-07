// Reminder rules (src/remind.js) and the two-device merge (public/store.js). Run: node tests/logic.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { decide, localParts, compose, scoreTemplates, templateOdds, reminderMinute, TEMPLATES } from "../src/remind.js";
import { weekOf, weekXpOf, friendStreak, promoteCount, demoteCount } from "../src/social.js";

let n = 0;
const t = (name, fn) => { fn(); n++; };
// 2026-12-07 is a Monday; Jakarta is UTC+7
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+07:00`);
const base = (o = {}) => ({ installed: true, streak: 0, last: "", freezes: 0, words: {}, summary: {}, ...o,
  settings: { remind: true, smart: false, time: "19:00", tz: "Asia/Jakarta", notify: {}, ...(o.settings || {}) } });
// the words, with the first eligible template forced (rnd 0) unless a template id is asked for
const wordsOf = (d, id) => compose(d, id ? { [id]: 1 } : {}, {}, 0);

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
  const d = decide(base({ last: "2026-12-07", summary: { test: "The Unit 2 test" } }), at("2026-12-07", "19:10"));
  assert.equal(d.kind, "tests");
  assert.equal(wordsOf(d, "tests.waiting").title, "The Unit 2 test is waiting");
});
t("streak at risk at 21:00, and the freeze changes the words", () => {
  const d = decide(base({ streak: 12, last: "2026-12-06" }), at("2026-12-07", "21:15"));
  assert.equal(d.kind, "risk");
  assert.match(wordsOf(d, "risk.ends").title, /12 day streak ends at midnight/);
  const f = compose(decide(base({ streak: 12, last: "2026-12-06", freezes: 1 }), at("2026-12-07", "21:15")));
  assert.equal(f.tpl, "risk.freeze"); // the only eligible one with a freeze in hand
  assert.match(f.body, /freeze/);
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
  const d = decide(base({ last: "2026-12-13", summary: { week_xp: 140, week_days: 5 } }), at("2026-12-13", "20:10"));
  assert.equal(d.kind, "weekly");
  assert.equal(wordsOf(d).title, "This week: 140 XP");
});
t("a switched-off kind stays silent", () => {
  assert.equal(decide(base({ settings: { notify: { daily: false } } }), at("2026-12-07", "19:10")), null);
});
t("10 or more due words point the daily reminder at Review", () => {
  const words = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`w${i}`, { h: 1, t: Date.parse("2026-12-01") }]));
  const d = decide(base({ words }), at("2026-12-07", "19:10"));
  assert.equal(d.place, "review");
  assert.match(wordsOf(d, "daily.review").body, /12 words are due/);
  assert.ok(!compose(d).odds["daily.next"], "a next-lesson template with 12 words due");
});

t("smart time: half an hour before the usual practice, inside 08:00 to 21:00", () => {
  assert.equal(reminderMinute(base({ settings: { smart: true }, summary: { usual: 18 * 60 } })), 17 * 60 + 30);
  assert.equal(reminderMinute(base({ settings: { smart: true }, summary: { usual: 7 * 60 } })), 8 * 60);
  assert.equal(reminderMinute(base({ settings: { smart: true } })), 19 * 60); // nothing learned yet: the fixed time
  assert.equal(decide(base({ settings: { smart: true }, summary: { usual: 18 * 60 } }), at("2026-12-07", "17:40")).kind, "daily");
});
t("every template's words have no brackets, no em dash, no colon in the title", () => {
  const v = { streak: 4, freezes: 1, due: 12, test: "The Unit 2 test", next: "Hello", away: 3, weekXp: 90, weekDays: 4, seen: 20, installed: false, league: { rank: 2, name: "Silk", gap: 15 }, friendsToday: 2 };
  for (const list of Object.values(TEMPLATES)) for (const tp of list) for (const text of [tp.title(v), tp.body(v)]) {
    assert.ok(!/[\[\]{}—]|undefined|NaN/.test(text), `${tp.id}: ${text}`);
    assert.ok(text.length <= 120, tp.id);
  }
});
t("bandit: a template that brings learners back scores above one that does not", () => {
  const rows = [];
  for (let i = 0; i < 400; i++) { const tpl = i % 2 ? "a" : "b"; rows.push({ tpl, reward: tpl === "a" ? (i % 5 < 2 ? 1 : 0) : (i % 10 < 1 ? 1 : 0), probs: { a: .5, b: .5 } }); }
  const s = scoreTemplates(rows);
  assert.ok(s.a > 0 && s.b < 0, JSON.stringify(s));
  const odds = templateOdds(["a", "b"], s);
  assert.ok(odds.a > .99);
  // the recency penalty: just seen, its odds drop, and with equal scores the other one is preferred
  const fresh = templateOdds(["a", "b"], {}, { a: 0 });
  assert.ok(fresh.b > fresh.a, JSON.stringify(fresh));
  assert.equal(scoreTemplates([{ tpl: "a", reward: 1, probs: { a: 1 } }]).a, 0); // too few uses: neutral
});
t("leagues: the week starts on Monday UTC, XP counts that week only, zones scale with the group", () => {
  assert.equal(weekOf(new Date("2026-12-13T23:59:00Z")), "2026-12-07");
  assert.equal(weekOf(new Date("2026-12-14T00:00:00Z")), "2026-12-14");
  assert.equal(weekXpOf({ xp: { "2026-12-06": 50, "2026-12-07": 20, "2026-12-13": 15 } }, "2026-12-07"), 35);
  assert.deepEqual([promoteCount(30, 0), demoteCount(30, 0), demoteCount(30, 2), demoteCount(4, 2), promoteCount(30, 5), promoteCount(1, 0)], [6, 0, 6, 0, 0, 1]);
});
t("friend streak: days both practised, back from today, never before the friendship", () => {
  const a = { xp: { "2026-12-04": 10, "2026-12-05": 10, "2026-12-06": 10, "2026-12-07": 10 } };
  const b = { xp: { "2026-12-04": 10, "2026-12-05": 10, "2026-12-06": 10 } };
  assert.equal(friendStreak(a, b, "2026-12-07", "2026-01-01"), 3); // today still open for b
  assert.equal(friendStreak(a, b, "2026-12-07", "2026-12-05"), 2);
  assert.equal(friendStreak(a, { xp: {} }, "2026-12-07", "2026-01-01"), 0);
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
t("merge keeps the earlier first-practice minute and the longer boost", () => {
  const a = { ...S.fresh(), ts: 1, times: { "2026-12-06": 600 }, boost: 5, perfect: 3, achieved: { words: 2 } };
  const b = { ...S.fresh(), ts: 2, times: { "2026-12-06": 540, "2026-12-07": 700 }, boost: 9, perfect: 1, achieved: { words: 1, xp: 1 } };
  const m = S.merge(a, b);
  assert.deepEqual({ ...m.times }, { "2026-12-06": 540, "2026-12-07": 700 });
  assert.deepEqual([m.boost, m.perfect, m.achieved.words, m.achieved.xp], [9, 3, 2, 1]);
});
t("merge with no server copy upgrades the local one", () => {
  const m = S.merge({ done: { x: 1 } }, null);
  assert.equal(m.v, 3);
  assert.equal(m.settings.time, "19:00");
});

console.log(`logic: ${n} checks passed`);
