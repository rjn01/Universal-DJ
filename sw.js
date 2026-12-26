// Offline shell for the installed app. The booth (HTML/CSS/JS) is cached so it
// opens instantly and works on a plane with your own files; music streams and
// searches always go to the network and are never cached here.
// VERSION and SHELL are rewritten on deploy by scripts/build-site.mjs (commit
// hash + the files shipped). Never bump this by hand; locally the fetch handler
// is network-first, so edits show up on reload anyway.
const VERSION = 'udj-dev';
const SHELL = [
  './', 'index.html', 'css/styles.css', 'manifest.webmanifest',
  'assets/icon-192.png', 'assets/icon-512.png', 'assets/fonts/big-shoulders-display-latin.woff2',
  'src/ui.js', 'src/producer.js', 'src/setplayer.js', 'src/liveset.js', 'src/mixgraph.js',
  'src/render.js', 'src/share.js', 'src/recipe.js', 'src/techno.js', 'src/setcompiler.js',
  'src/camelot.js', 'src/debug.js', 'src/config.js', 'src/audius.js', 'src/api.js',
  'src/resolve.js', 'src/analyze.js', 'src/synth.js', 'src/wav.js', 'src/effects.js',
  'src/playlistText.js', 'src/fft.js', 'src/keys.js', 'src/guide.js', 'src/guilloche.js', 'src/analytics.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Same-origin GETs: network first (so updates land), cache as the fallback.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html'))),
  );
});
