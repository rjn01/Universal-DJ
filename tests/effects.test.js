import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeDriveCurve, filterFreq, highpassFreq, phaserFreqs, wobbleRate, makeImpulse, clampMix,
  buildFxChain,
} from '../src/effects.js';

test('makeDriveCurve is monotonic and bounded', () => {
  const curve = makeDriveCurve(1.0, 256);
  assert.equal(curve.length, 256);
  assert.ok(curve[0] < curve[curve.length - 1]);
  for (const v of curve) assert.ok(v >= -1 && v <= 1);
});

test('makeDriveCurve at amount 0 is identity', () => {
  const curve = makeDriveCurve(0, 64);
  const mid = 32;
  const x = (mid / 63) * 2 - 1;
  assert.ok(Math.abs(curve[mid] - x) < 1e-9);
});

test('filterFreq clamps into audible range', () => {
  assert.equal(filterFreq(1, 44100), 44100 / 2 * 0.98);
  assert.equal(filterFreq(0, 44100), 60);
  assert.equal(filterFreq(0.5, 44100), 11025);
});

test('filterFreq guards non-finite input', () => {
  assert.equal(filterFreq(NaN, 44100), 11025); // defaults to 0.5
  assert.equal(filterFreq(undefined, 44100), 11025);
});

test('highpassFreq guards below 20Hz', () => {
  assert.equal(highpassFreq(0, 44100), 20);
  assert.equal(highpassFreq(0.5, 44100), 11025);
});

test('phaserFreqs log-spans low..high', () => {
  const f = phaserFreqs(4, 350, 1800);
  assert.equal(f.length, 4);
  assert.ok(Math.abs(f[0] - 350) < 1e-6);
  assert.ok(Math.abs(f[3] - 1800) < 1e-6);
});

test('wobbleRate ties to BPM', () => {
  assert.equal(wobbleRate(120, 0.5), 1);   // one wobble per second
  assert.equal(wobbleRate(120, 1), 2);     // two wobbles per second
});

test('makeImpulse produces a finite decay buffer', () => {
  const imp = makeImpulse(1024, 2.5);
  assert.equal(imp.length, 1024);
  assert.ok(Number.isFinite(imp[0]));
  assert.ok(Math.abs(imp[1023]) < Math.abs(imp[0]));
});

test('clampMix bounds to 0..1', () => {
  assert.equal(clampMix(-1), 0);
  assert.equal(clampMix(2), 1);
  assert.equal(clampMix(0.5), 0.5);
});

// --- duck-typed AudioContext that records wiring edges in a graph ------------
function fakeCtx() {
  const nodes = [];
  const makeNode = () => {
    const ctx = {};
    ctx.connect = (t) => { ctx.out = ctx.out || []; ctx.out.push(t); };
    ctx.disconnect = () => {};
    ctx.gain = { value: 0, linearRampToValueAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {}, exponentialRampToValueAtTime() {} };
    ctx.frequency = { value: 1, linearRampToValueAtTime() {}, setTargetAtTime() {} };
    ctx.curve = null;
    ctx.delayTime = { value: 0 };
    ctx.buffer = null;
    ctx.numberOfChannels = 1;
    ctx.Q = { value: 1 };
    ctx.start = () => { ctx._started = true; };
    ctx.stop = () => {};
    ctx.copyToChannel = () => {};
    nodes.push(ctx);
    return ctx;
  };
  const ctx = {
    sampleRate: 44100,
    createGain: makeNode, createBiquadFilter: makeNode, createWaveShaper: makeNode,
    createDelay: makeNode, createConvolver: makeNode, createOscillator: makeNode,
    createBuffer: (channels, len) => ({ length: len, numberOfChannels: channels, copyToChannel: () => {}, getChannelData: () => new Float32Array(len) }),
    currentTime: 0,
    _nodes: nodes,
  };
  ctx._buffer = ctx.createBuffer(2, 128, 44100);
  ctx.createConvolver = () => { const n = makeNode(); n.buffer = ctx._buffer; return n; };
  return ctx;
}

function reachable(from) {
  const seen = new Set();
  const walk = (n) => { if (seen.has(n) || !n) return; seen.add(n); (n.out || []).forEach(walk); };
  walk(from);
  return seen;
}

test('buildFxChain wires input -> output (source audible, not a dead end)', () => {
  for (const params of [{}, { drive: 1, lowpass: 0.4, highpass: 0.02 }, { phaser: 0.6, wobble: 0.7 }]) {
    const ctx = fakeCtx();
    const chain = buildFxChain(ctx, params, 128, ctx.createGain());
    const outReachable = reachable(chain.input);
    assert.ok(chain.input !== chain.output, 'input and output are distinct nodes');
    assert.ok(outReachable.has(chain.output),
      `expected audio signal to travel input->output, but output ${chain.output} unreachable from input ${chain.input}`);
    // and the output should itself travel onward (the analyser / master bus)
    assert.ok(chain.output.out && chain.output.out.length >= 1, 'output bus has a downstream connection');
  }
});