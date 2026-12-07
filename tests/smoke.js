// node tests/smoke.js [url] [shots dir]: plays the app in Chromium against a running server (default: wrangler dev on
// :8787). A guest lesson, signup that keeps the guest's progress, the unit test gate, a jump test, reminder settings,
// sign out, then sign in from a fresh browser to confirm the account holds it all. Fails on any page error.
const { chromium } = require("playwright");

// the right answer for the question on screen, read from the app's own state
async function answer(p, right = true) {
  return p.evaluate((right) => {
    const L = self.LU.lesson(); if (!L || L.end) return "none";
    const q = L.q[L.i], W = self.LU.W, click = (sel) => document.querySelector(sel)?.click();
    if (L.checked || q.type === "intro" || q.type === "tip") { click(".lfoot .primary"); return q.type; }
    if (q.type === "speak") { click('[data-act="nospeak"]'); return "speak"; }
    if (q.type === "match") { for (const w of q.l) { click(`.opt[data-act="m:l:${w}"]`); click(`.opt[data-act="m:r:${w}"]`); } click(".lfoot .primary"); return "match"; }
    if (q.type === "build") { const order = right ? q.s.zh : [q.s.extra]; for (const w of order) { const i = q.tiles.findIndex((t, k) => t === w && !L.built.includes(k)); click(`.tile[data-act="build:${i}"]`); } click(".lfoot .primary"); return "build"; }
    let i = q.type === "tone" ? self.LU.toneOf(W[q.h].p) - 1 : q.opts.indexOf(q.h);
    if (!right) i = (i + 1) % 4;
    click(`.opt[data-act="pick:${i}"]`); click(".lfoot .primary"); return q.type;
  }, right);
}
const play = async (p, wrongAt = -1) => { for (let n = 0; n < 90; n++) { const L = await p.evaluate(() => { const L = self.LU.lesson(); return L && !L.end && { checked: L.checked, type: L.q[L.i].type }; }); if (!L) break; await answer(p, !(n >= wrongAt && wrongAt >= 0 && !L.checked && ["meaning", "hanzi"].includes(L.type) && (wrongAt = -1, true))); } return p.evaluate(() => self.LU.lesson()?.end); };
const state = (p) => p.evaluate(() => JSON.parse(JSON.stringify(self.LU.state())));

