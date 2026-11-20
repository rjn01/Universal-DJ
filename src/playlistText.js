// Turn a pasted blob of text into structured playlist entries.
// Nobody wants to type titles into 40 boxes: people copy a tracklist from
// Spotify, YouTube, a comment, or a screenshot OCR. This handles the mess.

const SEPARATORS = /\s+[-–—|•]\s+|\s*\t\s*/;

const NOISE = [
  /\(official\s*(music\s*)?video\)/gi,
  /\[official\s*(music\s*)?video\]/gi,
  /\(official\s*audio\)/gi,
  /\[official\s*audio\]/gi,
  /\(lyrics?(\s*video)?\)/gi,
  /\[lyrics?\]/gi,
  /\(visuali[sz]er\)/gi,
  /\(audio\)/gi,
  /\[audio\]/gi,
  /\(hd\)/gi,
  /\[hd\]/gi,
  /\(hq\)/gi,
  /\(remaster(ed)?(\s*\d{4})?\)/gi,
  /-\s*topic$/i,
  /[\s(]*feat\.[^)\]]*[)\]]?/i,
  /[\s(]*ft\.[^)\]]*[)\]]?/i,
];

export function cleanTitle(raw) {
  let s = String(raw || '').replace(/\u00a0/g, ' ').trim();
  for (const re of NOISE) s = s.replace(re, '');
  return s.replace(/[“”"]/g, '').replace(/\s{2,}/g, ' ').replace(/[\s\-–—|]+$/, '').trim();
}

const SPOTIFY_TRACK = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/i;
const SPOTIFY_PLAYLIST = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/([A-Za-z0-9]+)/i;
const SPOTIFY_ALBUM = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?album\/([A-Za-z0-9]+)/i;
const YT_WATCH = /(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/i;
const YT_PLAYLIST = /youtube\.com\/playlist\?(?:.*&)?list=([A-Za-z0-9_-]+)/i;
const SOUNDCLOUD = /soundcloud\.com\/([^\s/]+)\/([^\s/?#]+)/i;

function numbered(line) {
  // "01.", "1)", "1 -", "•", "-" prefixes
  return line.replace(/^\s*(?:\d{1,3}\s*[.)\]:-]|[•·*–—-])\s*/, '');
}

export function parseLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) return null;
  if (line.length > 300) return null;

  if (SPOTIFY_PLAYLIST.test(line) || YT_PLAYLIST.test(line) || SPOTIFY_ALBUM.test(line)) {
    const sm = SPOTIFY_PLAYLIST.exec(line) || SPOTIFY_ALBUM.exec(line);
    return {
      kind: 'playlist',
      provider: SPOTIFY_PLAYLIST.test(line) || SPOTIFY_ALBUM.test(line) ? 'spotify' : 'youtube',
      id: sm ? sm[1] : (YT_PLAYLIST.exec(line) || [])[1],
      raw: line,
    };
  }

  const st = SPOTIFY_TRACK.exec(line);
  if (st) return { kind: 'ref', provider: 'spotify', id: st[1], raw: line, title: '', artist: '' };

  const yt = YT_WATCH.exec(line);
  if (yt) return { kind: 'ref', provider: 'youtube', id: yt[1], raw: line, title: '', artist: '' };

  const sc = SOUNDCLOUD.exec(line);
  if (sc) {
    return {
      kind: 'ref', provider: 'soundcloud', id: `${sc[1]}/${sc[2]}`,
      raw: line, title: cleanTitle(sc[2].replace(/-/g, ' ')), artist: sc[1],
    };
  }

  const body = numbered(line);
  const parts = body.split(SEPARATORS).filter((p) => p && p.trim());
  if (parts.length >= 2) {
    // "Artist - Title" is the common shape. Some lists are "Title - Artist";
    // we cannot know, so we treat the first as artist which is the majority.
    const artist = cleanTitle(parts[0]);
    const title = cleanTitle(parts.slice(1).join(' - '));
    if (artist && title) return { kind: 'query', artist, title, query: `${artist} ${title}`, raw: line };
  }

  const only = cleanTitle(body);
  if (!only) return null;
  return { kind: 'query', artist: '', title: only, query: only, raw: line };
}

const keyOf = (e) => (e.kind === 'ref' ? `${e.provider}:${e.id}` : (e.query || '').toLowerCase());

export function parsePlaylist(text) {
  const entries = [];
  const warnings = [];
  const seen = new Set();
  const lines = String(text || '').split(/\r?\n/);

  for (const line of lines) {
    const e = parseLine(line);
    if (!e) continue;
    if (e.kind === 'playlist') {
      warnings.push(
        `Playlist links can't be read without an API key. Open the playlist, copy the track list, and paste the lines here.`,
      );
      continue;
    }
    const k = keyOf(e);
    if (seen.has(k)) continue;
    seen.add(k);
    entries.push(e);
  }

  return {
    entries,
    warnings,
    stats: {
      total: entries.length,
      refs: entries.filter((e) => e.kind === 'ref').length,
      queries: entries.filter((e) => e.kind === 'query').length,
    },
  };
}

// For sharing: a compact human-readable tracklist.
export function toText(entries) {
  return entries
    .map((e) => (e.artist ? `${e.artist} - ${e.title}` : e.title || e.raw))
    .join('\n');
}

export default { parsePlaylist, parseLine, cleanTitle, toText };
