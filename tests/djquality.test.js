import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatGrid, loudness, analyzeChannel } from '../src/analyze.js';
import { snapToDownbeat, pickInSec, pickBars, compileSet } from '../src/setcompiler.js';
import { loudnessTrim, swapTime, trackEnvelope, wireTrack, LOUDNESS_TARGET } from '../src/mixgraph.js';

// a kick track: one kick per beat, beat one accented, first downbeat at `off`
function kickTrack({ sr = 22050, bpm = 128, off = 0.37, dur = 30, gain = 1 } = {}) {
  const beat = 60 / bpm;
  const x = new Float32Array(sr * dur);
  for (let k = 0; ; k++) {
    const t = off + k * beat;
    if (t * sr >= x.length) break;
    const accent = k % 4 === 0 ? 1 : 0.55;
    for (let i = 0; i < sr * 0.12; i++) {
      const j = Math.floor(t * sr) + i;
      if (j >= x.length) break;
      x[j] += gain * accent * Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-i / sr / 0.03)) * i / sr) * Math.exp(-i / sr / 0.06);
    }
  }
  return x;
}

test('beat grid finds the first downbeat of a kick track', () => {
  for (const off of [0.05, 0.37, 1.2]) {
    const bpm = 128;
    const bar = 240 / bpm;
    const g = beatGrid(kickTrack({ off, bpm }), 22050, bpm);
    const err = Math.abs(((g.downbeat - off) % bar + bar) % bar);
    assert.ok(Math.min(err, bar - err) < 0.02, `off ${off}: got ${g.downbeat}`);
    assert.ok(g.confidence > 0.5);
  }
});

test('analysis reports downbeat and loudness', () => {
  const a = analyzeChannel(kickTrack({ off: 0.37 }), 22050);
  assert.equal(a.bpm, 128);
  assert.ok(Math.abs(a.downbeat - 0.37) < 0.02);
  assert.ok(a.loudness < 0 && a.loudness > -60);
});

test('loudness follows level: half the amplitude is ~6 dB quieter', () => {
  const loud = loudness(kickTrack({ gain: 1 }), 22050);
  const quiet = loudness(kickTrack({ gain: 0.5 }), 22050);
  assert.ok(Math.abs(loud - quiet - 6.02) < 0.3, `${loud} vs ${quiet}`);
  assert.equal(loudness(new Float32Array(22050), 22050), -70);
});

test('loudness trim aims at the target and is clamped', () => {
  assert.equal(loudnessTrim(LOUDNESS_TARGET), 0);
  assert.equal(loudnessTrim(-20), 6);
  assert.equal(loudnessTrim(-40), 9);
  assert.equal(loudnessTrim(0), -9);
  assert.equal(loudnessTrim(NaN), 0);
});

test('in-points snap onto the track own downbeat grid', () => {
  const bar = 240 / 128;
  const t = snapToDownbeat(40, 0.37, 128, 300);
  assert.ok(Math.abs(((t - 0.37) / bar) - Math.round((t - 0.37) / bar)) < 1e-6);
  assert.ok(Math.abs(t - 40) <= bar / 2 + 1e-6);
  assert.equal(snapToDownbeat(40, null, 128), 40);     // no grid: unchanged
  assert.equal(snapToDownbeat(40, 0.37, 0), 40);
  const inSec = pickInSec({ duration: 300, bpm: 128, gridOffset: 0.37 }, 'quick');
  assert.ok(Math.abs(((inSec - 0.37) / bar) % 1) < 1e-3 || Math.abs(((inSec - 0.37) / bar) % 1 - 1) < 1e-3);
});

test('long modes cut on 8-bar phrases', () => {
  for (const mode of ['club', 'full']) {
    const bars = pickBars(0.6, 2, 6, mode, { duration: 333, inSec: 0, warp: 1 }, 240 / 128);
    assert.equal(bars % 8, 0, `${mode} ${bars}`);
  }
});

test('compileSet carries grid and loudness through to the plan', () => {
  const tr = (id, bpm) => ({ id, title: id, artist: 'x', bpm, camelot: '8A', key: 'A', mode: 'minor', energy: 0.5, duration: 240, gridOffset: 0.2, loudness: -9 });
  const plan = compileSet([tr('a', 128), tr('b', 128)], { length: 'club' });
  for (const t of plan.tracks) {
    assert.equal(t.loudness, -9);
    const bar = 240 / 128;
    const k = (t.inSec - 0.2) / bar;
    assert.ok(Math.abs(k - Math.round(k)) < 1e-3, `inSec ${t.inSec} not on a downbeat`);
  }
});

