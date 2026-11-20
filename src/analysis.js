// Audio analysis (browser only): BPM onset detection + chroma key from a decoded AudioBuffer.
import { detectBpmOnsets, detectKeyFromChroma } from './bpmMath.js';

const HOP_SEC = 0.02;

export function analyzeBuffer(buffer) {
  const sr = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  const hop = Math.round(sr * HOP_SEC);
  const energy = [];
  // crude RMS energy timeline
  for (let i = 0; i + hop < data.length; i += hop) {
    let sum = 0;
    for (let j = i; j < i + hop; j++) sum += data[j] * data[j];
    energy.push(Math.sqrt(sum / hop));
  }
  // normalize
  const max = Math.max(...energy);
  const norm = energy.map((v) => (v / (max || 1)));

  const bpm = detectBpmOnsets(norm, HOP_SEC, 70, 180);

  // chroma from a sparse FFT-ish binning (approximation via zero crossings + energy by octave)
  const chroma = estimateChroma(buffer);

  return { bpm, key: detectKeyFromChroma(chroma), chroma, norm };
}

// Cheap color/chroma: fold energy of a few sine probes across the 12 notes.
function estimateChroma(buffer) {
  const sr = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  const chroma = new Array(12).fill(0);
  const N = Math.min(data.length, sr * 6);
  const A4 = 440;
  for (let n = 0; n < 12; n++) {
    const f = A4 * Math.pow(2, (n - 9) / 12); // notes around A
    const w = 2 * Math.PI * f / sr;
    // Goertzel-ish energy for this note
    let s = 0, cos = 0;
    for (let i = 0; i < N; i++) {
      cos += data[i] * Math.sin(w * i);
    }
    s = Math.abs(cos);
    // harmonic support
    chroma[n] = s;
  }
  const m = Math.max(...chroma) || 1;
  for (let i = 0; i < 12; i++) chroma[i] /= m;
  return chroma;
}