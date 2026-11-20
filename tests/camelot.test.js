import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  camelotFor, parseCamelot, camelotNote, camelotDistance, harmonicScore,
  transposeCamelot, transposeTo, explainTransition, normalizeNote,
} from '../src/camelot.js';

test('camelotFor maps the wheel correctly', () => {
  assert.equal(camelotFor('A', 'minor'), '8A');
  assert.equal(camelotFor('C', 'major'), '8B');
  assert.equal(camelotFor('C', 'minor'), '5A');
  assert.equal(camelotFor('C#', 'minor'), '12A');
  assert.equal(camelotFor('Db', 'major'), '3B'); // enharmonic spelling
  assert.equal(camelotFor('', 'major'), 'N');
});

test('normalizeNote handles sharps/flats', () => {
  assert.equal(normalizeNote('Bb'), 'A#');
  assert.equal(normalizeNote('e♭'), 'D#');
  assert.equal(normalizeNote('f#'), 'F#');
});

test('parseCamelot round-trips', () => {
  assert.deepEqual(parseCamelot('12A'), { num: 12, letter: 'A' });
  assert.deepEqual(parseCamelot(' 5b '), { num: 5, letter: 'B' });
  assert.equal(parseCamelot('13A'), null);
  assert.equal(parseCamelot('nope'), null);
  assert.deepEqual(camelotNote('8A'), { note: 'A', mode: 'minor' });
});

test('distance: same key 0, neighbours 1, relative 1', () => {
  assert.equal(camelotDistance('8A', '8A'), 0);
  assert.equal(camelotDistance('8A', '9A'), 1);
  assert.equal(camelotDistance('8A', '8B'), 1);
  assert.equal(camelotDistance('12A', '1A'), 1); // wraps the wheel
  assert.ok(camelotDistance('8A', '2A') >= 2);
});

test('distance is symmetric and bounded', () => {
  const keys = ['1A', '5B', '8A', '12B', '3A', '10B'];
  for (const a of keys) for (const b of keys) {
    assert.equal(camelotDistance(a, b), camelotDistance(b, a));
    assert.ok(camelotDistance(a, b) <= 6);
  }
});

test('harmonicScore peaks at the same key', () => {
  assert.equal(harmonicScore('8A', '8A'), 1);
  assert.ok(harmonicScore('8A', '9A') > harmonicScore('8A', '2A'));
  assert.ok(harmonicScore('8A', '2A') < 0.2);
});

test('transposeCamelot moves key but keeps mode', () => {
  // A minor + 1 semitone = A# minor (3A on the wheel)
  assert.equal(transposeCamelot('8A', 1), '3A');
  assert.equal(transposeCamelot('8A', -1), '1A'); // G# minor
});

test('transposeCamelot honours the wheel', () => {
  // A minor (8A) + 2 semitones = B minor (10A)
  assert.equal(transposeCamelot('8A', 2), '10A');
  // C major (8B) + 2 = D major (10B)
  assert.equal(transposeCamelot('8B', 2), '10B');
  // +12 is a no-op harmonically
  assert.equal(transposeCamelot('8B', 12), '8B');
});

test('transposeTo returns the shortest signed shift', () => {
  // 8A = A minor, 9A = E minor: a perfect fourth down = -5 semitones
  assert.equal(transposeTo('8A', '9A'), -5);
  assert.equal(transposeTo('9A', '8A'), 5);
  // relative major/minor is 3 semitones (A minor -> C major)
  assert.equal(transposeTo('8A', '8B'), 3);
  assert.equal(transposeTo('8B', '8B'), 0);
  assert.ok(Math.abs(transposeTo('1A', '7A')) <= 6);
});

test('explainTransition is human readable', () => {
  assert.equal(explainTransition('8A', '8A'), 'same key');
  assert.equal(explainTransition('8A', '8B'), 'relative major/minor');
  assert.match(explainTransition('8A', '9A'), /up the wheel/);
  assert.match(explainTransition('8A', '2A'), /risky/);
});
