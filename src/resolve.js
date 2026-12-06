// Turn a pasted entry (a search phrase, a Spotify link, a YouTube link) into an
// actual playable track. This is where "share your playlist" meets reality:
// we can read links' metadata, but we never download anybody's audio.

import { searchSongs, genTrack, searchJamendo, getJamendoClientId } from './api.js';
import { searchAudius } from './audius.js';
import { hash31 } from './synth.js';

export function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'feat', 'ft', 'official', 'video', 'audio', 'lyrics', 'remaster', 'remastered', 'version', 'edit', 'mix']);

function tokens(s) {
  return normalizeText(s).split(' ').filter((w) => w && !STOP.has(w));
}

// How well does a search result match what the user pasted?
export function scoreMatch(entry, track) {
  const wantTitle = tokens(entry.title);
  const wantArtist = tokens(entry.artist);
  const gotTitle = tokens(track.title);
  const gotArtist = tokens(track.artist);
  if (!gotTitle.length) return 0;

  const overlap = (a, b) => {
    if (!a.length || !b.length) return 0;
    const set = new Set(b);
    let hit = 0;
    for (const w of a) if (set.has(w)) hit++;
    return hit / Math.max(a.length, 1);
  };

  let score = overlap(wantTitle, gotTitle) * 0.62;
  if (wantArtist.length) score += overlap(wantArtist, gotArtist) * 0.3;
  // exact phrase bonus
  const nt = normalizeText(track.title);
  const wt = normalizeText(entry.title);
  if (wt && nt === wt) score += 0.12;
  if (wt && nt.includes(wt)) score += 0.08;
  if (track.preview) score += 0.05;
  return Math.max(0, Math.min(1, score));
}

// Stricter score for FULL-length sources. Audius is full of remixes and
// bootlegs whose uploader is the remixer ("One More Time (Xavi Remix)" by
// Xavi), so the wanted artist may live in the title instead of the artist
// field. A same-named song by somebody else must NOT win.
export function fullScore(entry, track) {
  const wantTitle = tokens(entry.title);
  const wantArtist = tokens(entry.artist);
  const gotTitle = tokens(track.title);
  if (!gotTitle.length || !wantTitle.length) return 0;
  const gotAll = new Set([...tokens(track.artist), ...gotTitle]);
  const hits = (want, have) => want.filter((w) => have.has(w)).length / want.length;

  let score = hits(wantTitle, new Set(gotTitle)) * 0.62;
  const nt = normalizeText(track.title);
  const wt = normalizeText(entry.title);
  if (nt === wt) score += 0.12;
  else if (nt.includes(wt)) score += 0.08;
  if (wantArtist.length) {
    const artistHit = hits(wantArtist, gotAll);
    score += artistHit * 0.3;
    if (artistHit < 0.5) score *= 0.5;
  } else {
    score += 0.1;
  }
  return Math.max(0, Math.min(1, score));
}

export const FULL_MATCH_MIN = 0.6;

// Find a full-length version of the entry. Never throws.
export async function findFullLength(entry, query, { searchers } = {}) {
  const list = searchers || defaultFullSearchers();
  for (const search of list) {
    let found = [];
    try { found = await search(query); } catch { found = []; }
    let best = null;
    let bestScore = 0;
    for (const c of found || []) {
      const s = fullScore(entry, c);
      if (s > bestScore) { bestScore = s; best = c; }
    }
    if (best && bestScore >= FULL_MATCH_MIN) return { track: best, match: bestScore };
  }
  return null;
}

function defaultFullSearchers() {
  const out = [(q) => searchAudius(q, 8)];
  if (getJamendoClientId()) out.push((q) => searchJamendo(q, 8));
  return out;
}

function isRemixOf(entry, track) {
  const t = normalizeText(track.title);
  const want = normalizeText(entry.title);
  return /\b(remix|edit|bootleg|flip|vip|rework)\b/.test(t) && !/\b(remix|edit|bootleg|flip|vip|rework)\b/.test(want);
}

