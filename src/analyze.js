// Real audio analysis: tempo, key, energy, brightness, vocal-ish density.
// Pure math over a Float32Array — no Web Audio, no browser. Unit-testable in Node.
//
// Why not use the old analysis.js? That one guessed key from 12 sine probes,
// which is basically a coin flip. A DJ set lives or dies on the key map, so
// this does a proper STFT: spectral flux for tempo, chroma + Krumhansl profiles
// for key.

import { fftInPlace, hannWindow, nextPow2 } from './fft.js';
import { camelotFor } from './camelot.js';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/* ------------------------------------------------------------------ *
 * Waveform peaks (for drawing)                                        *
 * ------------------------------------------------------------------ */

export function computePeaks(channel, buckets = 600) {
  const out = new Float32Array(buckets);
  const size = Math.floor(channel.length / buckets) || 1;
  for (let b = 0; b < buckets; b++) {
    const start = b * size;
    const end = Math.min(channel.length, start + size);
    let max = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(channel[i]);
      if (a > max) max = a;
    }
    out[b] = max;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * STFT helpers                                                        *
 * ------------------------------------------------------------------ */

// Spectral flux envelope: how much new energy appears per frame. Onsets light
// this up, which is what the tempo detector listens to.
export function spectralFlux(channel, sr, { fftSize = 1024, hop = 1024 } = {}) {
  const n = nextPow2(fftSize);
  const win = hannWindow(n);
  const frames = Math.max(0, Math.floor((channel.length - n) / hop));
  const env = new Float32Array(frames);
  const prev = new Float32Array(n >> 1);
  const re = new Float32Array(n);
  const im = new Float32Array(n);

  for (let f = 0; f < frames; f++) {
    const off = f * hop;
    for (let i = 0; i < n; i++) {
      re[i] = channel[off + i] * win[i];
      im[i] = 0;
    }
    fftInPlace(re, im);
    let flux = 0;
    for (let k = 1; k < n >> 1; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      const d = mag - prev[k];
      if (d > 0) flux += d;
      prev[k] = mag;
    }
    env[f] = flux;
  }
  return { env, rate: sr / hop };
}

/* ------------------------------------------------------------------ *
 * Tempo                                                               *
 * ------------------------------------------------------------------ */

// Tempo from onset phase, not plain autocorrelation.
//
// Autocorrelation on a 128 BPM track is strongest at 64 BPM (two beats line up
// perfectly, one beat can drift), which is the classic "half tempo" bug. Here we
// ask a different question: if the grid is at B bpm, how tightly do the detected
// onsets cluster around one phase? At the wrong octave half the kicks land
// between grid lines, so the score collapses. This also handles fractional beat
// lengths, which integer-lag autocorrelation simply cannot represent.
export function onsetPeaks(env, rate) {
  const n = env.length;
  let mean = 0;
  let max = 0;
  for (let i = 0; i < n; i++) {
    mean += env[i];
    if (env[i] > max) max = env[i];
  }
  mean /= n;
  const threshold = mean + (max - mean) * 0.15;
  const peaks = [];
  for (let i = 1; i < n - 1; i++) {
    if (env[i] > threshold && env[i] >= env[i - 1] && env[i] > env[i + 1]) {
      peaks.push({ t: i / rate, w: env[i] });
    }
  }
  return peaks;
}

export function estimateTempo(env, rate) {
  const n = env.length;
  if (n < 32) return { bpm: 0, confidence: 0 };

  const peaks = onsetPeaks(env, rate);
  if (peaks.length < 4) return { bpm: 0, confidence: 0 };

  const BINS = 36; // 10 degrees of a beat
  const candidates = [];
  for (let bpm = 60; bpm <= 200.001; bpm += 0.25) {
    const period = 60 / bpm;
    const hist = new Float64Array(BINS);
    let total = 0;
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      const phase = (p.t % period) / period;
      const bin = Math.floor(phase * BINS) % BINS;
      const w = p.w * p.w; // strong onsets (kicks) count more than hats
      hist[bin] += w;
      total += w;
    }
    if (!(total > 0)) continue;
    let top = 0;
    for (let b = 0; b < BINS; b++) {
      const smooth = hist[(b + BINS - 1) % BINS] * 0.5 + hist[b] + hist[(b + 1) % BINS] * 0.5;
      if (smooth > top) top = smooth;
    }
    // small bias to the club band, so a tie resolves to the DJ's tempo
    const pref = bpm >= 110 && bpm <= 160 ? 1.02 : 1;
    candidates.push({ bpm, score: (top / total) * pref });
  }
  if (!candidates.length) return { bpm: 0, confidence: 0 };

  let sum = 0;
  let best = -Infinity;
  let pick = candidates[0];
  for (const c of candidates) {
    sum += c.score;
    if (c.score > best) { best = c.score; pick = c; }
  }
  // prefer the club band among near-ties
  const near = candidates.filter((c) => c.score >= best * 0.97 && c.bpm >= 100 && c.bpm <= 178);
  if (near.length) {
    pick = near.reduce((a, b) => (b.score > a.score ? b : a));
  }

  let bpm = pick.bpm;
  while (bpm < 70) bpm *= 2;
  while (bpm > 185) bpm /= 2;

  const avg = sum / candidates.length;
  const confidence = Math.max(0, Math.min(1, (pick.score - avg) / Math.max(0.001, 1 - avg)));
  return { bpm: Math.round(bpm * 10) / 10, confidence };
}

