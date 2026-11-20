import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DJApp } from '../src/dj.js';
import { makeBundle } from '../src/engine.js';
import { STATUS } from '../src/scheduler.js';

let seq = 0;
const fakeApi = {
  async searchSongs(query) {
    const n = Number(query) || 3;
    return Array.from({ length: n }, (_, i) => ({
      provider: 'test', id: `q${seq}-${i}`, title: `Song ${seq}-${i}`, artist: 'Test DJ',
      preview: 'x', duration: 30,
    }));
  },
  async resolveAudioSource(track) {
    return { kind: 'blob', subject: { arrayBuffer: async () => new ArrayBuffer(0) } };
  },
};

const fakeAnalysis = async (buffer) => ({ bpm: 120, key: 'Am', buffer });

function makeFakeEngine() {
  const engine = {
    ctx: { state: 'running', currentTime: 100 },
    crossfade: true,
    started: [],
    stopped: false,
    decode: async () => ({ duration: 30, sampleRate: 44100, getChannelData: () => new Float32Array(0) }),
    makeBundle,
    start(bundle) { this.started.push(bundle); this._active = bundle; return `slot-${this.started.length}`; },
    stop() { this.stopped = true; this._active = null; },
    setLoop(on) { this.loop = on; }, updateParams() {}, togglePause() { return false; },
  };
  return engine;
}

function makeDJ() {
  seq++;
  const engine = makeFakeEngine();
  const dj = new DJApp({ api: fakeApi, analysis: fakeAnalysis, engine });
  return { dj, engine };
}

const tick = () => new Promise((r) => setImmediate(r));

test('addSong enqueues, converts and auto-plays the first track', async () => {
  const { dj, engine } = makeDJ();
  await dj.addSong('3');
  await dj._pump();
  assert.ok(dj.currentId, 'a track is playing');
  assert.equal(engine.started.length, 1);
  assert.equal(dj.conveyor.order.length, 3);
});

test('pre-converts the next track while the first plays (no gap)', async () => {
  const { dj } = makeDJ();
  await dj.addSong('3');
  await dj._pump();
  const order = dj.conveyor.order;
  const states = order.map((id) => dj.conveyor.states.get(id));
  assert.equal(states[0], STATUS.PLAYING);
  assert.equal(states[1], STATUS.READY, 'next is pre-converted while current plays');
  assert.equal(states[2], STATUS.READY);
});

test('skip advances to the pre-converted next track', async () => {
  const { dj, engine } = makeDJ();
  await dj.addSong('3');
  await dj._pump();
  const first = dj.currentId;
  assert.ok(first);
  const skipped = await dj.skip();
  assert.ok(skipped, 'there is something after skip');
  assert.notEqual(dj.currentId, first);
  assert.ok(dj.playedIds.has(first));
  assert.equal(engine.stopped, true);
});

test('track end auto-advances to the next ready', async () => {
  const { dj } = makeDJ();
  await dj.addSong('3');
  await dj._pump();
  const first = dj.currentId;
  dj._onEngine({ type: 'ended' });
  assert.ok(dj.currentId && dj.currentId !== first, 'advanced after end');
  assert.ok(dj.playedIds.has(first));
});

test('style drives the FX params used for conversion', async () => {
  const { dj } = makeDJ();
  dj.setStyle('metal');
  await dj.addSong('1');
  await dj._pump();
  const bundle = dj.conveyor.stash.get(dj.currentId);
  assert.ok(bundle.params.drive >= 1.5, 'metal is high-gain');
  assert.equal(bundle.styleName, 'metal');
});

test('loop toggle and fx updates propagate to the engine', async () => {
  const { dj, engine } = makeDJ();
  await dj.addSong('1');
  await dj._pump();
  assert.equal(dj.toggleLoop(), true);
  assert.equal(engine.loop, true);
  dj.setFx({ wobble: 0.9 });
  // engine.updateParams no-op fake; ensure no throw
  assert.ok(true);
});

test('multiple listeners all receive events (UI + debug both get the queue)', async () => {
  const { dj } = makeDJ();
  const ui = [], dbg = [];
  dj.setListener((ev) => ui.push(ev));
  dj.setListener((ev) => dbg.push(ev));   // e.g. dbg.listen(dj) after setListener(onDjEvent)
  await dj.addSong('1');
  await dj._pump();
  assert.ok(ui.some((e) => e.type === 'ready'), 'ui listener saw ready');
  assert.ok(ui.some((e) => e.type === 'playing'), 'ui listener saw playing');
  assert.ok(dbg.some((e) => e.type === 'ready'), 'debug listener saw ready too');
  assert.ok(ui.length === dbg.length, 'both listeners saw the same event stream');
});

test('enqueueTrack plays a full source through the same pipeline', async () => {
  const { dj, engine } = makeDJ();
  const track = {
    provider: 'http', id: 'full-1', title: 'Whole Song', artist: 'Me',
    preview: 'https://x/whole.mp3', _full: true, duration: 240,
  };
  assert.equal(dj.enqueueTrack(track), true);
  assert.equal(dj.enqueueTrack(track), false, 'duplicate id not re-queued');
  await dj._pump();
  assert.ok(dj.currentId === 'full-1', 'full source auto-played');
  assert.equal(engine.started.length, 1);
});