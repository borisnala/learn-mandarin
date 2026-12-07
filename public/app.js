// Learn Mandarin: pages, the lesson engine, reminders and the account screens. State and sync are in store.js.
// Mechanics and their sources are in README.md ("Why it works").
"use strict";
{
const S = self.STORE;
const { WORDS, TRACKS } = self.COURSE;
const W = {};
WORDS.forEach(([h, p, e]) => { W[h] = { h, p, e }; });
const LESSONS = {};
Object.entries(TRACKS).forEach(([k, tr]) => {
  LESSONS[k] = [];
  tr.units.forEach((u, ui) => u.lessons.forEach((l, li) => LESSONS[k].push({ ...l, id: `${u.id}l${li}`, unit: u, ui, li, track: k, glyph: l.w[0][0] })));
});
let st = S.st;

// ---------- dates, on the learner's own calendar
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => ymd(new Date());
const dayOff = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);
const DAY = 864e5;

// ---------- pinyin
const MARK = { a: "āáǎà", e: "ēéěè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", "ü": "ǖǘǚǜ" };
const plain = (p) => [...p].map((c) => { for (const [v, m] of Object.entries(MARK)) if (m.includes(c)) return v; return c; }).join("");
const toneOf = (p) => { for (const c of p) for (const m of Object.values(MARK)) { const k = m.indexOf(c); if (k >= 0) return k + 1; } return 0; };
const markTone = (base, t) => {
  let i = base.indexOf("a"); if (i < 0) i = base.indexOf("e"); if (i < 0) i = base.indexOf("ou");
  if (i < 0) for (let k = base.length - 1; k >= 0; k--) if ("iouü".includes(base[k])) { i = k; break; }
  return base.slice(0, i) + MARK[base[i]][t - 1] + base.slice(i + 1);
};

// ---------- progress: the road, with a unit test closing each unit
const xpToday = () => st.xp[today()] || 0;
const lessonsToday = () => st.lessons[today()] || 0;
const streakNow = () => (st.last === today() || st.last === dayOff(1)) ? st.streak : 0;
const track = () => TRACKS[st.track];
const lessons = () => LESSONS[st.track];
const unitOpen = (ui) => ui === 0 || !!st.tested[track().units[ui - 1].id];
// the next step on the road: a lesson, or the test of a unit whose lessons are all done
function nextStep() {
  for (const [ui, u] of track().units.entries()) {
    if (!unitOpen(ui)) return null;
    const l = lessons().find((x) => x.ui === ui && !st.done[x.id]);
    if (l) return { kind: "lesson", l, ui };
    if (!st.tested[u.id]) return { kind: "test", u, ui };
  }
  return null;
}
function summary() {
  const out = {}, week = [0, 1, 2, 3, 4, 5, 6].map(dayOff);
  for (const [k, tr] of Object.entries(TRACKS)) {
    const ui = tr.units.findIndex((u, i) => LESSONS[k].filter((l) => l.ui === i).every((l) => st.done[l.id]) && !st.tested[u.id]);
    if (ui >= 0 && (k === st.track || !out.test)) out.test = `The Unit ${ui + 1} test${k === st.track ? "" : ` in ${tr.short}`}`;
  }
  const n = nextStep();
  if (n && n.kind === "lesson") out.next = n.l.t;
  out.week_xp = week.reduce((a, d) => a + (st.xp[d] || 0), 0);
  out.week_days = week.filter((d) => st.xp[d]).length;
  // the minute the learner usually starts, from the last 7 days they practised (the median, so one odd day does not move it)
  const mins = Object.values(st.times).slice(-7).sort((a, b) => a - b);
  if (mins.length >= 2) out.usual = mins[Math.floor(mins.length / 2)];
  out.installed = !!st.installed;
  return out;
}
const save = () => S.save(summary);

// ---------- spaced review: half-life regression (Settles and Meeder 2016)
const recall = (h) => { const r = st.words[h]; return r ? Math.pow(2, -((Date.now() - r.t) / DAY) / r.h) : 0; };
const seen = () => Object.keys(st.words);
const dueWords = () => seen().filter((h) => recall(h) < .5).sort((a, b) => recall(a) - recall(b));
const level = (p) => p >= .9 ? 5 : p >= .75 ? 4 : p >= .6 ? 3 : p >= .45 ? 2 : 1;
function learn(h, ok) {
  const old = st.words[h], p = old ? recall(h) : 1, r = old ? { ...old } : { h: 1, t: Date.now(), n: 0, r: 0 };
  r.n++;
  if (ok) { r.r++; r.h = Math.min(365, r.h * (p < .5 ? 2.6 : 2)); } // remembered after a long gap: a stronger memory than thought
  else r.h = Math.max(.2, r.h * .45);
  r.t = Date.now();
  st.words[h] = r;
}

// ---------- streak freezes and daily quests
function keepStreak() {
  if (!st.last || st.last === today() || !st.streak) return;
  const missed = daysBetween(st.last, today()) - 1;
  if (missed < 1 || st.freezes < missed) return;
  for (let n = missed; n >= 1; n--) st.frozen.push(dayOff(n));
  st.freezes -= missed; st.last = dayOff(1); save();
  setTimeout(() => toast(missed > 1 ? `${missed} streak freezes kept your ${st.streak} day streak` : `A streak freeze kept your ${st.streak} day streak`), 400);
}
const questDay = () => { if (st.quests.day !== today()) st.quests = { day: today(), combo: 0, claimed: false }; return st.quests; };
const QUESTS = () => [
  { label: `Earn ${st.goal} XP`, now: xpToday(), need: st.goal, icon: "xp" },
  { label: "Finish 2 lessons", now: lessonsToday(), need: 2, icon: "learn" },
  { label: "Get 5 right in a row", now: questDay().combo, need: 5, icon: "fire" }];
function claimQuests() {
  const q = questDay();
  if (q.claimed || !QUESTS().every((x) => x.now >= x.need)) return "";
  q.claimed = true;
  if (st.freezes < 2) { st.freezes++; return "All quests done. You earned a streak freeze."; }
  st.boost = Date.now() + 15 * 60000;
  return "All quests done. Double XP for the next 15 minutes.";
}

// ---------- sound, voice, touch, toast
let actx = null;
function sfx(kind) {
  if (!st.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === "ok" ? [[660, 0], [880, .09]] : kind === "bad" ? [[196, 0], [165, .1]] : [[523, 0], [659, .1], [784, .2], [1047, .3]];
    for (const [f, at] of notes) {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + at;
      o.type = kind === "bad" ? "triangle" : "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.18, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .22);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + .25);
    }
  } catch (e) { /* colours still show the result */ }
  try { navigator.vibrate?.(kind === "bad" ? [30, 40, 30] : 12); } catch (e) {}
}
// The voice. Normal: the whole text at learning speed. Slow: a word at half speed, a sentence one word at a time
// with a pause between, so each word keeps its own tones (a syllable on its own would lose tone changes like 你好).
// Words of a sentence travel as "我|是|学生". The Chinese voice loads late in some browsers, so it is looked up again.
let zhVoice = null, sayRun = 0, saying = [];
const findVoice = () => { try { const vs = speechSynthesis.getVoices(); zhVoice = vs.find((x) => /^zh[-_](CN|Hans)/i.test(x.lang)) || vs.find((x) => /^(zh|cmn)/i.test(x.lang) && !/HK|TW|yue/i.test(x.lang)) || null; } catch (e) {} };
function say(text, slow) {
  if (!st.sound || !("speechSynthesis" in window)) return;
  try {
    if (!zhVoice) findVoice();
    const run = ++sayRun, words = String(text).split("|").filter(Boolean);
    const parts = slow && words.length > 1 ? words : [words.join("")];
    const speak = (i) => {
      if (run !== sayRun || i >= parts.length) return;
      const u = new SpeechSynthesisUtterance(parts[i]);
      u.lang = "zh-CN"; u.rate = slow ? (parts.length > 1 ? .6 : .5) : .85; if (zhVoice) u.voice = zhVoice;
      u.onend = () => setTimeout(() => speak(i + 1), 320);
      saying = [u]; // a reference, or some browsers drop the utterance before onend
      speechSynthesis.speak(u);
    };
    const busy = speechSynthesis.speaking || speechSynthesis.pending;
    speechSynthesis.cancel();
    // Safari drops a speak() that follows cancel() at once; a first tap still speaks inside the tap
    if (busy) setTimeout(() => speak(0), 80); else speak(0);
  } catch (e) {}
}
let toastTimer = 0;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- icons
const I = {
  learn: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l9 5-9 5-9-5zm-6 8.2l6 3.3 6-3.3V15c0 2-2.7 4-6 4s-6-2-6-4z"/></svg>',
  review: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 4a8 8 0 017.7 5.8l1.8-.9.6 5.3-4.7-2.4 1.6-.8A6 6 0 106 12H4a8 8 0 018-8zm-1 4h2v4.4l3 1.8-1 1.7-4-2.4z"/></svg>',
  progress: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 20V11h3v9zm6.5 0V4h3v16zM17 20v-6h3v6z"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 2c-4.4 0-8 2.2-8 5v2h16v-2c0-2.8-3.6-5-8-5z"/></svg>',
  fire: '<svg viewBox="0 0 24 24" fill="#ff7a00"><path d="M12 2c1 4 5 5.5 5 11a5 5 0 01-10 0c0-2.4 1.2-4 2.4-5 .1 1.6.8 2.7 1.9 3.2C11 8.6 11 5 12 2z"/></svg>',
  fireOff: '<svg viewBox="0 0 24 24" fill="currentColor" opacity=".5"><path d="M12 2c1 4 5 5.5 5 11a5 5 0 01-10 0c0-2.4 1.2-4 2.4-5 .1 1.6.8 2.7 1.9 3.2C11 8.6 11 5 12 2z"/></svg>',
  xp: '<svg viewBox="0 0 24 24" fill="#f2a900"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>',
  ice: '<svg viewBox="0 0 24 24" fill="none" stroke="#1a7fd4" stroke-width="2.2" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 2 3-2M9 20l3-2 3 2"/></svg>',
  heart: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 21l-1.4-1.3C5.4 15 2 12 2 8.3 2 5.3 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.3 22 8.3c0 3.7-3.4 6.7-8.6 11.4z"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  speak: '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M4 9h4l5-4v14l-5-4H4zm12.5-1.5a6 6 0 010 9l-1.4-1.4a4 4 0 000-6.2zm2.8-2.8a10 10 0 010 14.6l-1.4-1.4a8 8 0 000-11.8z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M7 10V8a5 5 0 0110 0v2h1v11H6V10zm2 0h6V8a3 3 0 00-6 0z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  league: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 3h10v2h3v3a4 4 0 01-4 4h-.3A5 5 0 0113 14.9V17h3v4H8v-4h3v-2.1A5 5 0 018.3 12H8a4 4 0 01-4-4V5h3zm0 4H6v1a2 2 0 001 1.7zm10 0v2.7A2 2 0 0018 8V7z"/></svg>',
  slow: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M3 9h3.5L11 5v14l-4.5-4H3z"/><path d="M14.5 9.5a3.5 3.5 0 010 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M12 14a3 3 0 003-3V5a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.9V21h2v-3.1A7 7 0 0019 11z"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 00-1 1v8a1 1 0 001 1h14a1 1 0 001-1v-8a1 1 0 00-1-1h-1"/></svg>',
  plusbox: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 22a2.5 2.5 0 002.4-2h-4.8A2.5 2.5 0 0012 22zm7-5.5l-1.5-2V10a5.5 5.5 0 00-4.2-5.3V4a1.3 1.3 0 10-2.6 0v.7A5.5 5.5 0 006.5 10v4.5L5 16.5V18h14z"/></svg>'
};

