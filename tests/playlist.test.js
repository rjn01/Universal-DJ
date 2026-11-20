import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Playlist, QUEUE_LIMIT, tuneToStyle, tuneRateForSource, nextIndex } from '../src/playlist.js';

const track = (id) => ({ id, title: `t${id}`, artist: 'a', preview: 'x', duration: 30 });

test('Playlist add/dedupe/get/remove', () => {
  const p = new Playlist();
  assert.equal(p.add(track('1')).id, '1');
  assert.equal(p.add(track('1')).id, '1'); // dedupe returns existing
  assert.equal(p.length, 1);
  assert.ok(p.remove('1'));
  assert.equal(p.length, 0);
  assert.ok(!p.remove('1'));
});

test('Playlist rejects tracks without preview', () => {
  const p = new Playlist();
  assert.equal(p.add({ id: 'x', title: 'no preview' }), null);
});

test('Playlist enforces the unlimited safety ceiling', () => {
  const p = new Playlist();
  for (let i = 0; i < QUEUE_LIMIT; i++) p.add(track(`t${i}`));
  assert.throws(() => p.add(track('overflow')), /Queue limit/);
});

test('reorder moves items and clears', () => {
  const p = new Playlist();
  p.addMany([track('a'), track('b'), track('c')]);
  assert.ok(p.reorder(0, 2));
  assert.equal(p.items[0].id, 'b');
  p.clear();
  assert.equal(p.length, 0);
});

test('tuneToStyle returns rate 1 for matching tempo', () => {
  assert.equal(tuneToStyle(124, 124).rate, 1);
  assert.equal(tuneRateForSource(124, 124), 1);
});

test('nextIndex supports loop and end', () => {
  assert.equal(nextIndex(0, 3, true), 1);
  assert.equal(nextIndex(2, 3, true), 0);
  assert.equal(nextIndex(2, 3, false), -1);
  assert.equal(nextIndex(0, 0, true), -1);
});