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
