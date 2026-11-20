// Free song sources.
// Search: iTunes Search API over JSONP (script tags bypass CORS, so no blocked
// request appears in the console and real track metadata is returned).
// Audio: the iTunes preview host answers with `Access-Control-Allow-Origin: *`,
// so a normal fetch works. If search or preview ever fails, we fall back to a
// deterministic procedural generator so the app ALWAYS has playable audio.

import { genPcm, hash31 } from './synth.js';

const ITUNES_SEARCH = 'https://itunes.apple.com/search';
const JAMENDO_BASE = 'https://api.jamendo.com/v3.0/tracks/';
const JAMENDO_ID_KEY = 'udj:jamendo-client-id';
const JAMENDO_FULL_KEY = 'udj:full-music';

const log = (msg) => { try { if (typeof window !== 'undefined' && window.dbg) window.dbg.info('[api] ' + msg); } catch {} };

// Pure mapper: raw iTunes search result -> our normalized track shape. Unit-tested.
export function mapItunesResults(results) {
  if (!Array.isArray(results)) return [];
  return results
    .filter((e) => e && e.trackId)
    .map((e) => ({
      provider: 'itunes',
      id: `it-${e.trackId}`,
      title: e.trackName || 'Unknown',
      artist: e.artistName || 'Unknown',
      album: e.collectionName || '',
      cover: e.artworkUrl60 ? e.artworkUrl60.replace('60x60', '300x300') : '',
      duration: Math.round((e.trackTimeMillis || 30000) / 1000),
      preview: e.previewUrl || '',
    }));
}

// JSONP request helper (browser only). Inject a <script> whose onload invokes the
// callback; bypasses CORS entirely. Resolves with the parsed JSON payload.
export function jsonpRequest(url, callbackParam = 'callback', timeout = 9000) {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return reject(new Error('jsonp needs a browser'));
    }
    const cb = 'udjcb' + Math.random().toString(36).slice(2, 9);
    const script = document.createElement('script');
    const sep = url.includes('?') ? '&' : '?';
    const finish = () => {
      delete window[cb];
      try { script.remove(); } catch {}
      clearTimeout(timer);
    };
    window[cb] = (data) => { finish(); resolve(data); };
    script.onerror = () => { finish(); reject(new Error('jsonp network error')); };
    script.src = url + sep + callbackParam + '=' + cb;
    document.head.appendChild(script);
    const timer = setTimeout(() => { finish(); reject(new Error('jsonp timeout')); }, timeout);
  });
}

export async function searchItunes(query, limit = 8) {
  const url = `${ITUNES_SEARCH}?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`;
  const data = await jsonpRequest(url);
  return mapItunesResults(data && data.results);
}

// High-level search: iTunes JSONP first (one retry for transient failures),
// deterministic generator as the guaranteed fallback.
export async function searchSongs(query, limit = 8, opts = {}) {
  if (!query || !query.trim()) return [];

  // FULL-music search (Jamendo). Jamendo's `audio` field is the complete
  // Creative-Commons track, not a preview — used first when the user opted in
  // and configured their (free) client_id.
  if (opts.full && getJamendoClientId()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const tracks = await searchJamendo(query, limit);
        if (tracks.length) { log(`jamendo full ok -> ${tracks.length} tracks`); return tracks; }
      } catch (err) {
        log(`jamendo attempt ${attempt + 1} failed (${err.message})`);
      }
    }
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const tracks = await searchItunes(query, limit);
      if (tracks.length) return tracks;
    } catch (err) {
      log(`iTunes attempt ${attempt + 1} failed (${err.message})`);
    }
  }
  return fallbackSearch(query, limit);
}

/* ---------------------------------------------------------------------------
 * Jamendo (FULL-LENGTH Creative-Commons music)
 * ---------------------------------------------------------------------------
 * GET https://api.jamendo.com/v3.0/tracks/?client_id=…&format=json&search=…
 *   results[].name / artist_name / image / duration / audio   <- full stream URL
 * The client_id is free (devportal.jamendo.com). We never hardcode it: it is
 * stored in localStorage and injected here so the secret stays out of git.
 * ------------------------------------------------------------------------- */

export function getJamendoClientId() {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(JAMENDO_ID_KEY) || '';
  } catch { return ''; }
}

export function setJamendoClientId(id) {
  const v = String(id || '').trim();
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(JAMENDO_ID_KEY, v); } catch {}
  return v;
}

export function isFullMusicEnabled() {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(JAMENDO_FULL_KEY) === '1';
  } catch { return false; }
}

export function setFullMusicEnabled(on) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(JAMENDO_FULL_KEY, on ? '1' : '0'); } catch {}
  return !!on;
}

