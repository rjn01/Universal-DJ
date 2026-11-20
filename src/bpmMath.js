// Pure tempo/key math. No browser APIs, fully unit-testable in Node.

// Target tempos mapped per musical style (in BPM).
export const STYLE_TEMPOS = {
  techno: 140,
  house: 124,
  metal: 168,
  rock: 132,
  dubstep: 140,
  ambient: 90,
  electro: 126,
};

// Camelot-universal / key remap helpers for harmonic mixing.
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiNote(startFreq = 261.63) {
  // reference A4 = 440Hz -> midi 69
  return (f) => Math.round(69 + 12 * Math.log2(f / 440));
}

// Estimate BPM from an array of inter-beat interval samples (seconds).
// Returns best-guess integer BPM using rounding to a common tempo range.
export function estimateBpmFromIntervals(intervals, strict = true) {
  if (!Array.isArray(intervals) || intervals.length === 0) return 0;
  const cleaned = intervals
    .filter((v) => Number.isFinite(v) && v > 0.1 && v < 1.5) // 40..600 bpm at beat=interval
    .map((v) => 60 / v); // convert to bpm guesses
  if (cleaned.length === 0) return 0;

  const buckets = new Map();
  for (let bpm of cleaned) {
    const q = Math.round(bpm);
    buckets.set(q, 1 + (buckets.get(q) || 0));
  }
  let best = 0, bestCnt = 0;
  for (const [bpm, cnt] of buckets) if (cnt > bestCnt) { best = bpm; bestCnt = cnt; }
  if (bestCnt < 2 && strict) return Math.round(cleaned[0]);
  return best;
}

// Brute-force onset-rate BPM estimator from a spectra energy timeline.
export function detectBpmOnsets(energy, hopSec, min = 70, max = 180) {
  if (!Array.isArray(energy) || energy.length === 0) return 0;
  // peak-pick local maxima separated by some frames
  const peaks = [];
  for (let i = 1; i < energy.length - 1; i++) {
    if (energy[i] > energy[i - 1] && energy[i] >= energy[i + 1] && energy[i] > 0.5) {
      peaks.push(i * hopSec);
    }
  }
  let best = 0, bestScore = -1;
  for (let bpm = min; bpm <= max; bpm++) {
    const period = 60 / bpm;
    let score = 0;
    for (let i = 0; i < peaks.length; i++) {
      for (let j = i + 1; j < peaks.length; j++) {
        const dt = peaks[j] - peaks[i];
        const off = dt / period;
        const frac = Math.abs(off - Math.round(off));
        if (frac < 0.12) score += 1 - frac; // reward exact grid alignment
      }
    }
    if (score > bestScore) { bestScore = score; best = bpm; }
  }
  return best;
}

// Map an analysed source BPM to the style's target BPM using harmonic ratios
// (1x, 1.5x, 2x, 0.75x, 0.5x) so playbackRate stays close to neutral.
export function tempoMap(sourceBpm, targetBpm) {
  if (!sourceBpm) return { rate: 1, effective: targetBpm };
  const ratios = [0.5, 0.75, 1.0, 1.5, 2.0];
  let bestRate = 1, bestDiff = Infinity;
  for (const r of ratios) {
    const dif = Math.abs(sourceBpm * r - targetBpm);
    if (dif < bestDiff) { bestDiff = dif; bestRate = r; }
  }
  return { rate: bestRate, effective: bestRate * sourceBpm, diff: bestDiff };
}

// Simple key detection from chroma-like 12-bin histogram: returns note name.
export function detectKeyFromChroma(chroma) {
  if (!chroma || chroma.length !== 12) return 'N';
  let max = -1, idx = 0;
  for (let i = 0; i < 12; i++) if (chroma[i] > max) { max = chroma[i]; idx = i; }
  return NOTE_NAMES[idx];
}

// Map any input song BPM to a legal playbackRate 0.5..1.6 for the Web Audio engine.
export function clampRate(rate) {
  return Math.max(0.5, Math.min(1.6, Math.round(rate * 100) / 100));
}