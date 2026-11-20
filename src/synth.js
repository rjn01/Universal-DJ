// Pure procedural music synth: builds a PCM descriptor (float32 L/R arrays)
// for a deterministic "song". Used as the offline fallback so the app always
// has playable audio. No browser APIs — fully unit-testable in Node.

function kickAt(rel, f) {
  const p = 1 - rel / 0.25;
  if (p <= 0) return 0;
  return Math.sin(2 * Math.PI * f * p * 4) * Math.exp(-rel * 18) * 0.9;
}

function hatNoise(t, step, rng) {
  const env = Math.exp(-(t % step) * 60);
  return (rng() * 2 - 1) * env * 0.5;
}

function envOut(t, dur) {
  const c = Math.min(1, (dur - t) / 1.5);
  return c < 0 ? 0 : c;
}

// Small fast seeded PRNG (mulberry32) so output is reproducible per seed.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic, seed-driven generator. bpm in 90..139, root note from seed.
export function genPcm({ sr = 44100, dur = 28, seed = 0 } = {}) {
  const n = Math.round(sr * dur);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = mulberry32(seed + 1);
  const bpm = 90 + (seed % 50);
  const root = 55 * Math.pow(2, (seed % 24) / 12);
  const beat = 60 / bpm;
  const step = beat / 4;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const beatIdx = Math.floor(t / beat);
    let s = kickAt(t - beatIdx * beat, root * 0.25);
    if (Math.floor(t / step) % 2 === 1) s += hatNoise(t, step, rng);
    s += Math.sin(2 * Math.PI * root * t) * 0.2 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t / beat));
    s += Math.sin(2 * Math.PI * root * 2 * t) * 0.08;
    const a = 1 - Math.min(1, t / 2);
    const f = envOut(t, dur);
    left[i] = s * a * f * 0.6;
    right[i] = left[i] + (rng() - 0.5) * 0.02;
  }
  return { sr, dur, bpm, chord: seed % 12, left, right };
}

// Precompute a deterministic seed from a string.
export function hash31(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export default { genPcm, hash31 };