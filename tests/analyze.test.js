import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePeaks, estimateTempo, spectralFlux, keyFromChroma, chromaFromChannel,
  energyScore, analyzeChannel, rms,
} from '../src/analyze.js';

const SR = 44100;

function clickTrack(bpm, seconds = 16, sr = SR) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const period = Math.round((60 / bpm) * sr);
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let s = 0; s < n; s += period) {
    for (let i = 0; i < 400 && s + i < n; i++) {
      out[s + i] += Math.exp(-i / 55) * (rnd() * 2 - 1) * 0.9;
    }
  }
  return out;
}

test('computePeaks returns the requested bucket count', () => {
  const x = new Float32Array(1000).fill(0.5);
  const p = computePeaks(x, 50);
  assert.equal(p.length, 50);
  assert.ok(Math.abs(p[10] - 0.5) < 1e-6);
  assert.deepEqual(computePeaks(new Float32Array(10), 5).length, 5);
});

test('estimateTempo finds a 128 BPM pulse', () => {
  const x = clickTrack(128);
  const { env, rate } = spectralFlux(x, SR);
  const { bpm, confidence } = estimateTempo(env, rate);
  assert.ok(Math.abs(bpm - 128) < 4, `expected ~128, got ${bpm}`);
  assert.ok(confidence > 0);
});

test('estimateTempo finds a 150 BPM pulse', () => {
  const x = clickTrack(150);
  const { env, rate } = spectralFlux(x, SR);
  const { bpm } = estimateTempo(env, rate);
  assert.ok(Math.abs(bpm - 150) < 5, `expected ~150, got ${bpm}`);
});

test('estimateTempo survives silence and tiny input', () => {
  assert.equal(estimateTempo(new Float32Array(4), 86).bpm, 0);
  assert.equal(estimateTempo(new Float32Array(400), 86).bpm, 0);
});

test('keyFromChroma picks A minor from an A minor triad', () => {
  const chroma = new Array(12).fill(0.04);
  chroma[9] = 1.0;   // A
  chroma[0] = 0.86;  // C
  chroma[4] = 0.74;  // E
  const key = keyFromChroma(chroma);
  assert.equal(key.mode, 'minor');
  assert.equal(key.note, 'A');
  assert.equal(key.camelot, '8A');
});

test('keyFromChroma picks C major from a C major triad', () => {
  const chroma = new Array(12).fill(0.04);
  chroma[0] = 1.0;   // C
  chroma[4] = 0.8;   // E
  chroma[7] = 0.78;  // G
  const key = keyFromChroma(chroma);
  assert.equal(key.mode, 'major');
  assert.equal(key.note, 'C');
  assert.equal(key.camelot, '8B');
});

test('chromaFromChannel hears a real sine triad', () => {
  const n = SR * 3;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    x[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t)     // A3
         + 0.24 * Math.sin(2 * Math.PI * 261.63 * t) // C4
         + 0.2 * Math.sin(2 * Math.PI * 329.63 * t); // E4
  }
  const chroma = chromaFromChannel(x, SR);
  const idx = (name) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].indexOf(name);
  assert.ok(chroma[idx('A')] > 0.5, 'A should dominate');
  assert.ok(chroma[idx('C')] > 0.3, 'C should be present');
  assert.ok(chroma[idx('E')] > 0.2, 'E should be present');
});

test('energyScore grows with loudness', () => {
  const quiet = new Float32Array(SR).map((_, i) => Math.sin(i / 20) * 0.01);
  const loud = new Float32Array(SR).map((_, i) => Math.sin(i / 20) * 0.6);
  assert.ok(energyScore(loud, SR) > energyScore(quiet, SR));
});

test('rms of silence is zero', () => {
  assert.equal(rms(new Float32Array(100)), 0);
});

test('analyzeChannel returns a complete, finite analysis', () => {
  const x = clickTrack(128, 6);
  const a = analyzeChannel(x, SR);
  assert.ok(Math.abs(a.bpm - 128) < 5, `bpm ${a.bpm}`);
  assert.ok(typeof a.key === 'string' && a.key.length <= 3);
  assert.match(a.camelot, /^(\d{1,2}[AB]|N)$/);
  assert.ok(a.energy >= 0 && a.energy <= 1);
  assert.ok(a.peaks.length === 320);
  assert.ok(a.duration > 0);
  for (const v of [a.bpm, a.energy, a.vocal, a.keyConfidence]) assert.ok(Number.isFinite(v));
});
