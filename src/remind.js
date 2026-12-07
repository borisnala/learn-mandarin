// Which reminder a learner should get now, and in which words. Pure: the cron in index.js calls it, tests/logic.test.mjs
// checks it. At most one push per run and each kind once a day. Quiet from 22:30 to 08:00 on the learner's clock.
//
// The words are chosen by the Recovering Difference Softmax bandit of Yancey and Settles (KDD 2020), which raised
// Duolingo's daily actives by 0.5%: each template's score is how much more often learners practised within 2 hours when
// it was sent than when it was eligible and another was sent, a template seen recently by this learner is penalised
// (gamma 0.017, half-life 15 days, the paper's values), and a softmax at temperature 0.01 picks among the eligible ones.

const DAY = 864e5;

// The learner's calendar day and minute of the day in their own time zone
export function localParts(date, tz) {
  let zone = tz;
  try { new Intl.DateTimeFormat("en-CA", { timeZone: zone }); } catch { zone = "UTC"; }
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday };
}

export const daysBetween = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / DAY);

// Half-life regression: recall = 2^(-days since last seen / half-life). Under 50% is due.
export const dueCount = (words, nowMs) => Object.values(words || {}).filter((r) => r && r.h > 0 && Math.pow(2, -((nowMs - r.t) / DAY) / r.h) < 0.5).length;

const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); return m ? Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]) : 19 * 60; };
const AWAY_DAYS = [2, 3, 5, 7, 14, 30];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// The reminder time: the fixed time, or (smart, the default) half an hour before the learner usually practises, the
// way Duolingo times practice reminders from when the learner practised before. Never before 08:00 or after 21:00
export function reminderMinute(st) {
  const s = st.settings || {}, usual = st.summary && st.summary.usual;
  if (s.smart !== false && Number.isFinite(usual)) return Math.max(8 * 60, Math.min(21 * 60, usual - 30));
  return toMin(s.time);
}

// Every template: an id, when it may be used, and its words. `v` holds what decide() knows about the learner
export const TEMPLATES = {
  risk: [
    { id: "risk.ends", ok: (v) => !v.freezes, title: (v) => `Your ${v.streak} day streak ends at midnight`, body: () => "One lesson saves it. It takes about 3 minutes." },
    { id: "risk.short", ok: (v) => !v.freezes, title: () => "3 minutes left to do", body: (v) => `A lesson now keeps ${plural(v.streak, "day")} of work.` },
    { id: "risk.freeze", ok: (v) => v.freezes > 0, title: () => "No lesson yet today", body: (v) => `A streak freeze will cover today, and you have ${v.freezes} left. One lesson keeps both.` },
  ],
  tests: [
    { id: "tests.waiting", title: (v) => `${v.test} is waiting`, body: (v) => `Pass it to open the next unit.${v.due ? ` ${plural(v.due, "word")} also due for review.` : ""}` },
    { id: "tests.ready", title: () => "The next unit is one test away", body: (v) => `${v.test}: 10 questions, 8 right to pass.` },
  ],
  away: [
    { id: "away.days", title: (v) => `${v.away} days without practice`, body: (v) => v.due ? `${plural(v.due, "word")} are fading. A short review brings them back.` : "Five minutes gets you back on track." },
    { id: "away.words", ok: (v) => v.due > 0, title: (v) => `${plural(v.due, "word")} are slipping`, body: () => "A 2 minute review brings them back before they go." },
    { id: "away.friend", ok: (v) => v.friendsToday > 0, title: (v) => `${plural(v.friendsToday, "friend")} practised today`, body: () => "Join them with one short lesson." },
  ],
  daily: [
    { id: "daily.next", ok: (v) => !!v.next && v.due < 10, title: (v) => v.streak ? `Keep your ${v.streak} day streak` : "Time for Mandarin", body: (v) => `Next lesson: ${v.next}.` },
    { id: "daily.review", ok: (v) => v.due >= 10, title: (v) => v.streak ? `Keep your ${v.streak} day streak` : "Time for Mandarin", body: (v) => `${plural(v.due, "word")} are due for review.` },
    { id: "daily.short", title: () => "One lesson, about 3 minutes", body: (v) => v.streak ? `Day ${v.streak + 1} of your streak starts here.` : "A little every day beats a lot once a week." },
    { id: "daily.league", ok: (v) => !!v.league, title: (v) => `You are number ${v.league.rank} in the ${v.league.name} League`, body: (v) => v.league.gap ? `${v.league.gap} XP passes the next learner.` : "A lesson keeps you ahead." },
    { id: "daily.install", ok: (v) => !v.installed, title: () => "Your lesson, one tap away", body: () => "Add Learn Mandarin to your Home Screen and it opens like an app." },
  ],
  weekly: [
    { id: "weekly.sum", title: (v) => `This week: ${v.weekXp} XP`, body: (v) => `You practised on ${plural(v.weekDays, "day")} out of 7.${v.seen ? ` ${plural(v.seen, "word")} learned so far.` : ""}` },
  ],
};