/* ------------------------------------------------------------------ *
 * Chroma + key                                                        *
 * ------------------------------------------------------------------ */

export function chromaFromChannel(channel, sr, { fftSize = 4096, hop = 4096 } = {}) {
  const n = nextPow2(fftSize);
  const win = hannWindow(n);
  const frames = Math.max(0, Math.floor((channel.length - n) / hop));
  const chroma = new Float32Array(12);
  const re = new Float32Array(n);
  const im = new Float32Array(n);

  for (let f = 0; f < frames; f++) {
    const off = f * hop;
    for (let i = 0; i < n; i++) {
      re[i] = channel[off + i] * win[i];
      im[i] = 0;
    }
    fftInPlace(re, im);
    for (let k = 2; k < n >> 1; k++) {
      const freq = (k * sr) / n;
      if (freq < 55 || freq > 2200) continue;
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      const midi = 69 + 12 * Math.log2(freq / 440);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      const octaveWeight = 1 / (1 + Math.abs(midi - 60) / 30); // centre on C4
      chroma[pc] += mag * octaveWeight;
    }
  }

  let max = 0;
  for (let i = 0; i < 12; i++) if (chroma[i] > max) max = chroma[i];
  if (max > 0) for (let i = 0; i < 12; i++) chroma[i] /= max;
  return chroma;
}

function pearson(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  const den = Math.sqrt(da * db);
  return den ? num / den : 0;
}

function rotate(profile, root) {
  const out = new Array(12);
  for (let i = 0; i < 12; i++) out[(i + root) % 12] = profile[i];
  return out;
}

export function keyFromChroma(chroma) {
  if (!chroma || chroma.length !== 12) return { note: 'C', mode: 'major', camelot: '8B', confidence: 0 };
  const scores = [];
  for (let root = 0; root < 12; root++) {
    scores.push({ root, mode: 'major', score: pearson(chroma, rotate(MAJOR_PROFILE, root)) });
    scores.push({ root, mode: 'minor', score: pearson(chroma, rotate(MINOR_PROFILE, root)) });
  }
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  const second = scores[1] || { score: 0 };
  const note = NOTE_NAMES[best.root];
  return {
    note,
    mode: best.mode,
    camelot: camelotFor(note, best.mode),
    confidence: Math.max(0, Math.min(1, (best.score - second.score) * 3 + 0.3)),
    score: best.score,
  };
}

/* ------------------------------------------------------------------ *
 * Timbre / energy                                                     *
 * ------------------------------------------------------------------ */

// Crude but useful band split using one-pole filters over the whole signal.
export function bandEnergies(channel, sr) {
  let prevLow = 0, prevMid = 0, prevHigh = 0;
  let eLow = 0, eMid = 0, eHigh = 0;
  // one-pole coefficients (rough crossover points)
  const aLow = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  const aMid = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  for (let i = 0; i < channel.length; i++) {
    const x = channel[i];
    prevLow += aLow * (x - prevLow);
    prevMid += aMid * (x - prevMid);
    const low = prevLow;
    const mid = prevMid - prevLow;
    const high = x - prevMid;
    eLow += low * low;
    eMid += mid * mid;
    eHigh += high * high;
  }
  const n = channel.length || 1;
  const total = eLow + eMid + eHigh || 1;
  return { low: eLow / n, mid: eMid / n, high: eHigh / n, total: total / n };
}

