/* Solo Levelling System service worker — offline-first PWA + notifications.
   After one online load, the app shell, Next.js hashed assets and fonts are
   cached so the System opens fully offline on phone and laptop. Player state
   itself lives in localStorage and syncs to Supabase when back online
   (see app/page.tsx). Supabase/API requests are never cached here.
   Note: closed-app push requires a push server + VAPID keys (future upgrade).
   Current notifications fire while the app/PWA is open via showNotification. */
const VERSION = "v3";
const SHELL_CACHE = `solo-system-shell-${VERSION}`;
const STATIC_CACHE = `solo-system-static-${VERSION}`;
const FONT_CACHE = `solo-system-fonts-${VERSION}`;
const KEEP_CACHES = [SHELL_CACHE, STATIC_CACHE, FONT_CACHE];
const SHELL_URLS = ["/", "/manifest.webmanifest", "/icon.svg"];

/* Precache the shell AND the hashed /_next/static assets + Google Fonts it
   references, so a single online visit is enough for full offline use
   (assets fetched before the SW controls the page would otherwise be missed). */
async function precache() {
  const shell = await caches.open(SHELL_CACHE);
  await shell.addAll(SHELL_URLS);
  try {
    const html = await (await fetch("/", { cache: "no-cache" })).text();
    const assetUrls = new Set();
    const re = /(?:src|href)="([^"]+)"/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      const u = m[1];
      if (u.startsWith("/_next/static/")) assetUrls.add(u);
    }
    if (assetUrls.size) {
      const statik = await caches.open(STATIC_CACHE);
      await Promise.allSettled([...assetUrls].map((u) => statik.add(u)));
    }
    // Google Fonts stylesheet + the woff2 files it points at.
    const fontCssMatch = html.match(/href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/);
    if (fontCssMatch) {
      // HTML escapes & as &amp;; cache under the URL the browser will request.
      const fontCssUrl = fontCssMatch[1].replace(/&amp;/g, "&");
      const fonts = await caches.open(FONT_CACHE);
      const cssRes = await fetch(fontCssUrl);
      if (cssRes.ok) {
        await fonts.put(fontCssUrl, cssRes.clone());
        const css = await cssRes.text();
        const files = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((x) => x[1]);
        await Promise.allSettled(files.map((u) => fonts.add(u)));
      }
    }
  } catch (e) {
    /* Shell is cached; runtime caching will fill in the rest online. */
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP_CACHES.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreSearch: false });
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const network = fetch(req)
    .then((res) => {
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => hit);
  return hit || network;
}

async function navigationHandler(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put("/", res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const hit = (await cache.match(req)) || (await cache.match("/"));
    if (hit) return hit;
    return new Response(
      "<!doctype html><title>THE SYSTEM</title><body style='background:#020610;color:#35d6ff;font-family:monospace;padding:2rem'>&gt;_ OFFLINE. Open the System once with internet so it can cache itself, Player.</body>",
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Google Fonts: cache-first so the HUD fonts work offline.
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(req, FONT_CACHE).catch(() => fetch(req)));
    return;
  }
  // Never cache Supabase or any other cross-origin API traffic.
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(navigationHandler(req));
    return;
  }
  // Hashed build assets never change under the same URL: cache-first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(req, STATIC_CACHE));
    return;
  }
  // Manifest, icon and anything else same-origin: stale-while-revalidate.
  event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow("/");
    })
  );
});