// ---------- pages
const app = document.getElementById("app"), tabs = document.getElementById("tabs"), box = document.getElementById("lesson");
const TABS = [["learn", "Learn"], ["review", "Review"], ["league", "League"], ["progress", "Progress"], ["me", "Profile"]];
let tab = (location.hash || "#learn").slice(1);
if (!TABS.some(([k]) => k === tab)) tab = "learn";
let segFrom = -1, glide = false, ob = 0, auth = null, pwOpen = false, delOpen = false, armed = 0;
const go = (t) => { if (t === tab) return app.scrollTo({ top: 0, behavior: "smooth" }); tab = t; history.replaceState(null, "", "#" + t); render(); };
// Where each page was left: a tab, and on Learn each course on its own. Coming back to a tab lands there. Choosing a
// course lands on where the learner is in it, its next lesson, and so does Learn after a lesson ends (the road moved on).
const place = {};
let shown = "";
const viewKey = () => (auth ? "auth" : !st.onboarded ? "welcome" : tab === "learn" ? `learn:${st.track}` : tab === "league" ? `league:${social.seg}` : tab);
const forget = (k) => { if (k) delete place[k]; else for (const x of Object.keys(place)) delete place[x]; };
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function land(k, glide) {
  if (place[k] != null) return app.scrollTo(0, place[k]);
  const n = k.startsWith("learn:") && (app.querySelector(".node.next") || [...app.querySelectorAll(".node.done")].pop());
  if (!n) return app.scrollTo(0, 0);
  const r = n.getBoundingClientRect();
  app.scrollTo({ top: Math.max(0, r.top + r.height / 2 + app.scrollTop - app.clientHeight * .55), behavior: glide && !calm() ? "smooth" : "auto" });
}

