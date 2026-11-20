import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DJApp } from '../src/dj.js';
import { makeBundle } from '../src/engine.js';
import { analyzeBuffer } from '../src/analysis.js';
import { genPcm } from '../src/synth.js';
import { STATUS } from '../src/scheduler.js';

// This test drives the REAL conversion pipeline (real bundle builder + real
// analysis on real PCM) through a Controller with only the network + AudioContext
// stubbed, to measure how long until audio is guaranteed hearable ("playing").

const BUF = genPcm({ sr: 44100, dur: 28, seed: 7 });
const fakeBuffer = {
  duration: 28, sampleRate: 44100, length: BUF.left.length,
  getChannelData: () => BUF.left,
};

const fakeApi = {
  async searchSongs(q) {
    const n = Number(q) || 2;
    return Array.from({ length: n }, (_, i) => ({
      provider: 'test', id: `p-${i}`, title: `Pipeline Track ${i}`, artist: 'Real Engine',
      preview: 'x', duration: 28,
    }));
  },
  async resolveAudioSource() {
    return { kind: 'pcm', subject: fakeBuffer };
  },
};

function makeEngine() {
  return {
    ctx: { state: 'running', currentTime: 0 },
    decodingTimer: 12,
    convertTimes: 1.02,
    started: [],
    decode: async () => fakeBuffer,
    start(bundle) { this.started.push(bundle); return `slot-${this.started.length}`; },
    stop() {}, setLoop() {}, togglePause() { return false; }, updateParams() {},
  };
}

test('real pipeline: search -> decode -> analysis -> bundle -> playing', async () => {
  const engine = makeEngine();
  const dj = new DJApp({ api: fakeApi, analysis: analyzeBuffer, engine });

  const t0 = performance.now();
  await dj.addSong('2');
  await dj._pump();
  const t1 = performance.now();
  const ms = Math.round(t1 - t0);

  assert.ok(dj.currentId, 'first track is playing (bundle delivered to engine.start)');
  assert.equal(engine.started.length, 1);
  const bundle = dj.conveyor.stash.get(dj.currentId);
  assert.ok(bundle, 'the convertible bundle exists');
  assert.ok(bundle.sourceBpm > 0, `real analysis produced a BPM (${bundle.sourceBpm})`);
  assert.ok(bundle.effectiveBpm > 0, 'effective BPM computed');
  assert.ok(bundle.key && bundle.key !== 'N', `real chroma produced a key (${bundle.key})`);

  // next track should already be pre-converted (ready) at the same moment
  const order = dj.conveyor.order;
  assert.equal(dj.conveyor.states.get(order[1]), STATUS.READY, 'next pre-converted while playing');

  // Time-to-guaranteed-audible (headless, no network latency).
  process.stdout.write(`\n[time-to-audible] REAL pipeline + real analysis took ${ms} ms to get audio playing (network excluded)\n`);
  assert.ok(ms < 3000, 'full conversion round-trip stays interactive in CI (<3s)');
});

test('conversion runs for both tracks and never throws', async () => {
  const engine = makeEngine();
  const dj = new DJApp({ api: fakeApi, analysis: analyzeBuffer, engine });
  await dj.addSong('2');
  await dj._pump();
  assert.equal(dj._bumpCount, 2, 'both tracks converted through the pipeline');
  assert.equal(dj.currentId, dj.conveyor.order[0]);
  const bundle = dj.conveyor.stash.get(dj.conveyor.order[0]);
  assert.ok(bundle.styleName, 'bundle carries the active style');
  assert.ok(bundle.params && bundle.params.tempo > 0, 'bundle carries fx params');
  assert.ok(dj.conveyor.isReady(dj.conveyor.order[1]), 'second is pre-converted');
});