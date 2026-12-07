// Learn Mandarin server: accounts, progress sync, push reminders. Static files come from public/ (ASSETS).
// Sign-in follows the Autoply Worker: PBKDF2 passwords, a random session token kept only as its SHA-256 in the
// database, an HttpOnly SameSite=Strict cookie, per-account lockout and a per-network limit.
import { decide, compose, scoreTemplates, localParts } from "./remind.js";
import * as social from "./social.js";

const now = () => Math.floor(Date.now() / 1000);
// A session lasts 400 days (the longest a browser keeps a cookie) and renews itself on use, once a day at most,
// so a learner who opens the app now and then never signs in again. Signing out or a password change ends it.
const SESSION_SECONDS = 400 * 86400;
const RENEW_AFTER = 86400;
const MAX_SESSIONS = 10;
const PBKDF2_ROUNDS = 100000;
const MAX_FAILS = 5, LOCK_SECONDS = 900;
const IP_LIMIT = 30, IP_WINDOW = 3600;
const MAX_DATA = 400000;
const WRONG = "Wrong username or password. After 5 tries the account waits 15 minutes.";

const enc = new TextEncoder();
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const b64u = (bytes) => toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha(text) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...headers } });
}
const fail = (error, status = 400) => json({ error }, status);
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(salt), iterations: PBKDF2_ROUNDS }, key, 256);
  return toB64(new Uint8Array(bits));
}

// ---------- sessions
const https = (req) => new URL(req.url).protocol === "https:";
const cookieName = (req) => (https(req) ? "__Host-sess" : "sess");
const cookieFlags = (req) => `HttpOnly; SameSite=Strict; Path=/${https(req) ? "; Secure" : ""}`;
const cookieOf = (req) => (req.headers.get("cookie") || "").match(/(?:^|;\s*)(?:__Host-)?sess=([a-f0-9]{64})/)?.[1];
async function startSession(req, env, userId, body) {
  const raw = hex(32);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)").bind(await sha(raw), userId, now() + SESSION_SECONDS),
    // a learner may use a phone, a tablet and a laptop: the 10 most recently used sessions stay
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND hash NOT IN (SELECT hash FROM sessions WHERE user_id = ? ORDER BY expires DESC LIMIT ?)").bind(userId, userId, MAX_SESSIONS),
  ]);
  return json(body, 200, { "set-cookie": `${cookieName(req)}=${raw}; ${cookieFlags(req)}; Max-Age=${SESSION_SECONDS}` });
}
async function userOf(req, env) {
  const token = cookieOf(req);
  if (!token) return null;
  const hash = await sha(token);
  const u = await env.DB.prepare("SELECT u.id, u.username, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?").bind(hash, now()).first();
  if (!u) return null;
  if (u.expires < now() + SESSION_SECONDS - RENEW_AFTER) {
    await env.DB.prepare("UPDATE sessions SET expires = ? WHERE hash = ?").bind(now() + SESSION_SECONDS, hash).run();
    u.renew = `${cookieName(req)}=${token}; ${cookieFlags(req)}; Max-Age=${SESSION_SECONDS}`;
  }
  return u;
}

// ---------- limits
const ipKey = (req) => sha("ip:" + (req.headers.get("cf-connecting-ip") || "local"));
async function ipBlocked(req, env) {
  const row = await env.DB.prepare("SELECT fails, since FROM login_ip WHERE ip = ?").bind(await ipKey(req)).first();
  return !!row && now() - row.since < IP_WINDOW && row.fails >= IP_LIMIT;
}
async function ipFailed(req, env) {
  const t = now();
  await env.DB.prepare("INSERT INTO login_ip (ip, fails, since) VALUES (?, 1, ?) ON CONFLICT (ip) DO UPDATE SET fails = CASE WHEN ? - since < ? THEN fails + 1 ELSE 1 END, since = CASE WHEN ? - since < ? THEN since ELSE ? END")
    .bind(await ipKey(req), t, t, IP_WINDOW, t, IP_WINDOW, t).run();
}
const BUSY = () => fail("Too many tries from this network. Wait an hour.", 429);

