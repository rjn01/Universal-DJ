import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STYLE_TEMPOS, estimateBpmFromIntervals, detectBpmOnsets, tempoMap,
  detectKeyFromChroma, clampRate, midiNote,
} from '../src/bpmMath.js';

test('tempoMap picks harmonic ratio nearest target', () => {
  const m = tempoMap(120, 140);
  assert.equal(m.rate, 1); // a real 120bpm at target 140 could be 2x? no, closest ratio 1 -> 120 (diff 20)
  const m2 = tempoMap(70, 140); // 70*2 = 140 exact
  assert.equal(m2.rate, 2);
  const m3 = tempoMap(186, 124); // 186*0.75 = 139.5 -> but 186*0.5=93 closest? diff 31 vs .75->15.5 => .75
  assert.equal(m3.rate, 0.75);
});

test('tempoMap returns rate 1 when no sourceBpm', () => {
  assert.equal(tempoMap(0, 130).rate, 1);
});

test('clampRate bounds 0.5..1.6', () => {
  assert.equal(clampRate(2), 1.6);
  assert.equal(clampRate(0.2), 0.5);
  assert.equal(clampRate(1.02), 1.02);
});

test('estimateBpmFromIntervals aggregates cleanly', () => {
  // 120bpm -> beat = 0.5s repeated
  const intervals = [0.5, 0.5, 0.5, 0.5, 0.5];
  assert.equal(estimateBpmFromIntervals(intervals), 120);
  assert.equal(estimateBpmFromIntervals([]), 0);
});

test('detectBpmOnsets finds tempo from periodic peaks', () => {
  // peaks every 0.5s (25 frames @0.02s) => 120bpm
  const peaks = [25, 50, 75, 100, 125, 150];
  const energy = new Array(peaks[peaks.length - 1] + 1).fill(0);
  for (const p of peaks) energy[p] = 1;
  assert.equal(detectBpmOnsets(energy, 0.02, 70, 180), 120);
});

test('detectKeyFromChroma returns dominant note', () => {
  const c = [0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0]; // D#
  assert.equal(detectKeyFromChroma(c), 'D#');
  assert.equal(detectKeyFromChroma([0, 0]), 'N');
});

test('midiNote maps 440Hz to 69', () => {
  assert.equal(midiNote()(440), 69);
  assert.equal(midiNote()(261.63), 60);
});

test('style tempos are defined for every mode', () => {
  for (const n of Object.keys(STYLE_TEMPOS)) assert.ok(STYLE_TEMPOS[n] > 60);
});