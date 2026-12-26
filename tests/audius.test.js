import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapAudiusResults, pickInstantCrate, genresForStyle, isSongLength, audiusStreamUrl, shuffle, STYLE_GENRES,
} from '../src/audius.js';
import { STYLES } from '../src/config.js';

const raw = (over = {}) => ({
  id: 'abc', title: 'Doppler', duration: 240, genre: 'Techno', is_streamable: true, is_stream_gated: false,
  user: { name: 'Some Artist', handle: 'some' }, artwork: { '480x480': 'https://img/480.jpg' },
  permalink: '/some/doppler-1', play_count: 9, ...over,
});

test('mapAudiusResults normalizes a full-length track', () => {
  const [t] = mapAudiusResults([raw()]);
  assert.equal(t.provider, 'audius');
  assert.equal(t.id, 'au-abc');
  assert.equal(t.artist, 'Some Artist');
  assert.equal(t.duration, 240);
  assert.equal(t.link, 'https://audius.co/some/doppler-1');
  assert.equal(t.preview, audiusStreamUrl('abc'));
  assert.equal(t._full, true);
});

test('mapAudiusResults drops gated, unstreamable, DJ-mix-length and jingle-length tracks', () => {
  const out = mapAudiusResults([
    raw({ id: 'gated', is_stream_gated: true }),
    raw({ id: 'nostream', is_streamable: false }),
    raw({ id: 'mix', duration: 3600 }),
    raw({ id: 'jingle', duration: 20 }),
    raw({ id: 'ok' }),
  ]);
  assert.deepEqual(out.map((t) => t.id), ['au-ok']);
  assert.deepEqual(mapAudiusResults(null), []);
});

test('isSongLength bounds', () => {
  assert.equal(isSongLength(59), false);
  assert.equal(isSongLength(60), true);
  assert.equal(isSongLength(720), true);
  assert.equal(isSongLength(721), false);
});

test('every style maps to at least one Audius genre', () => {
  for (const name of Object.keys(STYLES)) assert.ok(genresForStyle(name).length > 0, name);
  assert.deepEqual(genresForStyle('nope'), STYLE_GENRES.techno);
});

test('pickInstantCrate is unique by id and by artist and respects count', () => {
  const t = (id, artist) => ({ id, artist });
  const out = pickInstantCrate([[t(1, 'A'), t(2, 'A'), t(3, 'B')], [t(3, 'B'), t(4, 'C'), t(5, 'D')]], 3, 42);
  assert.equal(out.length, 3);
  assert.equal(new Set(out.map((x) => x.id)).size, 3);
  assert.equal(new Set(out.map((x) => x.artist)).size, 3);
});

test('shuffle is a deterministic permutation', () => {
  const a = shuffle([1, 2, 3, 4, 5, 6], 7);
  assert.deepEqual(a, shuffle([1, 2, 3, 4, 5, 6], 7));
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5, 6]);
});

test('tempoMiss accepts half/double time and ranks far tempos last', async () => {
  const { tempoMiss } = await import('../src/audius.js');
  assert.equal(tempoMiss(130, [128, 142]), 0);
  assert.equal(tempoMiss(70, [128, 142]), 0);      // double time = 140
  assert.ok(tempoMiss(160, [128, 142]) > 6);
  const t = (id, artist, bpm) => ({ id, artist, bpm });
  const out = pickInstantCrate([[t(1, 'A', 160), t(2, 'B', 131), t(3, 'C', 66)]], 2, 3, [128, 142]);
  assert.deepEqual(out.map((x) => x.id).sort(), [2, 3]);
});

test('mapAudiusResults drops uploads labelled as previews or snippets', () => {
  const out = mapAudiusResults([
    raw({ id: 'p', title: 'Enter Sandman (Edit) (PREVIEW)' }),
    raw({ id: 's', title: 'New tune snippet' }),
    raw({ id: 'ok', title: 'Enter Sandman (Edit)' }),
  ]);
  assert.deepEqual(out.map((t) => t.id), ['au-ok']);
});

test('scene queries lead with the chosen style, then the scene words', async () => {
  const { sceneQueries, SCENES } = await import('../src/audius.js');
  const q = sceneQueries('bollywood', 'techno');
  assert.equal(q[0], 'bollywood techno');
  assert.equal(q[1], 'bollywood remix techno');
  assert.ok(q.includes('punjabi'));
  assert.equal(new Set(q).size, q.length);
  assert.equal(sceneQueries('latin', 'house')[0], 'reggaeton house');
  assert.deepEqual(sceneQueries('global', 'techno'), []);
  assert.ok(SCENES.latin.charts.includes('Latin'));
});

import { searchAudius, audiusHealth, _setAudiusTransport, AudiusDown } from '../src/audius.js';

function fakeFetch(responses) {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    const r = responses.length > 1 ? responses.shift() : responses[0];
    if (r === 'net') throw new TypeError('Failed to fetch');
    return { ok: r < 400, status: r, json: async () => ({ data: [] }) };
  };
  f.calls = calls;
  return f;
}

test('audius: one retry on a 503, then success', async () => {
  const f = fakeFetch([503, 200]);
  _setAudiusTransport({ fetch: f, sleep: async () => {} });
  assert.deepEqual(await searchAudius('x'), []);
  assert.equal(f.calls.length, 2);
  assert.equal(audiusHealth().fails, 0);
});

test('audius: a 404 is not retried', async () => {
  const f = fakeFetch([404]);
  _setAudiusTransport({ fetch: f, sleep: async () => {} });
  await assert.rejects(searchAudius('x'), /audius 404/);
  assert.equal(f.calls.length, 1);
  assert.equal(audiusHealth().fails, 0);
});

test('audius: breaker opens after 3 failed calls and then fails fast', async () => {
  const f = fakeFetch(['net']);
  _setAudiusTransport({ fetch: f, sleep: async () => {} });
  for (let i = 0; i < 3; i++) await assert.rejects(searchAudius('x'));
  assert.equal(f.calls.length, 6);
  assert.equal(audiusHealth().down, true);
  await assert.rejects(searchAudius('x'), AudiusDown);
  assert.equal(f.calls.length, 6, 'no network call while open');
  _setAudiusTransport({});
  assert.equal(audiusHealth().down, false);
});
