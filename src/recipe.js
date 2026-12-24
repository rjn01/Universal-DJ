// A shared set is a RECIPE, not an audio file.
//
// That single decision is the whole architecture: we never host or transmit a
// recording, only instructions. Whoever opens the link re-renders the set from
// the best audio they can legally access (their own files, a streamable
// preview, or the built-in synth). The link stays a few hundred bytes, the
// server bill stays zero, and remixing someone's set is just editing JSON.

export const RECIPE_VERSION = 1;

export const ARC_SHAPES = {
  peak: [0.18, 0.34, 0.55, 0.8, 1.0, 0.78, 0.45],
  build: [0.15, 0.25, 0.4, 0.55, 0.7, 0.85, 1.0],
  journey: [0.18, 0.3, 0.46, 0.66, 0.86, 1.0, 0.82, 0.55, 0.32],
  steady: [0.6, 0.64, 0.68, 0.7, 0.72, 0.7, 0.66],
};

export const ARC_NAMES = Object.keys(ARC_SHAPES);

function lerp(a, b, t) { return a + (b - a) * t; }

// Resample a control-point curve to n values.
export function buildArc(n, shape = 'peak') {
  const points = ARC_SHAPES[shape] || ARC_SHAPES.peak;
  if (n <= 0) return [];
  if (n === 1) return [points[Math.floor(points.length / 2)]];
  const out = [];
  for (let i = 0; i < n; i++) {
    const pos = (i / (n - 1)) * (points.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(points.length - 1, lo + 1);
    out.push(Math.round(lerp(points[lo], points[hi], pos - lo) * 1000) / 1000);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * base64url (works in Node and the browser, no atob/Buffer games)     *
 * ------------------------------------------------------------------ */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function bytesToBase64Url(bytes) {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63];
  }
  return out;
}

const B64_LOOKUP = (() => {
  const map = new Map();
  for (let i = 0; i < B64.length; i++) map.set(B64[i], i);
  return map;
})();

export function base64UrlToBytes(str) {
  const clean = String(str || '').replace(/=+$/, '');
  const out = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const val = B64_LOOKUP.get(ch);
    if (val === undefined) throw new Error(`bad base64url character: ${ch}`);
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function encodeRecipe(recipe) {
  const json = JSON.stringify(compact(recipe));
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function decodeRecipe(encoded) {
  const bytes = base64UrlToBytes(encoded);
  const json = new TextDecoder().decode(bytes);
  const recipe = JSON.parse(json);
  const errors = validateRecipe(recipe);
  if (errors.length) throw new Error(`invalid recipe: ${errors.join('; ')}`);
  return recipe;
}

/* ------------------------------------------------------------------ *
 * Shape                                                               *
 * ------------------------------------------------------------------ */

// Strip runtime-only fields (AudioBuffers, waveforms) before sharing.
export function compact(recipe) {
  return {
    v: RECIPE_VERSION,
    name: recipe.name || 'Untitled set',
    bpm: recipe.bpm,
    style: recipe.style || 'techno',
    kit: recipe.kit || 'warehouse',
    shape: recipe.shape || 'peak',
    length: recipe.length || 'quick',
    arc: Array.isArray(recipe.arc) ? recipe.arc.map((n) => Math.round(n * 100) / 100) : [],
    tracks: (recipe.tracks || []).map((t) => {
      const out = {
        title: t.title || '',
        artist: t.artist || '',
        provider: t.provider || 'query',
        providerId: t.providerId || '',
        ...(t.link ? { link: t.link } : {}),
        bpm: round(t.bpm, 1),
        key: t.key || 'C',
        mode: t.mode || 'major',
        camelot: t.camelot || t.effectiveCamelot || 'N',
        energy: round(t.energy, 2),
        bars: t.bars || 16,
        warp: round(t.warp, 3),
        pitch: t.pitch || 0,
        inSec: round(t.inSec, 3),   // ms: the in-point sits on a downbeat
        out: t.out ? { type: t.out.type, bars: t.out.bars } : null,
      };
      // the search phrase is only worth storing when it adds information
      const derived = `${t.artist || ''} ${t.title || ''}`.trim();
      if (t.query && t.query !== derived) out.query = t.query;
      return out;
    }),
  };
}

function round(v, digits) {
  if (!Number.isFinite(v)) return 0;
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

export function validateRecipe(recipe) {
  const errors = [];
  if (!recipe || typeof recipe !== 'object') return ['not an object'];
  if (recipe.v !== RECIPE_VERSION) errors.push(`unsupported version ${recipe.v}`);
  if (!Array.isArray(recipe.tracks)) errors.push('tracks must be an array');
  else {
    if (recipe.tracks.length > 60) errors.push('too many tracks (max 60)');
    recipe.tracks.forEach((t, i) => {
      if (!t || typeof t !== 'object') errors.push(`track ${i} is not an object`);
      else if (!t.title && !t.query) errors.push(`track ${i} has no title or query`);
      else if (t.bars != null && !(t.bars > 0 && t.bars <= 512)) errors.push(`track ${i} bad bars`);
    });
  }
  if (recipe.bpm != null && !(recipe.bpm >= 40 && recipe.bpm <= 220)) errors.push('bpm out of range');
  return errors;
}

export function createRecipe({ name, bpm, style = 'techno', kit = 'warehouse', shape = 'peak', tracks = [], arc }) {
  const recipe = {
    v: RECIPE_VERSION,
    name: name || 'Untitled set',
    bpm,
    style,
    kit,
    shape,
    arc: arc || buildArc(tracks.length, shape),
    tracks,
  };
  return recipe;
}

// Wall-clock length, accounting for transitions overlapping the tracks.
export function estimateSeconds(recipe) {
  const bpm = recipe.bpm || 140;
  const barSec = (4 * 60) / bpm;
  let total = 0;
  let overlap = 0;
  for (let i = 0; i < (recipe.tracks || []).length; i++) {
    const t = recipe.tracks[i];
    total += (t.bars || 16) * barSec;
    const out = t.out;
    if (out && i < recipe.tracks.length - 1) {
      const bars = out.type === 'drop' || out.type === 'cut' ? 0.25 : out.bars || 8;
      overlap += bars * barSec;
    }
  }
  return Math.max(0, total - overlap);
}

export function recipeToText(recipe) {
  const lines = [`${recipe.name} — ${recipe.bpm} BPM ${recipe.style}`];
  for (const t of recipe.tracks || []) {
    lines.push(`${t.artist ? `${t.artist} - ` : ''}${t.title}  [${t.bpm} BPM ${t.camelot}]`);
  }
  return lines.join('\n');
}

export default {
  RECIPE_VERSION, ARC_SHAPES, ARC_NAMES, buildArc, createRecipe, validateRecipe,
  encodeRecipe, decodeRecipe, estimateSeconds, recipeToText, compact,
  bytesToBase64Url, base64UrlToBytes,
};
