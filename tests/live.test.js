import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeItems, sourceOffset } from '../src/liveset.js';
import { fadeValue, trackEnvelope, timelinePeaks, arcLevelAt } from '../src/mixgraph.js';
import { engineFor, regionPeaks, trackRegion } from '../src/producer.js';
import { fullScore, findFullLength, FULL_MATCH_MIN } from '../src/resolve.js';

const timeline = {
  totalSeconds: 100,
  barSec: 2,
  items: [
    { index: 0, start: 0, dur: 40, overlap: 8, track: { id: 'a', warp: 1, level: 0.2, out: { type: 'blend' } } },
    { index: 1, start: 32, dur: 40, overlap: 4, track: { id: 'b', warp: 1.1, level: 0.8, out: { type: 'filter' } } },
    { index: 2, start: 68, dur: 32, overlap: 0, track: { id: 'c', warp: 1, level: 0.5, out: null } },
  ],
};

test('activeItems opens the next song ahead of time and closes finished ones', () => {
  assert.deepEqual(activeItems(timeline, 10, 8).map((i) => i.index), [0]);
  assert.deepEqual(activeItems(timeline, 25, 8).map((i) => i.index), [0, 1]);
  assert.deepEqual(activeItems(timeline, 45, 8).map((i) => i.index), [1]);
  assert.deepEqual(activeItems(timeline, 99, 8).map((i) => i.index), [2]);
});

test('sourceOffset maps set time into the file, honouring warp and in-point', () => {
  const item = timeline.items[1];
  assert.equal(sourceOffset(item, 32, 10), 10);
  assert.ok(Math.abs(sourceOffset(item, 42, 10) - 21) < 1e-9);
  assert.equal(sourceOffset(item, 0, 10), 10);   // before the start: the in-point
});

test('fadeValue is equal-power and scaled', () => {
  assert.equal(fadeValue(0, true), 0);
  assert.ok(Math.abs(fadeValue(1, true) - 0.85) < 1e-9);
  assert.ok(Math.abs(fadeValue(0, false, 1) - 1) < 1e-9);
  const mid = fadeValue(0.5, true, 1) ** 2 + fadeValue(0.5, false, 1) ** 2;
  assert.ok(Math.abs(mid - 1) < 1e-9);
});

test('trackEnvelope never fades longer than half the track', () => {
  const item = { ...timeline.items[1], playDur: 10 };
  const env = trackEnvelope(item, timeline.items[0]);
  assert.equal(env.fadeIn, 5);
  assert.equal(env.fadeOut, 4);
  assert.equal(env.inType, 'blend');
  assert.equal(env.outType, 'filter');
});

test('timelinePeaks covers the set and stays in range', () => {
  const peaks = timelinePeaks(timeline, new Map([['a', [0.5, 1]], ['b', [0.2]], ['c', [0.9]]]), 100);
  assert.equal(peaks.length, 100);
  assert.ok(peaks.every((v) => v >= 0 && v <= 1));
  assert.ok(peaks[20] > 0);
  assert.equal(arcLevelAt(timeline, 50), 0.8);
});

test('long sets stream live, quick sets render offline', () => {
  assert.equal(engineFor('quick'), 'offline');
  assert.equal(engineFor('club'), 'live');
  assert.equal(engineFor('full'), 'live');
});

test('regionPeaks slices the played part', () => {
  const peaks = Array.from({ length: 100 }, (_, i) => i / 100);
  const r = regionPeaks(peaks, 200, 50, 100);
  assert.equal(r.length, 50);
  assert.equal(r[0], 0.25);
});

test('trackRegion maps the planned bars onto the source file', () => {
  const plan = { bpm: 120 };              // one bar = 2 s
  const tr = { bars: 8, warp: 1, inSec: 10 };
  const full = trackRegion(plan, tr, 200);
  assert.equal(full.startSec, 10);
  assert.ok(Math.abs(full.lengthSec - 16.4) < 1e-9); // 8 bars + 0.4 s tail

  const short = trackRegion(plan, tr, 20); // only 10 s left after the in-point
  assert.equal(short.startSec, 10);
  assert.equal(short.lengthSec, 10);

  const tiny = trackRegion(plan, tr, 5);   // in-point clamps before the end
  assert.equal(tiny.startSec, 4.5);
  assert.equal(tiny.lengthSec, 0.5);
});

test('fullScore accepts remixes that credit the artist in the title, rejects same-name songs', () => {
  const want = { title: 'One More Time', artist: 'Daft Punk' };
  assert.ok(fullScore(want, { title: 'Daft Punk - One More Time (Xavi Remix)', artist: 'Xavi' }) >= FULL_MATCH_MIN);
  assert.ok(fullScore(want, { title: 'One More Time', artist: 'Daft Punk' }) > 0.95);
  assert.ok(fullScore(want, { title: 'One More Time', artist: 'Somebody Else' }) < FULL_MATCH_MIN);
  assert.ok(fullScore({ title: 'Higher', artist: 'Amelie Lens' }, { title: 'Higher', artist: 'DJ Foo' }) < FULL_MATCH_MIN);
});

test('findFullLength tries sources in order and survives a failing one', async () => {
  const boom = async () => { throw new Error('down'); };
  const good = async () => [{ title: 'Doppler', artist: 'Charlotte de Witte', id: 'x' }];
  const hit = await findFullLength({ title: 'Doppler', artist: 'Charlotte de Witte' }, 'q', { searchers: [boom, good] });
  assert.equal(hit.track.id, 'x');
  const miss = await findFullLength({ title: 'Doppler', artist: 'Charlotte de Witte' }, 'q', { searchers: [boom] });
  assert.equal(miss, null);
});

test('beat pulse jumps on a kick and falls between kicks', async () => {
  // ui.js touches the DOM on import, so test the same maths standalone
  const ps = { avg: 0, value: 0 };
  const next = (level) => {
    ps.avg = ps.avg * 0.94 + level * 0.06;
    const hit = Math.max(0, Math.min(1, (level - ps.avg * 0.97) * 9));
    ps.value = Math.max(hit, ps.value * 0.82);
    return ps.value;
  };
  for (let i = 0; i < 120; i++) next(0.6);        // a steady bassline settles
  const steady = next(0.6);
  const kick = next(0.85);
  let after = kick;
  for (let i = 0; i < 6; i++) after = next(0.6);
  assert.ok(steady < 0.5, `steady ${steady}`);
  assert.ok(kick > steady + 0.4, `kick ${kick}`);
  assert.ok(after < kick * 0.5, `release ${after}`);
});