function head(title) {
  const s = streakNow();
  return `<div class="top"><h1>${title}</h1><div class="chips"><span class="chip ${s ? "" : "cold"}" title="Day streak">${s ? I.fire : I.fireOff}${s}</span>${st.freezes ? `<span class="chip" title="Streak freezes">${I.ice}${st.freezes}</span>` : ""}<span class="chip ${Date.now() < st.boost ? "boost" : ""}" title="${Date.now() < st.boost ? "Double XP is on" : "XP today"}">${I.xp}${Date.now() < st.boost ? "2× " : ""}${xpToday()}</span></div></div>`;
}
function ring(v, max) {
  const r = 26, c = 2 * Math.PI * r, f = Math.min(1, v / max);
  return `<svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--tray)" stroke-width="8"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="${f >= 1 ? "var(--jade)" : "var(--gold)"}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="15" font-weight="700" fill="var(--ink)">${Math.round(f * 100)}%</text></svg>`;
}
function welcome() {
  const steps = `<div class="steps">${[0, 1, 2].map((n) => `<i class="${n <= ob ? "on" : ""}"></i>`).join("")}</div>`;
  if (ob === 0) return `<div class="hero"><img class="logo" src="/icon-512.png" alt="" width="132" height="132"><h1>Learn Mandarin</h1><p class="muted" style="max-width:360px">A few minutes a day. Short lessons, a streak to keep, and words that come back right before you would forget them.</p></div>
    <div class="sec"><button class="primary" data-act="ob:1">Get Started</button><button class="ghost" data-act="auth:login">I Have an Account</button></div>`;
  if (ob === 1) return `${steps}<h1>What do you want to learn?</h1><div class="sec">${Object.entries(TRACKS).map(([k, tr]) => `<button class="choice ${st.track === k ? "on" : ""}" data-act="obtrack:${k}"><span class="hz" style="background:${tr.units[0].color}">${tr.units[0].hz[0]}</span><span class="stack grow"><strong>${tr.name}</strong><span class="muted">${tr.blurb}</span></span></button>`).join("")}</div><button class="primary" data-act="ob:2">Continue</button>`;
  const goals = [[10, "Casual", "1 lesson, about 3 minutes"], [20, "Regular", "2 lessons, about 6 minutes"], [30, "Serious", "3 lessons, about 10 minutes"], [50, "Intense", "5 lessons, about 15 minutes"]];
  return `${steps}<h1>Pick a daily goal</h1><div class="sec">${goals.map(([g, n, d]) => `<button class="choice ${st.goal === g ? "on" : ""}" data-act="obgoal:${g}"><span class="stack grow"><strong>${n}</strong><span class="muted">${d}</span></span><strong>${g} XP</strong></button>`).join("")}</div>
    <p class="note">One lesson a day keeps the streak. The goal is extra. Both change any time in Profile.</p><button class="primary" data-act="obstart">Start the First Lesson</button>`;
}
function authPage() {
  const up = auth === "signup";
  return `<div class="top"><button class="x" data-act="authclose" aria-label="Back">${I.close}</button></div>
    <h1>${up ? "Save your progress" : "Sign in"}</h1>
    <p class="muted">${up ? "An account keeps your streak and words on every device, and lets the app remind you." : "Your progress on this device merges into your account."}</p>
    <form class="sec" id="authform" novalidate>
      <label class="field"><span class="small">Username</span><input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="24" required></label>
      <label class="field"><span class="small">Password</span><input id="password" name="password" type="password" autocomplete="${up ? "new-password" : "current-password"}" minlength="8" maxlength="200" required></label>
      ${up ? '<p class="note">3 to 24 letters, digits, dots or underscores. A password of at least 8 characters.</p>' : ""}
      <p class="error" id="autherr" role="alert" hidden></p>
      <button class="primary" type="submit">${up ? "Create Account" : "Sign In"}</button>
    </form>
    <button class="ghost" data-act="auth:${up ? "login" : "signup"}">${up ? "I have an account" : "Create an account"}</button>`;
}
function learnPage() {
  const nx = nextStep(), left = Math.max(0, st.goal - xpToday()), ls = lessons();
  const wave = [0, 1, 1.5, 1, 0, -1, -1.5, -1];
  let k = 0;
  const units = track().units.map((u, ui) => {
    const mine = ls.filter((l) => l.ui === ui), open = unitOpen(ui), test = st.tested[u.id];
    const node = (cls, act, label, face, bubble) => `<button class="node ${cls}" style="transform:translateX(${wave[k++ % wave.length] * 46}px)" data-act="${act}" aria-label="${label}">${bubble ? `<span class="bubble">${bubble}</span>` : ""}${face}</button>`;
    const nodes = mine.map((l) => {
      const done = st.done[l.id], isNext = nx && nx.kind === "lesson" && nx.l.id === l.id;
      return node(done ? "done" : isNext ? "next" : "locked", done || isNext ? "lesson:" + l.id : "locked", `${l.t}${done ? ", done" : isNext ? ", start" : ", locked"}`,
        done ? `<div class="seal hz">${l.glyph}</div>` : `<div class="dot hz">${l.glyph}</div>`, isNext ? (ls.some((x) => st.done[x.id]) ? "Start" : "Begin here") : "");
    }).join("");
    const testNext = nx && nx.kind === "test" && nx.u.id === u.id;
    const testNode = node(test ? "done" : testNext ? "next" : "locked", test || testNext ? "test:" + u.id : "locked", `Unit ${ui + 1} test${test ? ", passed" : ""}`,
      test ? `<div class="seal hz gold">考</div>` : `<div class="dot hz">考</div>`, testNext ? "Unit test" : "");
    const doneN = mine.filter((l) => st.done[l.id]).length;
    const sub = test ? `Test passed, ${test} of 10` : !open ? `${mine.length} lessons and a test` : doneN === mine.length ? "Pass the test to open the next unit" : `${doneN} of ${mine.length} lessons`;
    const btn = open ? (doneN === mine.length || test ? `<button class="ubtn" data-act="test:${u.id}">${test ? "Retake Test" : "Take Test"}</button>` : "") : `<button class="ubtn" data-act="jump:${u.id}">Jump Here</button>`;
    return `<section class="sec"><div class="unit ${open ? "" : "closed"}" style="background:${u.color}"><div class="stack grow"><span class="sub">Unit ${ui + 1}</span><h2>${u.title}</h2><span class="sub">${sub}</span></div>${btn}</div><div class="road">${nodes}${testNode}</div></section>`;
  }).join("");
  const quests = QUESTS().map((q) => { const d = q.now >= q.need; return `<div class="quest ${d ? "done" : ""}"><span class="qico">${d ? I.check : I[q.icon]}</span><span class="stack grow"><span class="qlabel">${q.label}</span><span class="meter"><i style="width:${Math.min(100, q.now / q.need * 100)}%"></i></span></span><span class="small num">${Math.min(q.now, q.need)}/${q.need}</span></div>`; }).join("");
  const gate = nx && nx.kind === "test" ? `<div class="card gate"><strong>The Unit ${nx.ui + 1} test opens Unit ${nx.ui + 2}</strong><span class="muted">10 questions, no pinyin. 8 right passes.</span><button class="primary" data-act="test:${nx.u.id}">Take the Test</button></div>` : "";
  const nudge = !S.user && seen().length >= 4 ? `<button class="card nudge" data-act="auth:signup"><span class="qico">${I.bell}</span><span class="stack grow"><strong>Save your progress</strong><span class="muted">Create an account to keep your streak on every device and get reminders.</span></span></button>` : "";
  return `${head("Learn")}
    <div class="trackseg" role="tablist" aria-label="Course" style="--i:${Object.keys(TRACKS).indexOf(st.track)}">${Object.entries(TRACKS).map(([k, tr]) => `<button class="${st.track === k ? "on" : ""}" role="tab" aria-selected="${st.track === k}" data-act="track:${k}">${tr.short}</button>`).join("")}</div>
    ${gate}
    <div class="card"><div class="goal">${ring(xpToday(), st.goal)}<div class="stack grow"><strong>${left ? `${left} XP to today's goal` : "Daily goal reached"}</strong><span class="muted">${nx ? (nx.kind === "test" ? `Next: the Unit ${nx.ui + 1} test` : `Next: ${nx.l.t}`) : `${track().short} course finished`}</span></div></div></div>
    ${nudge}${installCard()}
    <section class="sec"><h2>Daily Quests</h2><div class="card">${quests}<p class="small">${questDay().claimed ? "Done for today. New quests at midnight." : `All three earn a streak freeze. You hold ${st.freezes} of 2.`}</p></div></section>
    ${units}`;
}
function reviewPage() {
  const due = dueWords(), words = seen().sort((a, b) => recall(a) - recall(b));
  const rows = words.map((h) => { const p = recall(h), lv = level(p);
    return `<div class="row word"><button class="wordtap" data-act="say:${h}" aria-label="Play ${W[h].e}"><span class="hz">${h}</span><span class="stack grow"><span>${W[h].e}</span><span class="small">${W[h].p}</span></span>${p < .5 ? '<span class="tag">Due</span>' : ""}<span class="str ${lv <= 2 ? "weak" : ""}" aria-label="Memory ${lv} of 5">${[1, 2, 3, 4, 5].map((n) => `<i class="${lv >= n ? "on" : ""}"></i>`).join("")}</span></button><button class="slowbtn sm" data-act="slow:${h}" aria-label="Play ${W[h].e} slowly">${I.slow}Slow</button></div>`; }).join("");
  return `${head("Review")}
    <div class="card"><strong>${due.length ? `${due.length} word${due.length > 1 ? "s" : ""} due` : words.length ? "Nothing due right now" : "No words yet"}</strong><span class="muted">${due.length ? "These are about to slip. Reviewing now makes them last longer next time." : words.length ? "Each word comes back right before you would forget it. Practise the weakest ones any time." : "Finish a lesson and its words show here."}</span></div>
    ${words.length >= 4 ? `<button class="primary" data-act="review">${due.length ? `Review ${Math.min(10, due.length)} Words` : "Practise Weakest Words"}</button>` : ""}
    ${words.length ? `<section class="sec"><h2>Your Words</h2><div class="group">${rows}</div><p class="note">Tap a word to hear it, or Slow to hear it at half speed. The bars show how likely you are to remember it today.</p></section>` : ""}`;
}
function progressPage() {
  const acc = st.tries ? Math.round(st.right / st.tries * 100) : 0, total = Object.values(st.xp).reduce((a, b) => a + b, 0);
  const week = [6, 5, 4, 3, 2, 1, 0].map((n) => ({ d: dayOff(n), x: st.xp[dayOff(n)] || 0, n }));
  const top = Math.max(st.goal, ...week.map((w) => w.x)), names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const bars = week.map((w) => `<div class="bar ${w.n === 0 ? "today" : w.x >= st.goal ? "hit" : ""}"><span>${w.x || ""}</span><i style="height:${Math.max(4, w.x / top * 100)}%"></i><span>${names[new Date(w.d + "T12:00").getDay()]}</span></div>`).join("");
  const cal = Array.from({ length: 35 }, (_, i) => { const d = dayOff(34 - i), x = st.xp[d] || 0; return `<span class="${st.frozen.includes(d) ? "ice" : x >= st.goal ? "l2" : x ? "l1" : ""}" title="${d}: ${x} XP"></span>`; }).join("");
  const ls = lessons(), doneN = ls.filter((l) => st.done[l.id]).length, testsN = track().units.filter((u) => st.tested[u.id]).length;
  const trackWords = [...new Set(ls.flatMap((l) => l.w))], knownN = trackWords.filter((h) => st.words[h]).length;
  const unitRows = track().units.map((u, ui) => { const mine = ls.filter((l) => l.ui === ui), n = mine.filter((l) => st.done[l.id]).length;
    return `<div class="row"><span class="stack grow"><span>Unit ${ui + 1}, ${u.title}</span><span class="meter red"><i style="width:${(n + (st.tested[u.id] ? 1 : 0)) / (mine.length + 1) * 100}%"></i></span></span><span class="muted nowrap">${st.tested[u.id] ? `Test ${st.tested[u.id]}/10` : `${n}/${mine.length}`}</span></div>`; }).join("");
  return `${head("Progress")}
    <div class="stats"><div class="stat"><strong>${streakNow()}</strong><span class="muted">Day streak, best ${Math.max(st.best, streakNow())}</span></div><div class="stat"><strong>${total.toLocaleString("en-US")}</strong><span class="muted">Total XP</span></div><div class="stat"><strong>${seen().length}</strong><span class="muted">Words learned</span></div><div class="stat"><strong>${st.tries ? acc + "%" : "–"}</strong><span class="muted">Answers right</span></div></div>
    <section class="sec"><h2>This Week</h2><div class="group"><div class="bars">${bars}</div></div><p class="note">Gold days reached your goal of ${st.goal} XP.</p></section>
    <section class="sec"><h2>Last 5 Weeks</h2><div class="group"><div class="cal">${cal}</div></div><div class="legend"><span><i style="background:var(--red)"></i>Goal reached</span><span><i style="background:color-mix(in srgb,var(--red) 40%,var(--panel))"></i>Practised</span><span><i style="background:var(--ice)"></i>Freeze used</span></div></section>
    <section class="sec"><h2>${track().name}</h2><div class="group"><div class="row"><span class="stack grow"><span>Words in this course</span><span class="meter red"><i style="width:${knownN / trackWords.length * 100}%"></i></span></span><span class="muted nowrap">${knownN} of ${trackWords.length}</span></div>${unitRows}</div><p class="note">${doneN} of ${ls.length} lessons and ${testsN} of ${track().units.length} unit tests done.</p></section>
    <section class="sec"><h2>Achievements</h2><div class="group">${BADGES.map((b) => { const lv = badgeLevel(b), goals = b[4], next = goals[lv], now = b[3]();
      return `<div class="row"><span class="medal lv${lv}" aria-hidden="true">${lv}</span><span class="stack grow"><span>${b[1]}, level ${lv} of ${goals.length}</span><span class="meter"><i style="width:${next ? Math.min(100, now / next * 100) : 100}%"></i></span><span class="small">${next ? `${b[2]}: ${now} of ${next}` : `${b[2]}: ${now}. Every level reached.`}</span></span></div>`; }).join("")}</div></section>
    <button class="ghost" data-act="share">Share My Progress</button>`;
}

// ---------- reminders: permission, the push subscription, the server's copy of the settings
const pushReady = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const iosBrowser = () => /iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator.standalone || matchMedia("(display-mode: standalone)").matches);
const b64ToBytes = (s) => { const p = (s + "=".repeat((4 - s.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(p), (c) => c.charCodeAt(0)); };
async function remindOn() {
  if (!S.user) { auth = "signup"; return render(); }
  if (iosBrowser()) return toast("On iPhone, add the app to your Home Screen first, then turn reminders on there.");
  if (!pushReady()) return toast("This browser cannot show reminders.");
  try {
    if (await Notification.requestPermission() !== "granted") return toast("Notifications are blocked for this site. Allow them in the browser settings.");
    const { key } = await S.call("/api/push/key");
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    await S.call("/api/push", "POST", { endpoint: sub.endpoint });
    st.settings.remind = true; st.settings.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; save();
    toast(st.settings.smart ? "Reminders on, half an hour before you usually practise" : `Reminders on, at ${st.settings.time} each day`);
  } catch (e) { toast(e.message || "Reminders could not be turned on."); }
  render();
}
// this device stops getting reminders; the account's other devices keep theirs
async function dropDevice() {
  try {
    const reg = "serviceWorker" in navigator && await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { await S.call("/api/push", "DELETE", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  } catch (e) { /* no push on this browser */ }
}
async function remindOff() { st.settings.remind = false; save(); await dropDevice(); render(); }
function mePage() {
  const sw = (on, act, label, hint) => `<button class="row" role="switch" aria-checked="${!!on}" data-act="${act}"><span class="stack"><span>${label}</span>${hint ? `<span class="small">${hint}</span>` : ""}</span><span class="switch ${on ? "on" : ""}"></span></button>`;
  const s = st.settings, kinds = [["daily", "Daily reminder", "At your time, on days without a lesson"], ["tests", "Unit tests", "While a test keeps the next unit closed"], ["risk", "Streak at risk", "At 9 pm if you have not practised"], ["away", "Missed days", "After 2, 3, 5, 7, 14 and 30 days away"], ["weekly", "Weekly summary", "Sunday, an hour after your reminder"]];
  const blocked = "Notification" in window && Notification.permission === "denied";
  const remind = !S.user
    ? `<div class="group"><button class="row" data-act="auth:signup"><span class="stack"><span>Reminders</span><span class="small">Create an account to get them</span></span><span class="chev"></span></button></div>`
    : `<div class="group">${sw(s.remind, s.remind ? "remindoff" : "remindon", "Reminders", blocked ? "Blocked in this browser's settings" : iosBrowser() ? "On iPhone, add to Home Screen first" : "")}${s.remind ? `${sw(s.smart, "smart", "At My Usual Time", st.summary.usual !== undefined ? `Half an hour before ${String(Math.floor(st.summary.usual / 60)).padStart(2, "0")}:${String(st.summary.usual % 60).padStart(2, "0")}, when you usually practise` : "Learns when you practise. Until then, the time below")}${s.smart && st.summary.usual !== undefined ? "" : `<label class="row"><span>Time</span><input id="remindtime" type="time" value="${esc(s.time)}" class="time"></label>`}${kinds.map(([k, l, h]) => sw(s.notify[k], "notify:" + k, l, h)).join("")}<button class="row link" data-act="pushtest">Send a Test Reminder</button>` : ""}</div>`;
  const account = S.user
    ? `<div class="group"><div class="row"><span>Username</span><span class="muted">${esc(S.user.username)}</span></div><div class="row"><span>Progress</span><span class="muted">${S.status === "offline" ? "Not saved, no connection" : "Saved to your account"}</span></div>
        <button class="row link" data-act="pw">Change Password</button>
        ${pwOpen ? `<form class="row form" id="pwform"><input id="oldpw" type="password" autocomplete="current-password" placeholder="Current password" required><input id="newpw" type="password" autocomplete="new-password" placeholder="New password, 8 characters or more" minlength="8" required><button class="primary" type="submit">Save Password</button></form>` : ""}
        ${sw(S.user.public, "privacy", "Show Me in Leagues", "Others see your username and weekly XP. Off: no league, no friend requests")}
        <button class="row link" data-act="logout">Sign Out</button></div>`
    : `<div class="group"><button class="row link" data-act="auth:signup">Create Account</button><button class="row link" data-act="auth:login">Sign In</button></div><p class="note">Without an account, progress stays in this browser only.</p>`;
  return `${head("Profile")}
    <section class="sec"><h2>Account</h2>${account}</section>
    ${standalone() ? "" : `<section class="sec"><h2>App</h2><div class="group"><button class="row link" data-act="install">Add to Home Screen</button></div><p class="note">Full screen, offline, and ${iosBrowser() ? "on iPhone the only way to get reminders" : "one tap from your Home Screen"}.</p></section>`}
    <section class="sec"><h2>Reminders</h2>${remind}</section>
    <section class="sec"><h2>Course</h2><div class="group">${Object.entries(TRACKS).map(([k, tr]) => `<button class="row" data-act="track:${k}"><span class="stack"><span>${tr.name}</span><span class="small">${tr.blurb}</span></span>${st.track === k ? `<span class="tick">${I.check}</span>` : ""}</button>`).join("")}</div><p class="note">Each course keeps its own road. Words learned count in both. Intermediate and Advanced come after these two.</p></section>
    <section class="sec"><h2>Daily Goal</h2><div class="group"><div class="row"><span>XP a day</span><span class="seg">${[10, 20, 30, 50].map((g) => `<button class="${st.goal === g ? "on" : ""}" data-act="goal:${g}">${g}</button>`).join("")}</span></div></div><p class="note">A lesson gives 10 XP, 15 with no mistakes. A unit test gives 20. One lesson a day keeps the streak.</p></section>
    <section class="sec"><h2>Lessons</h2><div class="group">${sw(st.pinyin, "flip:pinyin", "Show Pinyin", "Unit tests always hide it")}${sw(st.sound, "flip:sound", "Sound", "The Mandarin voice and answer tones")}${Rec ? sw(st.speak, "flip:speak", "Speaking Exercises", "Say a word out loud, once a lesson") : ""}<div class="row"><span>Streak freezes</span><span class="chip flat">${I.ice}${st.freezes} of 2</span></div></div><p class="note">A freeze keeps your streak on a missed day. Finish all daily quests to earn one.</p></section>
    <section class="sec"><div class="group"><button class="row danger" data-act="reset">${S.user ? "Reset Progress" : "Reset Progress on This Device"}</button>${S.user ? `<button class="row danger" data-act="del">Delete Account</button>${delOpen ? `<form class="row form" id="delform"><input id="delpw" type="password" autocomplete="current-password" placeholder="Password, to confirm" required><button class="primary danger-fill" type="submit">Delete Account and Progress</button></form>` : ""}` : ""}</div></section>`;
}

// ---------- speaking: the browser's speech recognition, where it has one. Never costs a life: two tries, then on
const Rec = self.SpeechRecognition || self.webkitSpeechRecognition;
const canSpeak = () => !!Rec && st.speak && st.sound && Date.now() > (st.speakOff || 0);
function listen() {
  const mine = L, q = L.q[L.i];
  if (L.listening || L.spoke) return;
  let r;
  try { r = new Rec(); } catch (e) { return toast("This browser cannot listen. Tap Can't Speak Now."); }
  r.lang = "zh-CN"; r.maxAlternatives = 5; r.interimResults = false;
  L.listening = true; draw();
  r.onresult = (e) => {
    if (L !== mine) return;
    const heard = [...e.results[0]].map((a) => a.transcript.replace(/[\s，。！？、,.!?]/g, ""));
    L.heard = heard[0] || ""; L.saidN++;
    if (heard.some((a) => a.includes(q.h))) { L.spoke = "ok"; L.right++; L.tries++; st.right++; st.tries++; learn(q.h, true); sfx("ok"); }
    else if (L.saidN >= 2) { L.spoke = "skip"; sfx("bad"); }
    else sfx("bad");
  };
  r.onerror = (e) => {
    if (L !== mine) return;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") { st.speakOff = Date.now() + 864e5; save(); L.spoke = "skip"; toast("The microphone is blocked, so speaking is off for today."); }
  };
  r.onend = () => { if (L === mine && !L.end) { L.listening = false; draw(); } };
  try { r.start(); } catch (e) { L.listening = false; draw(); }
}

// ---------- achievements: five tracks, each with levels
const totalXp = () => Object.values(st.xp).reduce((a, b) => a + b, 0);
const BADGES = [
  ["streak", "Steady", "Day streak", () => Math.max(st.best, streakNow()), [3, 7, 14, 30, 100]],
  ["words", "Wordsmith", "Words learned", () => seen().length, [10, 25, 50, 97]],
  ["tests", "Examiner", "Unit tests passed", () => Object.keys(st.tested).length, [1, 3, 6, 11]],
  ["perfect", "Flawless", "Lessons with no mistakes", () => st.perfect || 0, [1, 10, 25, 50]],
  ["xp", "Scholar", "Total XP", totalXp, [100, 500, 1000, 5000]],
];
const badgeLevel = ([, , , now, goals]) => goals.filter((g) => now() >= g).length;
function newBadges() {
  const out = [];
  for (const b of BADGES) { const lv = badgeLevel(b); if (lv > (st.achieved[b[0]] || 0)) { st.achieved[b[0]] = lv; out.push(`${b[1]}, level ${lv}`); } }
  return out;
}

// ---------- the Home Screen: Android and desktop browsers offer an install prompt, iPhone needs Share, Add to Home Screen
let installEvt = null;
const standalone = () => !!(navigator.standalone || matchMedia("(display-mode: standalone)").matches);
const canInstall = () => !standalone() && (!!installEvt || iosBrowser());
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (!L && !auth) render(); });
addEventListener("appinstalled", () => { st.installed = true; save(); });
const installCard = () => canInstall() && Object.keys(st.done).length >= 1 && Date.now() > (st.installLater || 0)
  ? `<div class="card install"><div class="row0"><img src="/icon-192.png" alt="" width="48" height="48"><span class="stack grow"><strong>Add Learn Mandarin to your Home Screen</strong><span class="muted">It opens full screen and works offline.${iosBrowser() ? " On iPhone it is also the only way to get reminders." : ""}</span></span></div><div class="row0"><button class="primary" data-act="install">Add to Home Screen</button><button class="ghost slim" data-act="installlater">Not Now</button></div></div>` : "";
async function install() {
  if (installEvt) { installEvt.prompt(); const c = await installEvt.userChoice.catch(() => null); installEvt = null; if (c && c.outcome === "accepted") { st.installed = true; save(); } return render(); }
  sheet(`<h2>Add to Home Screen</h2><ol class="steps2"><li>Tap ${I.share} <strong>Share</strong> in the browser's toolbar.</li><li>Scroll down and tap ${I.plusbox} <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>. Then open Learn Mandarin from the Home Screen.</li></ol><button class="primary" data-act="closesheet">Done</button>`);
}
const sheetEl = document.getElementById("sheet");
function sheet(html) { sheetEl.innerHTML = `<div class="sheetback" data-act="closesheet"></div><div class="sheet2" role="dialog" aria-modal="true">${html}</div>`; sheetEl.hidden = false; sheetEl.querySelector(".primary")?.focus(); }
const closeSheet = () => { sheetEl.hidden = true; sheetEl.innerHTML = ""; };

