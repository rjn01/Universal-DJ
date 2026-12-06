import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isShortcutTarget, OWN_KEYS } from '../src/keys.js';

// minimal stand-in for an element: `closest` matches when any selector in the
// list names this element's tag or role
const el = (tag, attrs = {}) => ({
  closest(list) {
    return list.split(',').map((x) => x.trim()).some((sel) => {
      if (sel === tag) return true;
      if (sel === 'a[href]') return tag === 'a' && attrs.href;
      const role = /^\[role="(.+)"\]$/.exec(sel);
      return role ? attrs.role === role[1] : false;
    }) ? this : null;
  },
});
const key = (target, extra = {}) => ({ target, defaultPrevented: false, ...extra });

test('shortcuts fire on the page itself', () => {
  assert.equal(isShortcutTarget(key(el('body'))), true);
  assert.equal(isShortcutTarget(key(el('canvas'))), true);
});

test('focused controls keep their own keys', () => {
  for (const t of [el('button'), el('input'), el('select'), el('textarea'), el('a', { href: '#' }),
    el('div', { role: 'radio' }), el('div', { role: 'slider' })]) {
    assert.equal(isShortcutTarget(key(t)), false);
  }
});

test('modified or already-handled keys never trigger shortcuts', () => {
  assert.equal(isShortcutTarget(key(el('body'), { ctrlKey: true })), false);
  assert.equal(isShortcutTarget(key(el('body'), { metaKey: true })), false);
  assert.equal(isShortcutTarget(key(el('body'), { defaultPrevented: true })), false);
  assert.equal(isShortcutTarget(null), false);
});

test('the selector list covers sliders and radios', () => {
  assert.match(OWN_KEYS, /input/);
  assert.match(OWN_KEYS, /role="radio"/);
});