export function rms(channel) {
  let sum = 0;
  for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i];
  return Math.sqrt(sum / (channel.length || 1));
}

// 0..1 "how hard does this hit" — used to build the energy arc.
export function energyScore(channel, sr) {
  const r = rms(channel);
  const bands = bandEnergies(channel, sr);
  const loud = Math.max(0, Math.min(1, r / 0.17));       // 0.17 RMS ≈ loud master
  const bright = Math.max(0, Math.min(1, (bands.high / (bands.total || 1)) * 3.2));
  const kick = Math.max(0, Math.min(1, (bands.low / (bands.total || 1)) * 1.7));
  return Math.round((loud * 0.5 + bright * 0.22 + kick * 0.28) * 100) / 100;
}

// Rough "how much is a human singing" indicator: mid-band dominance plus
// low temporal variation. Not a stem model — just enough to pick excerpts.
export function vocalHeuristic(channel, sr) {
  const bands = bandEnergies(channel, sr);
  const midRatio = bands.mid / (bands.total || 1);
  return Math.round(Math.max(0, Math.min(1, (midRatio - 0.25) * 2.4)) * 100) / 100;
}

/* ------------------------------------------------------------------ *
 * Beat grid: where the kick lands, and which kick is beat one          *
 * ------------------------------------------------------------------ */

// Low-band onset envelope: rising energy below ~150 Hz, one value per hop.
// Kicks dominate it, which is exactly what has to line up between tracks.
export function lowBandFlux(channel, sr, hop = 256) {
  const a = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  const frames = Math.floor(channel.length / hop);
  const env = new Float32Array(frames);
  let lp = 0;
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    const off = f * hop;
    for (let i = 0; i < hop; i++) {
      lp += a * (channel[off + i] - lp);
      e += lp * lp;
    }
    const d = e - prev;
    env[f] = d > 0 ? d : 0;
    prev = e;
  }
  return { env, rate: sr / hop };
}

// Pure: given an onset envelope and a tempo, find the beat phase (seconds
// into the window where beats fall) and which of the four beats in a bar is
// beat one (the strongest low-end accent). Returns the first downbeat time.
export function beatGridFromEnvelope(env, rate, bpm, { bins = 48 } = {}) {
  if (!(bpm > 0) || env.length < rate * 2) return { beatPhase: 0, downbeat: 0, confidence: 0 };
  const period = 60 / bpm;
  // 1. phase histogram, energy-weighted
  const hist = new Float64Array(bins);
  let total = 0;
  for (let i = 0; i < env.length; i++) {
    const w = env[i];
    if (!(w > 0)) continue;
    const phase = ((i / rate) % period) / period;
    hist[Math.floor(phase * bins) % bins] += w;
    total += w;
  }
  if (!(total > 0)) return { beatPhase: 0, downbeat: 0, confidence: 0 };
  let best = 0;
  let bestBin = 0;
  for (let b = 0; b < bins; b++) {
    const smooth = hist[(b + bins - 1) % bins] * 0.5 + hist[b] + hist[(b + 1) % bins] * 0.5;
    if (smooth > best) { best = smooth; bestBin = b; }
  }
  const beatPhase = ((bestBin + 0.5) / bins) * period;
  // 2. which beat of the bar carries the most low-end weight
  const acc = new Float64Array(4);
  const win = Math.max(1, Math.round(rate * 0.035));
  for (let k = 0, t = beatPhase; t * rate < env.length; k++, t += period) {
    const c = Math.round(t * rate);
    let e = 0;
    for (let j = Math.max(0, c - win); j <= Math.min(env.length - 1, c + win); j++) e += env[j];
    acc[k % 4] += e;
  }
  let beatOne = 0;
  for (let k = 1; k < 4; k++) if (acc[k] > acc[beatOne]) beatOne = k;
  const sorted = [...acc].sort((x, y) => y - x);
  const confidence = sorted[0] > 0 ? Math.max(0, Math.min(1, (sorted[0] - sorted[1]) / sorted[0] * 4)) : 0;
  return { beatPhase, downbeat: beatPhase + beatOne * period, confidence: Math.round(confidence * 100) / 100 };
}

