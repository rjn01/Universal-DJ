import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, STYLE_NAMES, getStyle, resolveDelayTime, defaultFxParams, validateStyles } from '../src/config.js';

test('validateStyles returns no errors for built-in styles', () => {
  assert.deepEqual(validateStyles(), []);
});

test('all styles have unique labels and valid tempo', () => {
  const labels = STYLE_NAMES.map((n) => STYLES[n].label);
  assert.equal(new Set(labels).size, labels.length);
  for (const n of STYLE_NAMES) {
    assert.ok(STYLES[n].tempo > 60 && STYLES[n].tempo < 220, `${n} tempo range`);
  }
});

test('getStyle falls back to techno for unknown', () => {
  assert.equal(getStyle('nope').label, 'Techno');
});

test('resolveDelayTime matches music math at 120bpm', () => {
  const beat = 0.5;
  assert.ok(Math.abs(resolveDelayTime('8th', 120) - beat / 2) < 1e-9);
  assert.ok(Math.abs(resolveDelayTime('dotted-8th', 120) - (beat / 2) * 1.5) < 1e-9);
  assert.ok(Math.abs(resolveDelayTime('16th', 120) - beat / 4) < 1e-9);
  assert.ok(Math.abs(resolveDelayTime('nonsense', 120) - beat / 2) < 1e-9);
});

test('defaultFxParams mirrors the style definition', () => {
  for (const n of STYLE_NAMES) {
    const p = defaultFxParams(n);
    const s = STYLES[n];
    assert.equal(p.drive, s.drive, `${n} drive`);
    assert.equal(p.lowpass, s.lowpass, `${n} lowpass`);
    assert.equal(p.delayMix, s.delay.mix, `${n} delayMix`);
    assert.equal(p.phaser, s.phaser, `${n} phaser`);
  }
});

test('hard techno is present and aggressive (boom-able)', () => {
  const s = STYLES.hardtechno;
  assert.ok(s, 'hardtechno style exists');
  assert.ok(s.tempo >= 145, 'hard techno is fast');
  assert.ok(s.drive >= 1.9, 'max-gain drive');
  assert.ok(s.wobble >= 0.7, 'pumping wobble for boom-boom');
  const p = defaultFxParams('hardtechno');
  assert.equal(p.drive, s.drive);
});