test('bass swap happens on a bar line, the same instant for both tracks', () => {
  const bar = 2;
  assert.equal(swapTime(100, 32, bar), 116);
  assert.equal(swapTime(100, 15, bar), 108);   // rounds to a bar
  assert.equal(swapTime(100, 3, bar), 101.5);  // too short for bars: midpoint
});

test('envelope: cuts are instant and land on the next start, echoes keep a tail', () => {
  const cut = trackEnvelope({ playDur: 40, overlap: 0.5, track: { out: { type: 'cut' } } }, null);
  assert.equal(cut.fadeOut, 0.012);
  assert.equal(cut.playDur, 39.5);
  const echo = trackEnvelope({ playDur: 40, overlap: 8, track: { out: { type: 'echo' }, loudness: -20 } }, null);
  assert.ok(echo.tail > 0);
  assert.equal(echo.trimDb, 6);
});

// a fake Web Audio context that records scheduled parameter changes
function fakeCtx() {
  const made = [];
  const param = (v) => ({ value: v, ev: [], setValueAtTime(x, t) { this.ev.push(['set', x, t]); }, linearRampToValueAtTime(x, t) { this.ev.push(['lin', x, t]); }, exponentialRampToValueAtTime(x, t) { this.ev.push(['exp', x, t]); }, setValueCurveAtTime(c, t, d) { this.ev.push(['curve', c[c.length - 1], t, d]); } });
  const node = (kind, extra = {}) => { const n = { kind, out: [], connect(o) { this.out.push(o); return o; }, disconnect() {}, ...extra }; made.push(n); return n; };
  return {
    made,
    createGain: () => node('gain', { gain: param(1) }),
    createBiquadFilter: () => node('biquad', { type: '', frequency: param(350), Q: param(1), gain: param(0) }),
    createDelay: () => node('delay', { delayTime: param(0) }),
  };
}

test('strip: incoming blend starts with lows cut and swaps them back on the bar', () => {
  const ctx = fakeCtx();
  const beat = 0.5;
  const env = { playDur: 60, fadeIn: 16, fadeOut: 0, inType: 'blend', outType: null, trimDb: -3, tail: 0 };
  const strip = wireTrack(ctx, { at: 10, env, beat });
  const shelf = ctx.made.find((n) => n.kind === 'biquad' && n.type === 'lowshelf');
  assert.ok(shelf, 'low shelf exists');
  assert.equal(shelf.gain.ev[0][1], -26);
  const ramp = shelf.gain.ev.find((e) => e[0] === 'lin');
  assert.equal(ramp[1], 0);
  assert.equal(ramp[2], swapTime(10, 16, 2) + beat);
  assert.ok(Math.abs(strip.input.gain.value - Math.pow(10, -3 / 20)) < 1e-9, 'trim applied');
});

test('strip: echo out opens a tempo-synced feedback delay', () => {
  const ctx = fakeCtx();
  const beat = 0.5;
  wireTrack(ctx, { at: 0, env: { playDur: 40, fadeIn: 0, fadeOut: 4, inType: null, outType: 'echo', trimDb: 0, tail: 4 }, beat });
  const delay = ctx.made.find((n) => n.kind === 'delay');
  assert.ok(delay, 'delay exists');
  assert.equal(delay.delayTime.value, beat * 0.75);
  assert.ok(delay.out.length >= 1, 'delay is wired');
});

import { driftCorrection, DRIFT_SEEK, NUDGE_MAX } from '../src/liveset.js';
import { sectionStart } from '../src/setcompiler.js';
import { bedSegments } from '../src/mixgraph.js';
import { energyCurve } from '../src/analyze.js';

test('drift: tiny error is left alone, small is nudged, big is a seek', () => {
  assert.equal(driftCorrection(10, 10.005, 1).action, 'ok');
  const ahead = driftCorrection(10, 10.08, 1);
  assert.equal(ahead.action, 'nudge');
  assert.ok(ahead.rate < 1 && ahead.rate >= 1 - NUDGE_MAX, 'ahead slows down');
  const behind = driftCorrection(10, 9.93, 1.05);
  assert.ok(behind.rate > 1.05, 'behind speeds up, relative to the warp rate');
  const far = driftCorrection(10, 10 + DRIFT_SEEK + 0.1, 1);
  assert.deepEqual([far.action, far.to], ['seek', 10]);
});

test('energy curve is 0..1, one value per second', () => {
  const sr = 8000;
  const x = new Float32Array(sr * 10);
  for (let i = sr * 5; i < x.length; i++) x[i] = Math.sin(i / 3) * 0.8;
  for (let i = 0; i < sr * 5; i++) x[i] = Math.sin(i / 3) * 0.1;
  const c = energyCurve(x, sr, 1);
  assert.equal(c.length, 10);
  assert.equal(Math.max(...c), 1);
  assert.ok(c[2] < 0.2 && c[7] === 1);
});

