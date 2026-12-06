import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, STYLE_RIG, getRig, styleTempo, flipParams, validateStyles } from '../src/config.js';
import { KITS, GROOVES, buildPattern, renderBed } from '../src/techno.js';
import { compileSet, pickBars, availableSeconds, LENGTH_NAMES } from '../src/setcompiler.js';

test('every style has a rig with a real kit and groove', () => {
  assert.deepEqual(validateStyles(), []);
  for (const name of Object.keys(STYLES)) {
    const rig = STYLE_RIG[name];
    assert.ok(rig, `${name} rig`);
    assert.ok(KITS[rig.kit], `${name} kit ${rig.kit}`);
    assert.ok(GROOVES.includes(rig.groove), `${name} groove ${rig.groove}`);
    assert.ok(rig.range[0] <= rig.range[1]);
  }
});

test('styleTempo pulls tempos into the genre pocket by octaves', () => {
  assert.equal(styleTempo('dnb', 87), 174);           // half-time source -> DnB
  assert.equal(styleTempo('house', 124), 124);
  assert.equal(styleTempo('ambient', 180), 90);       // double-time source -> ambient
  const metal = styleTempo('metal', 120);
  assert.ok(metal >= 150 && metal <= 180, `metal ${metal}`);
  assert.equal(styleTempo('metal', 0), 168);           // no analysis: the style's own tempo
});

test('flipParams: 0 leaves songs clean, 1 is the full preset', () => {
  const clean = flipParams('metal', 0);
  assert.equal(clean.drive, 0);
  assert.equal(clean.wobble, 0);
  assert.ok(clean.lowpass > 0.95);
  const full = flipParams('metal', 1);
  assert.equal(full.drive, STYLES.metal.drive);
  assert.equal(full.lowpass, STYLES.metal.lowpass);
  assert.equal(full.delayMix, STYLES.metal.delay.mix);
});

test('four-on-the-floor stays the default groove (unchanged techno)', () => {
  const a = JSON.stringify(buildPattern({ bars: 2, energy: 0.6, seed: 3 }));
  const b = JSON.stringify(buildPattern({ bars: 2, energy: 0.6, seed: 3, groove: 'four' }));
  assert.equal(a, b);
});

test('metal groove has double kicks, a backbeat snare and guitar chugs', () => {
  const ev = buildPattern({ bars: 1, energy: 0.9, seed: 1, groove: 'metal' });
  const kicks = ev.filter((e) => e.type === 'kick');
  const snares = ev.filter((e) => e.type === 'snare').map((e) => e.step);
  assert.ok(kicks.length >= 12, `kicks ${kicks.length}`);
  assert.deepEqual(snares, [4, 12]);
  assert.ok(ev.some((e) => e.type === 'chug'));
});

test('halftime groove puts the snare on beat 3', () => {
  const ev = buildPattern({ bars: 1, energy: 0.8, seed: 1, groove: 'halftime' });
  assert.deepEqual(ev.filter((e) => e.type === 'snare').map((e) => e.step), [8]);
  assert.ok(ev.some((e) => e.type === 'wob'));
});

test('every groove renders audible, unclipped audio with every kit', () => {
  for (const groove of GROOVES) {
    for (const kit of Object.keys(KITS)) {
      const bed = renderBed({ sr: 8000, bpm: 150, bars: 1, energy: 0.9, kit, groove });
      let peak = 0;
      for (const v of bed.left) peak = Math.max(peak, Math.abs(v));
      assert.ok(peak > 0.1 && peak <= 0.99, `${groove}/${kit} peak ${peak}`);
    }
  }
});

const song = (title, bpm, duration, energy = 0.5) => ({
  id: title, title, artist: 'x', bpm, camelot: '8A', key: 'A', mode: 'minor', energy, duration,
});

test('club and full lengths play far more of each song than quick', () => {
  const crate = [song('a', 128, 300, 0.3), song('b', 130, 280, 0.6), song('c', 126, 320, 0.9), song('d', 129, 260, 0.5)];
  const quick = compileSet(crate, { length: 'quick' });
  const club = compileSet(crate, { length: 'club' });
  const full = compileSet(crate, { length: 'full' });
  assert.ok(club.seconds > quick.seconds * 2.5, `club ${club.seconds} vs quick ${quick.seconds}`);
  assert.ok(full.seconds > club.seconds, `full ${full.seconds} vs club ${club.seconds}`);
  assert.ok(full.seconds > 15 * 60, `full set should be ~whole album, got ${full.seconds}s`);
  assert.equal(full.length, 'full');
});

test('bars never ask for more audio than the file has', () => {
  for (const mode of LENGTH_NAMES) {
    const plan = compileSet([song('short', 128, 30), song('long', 128, 400)], { length: mode, bpm: 128 });
    const barSec = 240 / 128;
    for (const t of plan.tracks) {
      if (mode === 'quick') continue;
      const avail = availableSeconds(t);
      assert.ok(t.bars * barSec <= avail + 1e-6, `${mode} ${t.title}: ${t.bars} bars > ${avail}s`);
    }
  }
});

test('pickBars lands on a phrase in long modes', () => {
  const bars = pickBars(0.6, 2, 6, 'full', { duration: 333, inSec: 0, warp: 1 }, 240 / 128);
  assert.equal(bars % 4, 0);
});

test('genre picks the auto tempo and kit', () => {
  const crate = [song('a', 87, 240), song('b', 88, 240)];
  const plan = compileSet(crate, { style: 'dnb', length: 'club' });
  assert.ok(plan.bpm >= 170 && plan.bpm <= 178, `dnb bpm ${plan.bpm}`);
  assert.equal(plan.kit, getRig('dnb').kit);
  assert.equal(plan.groove, 'breaks');
  const techno = compileSet(crate, {});
  assert.equal(techno.kit, 'warehouse');
});