// ---------- leagues and friends
const TIER = [["Bamboo", "竹", "#3f8f4a"], ["Lantern", "灯", "#d7261e"], ["Silk", "丝", "#b5579b"], ["Porcelain", "瓷", "#2f6db5"], ["Jade", "玉", "#11805f"], ["Dragon", "龙", "#b07800"]];
const social = { league: null, data: null, at: 0, loading: false, seg: "league", err: "" };
// The league and friends open from this account's cache at once, then refresh when older than 30 seconds
function socialFromCache() { const c = S.get("social"); if (c && !social.league) { social.league = c.league; social.data = c.data; social.at = c.at || 0; } }
async function loadSocial(force) {
  if (!S.user || social.loading || (!force && Date.now() - social.at < 30000)) return;
  social.loading = true;
  try {
    const [lg, fr] = await Promise.all([S.call("/api/league"), S.call("/api/friends")]);
    social.league = lg; social.data = fr; social.err = "";
    if (lg.result) social.result = lg.result;
    S.put("social", { league: { ...lg, result: null }, data: fr, at: Date.now() }); // the week's result shows once, so it is not kept
  } catch (e) { social.err = e.message; }
  social.loading = false; social.at = Date.now();
  if (!L && !auth) render();
}
const left = (ms) => { const h = Math.max(0, Math.floor(ms / 36e5)); return h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? `${h} hours` : "less than an hour"; };
const avatar = (name, me) => `<span class="ava ${me ? "me" : ""}" aria-hidden="true">${esc(name[0].toUpperCase())}</span>`;
function leaguePage() {
  if (!S.user) return `${head("League")}<div class="card"><strong>Leagues and friends need an account</strong><span class="muted">Each week you join up to 29 other learners. The top fifth moves up a league. Add friends to keep a streak together.</span><button class="primary" data-act="auth:signup">Create Account</button><button class="ghost" data-act="auth:login">Sign In</button></div>`;
  const seg = `<div class="trackseg" role="tablist" aria-label="League or friends" style="--i:${social.seg === "friends" ? 1 : 0}">${[["league", "League"], ["friends", `Friends${social.data && social.data.incoming.length ? ` (${social.data.incoming.length})` : ""}`]].map(([k, n]) => `<button class="${social.seg === k ? "on" : ""}" role="tab" aria-selected="${social.seg === k}" data-act="seg:${k}">${n}</button>`).join("")}</div>`;
  if (!social.league || !social.data) return `${head("League")}${seg}<div class="card"><span class="muted">${social.err ? esc(social.err) : "Loading"}</span>${social.err ? '<button class="ghost" data-act="reload">Try Again</button>' : ""}</div>`;
  return `${head("League")}${seg}${social.seg === "friends" ? friendsPart() : leaguePart()}`;
}
function leaguePart() {
  const lg = social.league, t = TIER[lg.tier], res = social.result;
  const ladder = TIER.map(([n, g, c], i) => `<span class="rung ${i === lg.tier ? "on" : i < lg.tier ? "past" : ""}" style="--c:${c}" title="${n}">${g}</span>`).join("");
  const moved = res && (res.tier_to > res.tier_from ? `You finished number ${res.rank} of ${res.size} and moved up to ${TIER[res.tier_to][0]}.` : res.tier_to < res.tier_from ? `You finished number ${res.rank} of ${res.size} and moved down to ${TIER[res.tier_to][0]}.` : `You finished number ${res.rank} of ${res.size} and stay in ${TIER[res.tier_to][0]}.`);
  let rows = "";
  if (lg.joined) {
    const n = lg.members.length;
    rows = lg.members.map((m, i) => {
      const zone = i < lg.promote ? "up" : i >= n - lg.demote ? "down" : "";
      const line = i === lg.promote && lg.promote ? '<div class="zone up">Promotion zone above</div>' : lg.demote && i === n - lg.demote ? '<div class="zone down">Demotion zone below</div>' : "";
      return `${line}<div class="row lrow ${m.me ? "me" : ""} ${zone}"><span class="rank">${i + 1}</span>${avatar(m.name, m.me)}<span class="stack grow"><span>${esc(m.name)}${m.me ? " (you)" : ""}</span>${m.friend ? '<span class="small">Friend</span>' : ""}</span><span class="num">${m.xp} XP</span></div>`;
    }).join("");
  }
  return `${moved ? `<div class="card result"><strong>Last week</strong><span class="muted">${moved}</span></div>` : ""}
    <div class="card tiercard"><div class="seal hz" style="background:${t[2]};box-shadow:inset 0 0 0 3px rgba(255,255,255,.85),inset 0 0 0 6px ${t[2]},0 3px 0 rgba(0,0,0,.25)">${t[1]}</div><span class="stack grow"><strong>${t[0]} League</strong><span class="muted">Ends in ${left(lg.ends - Date.now())}</span></span></div>
    <div class="ladder" aria-label="Leagues, lowest to highest">${ladder}</div>
    ${!lg.public ? '<p class="note">You are hidden from leagues. Turn it on in Profile, Account.</p>' : !lg.joined ? `<div class="card"><strong>Earn XP to join this week's league</strong><span class="muted">Your first lesson puts you in a group of up to 30 learners in ${t[0]}.</span><button class="primary" data-act="tab:learn">Start a Lesson</button></div>` : `<div class="group">${rows}</div>`}
    <p class="note">Weeks end on Sunday at midnight UTC. The top fifth of a group moves up a league. In groups of 5 or more, the bottom fifth moves down.${lg.joined && lg.members.length < 5 ? " Few learners are in your group this week, so it fills as more join." : ""}</p>`;
}
function friendsPart() {
  const d = social.data, me = S.user.username;
  const inc = d.incoming.map((n) => `<div class="row">${avatar(n)}<span class="stack grow"><span>${esc(n)}</span><span class="small">Wants to be friends</span></span><button class="pillbtn on" data-act="accept:${esc(n)}">Accept</button><button class="pillbtn" data-act="unfriend:${esc(n)}">Decline</button></div>`).join("");
  const list = d.friends.map((f) => `<div class="row">${avatar(f.name)}<span class="stack grow"><span>${esc(f.name)}</span><span class="small">${f.streak ? `${f.streak} day streak` : "No streak"}, ${f.week_xp} XP this week</span></span>${f.together ? `<span class="chip flat" title="Days you both practised">${I.fire}${f.together}</span>` : ""}${f.today ? `<span class="done-tag">Done today</span>` : `<button class="pillbtn" data-act="nudge:${esc(f.name)}" ${f.nudged ? "disabled" : ""}>${f.nudged ? "Nudged" : "Nudge"}</button>`}</div>`).join("");
  const out = d.outgoing.map((n) => `<div class="row">${avatar(n)}<span class="grow muted">${esc(n)}, waiting</span><button class="pillbtn" data-act="unfriend:${esc(n)}">Cancel</button></div>`).join("");
  return `<form class="card" id="friendform"><strong>Add a friend</strong><span class="muted">Your username is ${esc(me)}.</span><div class="row0"><input id="friendname" class="input" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="24" placeholder="Their username" aria-label="Their username" required><button class="primary slim" type="submit">Add</button></div><p class="error" hidden></p><button class="ghost" type="button" data-act="sharename">Share My Username</button></form>
    ${inc ? `<section class="sec"><h2>Requests</h2><div class="group">${inc}</div></section>` : ""}
    <section class="sec"><h2>Friends</h2>${list ? `<div class="group">${list}</div>` : '<div class="card"><span class="muted">No friends yet. Learners with a friend to practise with are more likely to keep going.</span></div>'}</section>
    ${out ? `<section class="sec"><h2>Sent</h2><div class="group">${out}</div></section>` : ""}
    <p class="note">The flame beside a friend counts the days you both practised since you became friends. Nudge sends them a reminder, once a day.</p>`;
}
function render() {
  const k = viewKey();
  if (k !== shown && shown && !/^(auth|welcome)$/.test(shown)) place[shown] = app.scrollTop;
  paint();
  if (k !== shown) { shown = k; land(k, glide); }
  glide = false;
}
function paint() {
  if (auth) { app.innerHTML = authPage(); tabs.hidden = true; document.getElementById("username")?.focus(); return; }
  if (!st.onboarded) { app.innerHTML = welcome(); tabs.hidden = true; return; }
  tabs.hidden = false;
  app.innerHTML = tab === "review" ? reviewPage() : tab === "progress" ? progressPage() : tab === "me" ? mePage() : tab === "league" ? leaguePage() : learnPage();
  if (!tabs.firstChild) GLASS.mount(tabs, TABS.map(([k, n]) => [k, n, I[k]]), go);
  GLASS.mark(tab);
  GLASS.badge("review", dueWords().length);
  GLASS.badge("league", social.data ? social.data.incoming.length : 0);
  if (tab === "league") loadSocial();
  // the switch slides from the old choice to the new one, though the page under it was drawn again
  const seg = segFrom >= 0 && app.querySelector(".trackseg");
  if (seg) { const to = seg.style.getPropertyValue("--i"); seg.style.setProperty("--i", segFrom); seg.offsetWidth; seg.style.setProperty("--i", to); }
  segFrom = -1;
}

// ---------- lesson engine
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pool = (l) => { const p = [...new Set(LESSONS[l.track].filter((x) => x.ui <= l.ui).flatMap((x) => x.w))]; return p.length >= 6 ? p : [...new Set([...p, ...LESSONS[l.track].slice(0, 4).flatMap((x) => x.w)])]; };
const others = (h, from, n, sound) => shuffle(from.filter((x) => x !== h && W[x].e !== W[h].e && (!sound || plain(W[x].p) !== plain(W[h].p)))).slice(0, n);
const qMeaning = (h, from) => ({ type: "meaning", h, opts: shuffle([h, ...others(h, from, 3)]) });
const qHanzi = (h, from) => ({ type: "hanzi", h, opts: shuffle([h, ...others(h, from, 3)]) });
const qListen = (h, from) => ({ type: "listen", h, opts: shuffle([h, ...others(h, from, 3, true)]) });
const canTone = (h) => h.length === 1 && toneOf(W[h].p) > 0;
const mix = [qMeaning, qHanzi, qListen];
function buildLesson(l) {
  const from = pool(l), q = [];
  if (l.tip && !st.done[l.id]) q.push({ type: "tip", tip: l.tip });
  l.w.forEach((h) => { if (!st.words[h]) q.push({ type: "intro", h }); });
  l.w.forEach((h, i) => q.push(mix[i % 3](h, from)));
  const tones = shuffle(l.w.filter(canTone)); if (tones.length) q.push({ type: "tone", h: tones[0] });
  if (canSpeak()) q.push({ type: "speak", h: shuffle(l.w)[0] });
  if (l.w.length >= 3) q.push({ type: "match", words: shuffle(l.w).slice(0, 4) });
  l.s.forEach((s) => q.push({ type: "build", s }));
  shuffle(l.w).slice(0, 2).forEach((h, i) => q.push(mix[(i + 1) % 3](h, from)));
  return q;
}
function buildTest(u) {
  const ls = lessons().filter((l) => l.unit === u), from = pool(ls[ls.length - 1]), words = shuffle([...new Set(ls.flatMap((l) => l.w))]), sents = shuffle(ls.flatMap((l) => l.s)), q = [];
  for (let i = 0; q.length < 10; i++) {
    const h = words[i % words.length];
    if (sents.length && i % 4 === 3) q.push({ type: "build", s: sents[(i >> 2) % sents.length] });
    else if (i % 4 === 2 && canTone(h)) q.push({ type: "tone", h });
    else q.push(mix[i % 3](h, from));
  }
  return q;
}
function buildReview() {
  const due = dueWords(), pick = (due.length ? due : seen().sort((a, b) => recall(a) - recall(b))).slice(0, 10);
  const from = seen().length >= 6 ? seen() : pool(lessons()[0]);
  return shuffle(pick).map((h, i) => (i % 4 === 3 && canTone(h)) ? { type: "tone", h } : mix[i % 3](h, from));
}

let L = null;
function start(kind, ref) {
  const q = kind === "lesson" ? buildLesson(ref) : kind === "review" ? buildReview() : buildTest(ref);
  if (!q.length) return;
  L = { kind, ref, q, i: 0, total: q.filter((x) => x.type !== "intro" && x.type !== "tip").length, solved: 0, lives: 5, right: 0, tries: 0, miss: 0, combo: 0,
    t0: Date.now(), pick: null, built: [], matched: [], left: null, checked: null, test: kind === "test" || kind === "jump" };
  box.hidden = false; document.body.style.overflow = "hidden"; draw();
  if (q[0].type === "intro" || q[0].type === "listen") setTimeout(() => say(q[0].h), 300);
}
const showPy = () => st.pinyin && !(L && L.test);
const pyOf = (h) => (showPy() ? `<span class="py">${W[h].p}</span>` : "");
function body(q) {
  const kinds = { speak: "Say it", tip: "Tip", intro: "New word", meaning: "Pick the meaning", hanzi: "Pick the word", listen: "Listen", tone: "Which tone?", match: "Match the pairs", build: "Build the sentence" };
  const sel = (i, right) => L.checked ? (right ? "ok" : L.pick === i ? "bad" : "") : L.pick === i ? "sel" : "";
  const h = `<span class="kind">${L.test ? (L.kind === "jump" ? "Jump ahead test" : "Unit test") : kinds[q.type]}</span>`;
  if (q.type === "tip") return h + `<div class="tipcard"><strong>${q.tip.title}</strong><span>${q.tip.body.replace(/([一-鿿]+)/g, '<span class="hz">$1</span>')}</span></div>`;
  if (q.type === "intro") return h + `<div class="big"><span class="hz">${q.h}</span><span class="py">${W[q.h].p}</span><strong class="mean">${W[q.h].e}</strong>${voice(q.h)}</div><p class="muted">Say it out loud after the voice.</p>`;
  if (q.type === "meaning") return h + `<div class="big"><span class="hz">${q.h}</span>${showPy() ? `<span class="py">${W[q.h].p}</span>` : ""}${voice(q.h, "sm")}</div><div class="opts">${q.opts.map((o, i) => `<button class="opt ${sel(i, o === q.h)}" data-act="pick:${i}">${W[o].e}</button>`).join("")}</div>`;
  if (q.type === "hanzi") return h + `<p class="ask">Which one means “${W[q.h].e}”?</p><div class="opts">${q.opts.map((o, i) => `<button class="opt ${sel(i, o === q.h)}" data-act="pick:${i}"><span class="hz">${o}</span>${pyOf(o)}</button>`).join("")}</div>`;
  if (q.type === "listen") return h + `<div class="big">${voice(q.h)}<span class="small">${L.reveal || !st.sound ? W[q.h].p : `<button class="small under" data-act="reveal">No sound? Show pinyin</button>`}</span></div><div class="opts">${q.opts.map((o, i) => `<button class="opt ${sel(i, o === q.h)}" data-act="pick:${i}"><span class="hz">${o}</span></button>`).join("")}</div>`;
  if (q.type === "tone") {
    const base = plain(W[q.h].p), t = toneOf(W[q.h].p), names = ["high, flat", "rising", "dipping", "falling"];
    return h + `<div class="big"><span class="hz">${q.h}</span><span class="py">${base}</span>${voice(q.h, "sm")}</div><div class="opts">${[1, 2, 3, 4].map((n) => `<button class="opt ${sel(n - 1, n === t)}" data-act="pick:${n - 1}"><span class="tonepy">${markTone(base, n)}</span><span class="py">Tone ${n}, ${names[n - 1]}</span></button>`).join("")}</div>`;
  }
  if (q.type === "speak") return h + `<div class="big"><span class="hz">${q.h}</span><span class="py">${W[q.h].p}</span>${voice(q.h, "sm")}</div>
    <div class="speakbox"><button class="mic ${L.listening ? "on" : ""}" data-act="listen" aria-label="${L.listening ? "Listening" : "Tap and say it"}">${I.mic}</button><span class="muted" role="status">${L.spoke === "ok" ? '<strong class="goodtext">Well said</strong>' : L.spoke === "skip" ? `Heard <span class="hz">${esc(L.heard || "nothing")}</span>. Fine, on to the next one.` : L.listening ? "Listening" : L.heard ? `Heard <span class="hz">${esc(L.heard)}</span>. Try once more.` : "Tap, then say it"}</span></div>
    <button class="ghost" data-act="nospeak">Can't Speak Now</button>`;
  if (q.type === "match") {
    if (!q.l) { q.l = shuffle(q.words); q.r = shuffle(q.words); }
    const c = (side, w) => L.matched.includes(w) ? "ok done" : L.left && L.left.side === side && L.left.w === w ? "sel" : L.bad && L.bad.includes(side + w) ? "bad" : "";
    return h + `<div class="opts">${q.l.map((w, i) => `<button class="opt ${c("l", w)}" data-act="m:l:${w}" ${L.matched.includes(w) ? "disabled" : ""}><span class="hz">${w}</span></button><button class="opt ${c("r", q.r[i])}" data-act="m:r:${q.r[i]}" ${L.matched.includes(q.r[i]) ? "disabled" : ""}>${W[q.r[i]].e}</button>`).join("")}</div>`;
  }
  if (!q.tiles) q.tiles = shuffle([...q.s.zh, q.s.extra]);
  return h + `<p class="ask">${q.s.en}</p><div class="answer">${L.built.map((ti, k) => `<button class="tile hz" data-act="unbuild:${k}">${q.tiles[ti]}${pyOf(q.tiles[ti])}</button>`).join("")}</div><div class="bank">${q.tiles.map((w, ti) => `<button class="tile hz ${L.built.includes(ti) ? "used" : ""}" data-act="build:${ti}">${w}${pyOf(w)}</button>`).join("")}</div>`;
}
// the voice button and, beside it, the same words slowly. h is a word, or the words of a sentence as an array
const voice = (h, size = "") => { const t = Array.isArray(h) ? h.join("|") : h; return `<span class="voices"><button class="say ${size}" data-act="say:${t}" aria-label="Play">${I.speak}</button><button class="slowbtn ${size}" data-act="slow:${t}" aria-label="Play slowly">${I.slow}Slow</button></span>`; };
const spoken = (q) => (q.type === "build" ? q.s.zh : q.h);
const answerText = (q) => q.type === "build" ? `${q.s.zh.join("")}, ${q.s.zh.map((w) => W[w].p).join(" ")}` : q.type === "tone" ? `${W[q.h].p}, tone ${toneOf(W[q.h].p)}` : `${q.h} ${W[q.h].p}, ${W[q.h].e}`;
const auto = (q) => q.type === "intro" || q.type === "tip" || q.type === "match" || q.type === "speak";
const ready = (q) => q.type === "intro" || q.type === "tip" || (q.type === "speak" ? !!L.spoke : false) || (q.type === "match" ? L.matched.length === q.words.length : q.type === "build" ? L.built.length > 0 : L.pick !== null);
function draw() {
  if (L.end) return drawEnd();
  const q = L.q[L.i], pct = L.solved / L.total * 100;
  const foot = L.checked
    ? `<div class="lfoot sheet ${L.checked}" role="status"><div class="verdict"><strong>${L.checked === "ok" ? ["Nice", "Correct", "Well done", "Right"][L.right % 4] : "Not quite"}${L.checked === "ok" && L.combo >= 3 ? `<span class="combo">${L.combo} in a row</span>` : ""}</strong>${L.checked === "ok" ? "" : `<span>Answer: <span class="hz">${answerText(q)}</span></span>`}</div>${spoken(q) ? `<div class="fbvoice">${voice(spoken(q), "sm")}</div>` : ""}<button class="primary" data-act="next">Continue</button></div>`
    : `<div class="lfoot"><button class="primary" data-act="${auto(q) ? "next" : "check"}" ${ready(q) ? "" : "disabled"}>${auto(q) ? "Continue" : "Check"}</button></div>`;
  box.innerHTML = `<div class="lesson" role="dialog" aria-label="Lesson"><div class="lhead"><button class="x" data-act="quit" aria-label="Leave">${I.close}</button><div class="prog" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>${L.test ? `<span class="small num">${Math.min(L.i + 1, L.q.length)}/${L.q.length}</span>` : L.kind === "review" ? "" : `<span class="lives">${I.heart}${L.lives}</span>`}</div><div class="lbody">${body(q)}</div>${foot}</div>`;
}
function grade() {
  const q = L.q[L.i];
  const ok = q.type === "build" ? L.built.map((i) => q.tiles[i]).join("") === q.s.zh.join("") : q.type === "tone" ? L.pick + 1 === toneOf(W[q.h].p) : q.opts[L.pick] === q.h;
  L.tries++; st.tries++;
  if (ok) { L.right++; st.right++; L.combo++; questDay().combo = Math.max(st.quests.combo, L.combo); }
  else { L.miss++; L.combo = 0; if (L.kind === "lesson") L.lives--; }
  if (q.h) learn(q.h, ok);
  if (q.type === "build") q.s.zh.forEach((w) => st.words[w] && learn(w, ok));
  L.checked = ok ? "ok" : "bad";
  if (!ok && L.kind === "lesson") L.q.push({ ...q, tiles: undefined, l: undefined, r: undefined });
  sfx(ok ? "ok" : "bad");
  if (ok && spoken(q)) setTimeout(() => say([].concat(spoken(q)).join("|")), 150);
  draw();
}
function advance() {
  const q = L.q[L.i];
  if (q.type === "intro" && !st.words[q.h]) st.words[q.h] = { h: 1, t: Date.now(), n: 0, r: 0 };
  if (q.type === "match") { L.tries++; st.tries++; L.right++; st.right++; }
  if (q.type !== "intro" && q.type !== "tip" && (L.checked === "ok" || q.type === "match" || q.type === "speak" || L.kind !== "lesson")) L.solved++;
  if (L.lives <= 0) { L.end = "out"; save(); return draw(); }
  Object.assign(L, { i: L.i + 1, pick: null, built: [], matched: [], left: null, bad: null, checked: null, reveal: false, spoke: null, heard: "", listening: false, saidN: 0 });
  if (L.i >= L.q.length) return finish();
  const nq = L.q[L.i];
  if (nq.type === "intro" || nq.type === "listen") setTimeout(() => say(nq.h), 250);
  draw();
}
function finish() {
  let gain = 0;
  L.pass = !L.test || L.right >= 8;
  if (L.kind === "lesson") { gain = L.miss ? 10 : 15; st.done[L.ref.id] = 1; }
  if (L.test && L.pass) {
    gain = 20;
    const ui = track().units.indexOf(L.ref);
    st.tested[L.ref.id] = Math.max(st.tested[L.ref.id] || 0, L.right);
    if (L.kind === "jump") {
      // a passed jump test stamps every lesson and test before it
      track().units.slice(0, ui).forEach((u) => { st.tested[u.id] = Math.max(st.tested[u.id] || 0, 8); });
      lessons().filter((l) => l.ui <= ui).forEach((l) => { st.done[l.id] = 1; l.w.forEach((h) => { if (!st.words[h]) st.words[h] = { h: 2, t: Date.now(), n: 1, r: 1 }; }); });
    }
  }
  if (L.kind === "review") gain = 5 + L.right;
  L.milestone = 0;
  if (gain && Date.now() < st.boost) { gain *= 2; L.boosted = true; }
  if (L.kind === "lesson" && !L.miss) st.perfect = (st.perfect || 0) + 1;
  if (gain) {
    if (st.times[today()] === undefined) { const d = new Date(); st.times[today()] = d.getHours() * 60 + d.getMinutes(); st.times = Object.fromEntries(Object.entries(st.times).sort().slice(-14)); }
    st.xp[today()] = xpToday() + gain;
    if (L.kind === "lesson") st.lessons[today()] = lessonsToday() + 1;
    if (st.last !== today()) {
      st.streak = st.last === dayOff(1) ? st.streak + 1 : 1; st.last = today(); st.best = Math.max(st.best, st.streak);
      if ([3, 7, 10, 14, 30, 50, 100, 200, 365].includes(st.streak)) L.milestone = st.streak;
    }
  }
  L.quest = claimQuests();
  L.badges = newBadges();
  L.gain = gain; L.end = "done"; save(); sfx(L.pass ? "done" : "bad"); draw();
}
function drawEnd() {
  const acc = L.tries ? Math.round(L.right / L.tries * 100) : 100, secs = Math.round((Date.now() - L.t0) / 1000);
  const glyph = L.kind === "lesson" ? L.ref.glyph : L.kind === "review" ? "复" : "考";
  const failed = L.end === "out" || !L.pass;
  let title, sub;
  if (L.end === "out") { title = "Out of lives"; sub = "Five mistakes end a lesson. The words feel easier the second time."; }
  else if (L.test) { title = L.pass ? (L.kind === "jump" ? "You jumped ahead" : "Unit test passed") : "Not passed yet"; sub = `${L.right} of 10 right. ${L.pass ? "The next unit is open." : "You need 8. Practise the unit's lessons and try again."}`; }
  else { title = L.kind === "review" ? "Review done" : "Lesson complete"; sub = L.kind === "review" ? "These words now wait longer before they come back." : L.miss ? "Words you missed come back sooner in Review." : "No mistakes. 5 bonus XP."; }
  const extra = [L.milestone ? `<div class="milestone">${I.fire}${L.milestone} day streak</div>` : "", L.quest ? `<div class="milestone">${I.ice}${L.quest}</div>` : "",
    L.boosted ? `<div class="milestone">${I.xp}Double XP</div>` : "", ...(L.badges || []).map((b) => `<div class="milestone">${I.league}${esc(b)}</div>`)].join("");
  const keep = !failed && !S.user && L.kind === "lesson";
  box.innerHTML = `<div class="lesson" role="dialog" aria-label="Result"><div class="lbody end">${failed ? `<div class="dot hz">${glyph}</div>` : `<div class="seal hz ${glyph === "考" ? "gold" : ""}">${glyph}</div>`}<h1>${title}</h1><p class="muted narrow">${sub}</p>${extra}
    <div class="endstats"><div><strong class="goldtext">+${L.gain || 0}</strong><span class="small">XP</span></div><div><strong>${acc}%</strong><span class="small">Right</span></div><div><strong>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}</strong><span class="small">Time</span></div></div></div>
    <div class="lfoot">${failed ? `<button class="primary" data-act="again">Try Again</button><button class="ghost" data-act="quit">Leave</button>` : `<button class="primary" data-act="quit">Continue</button>${keep ? '<button class="ghost" data-act="keep">Save My Progress</button>' : ""}`}</div></div>`;
}
function close() { if (L && !L.end) save(); const done = L && L.end; L = null; box.hidden = true; box.innerHTML = ""; document.body.style.overflow = ""; if (done && tab === "learn") { forget(viewKey()); shown = ""; } render(); }

