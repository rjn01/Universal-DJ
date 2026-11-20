import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBed, buildPattern, layerPlan, bedDuration, KITS, KIT_NAMES } from '../src/techno.js';

test('every kit is complete', () => {
  for (const name of KIT_NAMES) {
    const k = KITS[name];
    assert.ok(k.kick.f0 > 0 && k.kick.f1 > 0);
    assert.ok(k.bass.cut > 0 && k.bass.cut < 1);
  }
});

test('layerPlan adds layers with energy', () => {
  const quiet = layerPlan(0.1);
  const loud = layerPlan(0.95);
  assert.equal(quiet.kick, true);
  assert.equal(quiet.ride, false);
  assert.equal(loud.ride, true);
  assert.equal(loud.crash, true);
});

test('buildPattern puts a kick on every beat', () => {
  const events = buildPattern({ bars: 2, energy: 0.6, seed: 3 });
  const kicks = events.filter((e) => e.type === 'kick');
  assert.equal(kicks.length, 8); // 4 per bar * 2 bars
  assert.deepEqual(kicks.map((k) => k.step), [0, 4, 8, 12, 16, 20, 24, 28]);
});

test('buildPattern is deterministic per seed', () => {
  const a = JSON.stringify(buildPattern({ bars: 4, energy: 0.7, seed: 42 }));
  const b = JSON.stringify(buildPattern({ bars: 4, energy: 0.7, seed: 42 }));
  assert.equal(a, b);
  const c = JSON.stringify(buildPattern({ bars: 4, energy: 0.7, seed: 43 }));
  assert.notEqual(a, c);
});

test('bedDuration follows bars and BPM', () => {
  assert.ok(Math.abs(bedDuration(140, 4) - 6.857) < 0.01);
  assert.ok(Math.abs(bedDuration(120, 4) - 8) < 0.001);
});

test('renderBed produces sane stereo audio', () => {
  const bed = renderBed({ sr: 22050, bpm: 140, bars: 2, energy: 0.7, kit: 'warehouse', seed: 5 });
  assert.equal(bed.left.length, bed.right.length);
  assert.ok(Math.abs(bed.dur - bedDuration(140, 2)) < 0.01);
  assert.equal(bed.left.length, Math.round(bed.dur * 22050));

  let peak = 0;
  let energy = 0;
  for (let i = 0; i < bed.left.length; i++) {
    const a = Math.abs(bed.left[i]);
    if (a > peak) peak = a;
    energy += bed.left[i] * bed.left[i];
  }
  assert.ok(peak <= 0.99, `peak ${peak} should not clip`);
  assert.ok(peak > 0.2, 'bed should be audible');
  assert.ok(energy > 0, 'bed should not be silent');
});

test('renderBed is deterministic per seed', () => {
  const a = renderBed({ sr: 16000, bpm: 145, bars: 1, energy: 0.5, seed: 9 });
  const b = renderBed({ sr: 16000, bpm: 145, bars: 1, energy: 0.5, seed: 9 });
  assert.equal(a.left[1000], b.left[1000]);
  assert.equal(a.left.length, b.left.length);
});

test('renderBed honours every kit without crashing', () => {
  for (const kit of KIT_NAMES) {
    const bed = renderBed({ sr: 8000, bpm: 150, bars: 1, energy: 0.9, kit });
    assert.ok(bed.left.length > 0);
  }
});

test('low energy beds are quieter than peak beds', () => {
  const nrg = (bed) => {
    let e = 0;
    for (let i = 0; i < bed.left.length; i++) e += bed.left[i] * bed.left[i];
    return e / bed.left.length;
  };
  const low = renderBed({ sr: 16000, bpm: 140, bars: 2, energy: 0.1, seed: 2 });
  const high = renderBed({ sr: 16000, bpm: 140, bars: 2, energy: 0.95, seed: 2 });
  assert.ok(nrg(high) > nrg(low));
});
