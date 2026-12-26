// Audius: FULL-LENGTH, artist-uploaded music with a free, key-less public API.
//
//   GET https://api.audius.co/v1/tracks/search?query=…&app_name=…
//   GET https://api.audius.co/v1/tracks/trending?genre=Techno&time=week&app_name=…
//   GET https://api.audius.co/v1/tracks/{id}/stream?app_name=…   -> 302 to a CDN
//
// Every endpoint (including the stream redirect target) answers with
// `Access-Control-Allow-Origin: *`, so the browser can fetch and decode the
// whole song directly. Artists upload these themselves and opt into streaming,
// which is what makes this the legal backbone of full-length sets.

export const AUDIUS_API = 'https://api.audius.co/v1';
export const AUDIUS_APP = 'universal-dj';
export const AUDIUS_WEB = 'https://audius.co';

// DJ mixes on Audius run for an hour; jingles run for 20 seconds. A set wants songs.
export const MIN_SONG_SEC = 60;
export const MAX_SONG_SEC = 12 * 60;

// Our style names -> Audius genre labels (exact strings the API uses).
export const STYLE_GENRES = {
  techno: ['Techno', 'Tech House'],
  hardtechno: ['Techno', 'Hardstyle'],
  house: ['House', 'Tech House', 'Deep House'],
  metal: ['Metal'],
  rock: ['Rock', 'Alternative'],
  dubstep: ['Dubstep'],
  dnb: ['Drum & Bass'],
  electro: ['Electronic', 'Electro'],
  ambient: ['Ambient', 'Downtempo'],
};

export function genresForStyle(style) {
  return STYLE_GENRES[style] || STYLE_GENRES.techno;
}

export function isSongLength(sec) {
  return Number.isFinite(sec) && sec >= MIN_SONG_SEC && sec <= MAX_SONG_SEC;
}

export function audiusStreamUrl(id) {
  return `${AUDIUS_API}/tracks/${encodeURIComponent(id)}/stream?app_name=${AUDIUS_APP}`;
}

// Pure mapper: raw Audius tracks -> our normalized track shape. Unit-tested.
// Drops anything that is gated, unstreamable, or not song-length.
export function mapAudiusResults(results, { songsOnly = true } = {}) {
  if (!Array.isArray(results)) return [];
  return results
    .filter((e) => e && e.id && e.title)
    .filter((e) => e.is_streamable !== false && !e.is_stream_gated && e.is_delete !== true)
    .filter((e) => !songsOnly || isSongLength(e.duration))
    // uploads labelled as clips are not the song, however long the file is
    .filter((e) => !songsOnly || !/\b(preview|snippet|teaser|sample pack|demo clip)\b/i.test(e.title))
    .map((e) => {
      const user = e.user || {};
      const art = e.artwork || {};
      return {
        provider: 'audius',
        id: `au-${e.id}`,
        providerId: String(e.id),
        title: String(e.title).trim(),
        artist: String(user.name || user.handle || 'Unknown').trim(),
        album: '',
        cover: art['480x480'] || art['150x150'] || '',
        duration: Math.round(e.duration || 0),
        genre: e.genre || '',
        bpm: Number(e.bpm) > 0 ? Number(e.bpm) : 0,
        plays: e.play_count || 0,
        link: e.permalink ? `${AUDIUS_WEB}${e.permalink}` : '',
        preview: audiusStreamUrl(e.id),   // the WHOLE song, not a preview
        _full: true,
      };
    });
}

// Audius is a network of community nodes; a bad hour happens. Each call gets
// one retry with backoff on network errors, 429 and 5xx. After 3 failures in a
// row the breaker opens for a minute: calls fail at once, so searches fall
// through to previews and synth instead of hanging on every song.
const BREAKER_FAILS = 3;
const BREAKER_MS = 60000;
const breaker = { fails: 0, openUntil: 0 };
let fetchImpl = (...args) => fetch(...args);
let sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// test seam: swap fetch/sleep/clock, reset the breaker
export function _setAudiusTransport({ fetch: f, sleep: z } = {}) {
  if (f) fetchImpl = f;
  if (z) sleep = z;
  breaker.fails = 0;
  breaker.openUntil = 0;
}

