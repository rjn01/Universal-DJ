import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeCard, placePointer, visibleSteps } from '../src/guide.js';

const view = { width: 1280, height: 800 };
const card = { width: 340, height: 200 };
const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

test('card goes below a target near the top, centred and on screen', () => {
  const p = placeCard(rect(500, 60, 200, 60), card, view);
  assert.equal(p.side, 'below');
  assert.equal(p.top, 60 + 60 + 18);
  assert.equal(p.left, 600 - 170);
});

test('card flips above a target near the bottom', () => {
  const p = placeCard(rect(500, 650, 200, 60), card, view);
  assert.equal(p.side, 'above');
  assert.ok(p.top + card.height <= 650);
});

test('card is clamped inside the viewport at the edges', () => {
  const p = placeCard(rect(1200, 60, 70, 40), card, view);
  assert.ok(p.left + card.width <= view.width - 12);
  const q = placeCard(rect(0, 60, 40, 40), card, view);
  assert.ok(q.left >= 12);
});

test('a target taller than the screen gets the card floated over it', () => {
  const p = placeCard(rect(100, 0, 1000, 800), card, view);
  assert.equal(p.side, 'over');
  assert.ok(p.top >= 12 && p.top + card.height <= view.height - 12);
});

test('the pointer sits on the target edge facing the card', () => {
  const t = rect(500, 60, 200, 60);
  const p = placeCard(t, card, view);
  const ptr = placePointer(t, p, card, view);
  assert.equal(ptr.angle, -90);
  assert.equal(ptr.y, t.bottom + 2);
  assert.ok(ptr.x >= t.left && ptr.x <= t.right);
});

test('steps whose target is missing or hidden are skipped', () => {
  const shown = { getBoundingClientRect: () => ({ width: 10, height: 10 }) };
  const hidden = { getBoundingClientRect: () => ({ width: 0, height: 0 }) };
  const steps = [{ target: 'a' }, { target: 'b' }, { target: 'c' }];
  const map = { a: shown, b: hidden, c: null };
  assert.deepEqual(visibleSteps(steps, (s) => map[s.target]).map((s) => s.target), ['a']);
});

import { debugVisible } from '../src/debug.js';

test('debug panel is hidden from visitors', () => {
  const store = (v) => ({ getItem: () => v });
  assert.equal(debugVisible({ hostname: 'rjn01.github.io', search: '' }, store(null)), false);
  assert.equal(debugVisible({ hostname: 'rjn01.github.io', search: '?debug' }, store(null)), true);
  assert.equal(debugVisible({ hostname: 'rjn01.github.io', search: '?r=abc&debug=1' }, store(null)), true);
  assert.equal(debugVisible({ hostname: 'rjn01.github.io', search: '?debugger' }, store(null)), false);
  assert.equal(debugVisible({ hostname: 'localhost', search: '' }, store(null)), true);
  assert.equal(debugVisible({ hostname: 'x.app', search: '' }, store('1')), true);
});
