import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guillochePaths, barcodeBars } from '../src/guilloche.js';

const coords = (d) => d.slice(1).split('L').map((p) => p.split(' ').map(Number));

test('guilloché lines run the long side and stay inside the stub', () => {
  for (const [w, h] of [[180, 300], [360, 90]]) {
    const paths = guillochePaths(w, h, { lines: 12 });
    assert.equal(paths.length, 12);
    for (const d of paths) {
      for (const [x, y] of coords(d)) {
        assert.ok(x >= 0 && x <= w && y >= 0 && y <= h, `${w}x${h}: ${x},${y}`);
      }
    }
    const first = coords(paths[0]);
    const along = h >= w ? first.map(([, y]) => y) : first.map(([x]) => x);
    assert.equal(along[0], 0);
    assert.ok(along.at(-1) >= Math.max(w, h) - 3);
  }
});

test('guilloché is deterministic and its lines differ', () => {
  const a = guillochePaths(180, 300);
  assert.deepEqual(a, guillochePaths(180, 300));
  assert.notEqual(a[0], a[1]);
});

test('barcode has guards, is deterministic per code and differs between codes', () => {
  const a = barcodeBars('710848');
  assert.deepEqual(a.slice(0, 4), [1, 1, 1, 1]);
  assert.deepEqual(a.slice(-4), [1, 1, 1, 1]);
  assert.deepEqual(a, barcodeBars('710848'));
  assert.notDeepEqual(a, barcodeBars('275859'));
  assert.ok(a.every((b) => b >= 1 && b <= 3));
});