export function beatGrid(channel, sr, bpm) {
  const { env, rate } = lowBandFlux(channel, sr);
  return beatGridFromEnvelope(env, rate, bpm);
}

// Integrated loudness, close to LUFS: a cheap K-weighting (high-pass for the
// sub, a lift above ~1.5 kHz) and BS.1770-style gating over 400 ms blocks.
export function loudness(channel, sr) {
  const hp = 1 - Math.exp((-2 * Math.PI * 60) / sr);
  const sh = 1 - Math.exp((-2 * Math.PI * 1500) / sr);
  const block = Math.max(1, Math.round(sr * 0.4));
  const blocks = [];
  let low = 0;
  let mid = 0;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < channel.length; i++) {
    low += hp * (channel[i] - low);
    const x = channel[i] - low;               // high-passed
    mid += sh * (x - mid);
    const k = x + 0.58 * (x - mid);           // ~+4 dB shelf above 1.5 kHz
    sum += k * k;
    if (++n === block) { blocks.push(sum / n); sum = 0; n = 0; }
  }
  if (n > block / 2) blocks.push(sum / n);
  const toLufs = (ms) => -0.691 + 10 * Math.log10(ms || 1e-12);
  const abs = blocks.filter((ms) => toLufs(ms) > -70);
  if (!abs.length) return -70;
  const mean = abs.reduce((a, b) => a + b, 0) / abs.length;
  const gated = abs.filter((ms) => toLufs(ms) > toLufs(mean) - 10);
  const g = gated.length ? gated.reduce((a, b) => a + b, 0) / gated.length : mean;
  return Math.round(toLufs(g) * 10) / 10;
}

// Loudness over the whole file, one value per `step` seconds, scaled 0..1 to
// the loudest step. Section changes (intro -> drop, break -> chorus) show up as
// steps in this curve.
export function energyCurve(channel, sr, step = 1) {
  const hop = Math.max(1, Math.round(sr * step));
  const n = Math.floor(channel.length / hop);
  const out = new Array(n);
  let max = 0;
  for (let k = 0; k < n; k++) {
    let sum = 0;
    const off = k * hop;
    for (let i = 0; i < hop; i += 4) sum += channel[off + i] * channel[off + i];
    out[k] = Math.sqrt(sum / (hop / 4));
    if (out[k] > max) max = out[k];
  }
  return out.map((v) => (max > 0 ? Math.round((v / max) * 100) / 100 : 0));
}

/* ------------------------------------------------------------------ *
 * One-shot analysis                                                   *
 * ------------------------------------------------------------------ */

export function analyzeChannel(channel, sr, { maxSeconds = 60 } = {}) {
  const data = channel.length > sr * maxSeconds ? channel.subarray(0, Math.floor(sr * maxSeconds)) : channel;
  const safe = data.length ? data : new Float32Array(sr);
  const { env, rate } = spectralFlux(safe, sr);
  const tempo = estimateTempo(env, rate);
  const chroma = chromaFromChannel(safe, sr);
  const key = keyFromChroma(chroma);
  const grid = beatGrid(safe, sr, tempo.bpm);
  return {
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    downbeat: Math.round(grid.downbeat * 1000) / 1000,   // seconds into this window
    beatConfidence: grid.confidence,
    loudness: loudness(safe, sr),
    key: key.note,
    mode: key.mode,
    camelot: key.camelot,
    keyConfidence: key.confidence,
    chroma: Array.from(chroma, (v) => Math.round(v * 1000) / 1000),
    energy: energyScore(safe, sr),
    vocal: vocalHeuristic(safe, sr),
    duration: data.length / sr,
    peaks: computePeaks(safe, 320),
  };
}

export default {
  computePeaks, spectralFlux, estimateTempo, chromaFromChannel, keyFromChroma,
  bandEnergies, rms, energyScore, vocalHeuristic, analyzeChannel, NOTE_NAMES,
  lowBandFlux, beatGridFromEnvelope, beatGrid, loudness, energyCurve,
};
