/* SetRep offline support.
   Keeps a copy of the app on the phone. When online, it always fetches the newest version
   (so updates show up right away) and refreshes the saved copy; when offline, it uses the saved copy.
   Your workout data is NOT stored here — that lives in the app's on-device database. */
const CACHE = "setrep-v8";
// Photo line-up files (vendor/, ~16 MB) live in their own cache that app updates don't wipe.
// They're only downloaded the first time you compare photos. Bump this name only if vendor/ files change.
const VENDOR_CACHE = "setrep-vendor-v1";
// Exercise demo photos (exercises/, ~10 MB) also live in their own cache.
// Downloaded the first time you open an exercise's detail view. Bump only if photos change.
const EX_CACHE = "setrep-exercises-v1";
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon-192-v3.png",
  "icons/icon-512-v3.png",
  "icons/icon-maskable-512-v3.png",
  "fonts/saira-condensed-latin-600-normal.woff2",
  "fonts/saira-condensed-latin-700-normal.woff2",
  "fonts/saira-condensed-latin-800-normal.woff2",
  "fonts/figtree-latin-400-normal.woff2",
  "fonts/figtree-latin-500-normal.woff2",
  "fonts/figtree-latin-600-normal.woff2",
  "fonts/figtree-latin-700-normal.woff2",
  "fonts/ibm-plex-mono-latin-500-normal.woff2",
  "fonts/ibm-plex-mono-latin-600-normal.woff2"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== VENDOR_CACHE && k !== EX_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/vendor/")) {
    // Big files that never change: use the saved copy if there is one, otherwise download once and keep it.
    e.respondWith(caches.open(VENDOR_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  if (url.pathname.includes("/exercises/")) {
    // Exercise demo photos: download once and keep them, same as vendor files.
    e.respondWith(caches.open(EX_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
    return;
  }
  // "no-cache" = always ask GitHub whether there's a newer copy (cheap if nothing changed),
  // instead of trusting the browser's 10-minute copy. Offline falls back to the saved copy.
  e.respondWith(
    fetch(req, { cache: "no-cache" })
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then(hit => hit || (req.mode === "navigate" ? caches.match("index.html") : undefined)))
  );
});