// ---------- forms
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    if (f.id === "authform") {
      const u = f.username.value.trim(), p = f.password.value;
      if (auth === "signup") { await S.signup(u, p); toast("Account created. Your progress is saved."); }
      else { await S.login(u, p); st = S.st; toast(`Signed in as ${S.user.username}`); }
      st = S.st; auth = null; forget(); social.at = 0; social.league = social.data = social.result = null; socialFromCache(); render(); loadSocial(); return;
    }
    if (f.id === "friendform") {
      const r = await S.call("/api/friends", "POST", { username: f.friendname.value.trim() });
      toast(r.status === "ok" ? "You are friends now." : "Request sent. You become friends when they accept.");
      f.friendname.value = ""; await loadSocial(true); btn.disabled = false; return;
    }
    if (f.id === "pwform") { await S.call("/api/password", "POST", { old: f.oldpw.value, password: f.newpw.value }); pwOpen = false; toast("Password changed. Other devices sign in again."); render(); return; }
    if (f.id === "delform") { await S.call("/api/account/delete", "POST", { password: f.delpw.value }); S.leave(true); st = S.st; delOpen = false; social.league = social.data = social.result = null; forget(); ob = 0; toast("Account and progress deleted"); render(); return; }
  } catch (err) {
    const box2 = f.querySelector(".error");
    if (box2) { box2.textContent = err.message; box2.hidden = false; } else toast(err.message);
  }
  btn.disabled = false;
});
document.addEventListener("change", (e) => {
  if (e.target.id === "remindtime" && /^\d{2}:\d{2}$/.test(e.target.value)) { st.settings.time = e.target.value; save(); toast(`Reminders at ${e.target.value}`); }
});

