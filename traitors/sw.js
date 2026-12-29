// Shows Traitors Night alerts that ntfy delivers by web push, even when the game is closed.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const ev = d.event || "message";
  if (ev === "message_delete" || ev === "message_clear") return;
  const m = d.message || {};
  const title = ev === "subscription_expiring" ? "Traitors Night" : m.title || "Traitors Night";
  const body = ev === "subscription_expiring" ? "Open the game to keep your alerts on." : m.message || "Something happened in the castle. Open the game.";
  e.waitUntil((async () => {
    // alerts from a finished or muted game are dropped (the page keeps the list in the "tn-mute" cache)
    if (ev === "message" && m.click) {
      try {
        const u = new URL(m.click), r = u.searchParams.get("room"), g = u.searchParams.get("g");
        const hit = await (await caches.open("tn-mute")).match("mute");
        const mute = hit ? await hit.json() : {};
        if (r && mute[r] && (!g || g === mute[r]) && m.title !== "Game over") return;
      } catch {}
    }
    // when the game is already on screen, the page itself shows what happened
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (wins.some(w => w.visibilityState === "visible" && w.focused)) return;
    await self.registration.showNotification(title, {
      body, icon: "icon-192.png", badge: "icon-192.png", tag: m.id || undefined,
      vibrate: [120, 60, 220], data: { click: m.click || self.registration.scope }
    });
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.click) || self.registration.scope;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) if (w.url.split("#")[0] === url.split("#")[0] && "focus" in w) return w.focus();
    for (const w of wins) if ("navigate" in w && "focus" in w) { try { await w.navigate(url); return w.focus(); } catch {} }
    return self.clients.openWindow(url);
  })());
});

// the game files: always fresh from the network, the last copy kept for when the signal drops
// the page is kept once, whatever stands behind the "?", so an old copy can never come back
const copyKey = r => (r.mode === "navigate" ? r.url.split(/[?#]/)[0] : r);
async function keepCopy(r, res) {
  const c = await caches.open("tn-app");
  if (r.mode === "navigate") await c.delete(copyKey(r), { ignoreSearch: true });
  await c.put(copyKey(r), res);
}
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(r);
      if (res && res.ok) keepCopy(r, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await caches.match(copyKey(r));
      if (hit) return hit;
      throw err;
    }
  })());
});