// ---------- accounts
const USERNAME = /^[a-z0-9_.]{3,24}$/;
function credentials(body) {
  return { username: String(body.username || "").trim().toLowerCase(), password: String(body.password || "").slice(0, 200) };
}
function cleanData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const text = JSON.stringify(data);
  return text.length <= MAX_DATA ? text : null;
}
async function signup(req, env) {
  if (await ipBlocked(req, env)) return BUSY();
  const body = await req.json();
  const { username, password } = credentials(body);
  if (!USERNAME.test(username)) return fail("Usernames are 3 to 24 letters, digits, dots or underscores.");
  if (password.length < 8) return fail("Use at least 8 characters for the password.");
  if (password.toLowerCase().includes(username)) return fail("The password cannot contain the username.");
  const data = body.data === undefined ? "{}" : cleanData(body.data);
  if (data === null) return fail("That progress could not be saved.");
  if (await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first()) return fail("That username is taken.");
  const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
  const made = await env.DB.prepare("INSERT INTO users (username, salt, hash, created) VALUES (?, ?, ?, ?) ON CONFLICT (username) DO NOTHING RETURNING id")
    .bind(username, salt, await hashPassword(password, salt), now()).first();
  if (!made) return fail("That username is taken.");
  await ipFailed(req, env); // counts sign-ups too, so one network cannot make accounts without end
  await env.DB.prepare("INSERT INTO progress (user_id, data, updated) VALUES (?, ?, ?)").bind(made.id, data, Date.now()).run();
  return startSession(req, env, made.id, { username });
}
async function login(req, env) {
  if (await ipBlocked(req, env)) return BUSY();
  const { username, password } = credentials(await req.json());
  const row = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
  const hashed = await hashPassword(password, row ? row.salt : "AAAAAAAAAAAAAAAAAAAAAA=="); // an unknown name takes as long
  if (!row || row.locked_until > now() || !sameText(hashed, row.hash)) {
    await ipFailed(req, env);
    if (row && row.locked_until <= now()) {
      const fails = row.fails + 1, locked = fails >= MAX_FAILS;
      await env.DB.prepare("UPDATE users SET fails = ?, locked_until = ? WHERE id = ?").bind(locked ? 0 : fails, locked ? now() + LOCK_SECONDS : 0, row.id).run();
    }
    return fail(WRONG, 401);
  }
  await env.DB.prepare("UPDATE users SET fails = 0, locked_until = 0 WHERE id = ?").bind(row.id).run();
  return startSession(req, env, row.id, { username });
}
// A password typed while signed in (change, delete) counts toward the same lockout as signing in: someone holding an
// open session cannot guess the password without limit
async function checkPassword(env, user, password) {
  const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
  if (row.locked_until > now()) return [row, fail("Too many wrong passwords. Wait 15 minutes.", 429)];
  if (sameText(await hashPassword(String(password || ""), row.salt), row.hash)) {
    if (row.fails) await env.DB.prepare("UPDATE users SET fails = 0 WHERE id = ?").bind(row.id).run();
    return [row, null];
  }
  const fails = row.fails + 1, locked = fails >= MAX_FAILS;
  await env.DB.prepare("UPDATE users SET fails = ?, locked_until = ? WHERE id = ?").bind(locked ? 0 : fails, locked ? now() + LOCK_SECONDS : 0, row.id).run();
  return [row, fail("The password is wrong.", 401)];
}
async function changePassword(req, env, user) {
  const body = await req.json();
  const [, wrong] = await checkPassword(env, user, body.old);
  if (wrong) return wrong;
  const next = String(body.password || "").slice(0, 200);
  if (next.length < 8) return fail("Use at least 8 characters for the password.");
  if (next.toLowerCase().includes(user.username)) return fail("The password cannot contain the username.");
  const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
  const token = cookieOf(req);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET salt = ?, hash = ? WHERE id = ?").bind(salt, await hashPassword(next, salt), user.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND hash != ?").bind(user.id, await sha(token)), // other devices sign in again
  ]);
  return json({ ok: true });
}
async function deleteAccount(req, env, user) {
  const body = await req.json();
  const [, wrong] = await checkPassword(env, user, body.password);
  if (wrong) return wrong;
  await env.DB.batch(["sessions", "progress", "push_subs", "notifications"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(user.id))
    .concat(social.forget(env, user.id), env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id)));
  return json({ ok: true }, 200, { "set-cookie": `${cookieName(req)}=; ${cookieFlags(req)}; Max-Age=0` });
}

