import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaylist, parseLine, cleanTitle } from '../src/playlistText.js';

test('parses "Artist - Title" lines', () => {
  const e = parseLine('Daft Punk - One More Time');
  assert.equal(e.kind, 'query');
  assert.equal(e.artist, 'Daft Punk');
  assert.equal(e.title, 'One More Time');
  assert.equal(e.query, 'Daft Punk One More Time');
});

test('handles en dashes, tabs and numbering', () => {
  assert.equal(parseLine('1. Gesaffelstein – Pursuit').artist, 'Gesaffelstein');
  assert.equal(parseLine('02) Charlotte de Witte - Doppler').title, 'Doppler');
  assert.equal(parseLine('• Amelie Lens\tIn My Mind').title, 'In My Mind');
});

test('strips video noise from titles', () => {
  assert.equal(cleanTitle('Song (Official Music Video)'), 'Song');
  assert.equal(cleanTitle('Song [Lyrics]'), 'Song');
  assert.equal(cleanTitle('Artist - Topic'), 'Artist');
  assert.equal(cleanTitle('Song (feat. Someone)'), 'Song');
});

test('recognises Spotify track links', () => {
  const e = parseLine('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc');
  assert.equal(e.kind, 'ref');
  assert.equal(e.provider, 'spotify');
  assert.equal(e.id, '4cOdK2wGLETKBW3PvgPWqT');
});

test('recognises YouTube links and shorts', () => {
  assert.equal(parseLine('https://youtu.be/dQw4w9WgXcQ').id, 'dQw4w9WgXcQ');
  assert.equal(parseLine('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s').id, 'dQw4w9WgXcQ');
  assert.equal(parseLine('https://youtube.com/shorts/dQw4w9WgXcQ').id, 'dQw4w9WgXcQ');
});

test('warns about playlist links instead of silently failing', () => {
  const out = parsePlaylist('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(out.entries.length, 0);
  assert.equal(out.warnings.length, 1);
  assert.match(out.warnings[0], /copy the track list/i);
});

test('drops duplicates and blank lines', () => {
  const out = parsePlaylist(`
    Daft Punk - One More Time

    Daft Punk - One More Time
    ; comment
    # also a comment
    Charlotte de Witte - Doppler
  `);
  assert.equal(out.entries.length, 2);
  assert.equal(out.stats.queries, 2);
});

test('a bare title still becomes a search query', () => {
  const out = parsePlaylist('Windowlicker');
  assert.equal(out.entries.length, 1);
  assert.equal(out.entries[0].title, 'Windowlicker');
  assert.equal(out.entries[0].artist, '');
});

test('handles CRLF and trailing whitespace', () => {
  const out = parsePlaylist('A - B\r\nC - D   \r\n');
  assert.equal(out.entries.length, 2);
});
