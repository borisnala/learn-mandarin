// Opens the app instantly and offline and updates it in the background (stale while revalidate, asking with the file's
// ETag, so an unchanged file costs a 304). /api is never cached here: each account's data is cached by store.js.
// Reminders: the push carries no words. The service worker asks the server, with the learner's own cookie, what to show.
const VERSION = "lm-4";
const SHELL = ["/", "/app.js", "/app.css", "/course.js", "/store.js", "/glass.js", "/manifest.webmanifest", "/icon-192.png", "/favicon-32.png", "/apple-touch-icon.png", "/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const path = url.pathname === "/index.html" ? "/" : url.pathname;
  if (!SHELL.includes(path)) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(path);
    const fresh = fetch(path, { cache: "no-cache" }).then((r) => { if (r.ok) c.put(path, r.clone()); return r; });
    if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
    return fresh;
  }));
});

self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let title = "Learn Mandarin", body = "A few minutes of Mandarin keeps your streak.", place = "learn", tag = "";
    try {
      const r = await fetch("/api/notifications/latest", { credentials: "same-origin" });
      if (r.ok) { const d = await r.json(); if (d.title) ({ title, body, place, tag } = d); }
    } catch { /* the plain words above still show */ }
    await self.registration.showNotification(title, { body, icon: "/icon-192.png", badge: "/favicon-32.png", tag: tag || undefined, data: { place } });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const place = (e.notification.data && e.notification.data.place) || "";
  const safe = /^(learn|review|league|progress|me)$/.test(place) ? place : "learn";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) if ("focus" in c) { c.postMessage({ place: safe }); return c.focus(); }
    return self.clients.openWindow("/#" + safe);
  })());
});
