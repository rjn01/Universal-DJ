import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  warpPlan, pickTransition, compileSet, orderTracks, overlapBars,
  transitionCost, planSummary, pickInSec, polishOrder, foldTempo, targetTempo,
} from '../src/setcompiler.js';
import { buildTimeline } from '../src/render.js';

const track = (over = {}) => ({
  id: over.id || 'x', title: over.title || 't', artist: 'a',
  bpm: 128, key: 'A', mode: 'minor', camelot: '8A', energy: 0.5, duration: 30, ...over,
});

test('warpPlan locks a 70 BPM track to 140 as half-time, at its own speed', () => {
  const w = warpPlan(70, 140);
  assert.equal(w.ratio, 2);
  assert.ok(Math.abs(w.playbackRate - 1) < 1e-6); // no octave chipmunk
  assert.equal(w.pitch, 0);
});

test('warpPlan half-time lock still applies the fine warp', () => {
  const w = warpPlan(84, 174);           // 84*2 = 168 -> needs +3.6%
  assert.equal(w.ratio, 2);
  assert.ok(Math.abs(w.playbackRate - 174 / 168) < 1e-6);
});

test('warpPlan 3:2 ratios still play at the matched speed', () => {
  const w = warpPlan(96, 144);           // 96*1.5 = 144 exactly
  assert.equal(w.ratio, 1.5);
  assert.ok(Math.abs(w.playbackRate - 1.5) < 1e-6);
});

test('warpPlan keeps small tempo changes as small warps', () => {
  const w = warpPlan(136, 140);
  assert.equal(w.ratio, 1);
  assert.ok(w.warp > 1.02 && w.warp < 1.04);
  assert.equal(w.pitch, 0);
});

test('warpPlan is stable for missing BPM', () => {
  const w = warpPlan(0, 140);
  assert.equal(w.playbackRate, 1);
  assert.equal(w.penalty, 0);
});

test('pickTransition drops on an energy jump', () => {
  const a = { energy: 0.2, effectiveCamelot: '8A', bpm: 140 };
  const b = { energy: 0.9, effectiveCamelot: '8A', bpm: 140 };
  assert.equal(pickTransition(a, b, 140).type, 'drop');
});

test('pickTransition filters out a key clash', () => {
  const a = { energy: 0.5, effectiveCamelot: '8A', bpm: 140 };
  const b = { energy: 0.55, effectiveCamelot: '2A', bpm: 140 };
  const t = pickTransition(a, b, 140);
  assert.equal(t.type, 'filter');
  assert.match(t.reason, /key clash/);
});

test('pickTransition blends compatible neighbours', () => {
  const a = { energy: 0.5, effectiveCamelot: '8A', bpm: 140 };
  const b = { energy: 0.55, effectiveCamelot: '9A', bpm: 140 };
  assert.equal(pickTransition(a, b, 140).type, 'blend');
});

test('overlapBars is tiny for cuts and full for blends', () => {
  assert.equal(overlapBars(null), 0);
  assert.ok(overlapBars({ type: 'drop', bars: 4 }) < 1);
  assert.equal(overlapBars({ type: 'blend', bars: 16 }), 16);
});

test('compileSet builds a rising-then-falling energy curve', () => {
  const tracks = [
    track({ id: 'a', energy: 0.2 }), track({ id: 'b', energy: 0.4 }),
    track({ id: 'c', energy: 0.6 }), track({ id: 'd', energy: 0.9 }),
    track({ id: 'e', energy: 0.7 }), track({ id: 'f', energy: 0.3 }),
  ];
  const plan = compileSet(tracks, { bpm: 140, shape: 'peak' });
  assert.equal(plan.tracks.length, 6);
  assert.equal(plan.bpm, 140);
  const peakIdx = plan.tracks.reduce((best, t, i) => (t.level > plan.tracks[best].level ? i : best), 0);
  assert.ok(peakIdx > 0 && peakIdx < 5, 'peak happens mid-set');
  assert.ok(plan.tracks[0].level <= plan.tracks[peakIdx].level);
  assert.equal(plan.tracks.at(-1).out, null);
  for (let i = 0; i < plan.tracks.length - 1; i++) {
    assert.ok(plan.tracks[i].out, 'every non-final track has a transition');
  }
});

test('compileSet folds tempo into club range when not given', () => {
  const plan = compileSet([track({ bpm: 70 }), track({ bpm: 72 }), track({ bpm: 68 })]);
  assert.ok(plan.bpm >= 125 && plan.bpm <= 155, `folded bpm ${plan.bpm}`);
});

