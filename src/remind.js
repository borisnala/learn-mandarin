// Which reminder a learner should get now, if any. Pure: the cron in index.js calls it, tests/logic.test.mjs checks it.
// At most one push per run and each kind once a day. Quiet from 22:30 to 08:00 on the learner's clock.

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

export function decide(st, date) {
  const s = st.settings || {};
  const want = { daily: true, risk: true, tests: true, away: true, weekly: true, ...(s.notify || {}) };
  if (s.remind === false) return null;
  const L = localParts(date, s.tz || "UTC");
  const at = toMin(s.time), inSlot = (from, span = 60) => L.min >= from && L.min < from + span;
  const quiet = L.min < 8 * 60 || L.min >= 22 * 60 + 30;
  const done = st.last === L.day;
  const away = st.last ? daysBetween(st.last, L.day) : 0;
  const streak = st.last && away <= 1 ? st.streak || 0 : 0;
  const due = dueCount(st.words, date.getTime());
  const sum = st.summary || {};
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

  // 1. The streak ends at midnight: 21:00 to 23:30, whatever the quiet hours say
  if (want.risk && streak > 0 && !done && L.min >= 21 * 60 && L.min < 23 * 60 + 30)
    return st.freezes > 0
      ? { kind: "risk", title: "No lesson yet today", body: `A streak freeze will cover today, and you have ${st.freezes} left. One lesson keeps both.`, place: "learn" }
      : { kind: "risk", title: `Your ${streak} day streak ends at midnight`, body: "One lesson saves it. It takes about 3 minutes.", place: "learn" };
  if (quiet || !inSlot(at)) {
    if (want.weekly && L.weekday === "Sun" && !quiet && inSlot(at + 60) && sum.week_xp > 0)
      return { kind: "weekly", title: `This week: ${sum.week_xp} XP`, body: `You practised on ${plural(sum.week_days || 0, "day")} out of 7. ${seen(st) ? `${plural(seen(st), "word")} learned so far.` : ""}`.trim(), place: "progress" };
    return null;
  }
  // 2. A unit test holds the next unit closed
  if (want.tests && sum.test)
    return { kind: "tests", title: `${sum.test} is waiting`, body: `Pass it to open the next unit.${due ? ` ${plural(due, "word")} also due for review.` : ""}`, place: "learn" };
  if (done) return null;
  // 3. Days away: a few nudges, then silence
  if (want.away && away >= 2) {
    if (!AWAY_DAYS.includes(away)) return null;
    return { kind: "away", title: `${away} days without practice`, body: due ? `${plural(due, "word")} are fading. A short review brings them back.` : "Five minutes gets you back on track.", place: due ? "review" : "learn" };
  }
  // 4. The daily reminder at the learner's own time
  if (want.daily)
    return { kind: "daily", title: streak ? `Keep your ${streak} day streak` : "Time for Mandarin",
      body: due >= 10 ? `${plural(due, "word")} are due for review.` : sum.next ? `Next lesson: ${sum.next}.` : "One short lesson today.", place: due >= 10 ? "review" : "learn" };
  return null;
}
const seen = (st) => Object.keys(st.words || {}).length;