// ---------- one click handler
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]"); if (!b || b.disabled) return;
  const [act, a1, a2] = b.dataset.act.split(":");
  if (act === "ob") { ob = +a1; return render(); }
  if (act === "obtrack") { st.track = a1; return render(); }
  if (act === "obgoal") { st.goal = +a1; return render(); }
  if (act === "obstart") { st.onboarded = true; save(); render(); return start("lesson", lessons()[0]); }
  if (act === "auth") { auth = a1; if (L) close(); return render(); }
  if (act === "authclose") { auth = null; return render(); }
  if (act === "keep") { close(); auth = "signup"; return render(); }
  if (act === "tab") return go(a1);
  if (act === "track") { if (st.track === a1) return; segFrom = Object.keys(TRACKS).indexOf(st.track); st.track = a1; forget(`learn:${a1}`); glide = tab === "learn"; save(); return render(); }
  if (act === "lesson") return start("lesson", lessons().find((x) => x.id === a1));
  if (act === "test" || act === "jump") return start(act, track().units.find((u) => u.id === a1));
  if (act === "review") return start("review");
  if (act === "say") return say(a1);
  if (act === "slow") return say(a1, true);
  if (act === "closesheet") return closeSheet();
  if (act === "install") return install();
  if (act === "installlater") { st.installLater = Date.now() + 3 * 864e5; save(); return render(); }
  if (act === "seg") { if (social.seg === a1) return; segFrom = social.seg === "friends" ? 1 : 0; social.seg = a1; return render(); }
  if (act === "reload") return loadSocial(true);
  if (act === "privacy") { try { const r = await S.call("/api/social", "POST", { public: !S.user.public }); S.user.public = r.public; social.at = 0; } catch (err) { toast(err.message); } return render(); }
  if (act === "smart") { st.settings.smart = !st.settings.smart; save(); return render(); }
  if (act === "accept" || act === "unfriend") {
    b.disabled = true;
    try { await S.call(act === "accept" ? "/api/friends/accept" : "/api/friends", act === "accept" ? "POST" : "DELETE", { username: a1 }); } catch (err) { toast(err.message); }
    return loadSocial(true);
  }
  if (act === "nudge") {
    b.disabled = true;
    try { const r = await S.call("/api/friends/nudge", "POST", { username: a1 }); toast(r.sent ? `Nudged ${a1}.` : `Nudge saved. ${a1} sees it when reminders are on.`); } catch (err) { toast(err.message); }
    return loadSocial(true);
  }
  if (act === "sharename") {
    const text = `Add me on Learn Mandarin, my username is ${S.user.username}. https://cn.borisnala.com`;
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast("Copied. Paste it to a friend."); } } catch (err) { /* share sheet closed */ }
    return;
  }
  if (act === "locked") return toast("Finish the step before it, or take Jump Here on the unit.");
  if (act === "goal") { st.goal = +a1; save(); return render(); }
  if (act === "flip") { st[a1] = !st[a1]; save(); return render(); }
  if (act === "notify") { st.settings.notify[a1] = !st.settings.notify[a1]; save(); return render(); }
  if (act === "remindon") return remindOn();
  if (act === "remindoff") return remindOff();
  if (act === "pushtest") { try { const r = await S.call("/api/push/test", "POST", {}); toast(r.sent ? "Sent. It arrives in a few seconds." : "No device is set up for reminders. Turn them off and on again."); } catch (err) { toast(err.message); } return; }
  if (act === "pw") { pwOpen = !pwOpen; return render(); }
  if (act === "del") { delOpen = !delOpen; return render(); }
  if (act === "logout") { await dropDevice(); await S.logout(); social.league = social.data = social.result = null; st = S.st; ob = 0; tab = "learn"; forget(); toast("Signed out. Progress on this device was cleared."); return render(); }
  if (act === "share") {
    const text = `${streakNow()} day streak and ${seen().length} words learned on Learn Mandarin. https://cn.borisnala.com`;
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast("Copied. Paste it anywhere."); } } catch (err) { /* share sheet closed */ }
    return;
  }
  if (act === "reset") {
    if (!armed) { armed = 1; b.textContent = "Tap again to clear all progress"; setTimeout(() => { armed = 0; if (tab === "me" && !L) render(); }, 4000); return; }
    armed = 0; const keepSettings = st.settings; S.st = S.fresh(); st = S.st; st.settings = keepSettings; st.onboarded = true; forget(); save(); tab = "learn"; return render();
  }
  if (!L) return;
  const q = L.q[L.i];
  if (act === "quit") return close();
  if (act === "again") { const k = L.kind, r = L.ref; close(); return start(k, r); }
  if (act === "next") return (L.checked || auto(q)) && ready(q) ? advance() : null;
  if (act === "check") return ready(q) && grade();
  if (L.checked) return;
  if (act === "reveal") { L.reveal = true; return draw(); }
  if (act === "listen") return listen();
  if (act === "nospeak") { st.speakOff = Date.now() + 15 * 60000; L.spoke = "skip"; return advance(); }
  if (act === "pick") { L.pick = +a1; if (q.type === "hanzi") say(q.opts[L.pick]); return draw(); }
  if (act === "build") { if (!L.built.includes(+a1)) { L.built.push(+a1); say(q.tiles[+a1]); } return draw(); }
  if (act === "unbuild") { L.built.splice(+a1, 1); return draw(); }
  if (act === "m") {
    if (!L.left || L.left.side === a1) { L.left = { side: a1, w: a2 }; if (a1 === "l") say(a2); L.bad = null; return draw(); }
    if (L.left.w === a2) { L.matched.push(a2); learn(a2, true); sfx("ok"); }
    else { L.bad = [L.left.side + L.left.w, a1 + a2]; L.miss++; L.combo = 0; sfx("bad"); }
    L.left = null; return draw();
  }
});
document.addEventListener("keydown", (e) => {
  if (!L || L.end) return;
  if (e.key === "Enter") { const p = box.querySelector(".lfoot .primary"); if (p && !p.disabled) p.click(); }
  if (/^[1-4]$/.test(e.key) && L.q[L.i].type !== "match") box.querySelectorAll(".opts .opt")[+e.key - 1]?.click();
  if (e.key === "Escape") close();
});
window.addEventListener("hashchange", () => { const t = location.hash.slice(1); if (TABS.some(([k]) => k === t) && t !== tab) { tab = t; if (!L) render(); } });
// back in front: the account's copy merged in (another device may have practised), freezes applied
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) { if (S.user) S.push(); return; }
  if (L) return;
  if (S.user) { await S.pull(); st = S.st; }
  keepStreak(); render();
});
// The page ends at its edges. iOS bounces a scroller past its top and bottom even with overscroll-behavior: none on
// older versions, so a drag that would only pull the page away from an edge is stopped, as Autoply does at the top.
let edge = null;
document.addEventListener("touchstart", (e) => {
  const sc = e.touches.length === 1 && e.target.closest && e.target.closest("main, .lbody");
  edge = sc ? { sc, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (!edge || !e.cancelable) return;
  const { sc } = edge, dx = e.touches[0].clientX - edge.x, dy = e.touches[0].clientY - edge.y;
  if (Math.abs(dy) <= Math.abs(dx)) return;
  const atTop = sc.scrollTop <= 0, atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1;
  if ((dy > 0 && atTop) || (dy < 0 && atEnd)) e.preventDefault();
}, { passive: false });
navigator.serviceWorker?.addEventListener?.("message", (e) => { const p = e.data && e.data.place; if (p && TABS.some(([k]) => k === p) && !L) go(p); });
S.onstatus = () => { if (tab === "me" && !L && !auth) render(); };
try { findVoice(); speechSynthesis.addEventListener("voiceschanged", findVoice); } catch (e) {}
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});
if (standalone() && !st.installed) st.installed = true;
keepStreak();
socialFromCache();
render();
S.pull(true).then((ok) => {
  st = S.st;
  if (!ok && !S.user) { social.league = social.data = null; if (!L) render(); return; } // the session ended: the guest's copy shows
  if (standalone()) st.installed = true; keepStreak(); if (!L) render(); loadSocial();
});
self.LU = { W, LESSONS, TRACKS, toneOf, recall, state: () => st, lesson: () => L, nextStep, reloadSocial: () => loadSocial(true) }; // for tests
}