// Pure mapper: raw Jamendo results -> our normalized track shape. Unit-tested.
export function mapJamendoResults(results) {
  if (!Array.isArray(results)) return [];
  return results
    .map((e) => ({
      provider: 'jamendo',
      id: `jm-${e.id}`,
      title: e.name || 'Unknown',
      artist: e.artist_name || 'Unknown',
      album: e.album_name || '',
      cover: e.image || '',
      duration: Math.round(e.duration || 0),
      license: e.license_ccurl || '',
      preview: e.audio || '',               // FULL audio stream (CC-licensed)
      _full: true,                          // surface CORS failures, no synth swap
    }))
    .filter((t) => t.preview);
}

export async function searchJamendo(query, limit = 8, clientId = getJamendoClientId()) {
  if (!clientId) throw new Error('Jamendo client_id is not configured');
  const params = new URLSearchParams({
    client_id: clientId, format: 'json', limit: String(limit),
    search: query, audioformat: 'mp32',   // VBR mp3 — best default for playback
  });
  const res = await fetch(`${JAMENDO_BASE}?${params}`);
  if (!res.ok) throw new Error(`jamendo search failed: ${res.status}`);
  const data = await res.json();
  if (!data || !data.results || (data.headers && data.headers.status !== 'success')) {
    throw new Error((data && data.headers && data.headers.error_message) || 'jamendo returned no results');
  }
  return mapJamendoResults(data.results);
}

// ---------------------------------------------------------------------------
// Deterministic fallback generator (offline). Produces a playable PCM descriptor
// via the shared synth; the producer engine turns it into an AudioBuffer.
// ---------------------------------------------------------------------------
let fallbackSeq = 0;
const GENRES = ['Neon Groove', 'Midnight Signal', 'Analog Dreams', 'Pixel Pulse', 'Solar Echo'];

export function fallbackSearch(query, limit = 8) {
  const q = query || 'synthetic';
  const out = [];
  for (let i = 0; i < limit; i++) {
    fallbackSeq++;
    out.push(genTrack(`fb-${fallbackSeq}-${Date.now()}`, `${q} (${i + 1})`, GENRES[i % GENRES.length]));
  }
  return out;
}

export function genTrack(id, title, artist) {
  const seed = hash31(`${id}-${title}`);
  const pcm = genPcm({ sr: 44100, dur: 28, seed });
  return {
    provider: 'generator',
    id, title, artist,
    album: 'Procedural', cover: '',
    duration: pcm.dur, preview: null,
    _pcm: pcm,
  };
}

// For real-search tracks that end up with no usable preview, build PCM too.
function ensurePcm(track) {
  if (track._pcm) return track._pcm;
  const seed = hash31(`${track.id}-${track.title}`);
  return genPcm({ sr: 44100, dur: 30, seed });
}

// ---- FULL-LENGTH sources ---------------------------------------------
// iTunes only serves 30-second previews. To play complete songs these helpers
// produce tracks whose `preview` points at a WHOLE file (a local blob: URL or a
// direct https file URL). resolveAudioSource fetches them exactly like previews,
// so the rest of the pipeline is unchanged.

const uid = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// A song picked from the user's own device (decode the ENTIRE file).
export function localFileTrack(file) {
  const name = (file && file.name || 'Local audio').replace(/\.[^.]+$/, '');
  return {
    provider: 'local',
    id: uid(),
    title: name,
    artist: 'On this device',
    album: '', cover: '', duration: 0,
    preview: URL.createObjectURL(file),
    _full: true, _file: file,
  };
}

// A direct audio file URL (mp3/m4a/flac/ogg…) the user pasted. Requires the
// host to allow CORS; otherwise it falls back to the synth generator.
export function urlFileTrack(url, fallbackTitle) {
  let name = (url || '').split('/').pop() || 'Stream';
  try { name = decodeURIComponent(name); } catch {}
  name = name.replace(/\.[^.]+$/, '') || 'Stream';
  return {
    provider: 'http',
    id: `stream-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: fallbackTitle && fallbackTitle.trim() ? fallbackTitle.trim() : name,
    artist: 'Direct URL', album: 'Stream', cover: '', duration: 0,
    preview: url, _full: true,
  };
}

export function needsGenerator(track) {
  return !track.preview || track.preview.length === 0;
}

// Snapshot a preview URL into a local Blob token so decode works. The iTunes
// preview host sends CORS headers; throws on any failure so we can fall back.
export async function fetchTrackPreview(url) {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`preview fetch failed: ${res.status}`);
  return res.blob();
}

// Resolve the audio a track should be decoded from: preview Blob when possible,
// otherwise a synthesized PCM descriptor. The payload is returned as `subject`
// so the producer engine can `decode({ kind, subject })` uniformly.
// Never rejects.
export async function resolveAudioSource(track) {
  if (!needsGenerator(track)) {
    try {
      const blob = await fetchTrackPreview(track.preview);
      log(`preview ok -> ${track.title}`);
      return { kind: 'blob', subject: blob };
    } catch (err) {
      // USER-chosen full sources must not silently become a synth: surface the
      // real reason (usually the host blocked CORS) so it is logged clearly.
      if (track._full) throw err;
      log(`preview blocked (${err.message}), falling back to synth -> ${track.title}`);
    }
  }
  return { kind: 'pcm', subject: ensurePcm(track) };
}