export function audiusHealth(now = Date.now()) {
  return { down: now < breaker.openUntil, fails: breaker.fails, retryAt: breaker.openUntil };
}

export class AudiusDown extends Error {
  constructor(msg = 'Audius is not answering right now') { super(msg); this.name = 'AudiusDown'; }
}

const retryable = (status) => status === 429 || status >= 500;

async function getOnce(url, timeout) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : 0;
  try {
    const res = await fetchImpl(url, controller ? { signal: controller.signal } : {});
    if (!res.ok) {
      const err = new Error(`audius ${res.status}`);
      err.retry = retryable(res.status);
      throw err;
    }
    return await res.json();
  } catch (err) {
    if (err && err.retry === undefined) err.retry = true;   // network error / timeout
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(url, timeout = 10000) {
  if (Date.now() < breaker.openUntil) throw new AudiusDown();
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await getOnce(url, timeout);
      breaker.fails = 0;
      return data;
    } catch (err) {
      last = err;
      if (!err.retry) break;
      if (attempt === 0) await sleep(600 + Math.random() * 400);
    }
  }
  if (last && last.retry) {
    breaker.fails += 1;
    if (breaker.fails >= BREAKER_FAILS) breaker.openUntil = Date.now() + BREAKER_MS;
  }
  throw last;
}

export async function searchAudius(query, limit = 8) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `${AUDIUS_API}/tracks/search?query=${encodeURIComponent(q)}&limit=${Math.min(50, limit * 2)}&app_name=${AUDIUS_APP}`;
  const data = await getJson(url);
  return mapAudiusResults(data && data.data).slice(0, limit);
}

export async function trendingAudius(genre, { time = 'week', limit = 20 } = {}) {
  const url = `${AUDIUS_API}/tracks/trending?genre=${encodeURIComponent(genre)}&time=${time}&limit=${Math.min(100, limit)}&app_name=${AUDIUS_APP}`;
  const data = await getJson(url);
  return mapAudiusResults(data && data.data);
}

