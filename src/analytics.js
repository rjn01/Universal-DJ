// Visitor counts with GoatCounter: cookie-less, no personal data, free for
// personal projects. Off until a site code is put in index.html:
//   <meta name="udj-goatcounter" content="your-code" />
// Page views come from GoatCounter's own script; the few app events below are
// sent as "event" hits, so the dashboard shows how many people mix, play to the
// end and share, not just how many opened the page.

export const EVENTS = [
  'instant-set', 'mix-done', 'mix-failed', 'set-finished', 'share-click', 'opened-from-share', 'audius-down',
];

// Pure: a valid GoatCounter code is a subdomain label.
export function goatcounterCode(raw) {
  const code = String(raw || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(code) ? code : '';
}

// Pure: one event -> the path GoatCounter files it under.
export function eventPath(name, detail = '') {
  if (!EVENTS.includes(name)) return '';
  const tail = String(detail || '').toLowerCase().replace(/[^a-z0-9/-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return tail ? `${name}/${tail}` : name;
}

let enabled = false;
const queue = [];

export function startAnalytics(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || enabled) return enabled;
  const meta = doc.querySelector('meta[name="udj-goatcounter"]');
  const code = goatcounterCode(meta && meta.content);
  if (!code) return false;
  // never count the author's own testing
  const host = (doc.location && doc.location.hostname) || '';
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)) return false;
  const s = doc.createElement('script');
  s.async = true;
  s.src = 'https://gc.zgo.at/count.js';
  s.dataset.goatcounter = `https://${code}.goatcounter.com/count`;
  s.addEventListener('load', flush);
  doc.head.appendChild(s);
  enabled = true;
  return true;
}

function flush() {
  const gc = typeof window !== 'undefined' && window.goatcounter;
  if (!gc || typeof gc.count !== 'function') return;
  while (queue.length) {
    const path = queue.shift();
    try { gc.count({ path, title: path, event: true }); } catch { /* never break the app */ }
  }
}

export function track(name, detail) {
  if (!enabled) return;
  const path = eventPath(name, detail);
  if (!path) return;
  queue.push(path);
  flush();
}

export default { startAnalytics, track, eventPath, goatcounterCode, EVENTS };
