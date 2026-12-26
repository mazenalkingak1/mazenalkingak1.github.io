// AK1 service worker. The shell, the spec data and every page or photo visited are kept so the
// site opens on a weak or dropped connection. Online, the newest files win; a new build changes
// this file, which installs a fresh cache and removes the old one.
const V = 'ak1-07bd9d14c2';
// critical.css is not built any more (ak1-cssflat.mjs deletes it), so it is not precached: a path in
// this list that 404s used to reject the whole install and leave the old worker in place.
const SHELL = ['/', '/app.js?v=07bd9d14c2', '/style.css?v=07bd9d14c2', '/favicon.png'];
const FRESH = new Set(['/app.js', '/style.css', '/details.json', '/llms.txt', '/sitemap.xml']);

self.addEventListener('install', (e) => {
  // One file at a time, each failure contained: addAll is atomic, so a single missing path used to
  // reject the install, the new worker never activated, and the old cache survived. The shell is a
  // convenience for a slow connection, never a reason to fail an update.
  e.waitUntil(caches.open(V)
    .then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => false))))
    .then(() => self.skipWaiting()));
});
// One failing delete used to reject the whole cleanup, and a cache left behind is what makes a site
// look like it did not update. Each delete now stands on its own, and the sweep runs again on the
// first fetch after activation, so a leftover cache does not survive the next request either.
const cleanOld = () => caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('ak1-') && k !== V).map((k) => caches.delete(k).catch(() => false))))
  .catch(() => false);
let cleaned = false;
self.addEventListener('activate', (e) => {
  e.waitUntil(cleanOld().then(() => self.clients.claim()));
});

const keep = (req, res) => { if (res && res.ok && res.type === 'basic') { const c = res.clone(); caches.open(V).then((ch) => ch.put(req, c)).catch(() => {}); } return res; };

// Network first; a slow or failed network falls back to the saved copy, and the request keeps
// going in the background so the saved copy is refreshed.
function networkFirst(req, wait, fallbackUrl) {
  return new Promise((resolve) => {
    let done = false;
    const fromCache = () => caches.match(req).then((m) => m || (fallbackUrl ? caches.match(fallbackUrl) : undefined));
    const timer = setTimeout(() => { fromCache().then((m) => { if (m && !done) { done = true; resolve(m); } }); }, wait);
    fetch(req).then((res) => { clearTimeout(timer); keep(req, res); if (!done) { done = true; resolve(res); } })
      .catch(() => { clearTimeout(timer); fromCache().then((m) => { if (!done) { done = true; resolve(m || Response.error()); } }); });
  });
}

self.addEventListener('fetch', (e) => {
  if (!cleaned) { cleaned = true; cleanOld(); }
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') return;
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req, 4000, '/')); return; }
  // CSS and JS wait for the network rather than falling back to a saved copy after a few seconds:
  // a slow connection is better than a page drawn with last build's stylesheet. The saved copy is
  // still there for a connection that actually fails.
  if (FRESH.has(url.pathname)) { e.respondWith(fetch(req).then((res) => { keep(req, res); return res; }).catch(() => caches.match(req).then((m) => m || Response.error()))); return; }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/og.png' || url.pathname === '/favicon.png') {
    e.respondWith(caches.match(req).then((m) => m || fetch(req).then((res) => keep(req, res))));
  }
});