// Deterministic-per-seed shuffle so "instant set" gives a fresh crate each tap.
export function shuffle(list, seed = Date.now()) {
  const out = [...list];
  let s = (seed >>> 0) || 1;
  const rnd = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// How far (in %) a track must be warped to sit in a tempo pocket, allowing
// half/double time. 0 = already inside. Unknown BPM counts as a mild miss.
export function tempoMiss(bpm, [lo, hi]) {
  if (!(bpm > 0)) return 6;
  let best = Infinity;
  for (const r of [0.5, 1, 2]) {
    const b = bpm * r;
    const miss = b < lo ? (lo - b) / lo : b > hi ? (b - hi) / hi : 0;
    best = Math.min(best, miss * 100);
  }
  return best;
}

// Pick `count` tracks across several genre charts: unique by id AND by artist,
// so a set never plays the same producer back-to-back. With a tempo `range`,
// tracks that would need a big (pitch-shifting) warp go to the back of the line.
export function pickInstantCrate(lists, count = 8, seed = Date.now(), range = null) {
  let pool = shuffle(lists.flat(), seed);
  if (range) {
    const close = pool.filter((t) => tempoMiss(t.bpm, range) <= 6);
    const far = pool.filter((t) => tempoMiss(t.bpm, range) > 6);
    pool = [...close, ...far];
  }
  const seenId = new Set();
  const seenArtist = new Set();
  const out = [];
  for (const t of pool) {
    const artist = (t.artist || '').toLowerCase();
    if (seenId.has(t.id) || seenArtist.has(artist)) continue;
    seenId.add(t.id);
    seenArtist.add(artist);
    out.push(t);
    if (out.length >= count) break;
  }
  return out;
}

// Regional scenes. Audius has no "Bollywood" genre, so a scene is a set of
// searches (plus genre charts where Audius has them), combined with the
// chosen style so "Bollywood + techno" finds desi techno edits first.
export const SCENES = {
  global: { label: 'Global', words: [], charts: [] },
  bollywood: {
    label: 'Bollywood',
    words: ['bollywood', 'bollywood remix', 'desi remix', 'punjabi', 'hindi remix', 'bollywood mashup'],
    charts: [],
  },
  latin: {
    label: 'Latin',
    words: ['reggaeton', 'latin house', 'latin remix', 'spanish remix', 'cumbia remix', 'dembow'],
    charts: ['Latin', 'Moombahton'],
  },
};
export const SCENE_NAMES = Object.keys(SCENES);

// Search words a style adds to a scene ("bollywood techno", "reggaeton dubstep").
const STYLE_WORDS = {
  techno: 'techno', hardtechno: 'hard techno', house: 'house', metal: 'metal', rock: 'rock',
  dubstep: 'dubstep', dnb: 'drum and bass', electro: 'electro', ambient: 'chill',
};

// Pure: the ordered list of searches for a scene + style. Style-specific
// searches come first so the crate leans toward the chosen genre.
export function sceneQueries(scene, style) {
  const sc = SCENES[scene];
  if (!sc || !sc.words.length) return [];
  const sw = STYLE_WORDS[style] || '';
  const base = sc.words[0];
  const out = sw ? [`${base} ${sw}`, `${sc.words[1]} ${sw}`] : [];
  for (const w of sc.words) if (!out.includes(w)) out.push(w);
  return out;
}

// One tap -> a crate of full-length tracks for a genre (and optional scene).
export async function instantCrate(style, { count = 8, seed = Date.now(), range = null, scene = 'global' } = {}) {
  if (scene && scene !== 'global' && SCENES[scene]) return sceneCrate(scene, style, { count, seed, range });
  const genres = genresForStyle(style);
  const lists = await Promise.all(genres.map(async (g) => {
    const out = [];
    for (const time of ['week', 'month']) {
      try { out.push(...await trendingAudius(g, { time, limit: 40 })); } catch { /* try next */ }
      if (out.length >= count * 2) break;
    }
    return out;
  }));
  return pickInstantCrate(lists, count, seed, range);
}

// Scene crate: style-specific searches first, then the scene's wider words and
// charts. Unique by artist, tempo-close tracks first, same as instant sets.
export async function sceneCrate(scene, style, { count = 8, seed = Date.now(), range = null } = {}) {
  const sc = SCENES[scene];
  const lists = [];
  const queries = sceneQueries(scene, style);
  const results = await Promise.all(queries.map((q) => searchAudius(q, 25).catch(() => [])));
  // the style-specific searches get their own list so the shuffle cannot bury them
  lists.push(...results);
  for (const g of sc.charts) {
    try { lists.push(await trendingAudius(g, { time: 'month', limit: 40 })); } catch { /* next */ }
  }
  const styled = pickInstantCrate(results.slice(0, 2), Math.ceil(count / 2), seed, range);
  const rest = pickInstantCrate(lists, count * 2, seed + 1, range);
  const seen = new Set(styled.map((t) => t.id));
  const artists = new Set(styled.map((t) => (t.artist || '').toLowerCase()));
  const out = [...styled];
  for (const t of rest) {
    if (out.length >= count) break;
    const a = (t.artist || '').toLowerCase();
    if (seen.has(t.id) || artists.has(a)) continue;
    seen.add(t.id); artists.add(a); out.push(t);
  }
  return out;
}

export default {
  SCENES, SCENE_NAMES, sceneQueries, sceneCrate,
  AUDIUS_API, STYLE_GENRES, genresForStyle, mapAudiusResults, searchAudius,
  trendingAudius, instantCrate, pickInstantCrate, audiusStreamUrl, isSongLength, shuffle,
};