test('cue goes to the top of the nearest section, not mid-phrase', () => {
  // quiet until 70 s, a drop at 70 s; plan wanted 60 s
  const curve = Array.from({ length: 300 }, (_, i) => (i < 70 ? 0.3 : 0.9));
  assert.equal(sectionStart(curve, 60, 'quick', 300), 70);
  // no clear rise nearby: the plan stands
  const flat = Array.from({ length: 300 }, () => 0.7);
  assert.equal(sectionStart(flat, 60, 'quick', 300), 60);
  // full mode only skips silence
  const intro = Array.from({ length: 300 }, (_, i) => (i < 3 ? 0 : 0.6));
  assert.equal(sectionStart(intro, 1, 'full', 300), 3);
  assert.equal(sectionStart(null, 42, 'quick'), 42);
});

test('bed changes key on a bar line where the basslines swap', () => {
  const bar = 2;
  const timeline = {
    barSec: bar, totalSeconds: 100,
    items: [
      { start: 0, dur: 40, overlap: 16 },
      { start: 24, dur: 40, overlap: 8 },
      { start: 56, dur: 44, overlap: 0 },
    ],
  };
  const segs = bedSegments(timeline, [55, 61.7, 61.7]);
  assert.equal(segs.length, 2, 'same key twice in a row is one segment');
  assert.equal(segs[0].root, 55);
  assert.equal(segs[0].to, 32);              // middle of the 16 s overlap
  assert.equal(segs[0].to % bar, 0);
  assert.deepEqual([segs[1].from, segs[1].to, segs[1].root], [32, 100, 61.7]);
  assert.deepEqual(bedSegments(timeline, [55, 55, 55]), [{ root: 55, from: 0, to: 100 }]);
});

import { trackRoots, rootForNote } from '../src/producer.js';

test('bed root follows each track key after its pitch shift', () => {
  const roots = trackRoots({ tracks: [{ key: 'A', pitch: 0 }, { key: 'A', pitch: 2 }, { key: 'G', pitch: -1 }] });
  assert.deepEqual(roots, [rootForNote('A'), rootForNote('B'), rootForNote('F#')]);
});

test('bed ignores a key that would last under 4 bars', () => {
  const timeline = { barSec: 2, totalSeconds: 100, items: [
    { start: 0, dur: 40, overlap: 4 }, { start: 36, dur: 8, overlap: 4 }, { start: 40, dur: 60, overlap: 0 },
  ] };
  const segs = bedSegments(timeline, [55, 61.7, 55]);
  assert.deepEqual(segs, [{ root: 55, from: 0, to: 100 }]);
});

import { evictToFit, entryBytes } from '../src/producer.js';

test('source cache is capped by bytes, keeps the newest entries', () => {
  const mb = 1024 * 1024;
  const cache = new Map();
  for (let i = 0; i < 10; i++) cache.set(`t${i}`, { blob: { size: 30 * mb }, pcm: null });
  const { total, dropped } = evictToFit(cache, 100 * mb, 2);
  assert.deepEqual(dropped, ['t0', 't1', 't2', 't3', 't4', 't5', 't6']);
  assert.equal(total, 90 * mb);
  // never below `keep`, even over budget
  const big = new Map([['a', { blob: { size: 500 * mb } }], ['b', { blob: { size: 500 * mb } }]]);
  assert.equal(evictToFit(big, 100 * mb, 2).dropped.length, 0);
  assert.equal(entryBytes({ pcm: { left: new Float32Array(10), right: new Float32Array(10) } }), 80);
});

import { lengthShortfall } from '../src/setcompiler.js';

test('length warning: says how many previews cut the set short', () => {
  const t = (fidelity, duration = 240) => ({ fidelity, duration });
  const tracks = [t('full'), t('full'), t('full'), t('full'), t('preview', 30), t('preview', 30), t('preview', 30), t('preview', 30)];
  const msg = lengthShortfall(tracks, 'club', 600);
  assert.match(msg, /^4 of 8 songs are 30-second previews, so this set runs ~10 min instead of ~\d+\.$/);
  assert.equal(lengthShortfall(tracks, 'quick', 200), '', 'quick mode never warns');
  assert.equal(lengthShortfall(tracks.map(() => t('full')), 'club', 600), '', 'no previews, no warning');
  assert.equal(lengthShortfall(tracks, 'club', 99999), '', 'long enough anyway');
  assert.match(lengthShortfall([t('synth', 30), t('synth', 30)], 'club', 60), /stand-ins/);
});
