// Leagues and friends. Every function takes `h`, the helpers index.js lends it (json, fail, now, pushTo, remember).
//
// Leagues: a week runs Monday 00:00 to Sunday 24:00 UTC. A learner joins a group of up to 30 in their tier with their
// first XP of the week. When the week closes the top fifth moves up a tier and, in groups of 5 or more, the bottom
// fifth moves down. League XP comes from the learner's own progress, so the server caps how fast it may rise.
// Friends: a request, then an accept. A friend streak counts the days both practised since they became friends
// (Duolingo: learners with one are 22% more likely to finish their daily lesson). A nudge pushes once a day.
import { localParts } from "./remind.js";

export const TIERS = [["Bamboo", "竹"], ["Lantern", "灯"], ["Silk", "丝"], ["Porcelain", "瓷"], ["Jade", "玉"], ["Dragon", "龙"]];
const GROUP = 30, MAX_FRIENDS = 100, DAY = 864e5;
// a lesson gives at most 30 XP (15 doubled by a boost) and takes about a minute at the very fastest
const XP_PER_MIN = 30, XP_BURST = 60, XP_FIRST = 300, XP_WEEK = 5600;

export function weekOf(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const weekDays = (week) => Array.from({ length: 7 }, (_, i) => new Date(Date.parse(week + "T00:00:00Z") + i * DAY).toISOString().slice(0, 10));
export const weekXpOf = (data, week) => weekDays(week).reduce((a, d) => a + Math.max(0, Math.min(2000, Number((data && data.xp && data.xp[d]) || 0))), 0);
const totalXp = (data) => Object.values((data && data.xp) || {}).reduce((a, b) => a + (Number(b) || 0), 0);
export const promoteCount = (n, tier) => (tier >= TIERS.length - 1 || !n ? 0 : Math.max(1, Math.round(n * 0.2)));
export const demoteCount = (n, tier) => (tier === 0 || n < 5 ? 0 : Math.round(n * 0.2));

async function socialOf(env, userId) {
  await env.DB.prepare("INSERT OR IGNORE INTO social (user_id) VALUES (?)").bind(userId).run();
  return env.DB.prepare("SELECT tier, public, best_tier FROM social WHERE user_id = ?").bind(userId).first();
}

// After every progress save: the week's XP into the league, within what a person could earn in the time
export async function recordXp(env, userId, oldData, newData, date = new Date()) {
  const s = await socialOf(env, userId);
  if (!s.public) return;
  const week = weekOf(date), t = date.getTime();
  const claimed = Math.min(XP_WEEK, weekXpOf(newData, week));
  const row = await env.DB.prepare("SELECT xp, updated FROM league WHERE week = ? AND user_id = ?").bind(week, userId).first();
  if (row) {
    const xp = Math.min(claimed, row.xp + XP_BURST + Math.floor(XP_PER_MIN * Math.max(0, t - row.updated) / 60000));
    if (xp > row.xp) await env.DB.prepare("UPDATE league SET xp = ?, updated = ? WHERE week = ? AND user_id = ?").bind(xp, t, week, userId).run();
    return;
  }
  const xp = Math.min(claimed, XP_FIRST);
  if (xp <= 0) return;
  const last = await env.DB.prepare("SELECT grp, COUNT(*) AS n FROM league WHERE week = ? AND tier = ? GROUP BY grp ORDER BY grp DESC LIMIT 1").bind(week, s.tier).first();
  const grp = !last ? 0 : last.n < GROUP ? last.grp : last.grp + 1;
  await env.DB.prepare("INSERT OR IGNORE INTO league (week, user_id, tier, grp, xp, updated) VALUES (?, ?, ?, ?, ?, ?)").bind(week, userId, s.tier, grp, xp, t).run();
}

// Did this save carry new practice? Then the reminders of the last 2 hours earned their reward (the bandit learns from it)
export async function rewardSends(env, userId, oldData, newData, nowSec) {
  if (totalXp(newData) > totalXp(oldData)) await env.DB.prepare("UPDATE sends SET reward = 1 WHERE user_id = ? AND reward = 0 AND at >= ?").bind(userId, nowSec - 7200).run();
}

export async function league(h, env, user, date = new Date()) {
  const s = await socialOf(env, user.id), week = weekOf(date);
  const ends = Date.parse(week + "T00:00:00Z") + 7 * DAY;
  const result = await env.DB.prepare("SELECT week, tier_from, tier_to, rank, size FROM league_results WHERE user_id = ? AND seen = 0 ORDER BY week DESC LIMIT 1").bind(user.id).first();
  if (result) await env.DB.prepare("UPDATE league_results SET seen = 1 WHERE user_id = ?").bind(user.id).run();
  const me = await env.DB.prepare("SELECT tier, grp FROM league WHERE week = ? AND user_id = ?").bind(week, user.id).first();
  const base = { tier: s.tier, public: !!s.public, ends, result, tiers: TIERS.map((t) => t[0]) };
  if (!me) return h.json({ ...base, joined: false, members: [] });
  const { results } = await env.DB.prepare("SELECT l.user_id AS id, l.xp, u.username FROM league l JOIN users u ON u.id = l.user_id WHERE l.week = ? AND l.tier = ? AND l.grp = ? ORDER BY l.xp DESC, l.updated ASC")
    .bind(week, me.tier, me.grp).all();
  const mine = new Set((await friendIds(env, user.id)).map((f) => f.id));
  const n = results.length;
  return h.json({ ...base, tier: me.tier, joined: true, promote: promoteCount(n, me.tier), demote: demoteCount(n, me.tier),
    members: results.map((r) => ({ name: r.username, xp: r.xp, me: r.id === user.id, friend: mine.has(r.id) })) });
}

// The cron, once a week: close every week before this one. Moves learners between tiers and tells them
export async function closeWeeks(h, env, date = new Date()) {
  const now = weekOf(date);
  const { results: weeks } = await env.DB.prepare("SELECT DISTINCT week FROM league WHERE week < ?").bind(now).all();
  for (const { week } of weeks) {
    const { results } = await env.DB.prepare("SELECT user_id, tier, grp, xp FROM league WHERE week = ? ORDER BY tier, grp, xp DESC, updated ASC").bind(week).all();
    const groups = new Map();
    for (const r of results) { const k = r.tier + ":" + r.grp; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const writes = [], told = [];
    for (const rows of groups.values()) {
      const n = rows.length, up = promoteCount(n, rows[0].tier), down = demoteCount(n, rows[0].tier);
      rows.forEach((r, i) => {
        const to = i < up ? r.tier + 1 : i >= n - down ? r.tier - 1 : r.tier;
        writes.push(env.DB.prepare("INSERT OR IGNORE INTO league_results (user_id, week, tier_from, tier_to, rank, size) VALUES (?, ?, ?, ?, ?, ?)").bind(r.user_id, week, r.tier, to, i + 1, n));
        writes.push(env.DB.prepare("UPDATE social SET tier = ?, best_tier = MAX(best_tier, ?) WHERE user_id = ?").bind(to, to, r.user_id));
        told.push({ id: r.user_id, to, from: r.tier, rank: i + 1 });
      });
    }
    writes.push(env.DB.prepare("DELETE FROM league WHERE week = ?").bind(week));
    for (let i = 0; i < writes.length; i += 90) await env.DB.batch(writes.slice(i, i + 90));
    for (const t of told) {
      const n = t.to > t.from ? { title: `You moved up to the ${TIERS[t.to][0]} League`, body: `You finished number ${t.rank}. A new week has started.` }
        : t.to < t.from ? { title: `Back to the ${TIERS[t.to][0]} League`, body: "A new week, a fresh start. Top fifth moves up." }
        : { title: `You stay in the ${TIERS[t.to][0]} League`, body: `You finished number ${t.rank}. A new week has started.` };
      if (await h.remember(env, t.id, { kind: "league", place: "league", ...n }, week)) await h.pushTo(env, t.id);
    }
  }
}

// Each learner's rank in this week's group, for the league reminder template: {userId: {rank, name, gap}}
export async function leagueRanks(env, date = new Date()) {
  const { results } = await env.DB.prepare("SELECT user_id, tier, grp, xp FROM league WHERE week = ? ORDER BY tier, grp, xp DESC, updated ASC").bind(weekOf(date)).all();
  const out = {};
  let key = "", rank = 0, prev = null;
  for (const r of results) {
    const k = r.tier + ":" + r.grp;
    if (k !== key) { key = k; rank = 0; prev = null; }
    rank++;
    out[r.user_id] = { rank, name: TIERS[r.tier][0], gap: prev ? prev.xp - r.xp + 1 : 0 };
    prev = r;
  }
  return out;
}

// ---------- friends
async function friendIds(env, uid) {
  const { results } = await env.DB.prepare("SELECT a, b, status, since FROM friends WHERE (a = ? OR b = ?) AND status = 'ok'").bind(uid, uid).all();
  return results.map((r) => ({ id: r.a === uid ? r.b : r.a, since: r.since }));
}
const parse = (t) => { try { return JSON.parse(t || "{}"); } catch { return {}; } };
const localDay = (data, date) => localParts(date, (data.settings && data.settings.tz) || "UTC").day;
const shift = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);

// Days in a row both practised, from today (or yesterday, while today is still open), never before they became friends
export function friendStreak(mine, theirs, today, sinceDay) {
  const both = (d) => (mine.xp || {})[d] > 0 && (theirs.xp || {})[d] > 0;
  let d = both(today) ? today : shift(today, -1), n = 0;
  while (d >= sinceDay && both(d) && n < 3650) { n++; d = shift(d, -1); }
  return n;
}
const streakOf = (data, today) => (data.last === today || data.last === shift(today, -1) ? data.streak || 0 : 0);

export async function friends(h, env, user, date = new Date()) {
  const { results: rows } = await env.DB.prepare("SELECT f.a, f.b, f.status, f.since, u.username FROM friends f JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END WHERE f.a = ? OR f.b = ?")
    .bind(user.id, user.id, user.id).all();
  const ok = rows.filter((r) => r.status === "ok");
  const mine = parse((await env.DB.prepare("SELECT data FROM progress WHERE user_id = ?").bind(user.id).first() || {}).data);
  const today = localDay(mine, date), week = weekOf(date);
  const ids = ok.map((r) => (r.a === user.id ? r.b : r.a));
  const data = new Map(), nudged = new Set();
  if (ids.length) {
    const marks = ids.map(() => "?").join(",");
    const { results } = await env.DB.prepare(`SELECT user_id, data FROM progress WHERE user_id IN (${marks})`).bind(...ids).all();
    results.forEach((r) => data.set(r.user_id, parse(r.data)));
    const { results: n } = await env.DB.prepare(`SELECT user_id FROM notifications WHERE kind = ? AND day >= ? AND user_id IN (${marks})`).bind("nudge-" + user.id, shift(today, -1), ...ids).all();
    n.forEach((r) => nudged.add(r.user_id));
  }
  const list = ok.map((r) => {
    const id = r.a === user.id ? r.b : r.a, d = data.get(id) || {}, theirDay = localDay(d, date);
    return { name: r.username, streak: streakOf(d, theirDay), today: d.last === theirDay, week_xp: weekXpOf(d, week),
      together: friendStreak(mine, d, today, new Date(r.since * 1000).toISOString().slice(0, 10)), nudged: nudged.has(id) };
  }).sort((a, b) => b.together - a.together || b.week_xp - a.week_xp);
  return h.json({ friends: list, incoming: rows.filter((r) => r.status === "asked" && r.b === user.id).map((r) => r.username),
    outgoing: rows.filter((r) => r.status === "asked" && r.a === user.id).map((r) => r.username) });
}

const NOBODY = "No learner with that username takes friend requests.";
async function findPublic(env, name) {
  const username = String(name || "").trim().toLowerCase();
  if (!/^[a-z0-9_.]{3,24}$/.test(username)) return null;
  return env.DB.prepare("SELECT u.id, u.username FROM users u LEFT JOIN social s ON s.user_id = u.id WHERE u.username = ? AND COALESCE(s.public, 1) = 1").bind(username).first();
}
async function pairOf(env, x, y) {
  return env.DB.prepare("SELECT a, b, status FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)").bind(x, y, y, x).first();
}

export async function ask(h, env, user, body) {
  const t = await findPublic(env, body.username);
  // the same answer for a name that does not exist, a private learner and yourself: no one learns who is here
  if (!t || t.id === user.id) return h.fail(NOBODY, 404);
  const pair = await pairOf(env, user.id, t.id);
  if (pair && pair.status === "ok") return h.json({ status: "ok" });
  if (pair && pair.a === t.id) { // they asked first: this is an accept
    await env.DB.prepare("UPDATE friends SET status = 'ok', since = ? WHERE a = ? AND b = ?").bind(h.now(), t.id, user.id).run();
    return h.json({ status: "ok" });
  }
  if (pair) return h.json({ status: "asked" });
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM friends WHERE a = ? OR b = ?").bind(user.id, user.id).first();
  if (n.n >= MAX_FRIENDS) return h.fail(`You can have ${MAX_FRIENDS} friends and requests at most.`, 429);
  const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM friends WHERE a = ? AND since > ?").bind(user.id, h.now() - 86400).first();
  if (today.n >= 20) return h.fail("20 friend requests a day at most. Try again tomorrow.", 429);
  await env.DB.prepare("INSERT INTO friends (a, b, status, since) VALUES (?, ?, 'asked', ?)").bind(user.id, t.id, h.now()).run();
  return h.json({ status: "asked" });
}

export async function accept(h, env, user, body) {
  const t = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(String(body.username || "").toLowerCase()).first();
  const done = t && await env.DB.prepare("UPDATE friends SET status = 'ok', since = ? WHERE a = ? AND b = ? AND status = 'asked'").bind(h.now(), t.id, user.id).run();
  return done && done.meta.changes ? h.json({ status: "ok" }) : h.fail("That request is gone.", 404);
}

export async function unfriend(h, env, user, body) {
  const t = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(String(body.username || "").toLowerCase()).first();
  if (t) await env.DB.prepare("DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)").bind(user.id, t.id, t.id, user.id).run();
  return h.json({ ok: true });
}

export async function nudge(h, env, user, body, date = new Date()) {
  const t = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(String(body.username || "").toLowerCase()).first();
  const pair = t && await pairOf(env, user.id, t.id);
  if (!pair || pair.status !== "ok") return h.fail("You can nudge friends only.", 403);
  const theirs = parse((await env.DB.prepare("SELECT data FROM progress WHERE user_id = ?").bind(t.id).first() || {}).data);
  const mine = parse((await env.DB.prepare("SELECT data FROM progress WHERE user_id = ?").bind(user.id).first() || {}).data);
  const day = localDay(theirs, date);
  if (theirs.last === day) return h.fail("They have practised today already.", 409);
  const since = await env.DB.prepare("SELECT since FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)").bind(user.id, t.id, t.id, user.id).first();
  const together = friendStreak(mine, theirs, localDay(mine, date), new Date(since.since * 1000).toISOString().slice(0, 10));
  const n = { kind: "nudge-" + user.id, place: "league", title: `${user.username} nudged you`,
    body: together ? `One lesson keeps your ${together} day friend streak.` : "One short lesson today keeps you both going." };
  if (!await h.remember(env, t.id, n, day)) return h.fail("You nudged them today already.", 409);
  return h.json({ sent: await h.pushTo(env, t.id) });
}

export async function setPublic(h, env, user, body, date = new Date()) {
  const on = body.public ? 1 : 0;
  await socialOf(env, user.id);
  await env.DB.prepare("UPDATE social SET public = ? WHERE user_id = ?").bind(on, user.id).run();
  if (!on) await env.DB.prepare("DELETE FROM league WHERE week = ? AND user_id = ?").bind(weekOf(date), user.id).run();
  return h.json({ public: !!on });
}

// For the "away" reminder: how many of this learner's friends practised today
export async function friendsToday(env, userId, date = new Date()) {
  const ids = (await friendIds(env, userId)).map((f) => f.id);
  if (!ids.length) return 0;
  const { results } = await env.DB.prepare(`SELECT data FROM progress WHERE user_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  return results.map((r) => parse(r.data)).filter((d) => d.last === localDay(d, date)).length;
}

// Everything social about a learner, removed with the account
export const forget = (env, uid) => [
  env.DB.prepare("DELETE FROM social WHERE user_id = ?").bind(uid),
  env.DB.prepare("DELETE FROM league WHERE user_id = ?").bind(uid),
  env.DB.prepare("DELETE FROM league_results WHERE user_id = ?").bind(uid),
  env.DB.prepare("DELETE FROM friends WHERE a = ? OR b = ?").bind(uid, uid),
  env.DB.prepare("DELETE FROM sends WHERE user_id = ?").bind(uid),
  env.DB.prepare("DELETE FROM notifications WHERE kind = ?").bind("nudge-" + uid), // nudges it sent carry its name
];
