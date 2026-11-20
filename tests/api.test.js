import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapItunesResults, needsGenerator, genTrack, resolveAudioSource, urlFileTrack,
  mapJamendoResults, getJamendoClientId, setJamendoClientId,
  isFullMusicEnabled, setFullMusicEnabled,
} from '../src/api.js';

test('mapItunesResults normalizes iTunes JSON into track shape', () => {
  const tracks = mapItunesResults([
    {
      trackId: 42, trackName: 'One More Time', artistName: 'Daft Punk',
      collectionName: 'Discovery', artworkUrl60: 'http://x/img60x60.jpg',
      trackTimeMillis: 334000, previewUrl: 'https://preview/1.m4a',
    },
  ]);
  assert.equal(tracks.length, 1);
  const t = tracks[0];
  assert.equal(t.id, 'it-42');
  assert.equal(t.title, 'One More Time');
  assert.equal(t.artist, 'Daft Punk');
  assert.equal(t.cover, 'http://x/img300x300.jpg');
  assert.equal(t.duration, 334);
  assert.equal(t.provider, 'itunes');
});

test('mapItunesResults filters junk and returns [] for non-arrays', () => {
  assert.deepEqual(mapItunesResults(null), []);
  assert.deepEqual(mapItunesResults([{}, { trackId: undefined }]), []);
});

test('needsGenerator is true only without a preview', () => {
  assert.equal(needsGenerator({ preview: '' }), true);
  assert.equal(needsGenerator({ preview: 'https://x.m4a' }), false);
});

test('genTrack always carries playable PCM', () => {
  const t = genTrack('id-1', 'Title', 'Artist');
  assert.equal(t.provider, 'generator');
  assert.ok(t._pcm.left.length > 0);
  assert.equal(t.preview, null);
  assert.equal(needsGenerator(t), true);
});

test('resolveAudioSource returns a {kind, subject} payload for synth (no network)', async () => {
  const src = await resolveAudioSource({ id: 'x', title: 'y', preview: '' });
  assert.equal(src.kind, 'pcm');
  assert.ok(src.subject, 'subject payload present (engine.decode contract)');
  assert.ok(src.subject.left instanceof Float32Array);
  assert.ok(src.subject.left.length > 0);
});

test('resolveAudioSource returns {kind:"blob", subject} for a working preview', async () => {
  const fakeBlob = { tag: 'blob' };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, blob: async () => fakeBlob });
  try {
    const src = await resolveAudioSource({ id: 'y', title: 'z', preview: 'https://x.m4a' });
    assert.equal(src.kind, 'blob');
    assert.equal(src.subject, fakeBlob);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('urlFileTrack builds a full-length track with a direct audio URL', () => {
  const t = urlFileTrack('https://cdn.example.com/album/full_song.mp3');
  assert.equal(t.provider, 'http');
  assert.equal(t.title, 'full_song');
  assert.equal(t.preview, 'https://cdn.example.com/album/full_song.mp3');
  assert.equal(t._full, true);
  assert.equal(needsGenerator(t), false, 'full source is a playable preview');
});

test('resolveAudioSource surfaces the real error for user-chosen full sources', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('CORS blocked'); };
  try {
    await assert.rejects(resolveAudioSource({ preview: 'https://x.mp3', _full: true }), /CORS/);
    // non-full previews still fall back silently to synth
    const fallback = await resolveAudioSource({ id: 'a', title: 'b', preview: 'https://x.m4a' });
    assert.equal(fallback.kind, 'pcm');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('mapJamendoResults maps FULL audio streams into playable tracks', () => {
  const tracks = mapJamendoResults([
    {
      id: 1848357, name: 'Bass Line', artist_name: 'Neon Crew',
      image: 'https://img/cover.jpg', duration: 215,
      audio: 'https://prod-1.storage.jamendo.com/?trackid=1848357&format=mp32',
      license_ccurl: 'https://creativecommons.org/licenses/by-nc-nd/3.0/',
    },
  ]);
  assert.equal(tracks.length, 1);
  const t = tracks[0];
  assert.equal(t.id, 'jm-1848357');
  assert.equal(t.title, 'Bass Line');
  assert.equal(t.artist, 'Neon Crew');
  assert.equal(t.duration, 215);
  assert.equal(t.provider, 'jamendo');
  assert.equal(t.preview, 'https://prod-1.storage.jamendo.com/?trackid=1848357&format=mp32');
  assert.equal(t._full, true, 'full audio, not a preview');
  assert.equal(needsGenerator(t), false);
});

test('mapJamendoResults drops tracks with no audio URL and guards junk', () => {
  assert.deepEqual(mapJamendoResults(null), []);
  assert.equal(mapJamendoResults([{ id: 1, name: 'x', audio: '' }]).length, 0);
});

test('Jamendo client_id & full-music prefs persist (browser-local), safe in Node', () => {
  const hadStorage = globalThis.localStorage;
  // Node has no localStorage: getters must not throw.
  assert.equal(getJamendoClientId(), '');
  assert.equal(setJamendoClientId('abc123'), 'abc123');
  assert.equal(isFullMusicEnabled(), false);
  assert.equal(setFullMusicEnabled(true), true);
  if (hadStorage) globalThis.localStorage = hadStorage;
});