function synthFallback(entry, reason) {
  const title = entry.title || entry.query || 'Generated track';
  const artist = entry.artist || 'Universal DJ';
  const track = genTrack(`gen-${hash31(title)}`, title, artist);
  return { entry, track, match: 0, fidelity: 'synth', note: reason };
}

// oEmbed is the only public, key-less way to read a link's title. It may be
// blocked by CORS in some browsers — that's fine, we degrade to a text prompt.
export async function fetchOEmbed(entry, timeout = 6000) {
  const provider = entry.provider;
  let url = '';
  if (provider === 'spotify') {
    url = `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${entry.id}`)}`;
  } else if (provider === 'youtube') {
    url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${entry.id}`)}&format=json`;
  } else {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal, mode: 'cors' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.title) return null;
    return { title: data.title, artist: data.author_name || '' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Does the user already own this track? Their files beat any preview.
export function libraryMatch(entry, library) {
  if (!library || !library.length) return null;
  let best = null;
  let bestScore = 0;
  for (const track of library) {
    const s = scoreMatch(entry, track);
    if (s > bestScore) { bestScore = s; best = track; }
  }
  return bestScore >= 0.6 ? { track: best, match: bestScore } : null;
}

export async function resolveEntry(entry, { limit = 6, library = [], full = true, searchers } = {}) {
  if (!entry) return null;

  // an entry that already carries a resolved full track (instant sets)
  if (entry.kind === 'track' && entry.track) {
    return { entry, track: entry.track, match: 1, fidelity: entry.track._full ? 'full' : 'preview', note: entry.track.provider || '' };
  }

  // an entry created by dropping a file always plays that file
  if (entry.kind === 'local' && entry.track) {
    return { entry, track: entry.track, match: 1, fidelity: 'full', note: 'local file' };
  }

  let queryEntry = entry;
  if (entry.kind === 'ref') {
    const meta = await fetchOEmbed(entry);
    if (!meta) {
      return synthFallback(
        { ...entry, title: entry.title || entry.id },
        'could not read that link — paste "Artist - Title" instead',
      );
    }
    queryEntry = {
      ...entry,
      kind: 'query',
      title: meta.title,
      artist: meta.artist,
      query: `${meta.artist} ${meta.title}`.trim(),
    };
  }

  const query = queryEntry.query || `${queryEntry.artist || ''} ${queryEntry.title || ''}`.trim();
  if (!query) return synthFallback(queryEntry, 'nothing to search for');

  // 1. the user's own library wins — full length, no stretch artefacts
  const local = libraryMatch(queryEntry, library);
  if (local) {
    return { entry: queryEntry, track: local.track, match: local.match, fidelity: 'full', note: 'from your library' };
  }

  // 2. a FULL-length, artist-licensed stream (Audius, Jamendo when configured)
  if (full) {
    const hit = await findFullLength(queryEntry, query, { searchers });
    if (hit) {
      return {
        entry: queryEntry,
        track: hit.track,
        match: hit.match,
        fidelity: 'full',
        note: isRemixOf(queryEntry, hit.track) ? `full-length remix via ${hit.track.provider}` : `full length via ${hit.track.provider}`,
      };
    }
  }

  // 3. otherwise streamable metadata + a legal 30-second preview

  let candidates = [];
  try {
    candidates = await searchSongs(query, limit);
  } catch {
    candidates = [];
  }
  if (!candidates.length) return synthFallback(queryEntry, 'search failed — using a generated track');

  let best = null;
  let bestScore = 0;
  for (const c of candidates) {
    const s = scoreMatch(queryEntry, c);
    if (s > bestScore) { bestScore = s; best = c; }
  }
  if (!best) return synthFallback(queryEntry, 'no usable match');

  const fidelity = best._pcm ? 'synth' : best._full ? 'full' : 'preview';
  return {
    entry: queryEntry,
    track: { ...best, title: best.title || queryEntry.title, artist: best.artist || queryEntry.artist },
    match: bestScore,
    fidelity,
    note: bestScore < 0.3 ? 'loose match' : '',
  };
}

export default { resolveEntry, scoreMatch, fullScore, findFullLength, fetchOEmbed, normalizeText, libraryMatch };