// Which kind of reminder, if any, with what the templates may say. Null: no reminder now
export function decide(st, date, extra = {}) {
  const s = st.settings || {};
  const want = { daily: true, risk: true, tests: true, away: true, weekly: true, ...(s.notify || {}) };
  if (s.remind === false) return null;
  const L = localParts(date, s.tz || "UTC");
  const at = reminderMinute(st), inSlot = (from, span = 60) => L.min >= from && L.min < from + span;
  const quiet = L.min < 8 * 60 || L.min >= 22 * 60 + 30;
  const done = st.last === L.day;
  const away = st.last ? daysBetween(st.last, L.day) : 0;
  const streak = st.last && away <= 1 ? st.streak || 0 : 0;
  const sum = st.summary || {};
  const v = { streak, freezes: st.freezes || 0, due: dueCount(st.words, date.getTime()), test: sum.test, next: sum.next, away,
    weekXp: sum.week_xp || 0, weekDays: sum.week_days || 0, seen: Object.keys(st.words || {}).length, installed: sum.installed !== false,
    league: extra.league || null, friendsToday: extra.friendsToday || 0 };
  const pick = (kind, place) => ({ kind, place, v });

  // 1. The streak ends at midnight: 21:00 to 23:30, whatever the quiet hours say
  if (want.risk && streak > 0 && !done && L.min >= 21 * 60 && L.min < 23 * 60 + 30) return pick("risk", "learn");
  if (quiet || !inSlot(at)) {
    if (want.weekly && L.weekday === "Sun" && !quiet && inSlot(at + 60) && v.weekXp > 0) return pick("weekly", "progress");
    return null;
  }
  // 2. A unit test holds the next unit closed
  if (want.tests && sum.test) return pick("tests", "learn");
  if (done) return null;
  // 3. Days away: a few nudges, then silence
  if (want.away && away >= 2) return AWAY_DAYS.includes(away) ? pick("away", v.due ? "review" : "learn") : null;
  // 4. The daily reminder at the learner's time
  if (want.daily) return pick("daily", v.due >= 10 ? "review" : "learn");
  return null;
}

// ---------- the bandit
export const BANDIT = { gamma: 0.017, halfLife: 15, tau: 0.01, minUses: 30 };

// rows: { tpl, reward (0 or 1), probs: {template id: its probability in that round} }, from the last weeks of sends.
// Each template's score: the relative difference in reward between rounds where it was sent and rounds where it was
// eligible but another was sent, both weighted by the inverse of the probability (importance sampling, as in the paper)
export function scoreTemplates(rows) {
  const acc = {};
  for (const r of rows) {
    for (const [id, p] of Object.entries(r.probs || {})) {
      const a = acc[id] || (acc[id] = { wu: 0, ru: 0, wn: 0, rn: 0, n: 0 });
      if (id === r.tpl) { const w = 1 / Math.max(p, 1e-3); a.wu += w; a.ru += w * r.reward; a.n++; }
      else if (p < 1) { const w = 1 / Math.max(1 - p, 1e-3); a.wn += w; a.rn += w * r.reward; }
    }
  }
  const out = {};
  for (const [id, a] of Object.entries(acc)) {
    // too few uses, or nothing to compare with: neutral, so it keeps being tried
    if (a.n < BANDIT.minUses || !a.wn) { out[id] = 0; continue; }
    const used = a.ru / a.wu, other = a.rn / a.wn;
    out[id] = other > 0 ? (used - other) / other : 0;
  }
  return out;
}

// The probability of each eligible template for this learner now. lastSent: {template id: days since this learner got it}
export function templateOdds(ids, scores, lastSent = {}) {
  const s = ids.map((id) => (scores[id] || 0) - (lastSent[id] === undefined ? 0 : BANDIT.gamma * Math.pow(0.5, lastSent[id] / BANDIT.halfLife)));
  const top = Math.max(...s), e = s.map((x) => Math.exp((x - top) / BANDIT.tau)), sum = e.reduce((a, b) => a + b, 0);
  return Object.fromEntries(ids.map((id, i) => [id, e[i] / sum]));
}

// The words to send: the decision, the scores, what this learner saw recently, a random number in [0, 1)
export function compose(d, scores = {}, lastSent = {}, rnd = Math.random()) {
  const ok = TEMPLATES[d.kind].filter((t) => !t.ok || t.ok(d.v));
  const odds = templateOdds(ok.map((t) => t.id), scores, lastSent);
  let t = ok[ok.length - 1];
  for (const c of ok) { rnd -= odds[c.id]; if (rnd < 0) { t = c; break; } }
  return { kind: d.kind, place: d.place, tpl: t.id, odds, title: t.title(d.v), body: t.body(d.v) };
}
