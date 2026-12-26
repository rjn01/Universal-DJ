// Builds the folder GitHub Pages serves: only the app, never tests, notes,
// design tooling or agent files. Also stamps the service worker:
//   - VERSION becomes "udj-<commit>", so every deploy refreshes caches and
//     nobody bumps a version by hand (that number caused merge conflicts)
//   - SHELL is generated from the files actually shipped
// Usage: node scripts/build-site.mjs [outDir]   (env: SITE_URL, GITHUB_SHA)
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, process.argv[2] || '_site');
const DEFAULT_SITE = 'https://rjn01.github.io/Universal-DJ/';

export const SHIP = ['index.html', 'manifest.webmanifest', '.nojekyll', 'LICENSE', 'css', 'assets', 'src'];

function commit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 10);
  try { return execSync('git rev-parse --short=10 HEAD', { cwd: root }).toString().trim(); } catch { return String(Date.now()); }
}

function walk(dir, base = '') {
  const files = [];
  for (const e of readdirSync(join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) files.push(...walk(dir, rel));
    else files.push(rel);
  }
  return files;
}

// the offline shell: the page, its code, styles, icons and the main font
export function shellList(files) {
  const keep = (f) => f === 'index.html' || f === 'manifest.webmanifest'
    || /^src\/[^/]+\.js$/.test(f) || /^css\/[^/]+\.css$/.test(f)
    || /^assets\/icon-(192|512)\.png$/.test(f) || /^assets\/fonts\/[^/]+-latin\.woff2$/.test(f);
  return ['./', ...files.filter(keep).sort()];
}

export function stampSw(source, version, shell) {
  const v = source.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`);
  const s = v.replace(/const SHELL = \[[\s\S]*?\];/, `const SHELL = ${JSON.stringify(shell, null, 2)};`);
  if (v === source || s === v) throw new Error('sw.js: VERSION or SHELL marker not found');
  return s;
}

export function absolutize(html, site) {
  const base = site.endsWith('/') ? site : `${site}/`;
  return html.split(DEFAULT_SITE).join(base);
}

function build() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const item of SHIP) {
    if (existsSync(join(root, item))) cpSync(join(root, item), join(out, item), { recursive: true });
  }
  const files = walk(out);
  writeFileSync(join(out, 'sw.js'), stampSw(readFileSync(join(root, 'sw.js'), 'utf8'), `udj-${commit()}`, shellList(files)));
  const site = process.env.SITE_URL || DEFAULT_SITE;
  writeFileSync(join(out, 'index.html'), absolutize(readFileSync(join(out, 'index.html'), 'utf8'), site));
  console.log(`built ${files.length + 1} files into ${out} for ${site}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) build();
