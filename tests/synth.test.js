import { test } from 'node:test';
import assert from 'node:assert/strict';
import { genPcm, hash31 } from '../src/synth.js';

test('genPcm produces finite stereo PCM of the right length', () => {
  const pcm = genPcm({ sr: 8000, dur: 1, seed: 7 });
  const expectLen = 8000;
  assert.equal(pcm.left.length, expectLen);
  assert.equal(pcm.right.length, expectLen);
  assert.ok(Number.isFinite(pcm.left[100]));
  assert.ok(pcm.left.some((v) => v !== 0), 'audio is not silent');
});

test('genPcm is deterministic for the same seed', () => {
  const a = genPcm({ sr: 8000, dur: 1, seed: 42 }).left;
  const b = genPcm({ sr: 8000, dur: 1, seed: 42 }).left;
  assert.deepEqual(a, b);
});

test('different seeds produce different audio', () => {
  const a = genPcm({ sr: 8000, dur: 1, seed: 1 });
  const b = genPcm({ sr: 8000, dur: 1, seed: 2 });
  let diff = 0;
  for (let i = 0; i < a.left.length; i++) if (a.left[i] !== b.left[i]) diff++;
  assert.ok(diff > 100, 'expected meaningful difference');
});

test('genPcm amplitude stays within [-1, 1]', () => {
  const pcm = genPcm({ sr: 8000, dur: 2, seed: 99 });
  for (const v of pcm.left) assert.ok(v >= -1 && v <= 1);
});

test('hash31 is deterministic and collision-tolerant', () => {
  assert.equal(hash31('love-me'), hash31('love-me'));
  assert.notEqual(hash31('a'), hash31('b'));
});