// ---------- push: an empty push wakes the device, which then asks this server, signed in, what to show
const PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;
function vapidPublic(env) {
  const j = JSON.parse(env.VAPID_JWK);
  const fromU = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return b64u(new Uint8Array([4, ...fromU(j.x), ...fromU(j.y)]));
}
async function vapidHeader(env, endpoint) {
  const key = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o) => b64u(enc.encode(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: now() + 12 * 3600, sub: env.APP_ORIGIN })}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(body)));
  return `vapid t=${body}.${b64u(sig)}, k=${vapidPublic(env)}`;
}
async function pushTo(env, userId) {
  if (!env.VAPID_JWK) return 0;
  const { results } = await env.DB.prepare("SELECT id, endpoint FROM push_subs WHERE user_id = ?").bind(userId).all();
  let sent = 0;
  await Promise.all(results.map(async (r) => {
    try {
      const out = await fetch(r.endpoint, { method: "POST", headers: { authorization: await vapidHeader(env, r.endpoint), ttl: "21600", urgency: "normal", "content-length": "0" } });
      if (out.status === 404 || out.status === 410) await env.DB.prepare("DELETE FROM push_subs WHERE id = ?").bind(r.id).run();
      else if (out.ok) sent++;
    } catch (e) { console.error("push failed", e.message); }
  }));
  return sent;
}
async function remember(env, userId, n, day) {
  const put = await env.DB.prepare("INSERT INTO notifications (user_id, kind, day, title, body, place, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, kind, day) DO NOTHING")
    .bind(userId, n.kind, day, n.title.slice(0, 80), n.body.slice(0, 300), n.place, now()).run();
  return put.meta.changes > 0;
}
const H = { json, fail, now, pushTo, remember: (...a) => remember(...a) };
async function cron(env, date = new Date()) {
  await social.closeWeeks(H, env, date);
  const { results } = await env.DB.prepare("SELECT p.user_id, p.data FROM progress p WHERE p.user_id IN (SELECT DISTINCT user_id FROM push_subs)").all();
  let sent = 0, scores = null, ranks = null;
  for (const r of results) {
    let st;
    try { st = JSON.parse(r.data); } catch { continue; }
    const d = decide(st, date);
    if (!d) continue;
    const day = localParts(date, safeZone(st.settings?.tz)).day;
    if (await env.DB.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND kind = ? AND day = ?").bind(r.user_id, d.kind, day).first()) continue;
    // what the templates may mention, fetched only for a learner who gets a reminder now
    if (!scores) {
      const { results: rows } = await env.DB.prepare("SELECT tpl, probs, reward FROM sends WHERE at > ? ORDER BY id DESC LIMIT 20000").bind(now() - 30 * 86400).all();
      scores = scoreTemplates(rows.map((x) => ({ tpl: x.tpl, reward: x.reward, probs: JSON.parse(x.probs) })));
      ranks = await social.leagueRanks(env, date);
    }
    d.v.league = ranks[r.user_id] || null;
    if (d.kind === "away") d.v.friendsToday = await social.friendsToday(env, r.user_id, date);
    const { results: seen } = await env.DB.prepare("SELECT tpl, MAX(at) AS at FROM sends WHERE user_id = ? GROUP BY tpl").bind(r.user_id).all();
    const n = compose(d, scores, Object.fromEntries(seen.map((x) => [x.tpl, (now() - x.at) / 86400])));
    if (!await remember(env, r.user_id, n, day)) continue;
    await env.DB.prepare("INSERT INTO sends (user_id, tpl, probs, at) VALUES (?, ?, ?, ?)").bind(r.user_id, n.tpl, JSON.stringify(n.odds), now()).run();
    sent += await pushTo(env, r.user_id);
  }
  await env.DB.prepare("DELETE FROM notifications WHERE at < ?").bind(now() - 30 * 86400).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(now()).run();
  await env.DB.prepare("DELETE FROM sends WHERE at < ?").bind(now() - 60 * 86400).run();
  await env.DB.prepare("DELETE FROM login_ip WHERE since < ?").bind(now() - IP_WINDOW).run();
  return sent;
}
function safeZone(tz) { try { new Intl.DateTimeFormat("en-CA", { timeZone: tz }); return tz; } catch { return "UTC"; } }

// ---------- routes
async function api(req, env) {
  const url = new URL(req.url), p = url.pathname, m = req.method;
  // a form on another site cannot send JSON without a preflight, which is refused
  if (m !== "GET" && !(req.headers.get("content-type") || "").startsWith("application/json")) return fail("Bad request.", 415);
  if (p === "/api/signup" && m === "POST") return signup(req, env);
  if (p === "/api/login" && m === "POST") return login(req, env);
  const user = await userOf(req, env);
  if (p === "/api/logout" && m === "POST") {
    const token = cookieOf(req);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await sha(token)).run();
    return json({ ok: true }, 200, { "set-cookie": `${cookieName(req)}=; ${cookieFlags(req)}; Max-Age=0` });
  }
  if (p === "/api/push/key" && m === "GET") return env.VAPID_JWK ? json({ key: vapidPublic(env) }) : fail("Reminders are not set up yet.", 503);
  if (!user) return fail("Sign in first.", 401);
  const res = await signedIn(req, env, user, url, p, m);
  if (user.renew) res.headers.append("set-cookie", user.renew);
  return res;
}
async function signedIn(req, env, user, url, p, m) {
  if (p === "/api/me" && m === "GET") {
    // one round trip; the document only when it changed since the browser's last sync
    const since = Math.max(0, +url.searchParams.get("since") || 0);
    const [prog, subs, soc] = await env.DB.batch([
      env.DB.prepare("SELECT updated, CASE WHEN updated > ? THEN data END AS data FROM progress WHERE user_id = ?").bind(since, user.id),
      env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?").bind(user.id),
      env.DB.prepare("SELECT public FROM social WHERE user_id = ?").bind(user.id),
    ]);
    const row = prog.results[0], s = soc.results[0];
    const out = { username: user.username, updated: row ? row.updated : 0, devices: subs.results[0].n, public: s ? !!s.public : true };
    if (!row) out.data = null; else if (row.data !== null) out.data = JSON.parse(row.data);
    return json(out);
  }
  if (p === "/api/progress" && m === "PUT") {
    const body = await req.json();
    const data = cleanData(body.data);
    if (data === null) return fail("That progress could not be saved.");
    const updated = Date.now();
    const old = await env.DB.prepare("SELECT data FROM progress WHERE user_id = ?").bind(user.id).first();
    const before = old ? JSON.parse(old.data) : {}, after = JSON.parse(data);
    // the league and the reminder statistics never stand in the way of saving progress
    try { await social.recordXp(env, user.id, before, after); await social.rewardSends(env, user.id, before, after, now()); } catch (e) { console.error("league", e.message); }
    await env.DB.prepare("INSERT INTO progress (user_id, data, updated) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated = excluded.updated").bind(user.id, data, updated).run();
    return json({ updated });
  }
  if (p === "/api/password" && m === "POST") return changePassword(req, env, user);
  if (p === "/api/account/delete" && m === "POST") return deleteAccount(req, env, user);
  if (p === "/api/push" && m === "POST") {
    const { endpoint } = await req.json();
    if (typeof endpoint !== "string" || endpoint.length > 1000 || !(PUSH_HOSTS.test(endpoint) || (env.PUSH_TEST_PREFIX && endpoint.startsWith(env.PUSH_TEST_PREFIX)))) return fail("That device cannot get reminders.");
    await env.DB.batch([
      env.DB.prepare("INSERT OR REPLACE INTO push_subs (id, user_id, endpoint, created) VALUES (?, ?, ?, ?)").bind(await sha(endpoint), user.id, endpoint, now()),
      env.DB.prepare("DELETE FROM push_subs WHERE user_id = ? AND id NOT IN (SELECT id FROM push_subs WHERE user_id = ? ORDER BY created DESC LIMIT 10)").bind(user.id, user.id),
    ]);
    return json({ ok: true });
  }
  if (p === "/api/push" && m === "DELETE") {
    const { endpoint } = await req.json();
    await env.DB.prepare("DELETE FROM push_subs WHERE user_id = ? AND id = ?").bind(user.id, await sha(String(endpoint || ""))).run();
    return json({ ok: true });
  }
  if (p === "/api/push/test" && m === "POST") {
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND kind LIKE 'test-%' AND at > ?").bind(user.id, now() - 3600).first();
    if (recent.n >= 5) return fail("Five tests an hour at most. Try again later.", 429);
    const n = { kind: "test-" + hex(4), title: "Reminders are on", body: "This is how a reminder looks. You get one at the time you chose.", place: "me" };
    await remember(env, user.id, n, "test");
    return json({ sent: await pushTo(env, user.id) });
  }
  if (p === "/api/league" && m === "GET") return social.league(H, env, user);
  if (p === "/api/friends" && m === "GET") return social.friends(H, env, user);
  if (p === "/api/friends" && m === "POST") return social.ask(H, env, user, await req.json());
  if (p === "/api/friends/accept" && m === "POST") return social.accept(H, env, user, await req.json());
  if (p === "/api/friends" && m === "DELETE") return social.unfriend(H, env, user, await req.json());
  if (p === "/api/friends/nudge" && m === "POST") return social.nudge(H, env, user, await req.json());
  if (p === "/api/social" && m === "POST") return social.setPublic(H, env, user, await req.json());
  if (p === "/api/notifications/latest" && m === "GET") {
    const n = await env.DB.prepare("SELECT title, body, place, kind FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1").bind(user.id).first();
    return json(n ? { title: n.title, body: n.body, place: n.place, tag: n.kind.startsWith("test") ? "test" : n.kind } : {});
  }
  return fail("Not found.", 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await api(req, env);
    } catch (e) {
      console.error(e.stack || e.message);
      return fail(e instanceof SyntaxError ? "Bad request." : "Something went wrong. Try again.", e instanceof SyntaxError ? 400 : 500);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cron(env, new Date(event.scheduledTime)));
  },
};
export { cron };
