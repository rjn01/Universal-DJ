import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { shellList, stampSw, absolutize } from '../scripts/build-site.mjs';
import { goatcounterCode, eventPath } from '../src/analytics.js';

const swSource = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

test('sw.js: every shell file exists (one 404 breaks the whole install)', () => {
  const list = JSON.parse(swSource.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  for (const f of list) if (f !== './') assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `missing ${f}`);
  // and every module the app ships is in it
  for (const f of readdirSync(new URL('../src', import.meta.url))) {
    if (f.endsWith('.js')) assert.ok(list.includes(`src/${f}`), `sw.js SHELL lacks src/${f}`);
  }
});

test('build: shell is generated from shipped files', () => {
  const shell = shellList(['index.html', 'src/ui.js', 'src/a.js', 'css/styles.css', 'assets/icon-192.png',
    'assets/og.png', 'assets/fonts/x-latin.woff2', 'assets/fonts/x-latin-ext.woff2', 'LICENSE']);
  assert.deepEqual(shell, ['./', 'assets/fonts/x-latin.woff2', 'assets/icon-192.png', 'css/styles.css', 'index.html', 'src/a.js', 'src/ui.js']);
});

test('build: stamps VERSION and SHELL, fails loudly without markers', () => {
  const out = stampSw(swSource, 'udj-abc123', ['./', 'index.html']);
  assert.match(out, /const VERSION = 'udj-abc123';/);
  assert.match(out, /const SHELL = \[\n {2}"\.\/",\n {2}"index\.html"\n\];/);
  assert.throws(() => stampSw('nothing here', 'v', []), /marker/);
});

test('build: share image URL follows the deploy URL', () => {
  const html = '<meta property="og:image" content="https://rjn01.github.io/Universal-DJ/assets/og.png" />';
  assert.match(absolutize(html, 'https://dj.example.com'), /content="https:\/\/dj\.example\.com\/assets\/og\.png"/);
});

test('analytics: off unless a valid code is set; events are whitelisted', () => {
  assert.equal(goatcounterCode(''), '');
  assert.equal(goatcounterCode('universal-dj'), 'universal-dj');
  assert.equal(goatcounterCode('https://evil.example/x'), '');
  assert.equal(eventPath('mix-done', 'techno/club'), 'mix-done/techno/club');
  assert.equal(eventPath('mix-done', 'Bollywood Metal!'), 'mix-done/bollywood-metal');
  assert.equal(eventPath('not-an-event'), '');
});