(async () => {
  const url = process.argv[2] || "http://127.0.0.1:8787/", dir = process.argv[3];
  const user = "t" + Date.now().toString(36), pass = "smoke-" + Math.random().toString(36).slice(2, 12);
  const b = await chromium.launch(), errs = [];
  const open = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(e.message));
    p.on("console", (m) => m.type() === "error" && !/fonts\.g|net::ERR|status of (401|404|409)/.test(m.text()) && errs.push(m.text()));
    return p;
  };
  let shotN = 0;
  const shot = async (p, n) => dir && p.screenshot({ path: `${dir}/${String(++shotN).padStart(2, "0")}-${n}.png` });
  const fail = (m) => { console.error("FAIL", m, errs); process.exit(1); };
  const wide = async (p, where) => { const w = await p.evaluate(() => document.documentElement.scrollWidth); if (w > 390) fail(`${where}: page ${w}px wide`); };

  // 1. a guest's first lesson, one answer wrong on purpose
  let p = await open();
  await p.goto(url);
  await p.waitForSelector('[data-act="ob:1"]'); await shot(p, "welcome");
  await p.click('[data-act="ob:1"]'); await p.click('[data-act="obtrack:finance"]');
  await p.click('[data-act="ob:2"]'); await p.click('[data-act="obgoal:20"]'); await shot(p, "goal");
  await p.click('[data-act="obstart"]');
  if (await play(p, 3) !== "done") fail("first lesson did not finish");
  await shot(p, "lesson-done");
  if (!await p.$('[data-act="keep"]')) fail("no Save My Progress on a guest's end screen");

  // 2. signup carries the guest's progress into the account
  await p.click('[data-act="keep"]');
  await p.waitForSelector("#authform"); await shot(p, "signup");
  await p.fill("#username", user); await p.fill("#password", pass); await p.click('#authform [type="submit"]');
  await p.waitForSelector("#tabs:not([hidden])");
  const me = await p.evaluate(() => fetch("/api/me").then((r) => r.json()));
  if (me.username !== user || !me.data.done || !me.data.done.f1l0) fail("signup lost the guest lesson: " + JSON.stringify(me).slice(0, 200));

  // 3. unit test gate: finish Unit 1's lessons, Unit 2 stays shut until the test passes
  for (let n = 0; n < 6; n++) {
    const nx = await p.evaluate(() => { const x = self.LU.nextStep(); return x && x.kind; });
    if (nx !== "lesson") break;
    await p.click(".node.next"); if (await play(p) !== "done") fail("a Unit 1 lesson did not finish");
    await p.click('.lfoot [data-act="quit"]');
  }
  const gate = await p.evaluate(() => ({ next: self.LU.nextStep(), card: !!document.querySelector(".gate"), u2: document.querySelector('.node[data-act^="lesson:f2"], .node[aria-label*="locked"]')?.dataset.act, sum: self.LU.state().summary }));
  if (!gate.next || gate.next.kind !== "test" || !gate.card) fail("no unit test gate: " + JSON.stringify(gate));
  if (gate.sum.test !== "The Unit 1 test") fail("summary does not name the pending test: " + JSON.stringify(gate.sum));
  await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, "gate");
  await p.click(".gate .primary"); await shot(p, "test-q");
  if (await play(p) !== "done") fail("unit test did not finish");
  await shot(p, "test-passed");
  await p.click('.lfoot [data-act="quit"]');
  const after = await state(p);
  if (!after.tested.f1 || after.tested.f1 < 8) fail("test pass not recorded: " + JSON.stringify(after.tested));
  if (await p.evaluate(() => self.LU.nextStep().l.id) !== "f2l0") fail("Unit 2 did not open");

  // 4. jump ahead to Unit 4
  await p.click('[data-act="jump:f4"]');
  if (await play(p) !== "done") fail("jump test did not finish");
  await p.click('.lfoot [data-act="quit"]');
  const jumped = await state(p);
  if (!jumped.tested.f3 || !jumped.done.f4l0) fail("jump did not stamp the units before it: " + JSON.stringify(jumped.tested));
  await wide(p, "learn"); await shot(p, "learn");

  // 5. every tab; reminder settings sync to the account
  for (const t of ["review", "league", "progress", "me"]) { await p.click(`#tabs .pill > button[data-tab="${t}"]`); await wide(p, t); await shot(p, t); }
  const friend = "f" + Date.now().toString(36);
  const ctx2 = await b.newContext(), q2 = await ctx2.newPage();
  await q2.goto(url);
  const post = (pg, path, body, method = "POST") => pg.evaluate(([path, body, method]) => fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) })), [path, body, method]);
  if ((await post(q2, "/api/signup", { username: friend, password: pass + "x" })).status !== 200) fail("second learner sign-up");
  const ghost = await post(p, "/api/friends", { username: "nobody_" + Date.now() });
  if (ghost.status !== 404) fail("friend request to a missing name: " + ghost.status);
  if ((await post(q2, "/api/friends", { username: user })).status !== "asked") fail("friend request not sent");
  await p.evaluate(() => self.STORE.push()); // the save waits 1.2 s for more changes; send it now
  await p.click('#tabs .pill > button[data-tab="league"]');
  await p.evaluate(() => self.LU.reloadSocial());
  await p.waitForSelector('.tiercard');
  const lg = await p.evaluate(() => fetch("/api/league").then((r) => r.json()));
  if (!lg.joined || !lg.members.some((m) => m.me && m.xp > 0)) fail("not in this week's league: " + JSON.stringify(lg).slice(0, 300));
  await shot(p, "league");
  await p.click('[data-act="seg:friends"]');
  await p.waitForSelector(`[data-act="accept:${friend}"]`); await shot(p, "friend-request");
  await p.click(`[data-act="accept:${friend}"]`);
  await p.waitForSelector(`[data-act="nudge:${friend}"]`);
  await p.click(`[data-act="nudge:${friend}"]`);
  await p.waitForFunction((f) => document.querySelector(`[data-act="nudge:${f}"]`)?.textContent === "Nudged", friend); await shot(p, "friends");
  const nudged = await q2.evaluate(() => fetch("/api/notifications/latest").then((r) => r.json()));
  if (!nudged.title || !nudged.title.includes(user)) fail("nudge did not reach the friend: " + JSON.stringify(nudged));
  if ((await post(p, "/api/friends/nudge", { username: friend })).status !== 409) fail("a second nudge the same day went through");
  await post(q2, "/api/social", { public: false });
  if ((await post(p, "/api/friends", { username: friend + "zz" })).status !== 404) fail("lookup of a hidden or missing learner differs");
  await post(q2, "/api/account/delete", { password: pass + "x" });
  await ctx2.close();

  await p.evaluate(async () => { self.STORE.st.settings.remind = true; self.STORE.save(); });
  await p.click('#tabs .pill > button[data-tab="me"]');
  await p.click('[data-act="smart"]');
  await p.fill("#remindtime", "07:45"); await p.dispatchEvent("#remindtime", "change");
  await p.click('[data-act="notify:weekly"]');
  await shot(p, "reminders");
  await p.evaluate(() => self.STORE.push());
  await p.click('[data-act="logout"]');
  await p.waitForSelector('[data-act="ob:1"]');
  if (await p.evaluate(() => Object.keys(self.LU.state().done).length)) fail("sign out left progress on the device");
  await p.close();

  // 6. a fresh browser signs in and gets everything back
  p = await open();
  await p.goto(url);
  await p.click('[data-act="auth:login"]');
  await p.fill("#username", user); await p.fill("#password", "wrong-password"); await p.click('#authform [type="submit"]');
  await p.waitForSelector("#autherr:not([hidden])"); await shot(p, "login-wrong");
  await p.fill("#password", pass); await p.click('#authform [type="submit"]');
  await p.waitForSelector("#tabs:not([hidden])");
  const back = await state(p);
  if (!back.done.f4l0 || back.tested.f1 < 8 || back.settings.time !== "07:45" || back.settings.notify.weekly !== false || back.settings.smart !== false) fail("sign in did not restore: " + JSON.stringify({ done: back.done, s: back.settings }));
  await shot(p, "signed-in");

  // 7. account removal needs the password
  await p.click('#tabs .pill > button[data-tab="me"]'); await p.click('[data-act="del"]');
  await p.fill("#delpw", pass); await p.click('#delform [type="submit"]');
  await p.waitForSelector('[data-act="ob:1"]');
  const gone = await p.evaluate(() => fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "x", password: "y" }) }).then((r) => r.status));
  if (gone !== 401) fail("login endpoint after delete: " + gone);

  if (errs.length) fail("page errors");
  console.log(`smoke OK: ${user} signed up with guest progress, gate held, test passed, jump stamped, settings synced, restored on a fresh browser, deleted`);
  await b.close();
})();
