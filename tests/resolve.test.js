import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, scoreMatch, libraryMatch } from '../src/resolve.js';

const track = (title, artist) => ({ title, artist, preview: 'x' });

test('normalizeText folds case, accents and punctuation', () => {
  assert.equal(normalizeText('Amélie  Lens — Higher!'), 'amelie lens higher');
  assert.equal(normalizeText('AC/DC'), 'ac dc');
  assert.equal(normalizeText(''), '');
});

test('scoreMatch prefers the exact title and artist', () => {
  const entry = { title: 'One More Time', artist: 'Daft Punk' };
  const good = scoreMatch(entry, track('One More Time', 'Daft Punk'));
  const wrongArtist = scoreMatch(entry, track('One More Time', 'Some Cover Band'));
  const wrongSong = scoreMatch(entry, track('Around the World', 'Daft Punk'));
  assert.ok(good > 0.9, `good ${good}`);
  assert.ok(good > wrongArtist);
  assert.ok(good > wrongSong);
});

test('scoreMatch ignores video noise in titles', () => {
  const entry = { title: 'Doppler', artist: 'Charlotte de Witte' };
  const noisy = scoreMatch(entry, track('Doppler (Official Music Video)', 'Charlotte de Witte'));
  assert.ok(noisy > 0.85, `noisy ${noisy}`);
});

test('scoreMatch survives missing artist', () => {
  const s = scoreMatch({ title: 'Windowlicker', artist: '' }, track('Windowlicker', 'Aphex Twin'));
  assert.ok(s > 0.5);
});

test('libraryMatch finds a file the user owns', () => {
  const library = [
    track('Doppler', 'Charlotte de Witte'),
    track('Pursuit', 'Gesaffelstein'),
  ];
  const hit = libraryMatch({ title: 'doppler', artist: 'charlotte de witte' }, library);
  assert.ok(hit);
  assert.equal(hit.track.title, 'Doppler');
  assert.ok(hit.match >= 0.6);
});

test('libraryMatch refuses a weak match', () => {
  const library = [track('Doppler', 'Charlotte de Witte')];
  assert.equal(libraryMatch({ title: 'Something Else Entirely', artist: 'Nobody' }, library), null);
  assert.equal(libraryMatch({ title: 'Doppler', artist: 'Charlotte de Witte' }, []), null);
});