test('compileSet is deterministic', () => {
  const tracks = [track({ id: 'a', energy: 0.3 }), track({ id: 'b', energy: 0.9 }), track({ id: 'c', energy: 0.6 })];
  const a = JSON.stringify(compileSet(tracks, { bpm: 140 }));
  const b = JSON.stringify(compileSet(tracks, { bpm: 140 }));
  assert.equal(a, b);
});

test('compileSet handles empty and single-track crates', () => {
  const empty = compileSet([]);
  assert.equal(empty.tracks.length, 0);
  assert.ok(empty.warnings.length);
  const one = compileSet([track()]);
  assert.equal(one.tracks.length, 1);
  assert.equal(one.tracks[0].out, null);
});

test('compileSet accounts for pitch shift in the effective key', () => {
  const plan = compileSet([track({ bpm: 133, camelot: '8A' })], { bpm: 140 });
  const t = plan.tracks[0];
  assert.ok(t.effectiveCamelot);
  // 133 -> 140 is a 5.3% speed-up, still under half a semitone
  assert.equal(t.pitch, 0);
  assert.equal(t.effectiveCamelot, '8A');
});

test('pickInSec skips the intro on long tracks, starts early on previews', () => {
  assert.ok(pickInSec({ duration: 30 }) < 3);
  assert.ok(pickInSec({ duration: 300 }) > 30);
  assert.ok(pickInSec({ duration: 300 }) < 300);
});

test('planSummary counts transitions and minutes', () => {
  const plan = compileSet([track({ id: 'a' }), track({ id: 'b' })], { bpm: 140 });
  const s = planSummary(plan);
  assert.equal(s.tracks, 2);
  assert.equal(s.transitions, 1);
  assert.ok(s.minutes > 0);
});

test('polishOrder never explodes on short input', () => {
  assert.deepEqual(polishOrder([], 140), []);
  assert.equal(polishOrder([track()], 140).length, 1);
});

test('foldTempo maps tempos into a workable range without oscillating', () => {
  assert.equal(foldTempo(0), 0);
  assert.equal(foldTempo(140), 140);
  assert.equal(foldTempo(70), 140);
  assert.equal(foldTempo(107), 107);
  assert.equal(foldTempo(174), 174);
  assert.equal(foldTempo(200), 100);
  assert.equal(foldTempo(50), 100);
});

test('targetTempo is a log-space compromise inside club range', () => {
  const t = targetTempo([{ bpm: 107 }, { bpm: 136 }, { bpm: 123 }]);
  assert.ok(t >= 122 && t <= 148, `got ${t}`);
  // an even crate averages the two middle tempos in log space
  const even = targetTempo([107, 109, 111, 123, 133, 135, 136, 136].map((bpm) => ({ bpm })));
  assert.ok(even >= 126 && even <= 130, `expected ~128, got ${even}`);
  assert.equal(targetTempo([]), 0);
  assert.equal(targetTempo([{ bpm: 0 }]), 0);
});

test('pickTransition does not repeat a filter sweep twice in a row', () => {
  const a = { energy: 0.5, effectiveCamelot: '8A', bpm: 140 };
  const b = { energy: 0.55, effectiveCamelot: '2A', bpm: 140 };
  assert.equal(pickTransition(a, b, 140).type, 'filter');
  assert.equal(pickTransition(a, b, 140, 'filter').type, 'echo');
});

test('compileSet duration matches the renderer timeline', () => {
  const tracks = [
    track({ id: 'a', energy: 0.2, effectiveCamelot: '8A' }),
    track({ id: 'b', energy: 0.4, effectiveCamelot: '9A' }),
    track({ id: 'c', energy: 0.8, effectiveCamelot: '10A' }),
    track({ id: 'd', energy: 0.6, effectiveCamelot: '11A' }),
  ];
  const plan = compileSet(tracks, { bpm: 132 });
  const { totalSeconds } = buildTimeline(plan);
  assert.ok(Math.abs(plan.seconds - totalSeconds) <= 1, `plan ${plan.seconds} vs timeline ${totalSeconds}`);
});

test('compileSet varies consecutive transition types', () => {
  const tracks = [
    track({ id: 'a', energy: 0.2, effectiveCamelot: '8A' }),
    track({ id: 'b', energy: 0.35, effectiveCamelot: '2A' }),
    track({ id: 'c', energy: 0.5, effectiveCamelot: '7A' }),
    track({ id: 'd', energy: 0.65, effectiveCamelot: '1A' }),
    track({ id: 'e', energy: 0.8, effectiveCamelot: '6A' }),
  ];
  const plan = compileSet(tracks, { bpm: 140 });
  const types = plan.tracks.slice(0, -1).map((t) => t.out.type);
  for (let i = 2; i < types.length; i++) {
    assert.ok(!(types[i] === types[i - 1] && types[i] === types[i - 2]), `three ${types[i]} in a row: ${types}`);
  }
});
