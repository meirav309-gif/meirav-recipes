/* המתכונים של מירב - service worker
   App shell: cache-first. Drive API: network only, never cached (IndexedDB holds data). */
const CACHE = "meirav-recipes-shell-v2";
const SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./styles.css",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then(async (c) => {
        await c.addAll(SHELL);
        // Best-effort: precache JSZip so photo unzip also works offline.
        await c.add("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js").catch(() => {});
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;

  // Google Drive / GIS API traffic: network only, never cached.
  if (url.hostname.endsWith("googleapis.com") || url.hostname === "accounts.google.com") {
    return; // default network handling
  }

  // Same-origin app shell files: cache-first, refresh in background.
  // Other same-origin requests (e.g. local-mode data files) go straight to
  // the network; IndexedDB is the data cache, not the SW.
  const name = url.pathname.split("/").pop();
  const isShell = name === "" ||
    ["index.html", "app.js", "styles.css", "manifest.webmanifest", "icon-192.png", "icon-512.png"].includes(name);
  if (url.origin === self.location.origin && isShell) {
    e.respondWith(
      caches.match(e.request, { ignoreSearch: true }).then((hit) => {
        const net = fetch(e.request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    );
    return;
  }

  // CDN libraries (JSZip): cache-first runtime cache so offline keeps working.
  if (url.hostname === "cdnjs.cloudflare.com") {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }))
    );
  }
});
