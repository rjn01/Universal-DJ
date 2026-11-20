import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Conveyor, STATUS, stoppedWhenNothingReady } from '../src/scheduler.js';

const id = (i) => `t${i}`;

test('enqueue is idempotent and tracks order', () => {
  const c = new Conveyor();
  assert.ok(c.enqueue(id(1)));
  assert.ok(!c.enqueue(id(1)));
  c.enqueue(id(2));
  assert.deepEqual(c.order, ['t1', 't2']);
  assert.equal(c.length, 2);
});

test('nextToProduce yields pending/error within window and advances cursor', () => {
  const c = new Conveyor({ preloadWindow: 1 });
  ['a', 'b', 'c', 'd'].forEach((x) => c.enqueue(x));
  assert.deepEqual(c.nextToProduce(), ['a', 'b']);
  assert.deepEqual(c.nextToProduce(), ['c', 'd']);
  assert.deepEqual(c.nextToProduce(), []);
});

test('setState transitions and stalts READY stash', () => {
  const c = new Conveyor();
  c.enqueue('a');
  c.setState('a', STATUS.READY, { x: 1 });
  assert.ok(c.isReady('a'));
  assert.equal(c.stash.get('a').x, 1);
  c.setState('a', STATUS.SKIPPED);
  assert.ok(!c.stash.has('a'));
});

test('promoteToHead moves the current position and marks PLAYING', () => {
  const c = new Conveyor();
  c.enqueue('a'); c.enqueue('b');
  c.setState('a', STATUS.READY, {});
  assert.ok(c.promoteToHead('a'));
  assert.equal(c.head, 0);
  assert.equal(c.states.get('a'), STATUS.PLAYING);
});

test('advanceReady returns the immediate next ready item else null', () => {
  const c = new Conveyor();
  c.enqueue('a'); c.enqueue('b'); c.enqueue('c');
  c.setState('a', STATUS.READY, {}); c.promoteToHead('a');
  // immediate next (b) not ready -> null
  assert.equal(c.advanceReady(), null);
  c.setState('b', STATUS.READY, {});
  assert.equal(c.advanceReady(), 'b');
});

test('skip marks current and returns first ready after it', () => {
  const c = new Conveyor();
  c.enqueue('a'); c.enqueue('b'); c.enqueue('c');
  c.setState('a', STATUS.READY, {}); c.promoteToHead('a');
  c.setState('c', STATUS.READY, {});
  assert.equal(c.skip('a'), 'c');
  assert.equal(c.states.get('a'), STATUS.SKIPPED);
});

test('stoppedWhenNothingReady is true only when all skipped/error', () => {
  const c = new Conveyor();
  c.enqueue('a');
  c.setState('a', STATUS.SKIPPED);
  let all = stoppedWhenNothingReady(c);
  assert.equal(all, true);
  c.enqueue('b'); c.setState('b', STATUS.READY, {});
  all = stoppedWhenNothingReady(c);
  assert.equal(all, false);
});