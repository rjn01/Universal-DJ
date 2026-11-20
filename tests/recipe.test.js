import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArc, encodeRecipe, decodeRecipe, validateRecipe, createRecipe,
  estimateSeconds, bytesToBase64Url, base64UrlToBytes, recipeToText,
} from '../src/recipe.js';

test('buildArc interpolates to the requested length', () => {
  const a = buildArc(5, 'peak');
  assert.equal(a.length, 5);
  assert.ok(a[0] < a[2]);
  assert.ok(a[4] < a[2]);
  assert.equal(buildArc(1, 'peak').length, 1);
  assert.deepEqual(buildArc(0), []);
});

test('buildArc stays inside 0..1', () => {
  for (const shape of ['peak', 'build', 'journey', 'steady']) {
    for (const v of buildArc(17, shape)) assert.ok(v >= 0 && v <= 1, `${shape} ${v}`);
  }
});

test('base64url round-trips arbitrary bytes', () => {
  const bytes = Uint8Array.from([0, 1, 2, 250, 255, 128, 64]);
  const round = base64UrlToBytes(bytesToBase64Url(bytes));
  assert.deepEqual(Array.from(round), Array.from(bytes));
});

test('recipe encode/decode round-trips', () => {
  const recipe = createRecipe({
    name: 'Test set', bpm: 140, tracks: [
      { title: 'One More Time', artist: 'Daft Punk', bpm: 123, key: 'F#', camelot: '11B', energy: 0.8, bars: 16, warp: 1.05 },
    ],
  });
  const encoded = encodeRecipe(recipe);
  assert.ok(encoded.length > 10);
  assert.ok(!encoded.includes('='));
  const back = decodeRecipe(encoded);
  assert.equal(back.tracks[0].title, 'One More Time');
  assert.equal(back.bpm, 140);
});

test('decodeRecipe rejects garbage', () => {
  assert.throws(() => decodeRecipe('!!!not-base64!!!'));
  assert.throws(() => decodeRecipe(bytesToBase64Url(new TextEncoder().encode('{"v":99,"tracks":[]}'))));
});

test('validateRecipe catches broken input', () => {
  assert.deepEqual(validateRecipe(createRecipe({ bpm: 140, tracks: [] })), []);
  assert.ok(validateRecipe(null).length > 0);
  assert.ok(validateRecipe({ v: 1, tracks: [{}] }).length > 0);
  assert.ok(validateRecipe({ v: 1, bpm: 900, tracks: [] }).length > 0);
});

test('estimateSeconds subtracts transition overlap', () => {
  const barSec = (4 * 60) / 140;
  const noOverlap = createRecipe({
    bpm: 140, tracks: [
      { title: 'a', bars: 16 },
      { title: 'b', bars: 16 },
    ],
  });
  assert.ok(Math.abs(estimateSeconds(noOverlap) - 32 * barSec) < 1e-6);

  const withBlend = createRecipe({
    bpm: 140, tracks: [
      { title: 'a', bars: 16, out: { type: 'blend', bars: 8 } },
      { title: 'b', bars: 16, out: null },
    ],
  });
  assert.ok(Math.abs(estimateSeconds(withBlend) - 24 * barSec) < 1e-6);

  const withDrop = createRecipe({
    bpm: 140, tracks: [
      { title: 'a', bars: 16, out: { type: 'drop', bars: 4 } },
      { title: 'b', bars: 16, out: null },
    ],
  });
  assert.ok(Math.abs(estimateSeconds(withDrop) - (32 - 0.25) * barSec) < 1e-6);
});

test('recipeToText lists the crate', () => {
  const r = createRecipe({ name: 'X', bpm: 140, tracks: [{ title: 'T', artist: 'A', bpm: 130, camelot: '8A' }] });
  const text = recipeToText(r);
  assert.match(text, /A - T/);
  assert.match(text, /130 BPM 8A/);
});
