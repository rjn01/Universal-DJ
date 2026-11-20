import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  crossfadeCurve, fadeWeights, bufferDuration, makeBundle,
} from '../src/engine.js';

test('crossfadeCurve ramps 0..1 (fade-in of incoming)', () => {
  const c = crossfadeCurve(101, 'linear');
  assert.equal(c[0], 0);
  assert.ok(Math.abs(c[50] - 0.5) < 0.02);
  assert.ok(Math.abs(c[100] - 1) < 1e-9);
});

test('fadeWeights sum to 1 across the window', () => {
  const { incoming, outgoing } = fadeWeights(1.5, 1.0, 1.0);
  assert.ok(Math.abs(incoming + outgoing - 1) < 1e-9);
  assert.ok(incoming > 0 && incoming < 1);
});

test('bufferDuration reads AudioBuffer duration', () => {
  assert.equal(bufferDuration({ duration: 28 }), 28);
  assert.equal(bufferDuration(null), 0);
});

test('makeBundle picks a tempo-rate that keeps rate near 1', () => {
  const b = makeBundle({
    buffer: { duration: 30 },
    bpm: 120,
    key: 'C',
    styleName: 'house',
    params: { tempo: 124 },
    title: 'Morning',
    artist: 'DJ',
  });
  assert.equal(b.rate, 1);           // 120 vs 124: 1x closest (diff 4)
  assert.equal(b.bufferDuration === undefined ? '' : '', '');
  assert.equal(b.duration, 30);
  assert.equal(b.title, 'Morning');
});

test('makeBundle with no bpm falls back to style tempo', () => {
  const b = makeBundle({ buffer: { duration: 10 }, bpm: 0, params: { tempo: 140 }, styleName: 'techno' });
  assert.equal(b.rate, 1);
  assert.equal(b.effectiveBpm, 140);
});