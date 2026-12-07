// The tab bar: a glass pill with a lens that a finger can lift and drag, ported from the Autoply app, which measured its
// motion from 60-frames-a-second recordings of the iOS 26 bar:
//   touched   the bar swells 5.3% in about a sixth of a second
//   lifted    the lens grows 1.30 times as wide and 1.285 times as tall, turns into clear glass and magnifies what is under it
//   moving    it grows taller with speed (about 1.5 times at 1,000 points a second) and keeps its width under a finger
//   the ends  it goes 10 points past the middle of the first and last tab and no further, pushing the bar's edge out
//   let go    the edge in front reaches the tab first and the edge behind catches up about 45 ms later, then it
//             spreads and springs back once or twice like water and deflates as it arrives
// Every spring is critically damped and stepped in small steps, so a fast spring never flies apart on a slow frame.
"use strict";
self.GLASS = (() => {
  const LENS = { wide: 0.235, tall: 0.22, speedTall: 0.2, atSpeed: 1000, past: 10, swell: 0.053, lead: 70, trail: 38, held: 90 };
  const lens = { l: 0, r: 0, vl: 0, vr: 0, w: 0, h: 0, target: 0, drag: false, raf: 0, press: 0, pressV: 0, pressTo: 0,
    tall: 1, tallV: 0, flowing: false, mids: [], seen: false, wob: 0, wobV: 0, was: 0, out: 12, over: null, startX: 0 };
  let pill, lensEl, lensRow, buttons = [], now = "", pick = () => {}, dragged = false, tapAt = 0;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const buzz = () => { try { navigator.vibrate?.(8); } catch (e) {} };

  function mount(nav, tabs, onPick) {
    pick = onPick;
    nav.innerHTML = `<div class="pill"><span id="barskin" class="glass" aria-hidden="true"></span><span id="lens" aria-hidden="true"><span id="lensview"><span id="lensrow"></span></span></span>${tabs.map(([k, label, icon]) => `<button data-tab="${k}" aria-label="${label}">${icon}<span>${label}</span><b class="tabbadge" hidden></b></button>`).join("")}</div>`;
    pill = nav.querySelector(".pill"); lensEl = nav.querySelector("#lens"); lensRow = nav.querySelector("#lensrow");
    buttons = [...pill.querySelectorAll("button")];
    pill.addEventListener("pointerdown", down);
    pill.addEventListener("pointermove", move);
    pill.addEventListener("pointerup", drop);
    pill.addEventListener("pointercancel", drop);
    pill.addEventListener("click", (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
    buttons.forEach((b) => (b.onclick = () => { if (performance.now() - tapAt > 500) { buzz(); pick(b.dataset.tab); } }));
    nav.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("resize", () => mark(now));
  }
  function copyTabs() {
    lensRow.replaceChildren(...buttons.map((b) => {
      const c = b.cloneNode(true);
      c.setAttribute("aria-hidden", "true"); c.tabIndex = -1; c.disabled = true;
      c.style.cssText = `position:absolute;left:${b.offsetLeft}px;top:${b.offsetTop}px;width:${b.offsetWidth}px;height:${b.offsetHeight}px`;
      return c;
    }));
  }
  function measure() {
    lens.mids = buttons.map((b) => [b, b.offsetLeft + b.offsetWidth / 2, b.offsetWidth || 1]);
    copyTabs();
    const r = pill.getBoundingClientRect();
    lens.out = Math.max(3, Math.min(12, r.left - 10, innerWidth - r.right - 10));
  }
  const spot = (k) => { const b = buttons.find((x) => x.dataset.tab === k); return b ? { x: b.offsetLeft, w: b.offsetWidth, h: b.offsetHeight } : null; };
  // where the two edges want to be: the tab's width, wider as it lifts, kept inside the bar plus its overshoot
  function wantEdges() {
    const half = lens.w * (1 + LENS.wide * Math.min(1, Math.max(0, lens.press))) / 2;
    let l = lens.target - half, r = lens.target + half;
    const wide = pill.clientWidth || r;
    if (l < -lens.out) { r += -lens.out - l; l = -lens.out; }
    if (r > wide + lens.out) { l -= r - (wide + lens.out); r = wide + lens.out; }
    return [l, r];
  }
  function paint() {
    const lift = Math.max(0, Math.min(1.12, lens.press)), mid = (lens.l + lens.r) / 2, speed = (lens.vl + lens.vr) / 2;
    const spread = (lens.r - lens.l) * lens.wob / 2, extra = ((lens.tall - 1) - 0.7 * lens.wob) * lens.h / 2;
    const left = lens.l - spread, wide = Math.max(8, lens.r - lens.l + 2 * spread), top = 4 - extra;
    Object.assign(lensEl.style, { left: left + "px", width: wide + "px", top: top + "px", bottom: top + "px" });
    const grow = 1 + 0.26 * Math.min(1, lift) + 0.6 * Math.max(0, lens.tall - 1 - LENS.tall);
    lensEl.classList.toggle("up", lift > 0.03);
    lensRow.style.transformOrigin = `${mid}px ${lens.h / 2 + 4}px`;
    lensRow.style.transform = `translate(${-left}px, ${-top}px) scale(${grow.toFixed(3)})`;
    const room = (pill.clientWidth || 1) * LENS.swell * Math.min(1, lift) / 4;
    pill.style.setProperty("--push-l", Math.max(0, 1 - lens.l - room).toFixed(1) + "px");
    pill.style.setProperty("--push-r", Math.max(0, lens.r - ((pill.clientWidth || 0) - 1) - room).toFixed(1) + "px");
    pill.style.setProperty("--lift", lift.toFixed(3));
    pill.style.setProperty("--tilt", Math.max(-1, Math.min(1, speed / 900)).toFixed(3));
    pill.style.setProperty("--lens-x", mid.toFixed(1) + "px");
    const up = Math.min(1, lift);
    for (const [b, c, w] of lens.mids) {
      const raw = Math.max(0, 1 - Math.abs(c - mid) / w);
      b.style.setProperty("--on", (raw * up + (b.dataset.tab === now ? 1 - up : 0)).toFixed(3));
    }
  }
  function edgePull(x, v, to, w, dt) {
    const n = Math.max(1, Math.ceil(dt * w / 0.2)), h = dt / n;
    for (let i = 0; i < n; i++) { v += (w * w * (to - x) - 2 * w * v) * h; x += v * h; }
    return [x, v];
  }
  function step(last) {
    const t = performance.now(), dt = Math.min(0.032, (t - last) / 1000);
    lens.pressV += (420 * (lens.pressTo - lens.press) - 26 * lens.pressV) * dt;
    lens.press += lens.pressV * dt;
    const [tl, tr] = wantEdges(), right = lens.target > (lens.l + lens.r) / 2;
    if (lens.flowing && Math.abs(tl - lens.l) < 3 && Math.abs(tr - lens.r) < 3) lens.flowing = false;
    const wl = lens.flowing ? (right ? LENS.trail : LENS.lead) : LENS.held, wr = lens.flowing ? (right ? LENS.lead : LENS.trail) : LENS.held;
    [lens.l, lens.vl] = edgePull(lens.l, lens.vl, tl, wl, dt);
    [lens.r, lens.vr] = edgePull(lens.r, lens.vr, tr, wr, dt);
    const speed = Math.abs(lens.vl + lens.vr) / 2;
    const tallTo = 1 + LENS.tall * Math.max(0, lens.pressTo) + LENS.speedTall * Math.min(1.2, speed / LENS.atSpeed) * Math.min(1, Math.max(0, lens.press) * 2);
    lens.tallV += (256 * (tallTo - lens.tall) - 14.4 * lens.tallV) * dt;
    lens.tall = Math.max(0.96, lens.tall + lens.tallV * dt);
    // water: the speed it loses goes into a spread that rings about four times a second and dies in two or three swings
    const lost = Math.max(0, lens.was - speed);
    lens.was = speed;
    lens.wobV += Math.min(2.6, lost * 0.0016) * Math.min(1, Math.max(0, lens.press) + 0.4);
    const n = Math.max(1, Math.ceil(dt * 26 / 0.2)), h = dt / n;
    for (let i = 0; i < n; i++) { lens.wobV += (-676 * lens.wob - 18 * lens.wobV) * h; lens.wob += lens.wobV * h; }
    lens.wob = Math.max(-0.1, Math.min(0.14, lens.wob));
    paint();
    const still = !lens.drag && lens.pressTo === 0 && Math.abs(tl - lens.l) < 0.3 && Math.abs(tr - lens.r) < 0.3 && Math.abs(lens.vl) < 4 && Math.abs(lens.vr) < 4
      && Math.abs(lens.press) < 0.004 && Math.abs(lens.pressV) < 0.05 && Math.abs(lens.tall - 1) < 0.004 && Math.abs(lens.tallV) < 0.05 && Math.abs(lens.wob) < 0.003 && Math.abs(lens.wobV) < 0.03;
    if (still) {
      Object.assign(lens, { l: tl, r: tr, vl: 0, vr: 0, press: 0, pressV: 0, tall: 1, tallV: 0, wob: 0, wobV: 0, was: 0, raf: 0, flowing: false });
      return paint();
    }
    lens.raf = requestAnimationFrame(() => step(t));
  }
  function wake() { if (!lens.raf) { const t = performance.now(); lens.raf = requestAnimationFrame(() => step(t)); } }
  // which tab is current: the lens flows there (or jumps, the first time and with reduced motion)
  function mark(k) {
    now = k;
    buttons.forEach((b) => { const on = b.dataset.tab === k; b.classList.toggle("now-tab", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    const p = spot(k);
    if (!p || !p.w) return;
    lens.w = p.w; lens.h = p.h;
    measure();
    const to = p.x + p.w / 2;
    if (calm() || !lens.seen) { lens.seen = true; lens.target = to; lens.l = p.x; lens.r = p.x + p.w; lens.vl = lens.vr = 0; return paint(); }
    if (lens.drag) return;
    if (Math.abs(to - lens.target) > 8) lens.flowing = true;
    lens.target = to;
    wake();
  }
  function badge(k, n) {
    const b = buttons.find((x) => x.dataset.tab === k), el = b && b.querySelector(".tabbadge");
    if (!el) return;
    el.hidden = !n; el.textContent = n > 99 ? "99+" : String(n || "");
    lensRow.querySelectorAll(`[data-tab="${k}"] .tabbadge`).forEach((c) => { c.hidden = el.hidden; c.textContent = el.textContent; });
  }
  // past the middle of the first or last tab the lens follows less and less, and stops `past` points out
  function fingerAt(e) {
    const r = pill.getBoundingClientRect(), x = (e.clientX - r.left) * ((pill.offsetWidth || r.width) / (r.width || 1));
    const first = lens.mids.length ? lens.mids[0][1] : 0, last = lens.mids.length ? lens.mids[lens.mids.length - 1][1] : x;
    const band = (over) => LENS.past * 1.25 * (1 - 1 / (over / (LENS.past * 1.25) + 1));
    return x < first ? first - band(first - x) : x > last ? last + band(x - last) : x;
  }
  function down(e) {
    if (!lens.mids.length) measure();
    lens.drag = true; dragged = false; lens.startX = e.clientX; lens.over = null;
    document.documentElement.classList.add("barheld");
    try { getSelection().removeAllRanges(); } catch (x) {}
    if (calm()) return;
    lens.pressTo = 1; lens.target = fingerAt(e); lens.flowing = true;
    try { pill.setPointerCapture(e.pointerId); } catch (x) {}
    wake();
  }
  function move(e) {
    if (!lens.drag || calm()) return;
    if (Math.abs(e.clientX - lens.startX) > 6) dragged = true;
    lens.target = fingerAt(e);
    // a tick each time the lens comes over another tab, like a picker
    const over = lens.mids.reduce((a, m) => (Math.abs(m[1] - lens.target) < Math.abs(a[1] - lens.target) ? m : a), lens.mids[0] || [null, 0]);
    if (dragged && over[0] && over[0] !== lens.over) { lens.over = over[0]; buzz(); }
    wake();
  }
  function drop(e) {
    if (!lens.drag) return;
    lens.drag = false;
    document.documentElement.classList.remove("barheld");
    lens.pressTo = 0; lens.flowing = true;
    if (!dragged && e.type === "pointerup") {
      const hit = document.elementFromPoint(e.clientX, e.clientY), b = hit && hit.closest && hit.closest(".pill button");
      const k = b ? b.dataset.tab : now, p = spot(k);
      if (p) lens.target = p.x + p.w / 2;
      if (b) { tapAt = performance.now(); buzz(); pick(k); }
    } else if (dragged) {
      const mid = (lens.l + lens.r) / 2;
      const near = lens.mids.reduce((a, m) => (Math.abs(m[1] - mid) < Math.abs(a[1] - mid) ? m : a), lens.mids[0]);
      lens.target = near[1];
      pick(near[0].dataset.tab);
    } else { const p = spot(now); if (p) lens.target = p.x + p.w / 2; }
    wake();
  }
  return { mount, mark, badge };
})();
