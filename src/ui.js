// UI glue. One flow: crate -> mix it -> set plan -> play -> share.
// Everything runs in the browser; the only network calls are metadata searches.

import { parsePlaylist, parseLine } from './playlistText.js';
import { SetProducer } from './producer.js';
import { SetPlayer } from './setplayer.js';
import { downloadWav, mixPeaks, buildTimeline } from './render.js';
import { buildShareUrl, readShareFromHash, copyText, clearHash } from './share.js';
import { encodeRecipe, ARC_NAMES } from './recipe.js';
import { KITS, KIT_NAMES } from './techno.js';
import { TRANSITIONS } from './setcompiler.js';
import { camelotNote } from './camelot.js';
import { installDebug } from './debug.js';
import { startAnalytics, track } from './analytics.js';
import { LiveSet } from './liveset.js';
import { STYLES, getRig } from './config.js';
import { LENGTHS, LENGTH_NAMES } from './setcompiler.js';
import { instantCrate, SCENES, SCENE_NAMES, audiusHealth } from './audius.js';
import { isShortcutTarget } from './keys.js';
import { Guide } from './guide.js';
import { mountGuilloche } from './guilloche.js';

const $ = (sel) => document.querySelector(sel);

const DEMO = `Daft Punk - One More Time
Moderat - A New Error
Charlotte de Witte - Doppler
Amelie Lens - Higher
Gesaffelstein - Pursuit
Boys Noize - Overthrow
Reinier Zonneveld - Move Your Body
I Hate Models - Daydream`.trim();

// The genre wall. Order = what people tap first.
const GENRES = [
  { id: 'techno', color: '#22e0ff' },
  { id: 'hardtechno', color: '#ff2d78' },
  { id: 'house', color: '#ffb020' },
  { id: 'metal', color: '#ff4d5e' },
  { id: 'rock', color: '#ff8a3d' },
  { id: 'dubstep', color: '#a855f7' },
  { id: 'dnb', color: '#3ddc97' },
  { id: 'electro', color: '#c8ff3d' },
  { id: 'ambient', color: '#7aa2ff' },
];

// One authored icon set: 24px grid, 1.75 stroke, round caps. Glyph
// characters never stand in for icons.
const svg = (d, extra = '') => `<svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" ${extra}>${d}</svg>`;
const S = 'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  pause: svg('<rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor"/><rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor"/>'),
  close: svg(`<path ${S} d="M6 6l12 12M18 6L6 18"/>`),
  out: svg(`<path ${S} d="M9 6h9v9M18 6L7 17"/>`),
  blend: svg(`<path ${S} d="M3 16c4 0 6-8 9-8s5 8 9 8M3 8c4 0 6 8 9 8s5-8 9-8"/>`),
  filter: svg(`<path ${S} d="M3 6h18M6 12h12M10 18h4"/>`),
  echo: svg(`<path ${S} d="M4 12h3M10 9v6M14 7v10M18 10v4"/>`),
  drop: svg(`<path ${S} d="M12 4v13M6 12l6 6 6-6"/>`),
  cut: svg(`<path ${S} d="M5 19L19 5M14 5h5v5"/>`),
};

const PREFS_KEY = 'udj:prefs';
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch { return {}; }
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      style: state.style, scene: state.scene, length: state.length, flip: state.flip, full: els.optFull.checked,
    }));
  } catch { /* private mode: fine */ }
}

const state = {
  ctx: null,
  player: null,
  offlinePlayer: null,
  engine: 'offline',
  hasSet: false,
  style: 'techno',
  scene: 'global',
  live: null,          // { style, length, scene } of the set that is loaded
  pendingScene: null,  // scene an instant set was built from
  length: 'club',
  flip: 0.7,
  renderFlip: 0.7,
  recorder: null,
  recDest: null,
  installPrompt: null,
  producer: null,
  entries: [],
  results: [],
  library: [],
  plan: null,
  timeline: null,
  recipe: null,
  mix: null,
  peaks: null,
  busy: false,
  dragging: false,
  currentIdx: -1,
  booted: false,
};

const els = {
  status: $('#status'),
  booth: $('#booth'),
  title: $('#np-title'),
  artist: $('#np-artist'),
  bpm: $('#m-bpm'),
  key: $('#m-key'),
  camelot: $('#m-camelot'),
  energy: $('#m-energy'),
  wave: $('#mix-wave'),
  cursor: $('#wave-cursor'),
  waveEmpty: $('#wave-empty'),
  waveWrap: document.querySelector('.wave-wrap'),
  play: $('#btn-play'),
  stop: $('#btn-stop'),
  seek: $('#seek'),
  tNow: $('#t-now'),
  tTotal: $('#t-total'),
  wav: $('#btn-wav'),
  rec: $('#btn-rec'),
  install: $('#btn-install'),
  genres: $('#genre-chips'),
  genreDesc: $('#genre-desc'),
  lengthSeg: $('#opt-length'),
  flip: $('#opt-flip'),
  flipVal: $('#flip-val'),
  instant: $('#btn-instant'),
  guide: $('#btn-guide'),
  sceneSeg: $('#opt-scene'),
  ticket: $('#ticket'),
  serial: $('#t-serial'),
  instantGenre: $('#instant-genre'),
  optFull: $('#opt-full'),
  app: $('#app'),
  studio: $('#studio'),
  workspace: $('#workspace'),
  side: $('#side'),
  cratePanel: $('#crate-panel'),
  planPanel: $('#plan-panel'),
  share: $('#btn-share'),
  input: $('#playlist-input'),
  add: $('#btn-add'),
  demo: $('#btn-demo'),
  clear: $('#btn-clear'),
  files: $('#btn-files'),
  fileInput: $('#file-input'),
  dropZone: $('#drop-zone'),
  libCount: $('#lib-count'),
  hint: $('#parse-hint'),
  crate: $('#crate-list'),
  count: $('#crate-count'),
  mix: $('#btn-mix'),
  optBpm: $('#opt-bpm'),
  optShape: $('#opt-shape'),
  optKit: $('#opt-kit'),
  planSub: $('#plan-sub'),
  planList: $('#plan-list'),
  arc: $('#arc-canvas'),
  overlay: $('#overlay'),
  ovTitle: $('#ov-title'),
  ovBar: $('#ov-bar'),
  ovLog: $('#ov-log'),
  ovClose: $('#ov-close'),
  toast: $('#toast'),
};

/* ------------------------------------------------------------------ *
 * helpers                                                             *
 * ------------------------------------------------------------------ */

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function slug(s) {
  return String(s || 'set').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'set';
}

let toastTimer = 0;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3600);
}

function setStatus(text, cls = '') {
  els.status.textContent = text;
  els.status.className = `door-sign ${cls}`.trim();
}

/* ------------------------------------------------------------------ *
 * audio boot                                                          *
 * ------------------------------------------------------------------ */

function ensureAudio() {
  if (state.ctx) {
    if (state.ctx.state === 'suspended') state.ctx.resume().catch(() => {});
    return state.ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    setStatus('no web audio', 'err');
    throw new Error('Web Audio is not supported in this browser');
  }
  const ctx = new AC();
  state.ctx = ctx;
  state.offlinePlayer = new SetPlayer(ctx);
  state.offlinePlayer.onended = () => { setPlaying(false); track('set-finished', 'quick'); };
  state.player = state.offlinePlayer;
  state.producer = new SetProducer(ctx);
  setStatus('ready', 'on');
  return ctx;
}

/* ------------------------------------------------------------------ *
 * crate                                                               *
 * ------------------------------------------------------------------ */

function detectEntries(text) {
  return parsePlaylist(text).entries;
}

function previewHint() {
  const parsed = parsePlaylist(els.input.value);
  const n = parsed.entries.length;
  const warns = parsed.warnings.length;
  if (!els.input.value.trim()) {
    els.hint.textContent = '';
    els.hint.className = 'hint';
  } else if (n === 0) {
    els.hint.textContent = parsed.warnings[0] || 'no tracks detected yet';
    els.hint.className = 'hint warn';
  } else {
    els.hint.textContent = `${n} track${n === 1 ? '' : 's'} detected${warns ? ' · playlist links need a pasted tracklist' : ''}`;
    els.hint.className = 'hint';
  }
  els.add.disabled = n === 0;
  els.mix.disabled = state.busy || state.entries.length === 0;
}

function addToCrate() {
  const parsed = parsePlaylist(els.input.value);
  if (!parsed.entries.length) {
    if (parsed.warnings.length) toast(parsed.warnings[0]);
    return;
  }
  const seen = new Set(state.entries.map((e) => `${e.kind}:${e.query || e.id || e.raw}`));
  let added = 0;
  for (const e of parsed.entries) {
    const key = `${e.kind}:${e.query || e.id || e.raw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    state.entries.push(e);
    state.results.push({ state: 'pending' });
    added++;
  }
  els.input.value = '';
  previewHint();
  renderCrate();
  toast(`${added} added to the crate`);
}

function removeFromCrate(index) {
  state.entries.splice(index, 1);
  state.results.splice(index, 1);
  renderCrate();
}

const AUDIO_RE = /\.(mp3|m4a|m4b|aac|wav|ogg|oga|opus|flac|webm|aif|aiff)$/i;

// Local files are first-class: they resolve to full-length audio, which means
// longer sets and no preview watermark.
function addLibraryFiles(fileList) {
  const files = Array.from(fileList || []).filter(
    (f) => (f.type && f.type.startsWith('audio/')) || AUDIO_RE.test(f.name || ''),
  );
  if (!files.length) {
    toast('no audio files in that drop');
    return;
  }
  let added = 0;
  for (const file of files) {
    const base = String(file.name || '').replace(/\.[^.]+$/, '');
    const parsed = parseLine(base);
    const ok = parsed && parsed.kind === 'query';
    const track = {
      provider: 'local',
      id: `local-${state.library.length + 1}-${Math.random().toString(36).slice(2, 7)}`,
      title: (ok && parsed.title) || base || 'Local track',
      artist: (ok && parsed.artist) || 'local file',
      album: '', cover: '', duration: 0,
      preview: URL.createObjectURL(file),
      _full: true,
      _file: file,
    };
    state.library.push(track);
    state.entries.push({ kind: 'local', track, title: track.title, artist: track.artist, raw: file.name });
    state.results.push({ state: 'ok', title: track.title, artist: track.artist });
    added++;
  }
  renderCrate();
  previewHint();
  toast(`${added} file${added === 1 ? '' : 's'} ready — full length`);
}

const STATE_LABEL = {
  pending: ['waiting', ''],
  busy: ['…', 'busy'],
  full: ['full', 'ok'],
  ok: ['preview', 'pv'],
  loose: ['loose', 'loose'],
  gen: ['generated', 'gen'],
  err: ['failed', 'err'],
};

function renderCrate() {
  const n = state.entries.length;
  els.count.textContent = n ? `${n} track${n === 1 ? '' : 's'}` : 'empty';
  els.mix.disabled = state.busy || n === 0;
  els.libCount.textContent = state.library.length
    ? `${state.library.length} file${state.library.length === 1 ? '' : 's'} loaded`
    : 'none yet';

  updateHeroActions();
  if (!n) {
    els.crate.innerHTML = '<li class="empty">Paste a tracklist above, or hit demo to load one.</li>';
    return;
  }

  els.crate.innerHTML = state.entries.map((e, i) => {
    const r = state.results[i] || { state: 'pending' };
    const [label, cls] = STATE_LABEL[r.state] || STATE_LABEL.pending;
    const title = r.title || e.title || e.query || e.raw || 'unknown';
    const subParts = [];
    if (r.artist || e.artist) subParts.push(r.artist || e.artist);
    if (r.bpm) subParts.push(`${Math.round(r.bpm)} bpm`);
    if (r.camelot) subParts.push(r.camelot);
    if (!subParts.length) {
      subParts.push(e.kind === 'ref' ? `${e.provider} link` : e.kind === 'local' ? 'full file'
        : e.kind === 'track' ? `${e.track.genre || 'audius'} · ${fmtTime(e.track.duration)}` : 'search');
    }
    return `
      <li class="crate-item">
        <span class="ci-index">${String(i + 1).padStart(2, '0')}</span>
        <div class="ci-main">
          <span class="ci-title">${esc(title)}</span>
          <span class="ci-sub">${esc(subParts.join(' · '))}</span>
        </div>
        <span class="ci-state ${cls}">${label}</span>
        <button class="ci-remove" data-i="${i}" title="Remove ${esc(title)}" aria-label="Remove ${esc(title)}">${ICONS.close}</button>
      </li>`;
  }).join('');
}

/* ------------------------------------------------------------------ *
 * mix flow                                                            *
 * ------------------------------------------------------------------ */

let overlayReturnFocus = null;

function showOverlay(title) {
  els.ovTitle.textContent = title || 'reading the crate…';
  els.ovBar.style.width = '0%';
  els.ovLog.innerHTML = '';
  // while producing, the one button cancels; after a failure it closes
  els.ovClose.textContent = 'cancel';
  els.ovClose.classList.remove('hidden');
  if (!overlayReturnFocus) overlayReturnFocus = document.activeElement;
  els.overlay.classList.remove('hidden');
  els.ovClose.focus({ preventScroll: true });
}

function hideOverlay() {
  if (els.overlay.classList.contains('hidden')) return;
  els.overlay.classList.add('hidden');
  const back = overlayReturnFocus;
  overlayReturnFocus = null;
  if (!back || !document.contains(back) || typeof back.focus !== 'function') return;
  // the trigger (Mix it) is re-enabled right after the dialog closes; wait a tick
  setTimeout(() => back.focus({ preventScroll: true }), 0);
}

function overlayOpen() {
  return !els.overlay.classList.contains('hidden');
}

// The overlay is modal: Tab stays inside it, Esc cancels or closes.
function trapOverlayKeys(e) {
  if (!overlayOpen()) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    els.ovClose.click();
    return true;
  }
  if (e.key === 'Tab') {
    const focusables = [...els.overlay.querySelectorAll('button:not(.hidden), [href], [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled);
    if (!focusables.length) { e.preventDefault(); return true; }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!els.overlay.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    return true;
  }
  return false;
}

class BuildCancelled extends Error {
  constructor() { super('cancelled'); this.name = 'BuildCancelled'; }
}

function cancelBuild() {
  if (!state.busy) { hideOverlay(); return; }
  state.cancelRequested = true;
  els.ovClose.disabled = true;
  els.ovTitle.textContent = 'cancelling…';
}

function logLine(text, bad = false) {
  const li = document.createElement('li');
  if (bad) li.className = 'bad';
  li.textContent = text;
  els.ovLog.appendChild(li);
  while (els.ovLog.children.length > 14) els.ovLog.removeChild(els.ovLog.firstChild);
  els.ovLog.scrollTop = els.ovLog.scrollHeight;
}

function setProgress(pct, title) {
  els.ovBar.style.width = `${Math.max(0, Math.min(100, pct * 100)).toFixed(1)}%`;
  if (title) els.ovTitle.textContent = title;
}

function onBuildProgress(ev) {
  if (ev.phase === 'resolve') {
    const frac = (ev.index + 1) / Math.max(1, ev.total);
    setProgress(0.02 + frac * 0.28, `finding audio ${ev.index + 1}/${ev.total}`);
    logLine(`search · ${ev.title}`);
    state.results[ev.index] = { ...(state.results[ev.index] || {}), state: 'busy' };
    renderCrate();
  } else if (ev.phase === 'analyse') {
    const frac = (ev.index + 1) / Math.max(1, ev.total);
    setProgress(0.3 + frac * 0.34, `analysing ${ev.title}`);
    const kind = ev.fidelity === 'synth' ? 'gen' : ev.fidelity === 'full' ? 'full' : ev.match < 0.3 ? 'loose' : 'ok';
    state.results[ev.index] = {
      ...(state.results[ev.index] || {}),
      state: kind,
      title: ev.title,
    };
    logLine(`${kind === 'gen' ? 'generated' : kind === 'full' ? 'FULL LENGTH' : kind === 'loose' ? 'loose preview' : '30s preview'} · ${ev.title}`);
    renderCrate();
  } else if (ev.phase === 'compile') {
    setProgress(0.68, 'choosing the order…');
    logLine('ordering the crate · keys · energy arc');
  } else if (ev.phase === 'warn') {
    logLine(`could not load ${ev.title} (${ev.message}) — generating instead`, true);
  } else if (ev.phase === 'render') {
    const live = state.length !== 'quick';
    setProgress(0.72 + (ev.progress || 0) * 0.26, live ? 'wiring the live decks…' : 'rendering the mix…');
    if (ev.progress === 0 || (live && ev.progress === 0.5)) logLine(`building the ${STYLES[state.style].label.toLowerCase()} rig under the set`);
  }
}

async function mixIt() {
  if (state.busy || !state.entries.length) return;
  ensureAudio();
  state.busy = true;
  els.mix.disabled = true;
  els.add.disabled = true;
  setStatus('producing', 'busy');
  state.cancelRequested = false;
  showOverlay('reading the crate…');

  // the producer reports progress between every step; that is where a
  // cancel lands, so no half-built set ever replaces the one playing
  const progress = (ev) => {
    if (state.cancelRequested) throw new BuildCancelled();
    onBuildProgress(ev);
  };

  try {
    const bpmValue = Number(els.optBpm.value);
    const result = await state.producer.build(state.entries, {
      bpm: Number.isFinite(bpmValue) && bpmValue >= 60 && bpmValue <= 200 ? bpmValue : undefined,
      shape: els.optShape.value,
      kit: els.optKit.value || undefined,
      style: state.style,
      length: state.length,
      flip: state.flip,
      fullSources: els.optFull.checked,
      library: state.library,
      onProgress: progress,
    });
    if (state.cancelRequested) throw new BuildCancelled();

    stopRecording();
    if (state.player) state.player.stop();
    if (state.player && state.player !== state.offlinePlayer && state.player.dispose) state.player.dispose();

    state.plan = result.plan;
    state.recipe = result.recipe;
    state.engine = result.engine;
    state.renderFlip = state.flip;
    state.mix = result.mix || null;
    state.timeline = result.timeline || buildTimeline(result.plan);
    state.peaks = result.mix ? mixPeaks(result.mix, 1400) : result.peaks;
    state.currentIdx = -1;
    state.hasSet = true;
    state.live = { style: state.style, length: state.length, scene: state.pendingScene };
    state.pendingScene = null;
    markLive();
    els.serial.textContent = ticketSerial(result.recipe);
    if (state.print) state.print.setCode(els.serial.textContent);
    placeSections('set');

    if (result.engine === 'live') {
      const live = new LiveSet(state.ctx, result.live);
      live.onended = () => { setPlaying(false); track('set-finished', state.length); };
      live.onerror = (err, item) => toast(`could not stream ${item.track.title} — skipping`);
      state.player = live;
    } else {
      state.player = state.offlinePlayer;
      state.player.load(result.mix);
    }

    // reflect the real analysis back into the crate
    (result.analysed || []).forEach((a, i) => {
      state.results[i] = {
        state: a.fidelity === 'synth' ? 'gen' : a.fidelity === 'full' ? 'full' : (a.match ?? 0) < 0.3 ? 'loose' : 'ok',
        title: a.track.title,
        artist: a.track.artist,
        bpm: a.analysis.bpm,
        camelot: a.analysis.camelot,
      };
    });

    renderCrate();
    renderPlan(result.plan);
    renderArc(result.plan);
    enableTransport(true);
    els.share.disabled = false;
    setStatus('set ready', 'on');
    setProgress(1, 'set ready');
    const full = (result.analysed || []).filter((a) => a.fidelity === 'full').length;
    logLine(`done · ${result.plan.tracks.length} tracks · ${fmtTime(state.player.duration)}`);
    hideOverlay();
    toast(`${fmtTime(state.player.duration)} ${STYLES[state.style].label} set · ${full}/${result.plan.tracks.length} full-length`);
    track('mix-done', `${state.style}/${result.plan.length || state.length}`);

    updateHeaderAt(0);
    state.player.play(0);
    setPlaying(true);
    els.waveWrap.classList.add('live');
    els.waveEmpty.style.display = 'none';
  } catch (err) {
    if (err instanceof BuildCancelled) {
      state.results = state.results.map((r) => (r && r.state === 'busy' ? { ...r, state: 'pending' } : r));
      renderCrate();
      setStatus(state.hasSet ? 'set ready' : 'idle', state.hasSet ? 'on' : '');
      hideOverlay();
      toast(state.hasSet ? 'cancelled — the current set keeps playing' : 'cancelled');
    } else {
      console.error(err);
      track('mix-failed');
      setStatus('failed', 'err');
      els.ovTitle.textContent = `Could not produce the set: ${(err && err.message) || String(err)}`;
      els.ovClose.textContent = 'close';
      els.ovClose.classList.remove('hidden');
      els.ovClose.focus({ preventScroll: true });
      logLine((err && err.message) || String(err), true);
    }
  } finally {
    state.cancelRequested = false;
    els.ovClose.disabled = false;
    state.busy = false;
    els.mix.disabled = state.entries.length === 0;
    els.add.disabled = false;
    previewHint();
  }
}

/* ------------------------------------------------------------------ *
 * set plan + arc                                                      *
 * ------------------------------------------------------------------ */

function renderPlan(plan) {
  const tracks = plan.tracks || [];
  if (!tracks.length) {
    els.planList.innerHTML = '<li class="empty">Compile a set to see the journey.</li>';
    els.planSub.textContent = '—';
    return;
  }
  const mins = Math.round(((plan.seconds || 0) / 60) * 10) / 10 || Math.round((plan.tracks.length * 0.5) * 10) / 10;
  const genre = STYLES[plan.style] ? STYLES[plan.style].label.toLowerCase() : 'techno';
  els.planSub.textContent = `${genre} · ${plan.bpm || '?'} bpm · ${tracks.length} tracks · ~${mins} min`;

  const warnHtml = (plan.warnings || []).map((w) => `<li class="plan-warn">${esc(w)}</li>`).join('');

  els.planList.innerHTML = warnHtml + tracks.map((t, i) => {
    const eff = t.effectiveCamelot || t.camelot;
    const out = t.out;
    // one printed line of facts, like the small print on a stub
    const facts = [];
    if (t.fidelity === 'full') facts.push('<b class="f-full">Full</b>');
    else if (t.fidelity === 'preview') facts.push('<b class="f-pv">30 s preview</b>');
    else if (t.fidelity === 'synth') facts.push('<b class="f-gen">Generated</b>');
    if (t.bars && plan.bpm) facts.push(fmtTime(t.bars * (240 / plan.bpm)));
    if (t.bpm) facts.push(`${Math.round(t.bpm)} BPM`);
    if (t.camelot) facts.push(esc(`${t.camelot}${eff && eff !== t.camelot ? ` to ${eff}` : ''}`));
    if (Math.abs(t.pitch || 0) >= 1) facts.push(`${t.pitch > 0 ? '+' : ''}${t.pitch} st`);
    const tr = out && TRANSITIONS[out.type];
    const trans = out
      ? `<p class="pi-transition">${ICONS[out.type] || ICONS.blend}<b>${esc(tr ? tr.label : out.type)} · ${out.bars} bars</b> ${esc(out.reason || '')}</p>`
      : '';
    return `
      <li class="plan-item" data-i="${i}">
        <span class="pi-num">${String(i + 1).padStart(2, '0')}</span>
        <div class="pi-body">
          <span class="pi-title">${esc(t.title || 'Untitled')}</span>
          <span class="pi-artist">${esc(t.artist || '')}</span>
          <p class="pi-facts">${facts.join('<i aria-hidden="true">·</i>')}</p>
          ${trans}
        </div>
        ${safeLink(t.link) ? `<a class="credit" href="${esc(t.link)}" target="_blank" rel="noopener" title="Support the artist on Audius">Audius ${ICONS.out}</a>` : ''}
      </li>`;
  }).join('');
}

function drawArc(plan) {
  const canvas = els.arc;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // drawn at 960×300 and scaled by CSS: sizes are in canvas pixels
  const padX = 40;
  const padY = 40;
  const w = W - padX * 2;
  const h = H - padY * 2;

  // grid
  ctx.strokeStyle = 'rgba(201,161,74,.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = padY + (h * i) / 4;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + w, y);
    ctx.stroke();
  }

  const tracks = plan.tracks || [];
  let arc = Array.isArray(plan.arc) && plan.arc.length ? plan.arc : tracks.map((t) => t.level ?? t.energy ?? 0.5);
  els.planPanel.classList.toggle('has-arc', arc.length > 0);
  if (!arc.length) return;
  if (arc.length === 1) arc = [arc[0], arc[0]];

  const n = arc.length;
  const pts = arc.map((v, i) => [
    padX + (w * i) / (n - 1),
    padY + h * (1 - Math.max(0, Math.min(1, v))),
  ]);

  // area
  const grad = ctx.createLinearGradient(0, padY, 0, padY + h);
  grad.addColorStop(0, 'rgba(241,212,138,.30)');
  grad.addColorStop(0.6, 'rgba(163,25,58,.22)');
  grad.addColorStop(1, 'rgba(58,13,20,0)');
  ctx.beginPath();
  ctx.moveTo(pts[0][0], padY + h);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.lineTo(pts[pts.length - 1][0], padY + h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // line (smoothed)
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const mx = (prev[0] + cur[0]) / 2;
    ctx.quadraticCurveTo(mx, prev[1], (prev[0] + mx) / 2, (prev[1] + cur[1]) / 2);
    ctx.quadraticCurveTo(mx, cur[1], cur[0], cur[1]);
  }
  ctx.strokeStyle = '#f1d48a';
  ctx.lineWidth = 2.8;
  ctx.shadowColor = 'rgba(241,212,138,.55)';
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // track dots
  pts.forEach((p, i) => {
    const active = i === state.currentIdx;
    ctx.beginPath();
    ctx.arc(p[0], p[1], active ? 8 : 5, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#ff4d8d' : '#f2eee6';
    if (active) {
      ctx.shadowColor = '#ff4d8d';
      ctx.shadowBlur = 16;
    }
    ctx.fill();
    ctx.shadowBlur = 0;
  });

  // labels
  // the canvas is scaled by CSS: size the labels for the width it is shown at
  const shown = canvas.clientWidth || W;
  ctx.font = `700 ${Math.round(Math.max(15, 13 * (W / shown)))}px "Big Shoulders Display", sans-serif`;
  ctx.fillStyle = 'rgba(242,238,230,.7)';
  ctx.fillText('WARM UP', padX, H - 12);
  ctx.textAlign = 'right';
  ctx.fillText('RELEASE', padX + w, H - 12);
  ctx.textAlign = 'center';
  ctx.fillText('ENERGY ARC', padX + w / 2, H - 12);
  ctx.textAlign = 'left';
}

function renderArc(plan) {
  drawArc(plan);
}

/* ------------------------------------------------------------------ *
 * transport                                                           *
 * ------------------------------------------------------------------ */

function enableTransport(on) {
  els.play.disabled = !on;
  els.stop.disabled = !on;
  els.seek.disabled = !on;
  els.wav.disabled = !on;
  els.wav.title = state.engine === 'offline'
    ? 'Download the rendered set as WAV'
    : 'Bounce this live set to WAV (first 20 minutes) — use ● rec for the whole set';
  els.rec.disabled = !on || typeof MediaRecorder === 'undefined';
  if (on) {
    const dur = state.player.duration;
    els.tTotal.textContent = fmtTime(dur);
  }
}

function setPlaying(on) {
  els.play.innerHTML = on ? ICONS.pause : ICONS.play;
  els.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
  els.booth.classList.toggle('playing', on);
  // while music plays, everything that is not part of it steps back
  document.documentElement.classList.toggle('is-playing', !!on);
  markLive();
}

// Mark the wristband, length and scene the loaded set was built with.
function markLive() {
  const live = state.live;
  const mark = (container, attr, value) => {
    container.toggleAttribute('data-live', value != null);
    container.querySelectorAll(`[${attr}]`).forEach((b) => {
      const on = value != null && b.getAttribute(attr) === value;
      b.classList.toggle('is-live', on);
      if (on) b.setAttribute('aria-description', 'playing now');
      else b.removeAttribute('aria-description');
    });
  };
  mark(els.genres, 'data-genre', live && live.style);
  mark(els.lengthSeg, 'data-len', live && live.length);
  mark(els.sceneSeg, 'data-scene', live && live.scene);
}

// The walk: one step per control a first-time visitor needs.
const GUIDE_STEPS = [
  { target: '#btn-instant', title: 'Tear the stub', body: 'One tap pulls trending full-length tracks for your wristband and scene, and mixes them into a set.' },
  { target: '#opt-scene', title: 'Pick a scene', body: 'Global plays anything. Bollywood pulls Hindi and Punjabi tracks, Latin pulls Spanish and reggaeton.' },
  { target: '#genre-chips', title: 'Choose a wristband', body: 'Every song is rebuilt in this genre: its drums, its tempo and its effects.' },
  { target: '#opt-length', title: 'Set the length', body: 'Quick plays about 30 seconds of each track, Club about 2 minutes, Full songs the whole track.' },
  { target: '.flip', title: 'Flip amount', body: 'How hard the genre effects bite into the songs. At 0% the songs stay clean and only the drums change.' },
  { target: '#crate-panel', title: 'Or bring your own list', body: 'Paste song names or Spotify and YouTube links, or drop your own audio files, then press Mix the list.' },
  { target: '#plan-panel', title: "Tonight's run", body: 'Each track becomes a ticket stub with the reason for its transition. Played stubs tear off as the set goes.' },
  { target: '.transport', title: 'Play, record, export', body: 'Space plays and pauses, the arrow keys skip tracks. Rec saves what you hear to a file.' },
  { target: '#btn-share', title: 'Share the night', body: 'Copy a link that rebuilds this set on any device. No account, nothing uploaded.' },
];

const GUIDE_SEEN = 'udj:guide-seen';
function openGuide() {
  try { localStorage.setItem(GUIDE_SEEN, '1'); } catch { /* private mode */ }
  els.guide.classList.remove('is-new');
  new Guide(GUIDE_STEPS).start();
}

function updateHeader(track) {
  if (!track) return;
  const level = track.level ?? track.energy ?? 0.5;
  const eff = track.effectiveCamelot || track.camelot || '';
  const note = eff ? camelotNote(eff).note : (track.key || '');
  els.title.textContent = track.title || 'Untitled';
  els.artist.textContent = track.artist || '';
  // What you *hear* is the set tempo and the post-warp key, not the raw file.
  els.bpm.textContent = state.plan && state.plan.bpm ? Math.round(state.plan.bpm) : (track.bpm ? Math.round(track.bpm) : '--');
  els.key.textContent = note || '--';
  els.camelot.textContent = eff || '--';
  els.energy.textContent = `${Math.round(level * 100)}%`;
  updateMediaSession(track);
}

function updateHeaderAt(time) {
  if (!state.timeline) return;
  const items = state.timeline.items;
  if (!items.length) return;
  let idx = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    if (time >= items[i].start) { idx = i; break; }
  }
  if (idx !== state.currentIdx) {
    state.currentIdx = idx;
    updateHeader(items[idx].track);
    drawArc(state.plan);
    document.querySelectorAll('.plan-item').forEach((el, i) => {
      el.classList.toggle('active', i === idx);
      el.classList.toggle('past', i < idx);
    });
  }
}

function updateClock() {
  if (!state.hasSet) return;
  const dur = state.player.duration;
  const t = Math.min(dur, state.player.time);
  els.tNow.textContent = fmtTime(t);
  els.tTotal.textContent = fmtTime(dur);
  if (!state.dragging) els.seek.value = String(Math.round((t / (dur || 1)) * 1000));
  updateHeaderAt(t);
  const pct = dur ? (t / dur) * 100 : 0;
  els.cursor.style.left = `${pct}%`;
}

/* ------------------------------------------------------------------ *
 * canvases                                                            *
 * ------------------------------------------------------------------ */

function drawWave() {
  const canvas = els.wave;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // baseline grid
  ctx.strokeStyle = 'rgba(20,16,18,.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (H * i) / 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  if (!state.peaks || !state.hasSet) return;

  const duration = state.player ? state.player.duration : 0;
  const playhead = state.player ? state.player.time / (duration || 1) : 0;
  const bars = state.peaks.length;
  const barW = W / bars;
  const gap = Math.max(1, barW * 0.34);

  // bar lines every 16 bars of the set
  if (state.plan) {
    const barSec = 240 / (state.plan.bpm || 140);
    const total = duration || 1;
    for (let t = barSec * 16; t < total; t += barSec * 16) {
      const x = (t / total) * W;
      ctx.fillStyle = 'rgba(20,16,18,.08)';
      ctx.fillRect(x, 0, 1, H);
    }
  }

  for (let i = 0; i < bars; i++) {
    const v = Math.pow(state.peaks[i], 0.75);
    const h = Math.max(1.5, v * (H * 0.86));
    const x = i * barW;
    const y = (H - h) / 2;
    const played = i / bars <= playhead;
    if (played) {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, '#141012');
      g.addColorStop(0.55, '#5a1422');
      g.addColorStop(1, '#141012');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = 'rgba(20,16,18,.2)';
    }
    ctx.fillRect(x, y, Math.max(1, barW - gap), h);
  }
}

// Bass level -> a 0..1 PULSE that jumps on kicks and falls between them.
// Raw low-band level sits near 1 for any bass-heavy track, so the scene would
// glow flat-out; measuring it against its own running average makes it breathe.
const pulseState = { avg: 0, value: 0 };
export function nextPulse(ps, level) {
  ps.avg = ps.avg * 0.94 + level * 0.06;
  const hit = Math.max(0, Math.min(1, (level - ps.avg * 0.97) * 9));
  ps.value = Math.max(hit, ps.value * 0.82);   // fast attack, ~150 ms release
  return ps.value;
}
function beatPulse(level) { return nextPulse(pulseState, level); }
function decayPulse() { pulseState.value *= 0.82; return pulseState.value; }

let rafId = 0;
let lastDraw = 0;
function loop(ts) {
  rafId = requestAnimationFrame(loop);
  if (ts - lastDraw < 33) return; // ~30fps is plenty for the booth
  lastDraw = ts;

  if (state.hasSet) {
    updateClock();
    drawWave();
    if (state.player) {
      const pulse = state.player.playing ? beatPulse(state.player.bass()) : decayPulse();
      document.documentElement.style.setProperty('--pulse', pulse.toFixed(3));
    }
  } else if (state.player && state.player.playing) {
    updateClock();
  }
}

/* ------------------------------------------------------------------ *
 * share / export                                                      *
 * ------------------------------------------------------------------ */

async function shareSet() {
  if (!state.recipe) return;
  const url = buildShareUrl(state.recipe);
  try {
    history.replaceState(null, '', `#s=${encodeRecipe(state.recipe)}`);
  } catch { /* ignore */ }
  const ok = await copyText(url);
  track('share-click');
  toast(ok ? 'link copied — anyone can re-render this set' : 'could not copy — the URL is in the address bar');
}

async function exportWav() {
  if (!state.hasSet || !state.player || state.busy) return;
  const name = `${slug(state.plan?.name || 'universal-dj-set')}.wav`;

  // Quick sets are already rendered — download straight away.
  if (state.mix) {
    try {
      downloadWav(state.mix, name);
      toast(`downloading ${name}`);
    } catch (err) {
      console.error(err);
      toast(`could not download the WAV — ${(err && err.message) || err}`);
    }
    return;
  }

  // Club/Full sets stream live and have no mixdown yet. Bounce one on demand
  // so the button does what it says instead of sitting there disabled.
  if (!state.producer || !state.plan) return;
  if (state.recorder) { toast('stop ● rec before exporting a WAV'); return; }
  const wasPlaying = !!state.player.playing;
  if (wasPlaying) state.player.pause();

  state.busy = true;
  state.cancelRequested = false;
  els.wav.disabled = true;
  els.mix.disabled = true;
  showOverlay('bouncing the set to WAV…');
  els.ovKicker.textContent = 'exporting wav';

  const progress = (ev) => {
    if (state.cancelRequested) throw new BuildCancelled();
    if (ev.phase === 'decode') {
      const frac = (ev.index + 1) / Math.max(1, ev.total);
      setProgress(0.04 + frac * 0.36, `reading ${ev.title || 'track'} ${ev.index + 1}/${ev.total}`);
      logLine(`bounce · ${ev.title || 'track'}`);
    } else if (ev.phase === 'render') {
      setProgress(0.4 + (ev.progress || 0) * 0.6, 'rendering the wav…');
    }
  };

  try {
    const buffer = await state.producer.bounce(state.plan, {
      style: state.plan.style || state.style,
      flip: Number.isFinite(state.renderFlip) ? state.renderFlip : state.flip,
      onProgress: progress,
    });
    if (state.cancelRequested) throw new BuildCancelled();
    downloadWav(buffer, name);
    const full = state.player.duration || 0;
    const cut = full && buffer.duration + 1.5 < full;
    setProgress(1, 'wav ready');
    hideOverlay();
    toast(cut
      ? `downloading ${name} — first ${fmtTime(buffer.duration)} (use ● rec for the whole set)`
      : `downloading ${name}`);
  } catch (err) {
    hideOverlay();
    if (err instanceof BuildCancelled) {
      toast('wav export cancelled');
    } else {
      console.error(err);
      toast(`could not export WAV — ${(err && err.message) || err}`);
    }
  } finally {
    state.cancelRequested = false;
    state.busy = false;
    els.ovClose.disabled = false;
    els.mix.disabled = state.entries.length === 0;
    els.wav.disabled = !state.hasSet;
    if (wasPlaying) setPlaying(state.player.play());
  }
}

/* ------------------------------------------------------------------ *
 * page phase: what leads depends on whether a set exists              *
 * ------------------------------------------------------------------ */

// Sections are MOVED, not just restyled, so tab and screen-reader order
// always match what you see.
//   empty: studio (hero) → crate | plan
//   set:   booth → plan (wide, leads) | side [studio, crate]
function placeSections(phase) {
  const { app, studio, workspace, side, cratePanel, planPanel, booth } = els;
  if (phase === 'set') {
    app.insertBefore(booth, app.firstChild);
    app.insertBefore(workspace, booth.nextSibling);
    workspace.append(planPanel, side);
    side.append(studio, cratePanel);
  } else {
    app.insertBefore(booth, app.firstChild);
    app.insertBefore(studio, booth.nextSibling);
    app.insertBefore(workspace, studio.nextSibling);
    workspace.append(cratePanel, planPanel, side);
  }
  app.dataset.phase = phase;
  // the scene sits outside <main>; it reads the phase from <html>
  document.documentElement.dataset.phase = phase;
  updateHeroActions();
}

// One loud action per state. Before anything is in the crate: Instant.
// With a crate but no set: Mix it. With a set playing: Play — both build
// buttons step back to secondary.
function updateHeroActions() {
  const hasCrate = state.entries.length > 0;
  const instantLeads = !state.hasSet && !hasCrate;
  const mixLeads = !state.hasSet && hasCrate;
  els.instant.classList.toggle('is-quiet', !instantLeads);
  els.mix.classList.toggle('is-quiet', !mixLeads);
}

// Radio groups (genre, length) follow the WAI-ARIA pattern: one tab stop,
// arrow keys move and select, Home/End jump to the ends.
function wireRadioGroup(container, selector, onPick) {
  container.addEventListener('keydown', (e) => {
    const items = [...container.querySelectorAll(selector)];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); items[i].click(); return; }
    if (next < 0) return;
    e.preventDefault();
    items[next].focus();
    items[next].click();
  });
}

function syncRovingTabindex(container, selector) {
  const items = [...container.querySelectorAll(selector)];
  const on = items.find((b) => b.getAttribute('aria-checked') === 'true') || items[0];
  items.forEach((b) => { b.tabIndex = b === on ? 0 : -1; });
}

function safeLink(url) {
  return typeof url === 'string' && /^https:\/\/(www\.)?audius\.co\//.test(url);
}

/* ------------------------------------------------------------------ *
 * instant set: one tap, a genre, full-length tracks                   *
 * ------------------------------------------------------------------ */

async function instantSet() {
  if (state.busy) return;
  ensureAudio();
  const label = STYLES[state.style].label;
  els.instant.disabled = true;
  setStatus('digging', 'busy');
  toast(`digging through trending ${label}…`);
  track('instant-set', `${state.scene}/${state.style}`);
  try {
    els.ticket.classList.add('tearing');
    state.pendingScene = state.scene;
    const opts = { count: 8, range: getRig(state.style).range, scene: state.scene };
    let tracks = await instantCrate(state.style, opts);
    if (tracks.length < 2) {
      // one retry: phones hop networks, Audius nodes hiccup
      await new Promise((r) => setTimeout(r, 1200));
      tracks = await instantCrate(state.style, opts);
    }
    if (tracks.length < 2) throw new Error(`not enough ${label} tracks right now`);
    state.entries = tracks.map((track) => ({
      kind: 'track', track, title: track.title, artist: track.artist, raw: `${track.artist} - ${track.title}`,
    }));
    state.results = tracks.map((t) => ({ state: 'full', title: t.title, artist: t.artist }));
    renderCrate();
    if (state.length === 'quick') setLength('club', true);
    await mixIt();
  } catch (err) {
    setStatus('idle');
    if (audiusHealth().down) track('audius-down');
    toast(audiusHealth().down || (err && err.name === 'AudiusDown')
      ? 'Audius, our music source, is slow right now. Try again in a minute, or tap Demo.'
      : `instant set failed — ${(err && err.message) || err}. Check your connection.`);
  } finally {
    els.instant.disabled = false;
    els.ticket.classList.remove('tearing');
  }
}

// Ticket number: a stable six-digit code for this set's recipe.
function ticketSerial(recipe) {
  const text = JSON.stringify(recipe || {});
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return String((h >>> 0) % 1000000).padStart(6, '0');
}

// The foil and the curtain sheen follow the pointer; the ticket tilts a few
// degrees toward it. Fine pointers only, and never under reduced motion.
function installPointerFoil() {
  const fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!fine || still) return;
  let raf = 0;
  let last = null;
  window.addEventListener('pointermove', (e) => {
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const x = last.clientX / window.innerWidth;
      const y = last.clientY / window.innerHeight;
      const root = document.documentElement.style;
      root.setProperty('--fx', x.toFixed(3));
      root.setProperty('--fy', y.toFixed(3));
      const r = els.ticket.getBoundingClientRect();
      const near = last.clientY > r.top - 120 && last.clientY < r.bottom + 120;
      const tx = near ? ((last.clientY - (r.top + r.height / 2)) / r.height) * -4 : 0;
      const ty = near ? ((last.clientX - (r.left + r.width / 2)) / r.width) * 5 : 0;
      els.ticket.style.setProperty('--tilt-x', `${tx.toFixed(2)}deg`);
      els.ticket.style.setProperty('--tilt-y', `${ty.toFixed(2)}deg`);
    });
  }, { passive: true });
}

/* ------------------------------------------------------------------ *
 * recording: capture the live output to a file                        *
 * ------------------------------------------------------------------ */

function pickRecorderType() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const t of types) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* ignore */ }
  }
  return '';
}

function toggleRecording() {
  if (state.recorder) { stopRecording(); return; }
  if (!state.hasSet || typeof MediaRecorder === 'undefined') return;
  ensureAudio();
  if (!state.recDest) state.recDest = state.ctx.createMediaStreamDestination();
  const type = pickRecorderType();
  const rec = new MediaRecorder(state.recDest.stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  const tap = state.player.gain;
  tap.connect(state.recDest);
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    try { tap.disconnect(state.recDest); } catch { /* ignore */ }
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
    const ext = /ogg/.test(blob.type) ? 'ogg' : /mp4/.test(blob.type) ? 'm4a' : 'webm';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug(state.plan?.name || 'universal-dj-set')}-${state.style}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 8000);
    toast(`saved ${a.download}`);
  };
  rec.start(1000);
  state.recorder = rec;
  els.rec.classList.add('on');
  els.rec.innerHTML = `${ICONS.stop}Stop rec`;
  if (!state.player.playing) { state.player.play(); setPlaying(true); }
  toast('recording — press stop rec to save');
}

function stopRecording() {
  const rec = state.recorder;
  if (!rec) return;
  state.recorder = null;
  try { rec.stop(); } catch { /* ignore */ }
  els.rec.classList.remove('on');
  els.rec.textContent = 'Rec';
}

/* ------------------------------------------------------------------ *
 * track navigation + lock-screen controls                             *
 * ------------------------------------------------------------------ */

function jumpTrack(dir) {
  if (!state.timeline || !state.player) return;
  const items = state.timeline.items;
  const t = state.player.time;
  let idx = 0;
  for (let i = items.length - 1; i >= 0; i--) if (t >= items[i].start) { idx = i; break; }
  // "previous" restarts the current track unless we're right at its top
  if (dir < 0 && t - items[idx].start > 3) dir = 0;
  const next = Math.max(0, Math.min(items.length - 1, idx + dir));
  state.player.seek(items[next].start);
  updateHeaderAt(items[next].start);
}

function updateMediaSession(track) {
  if (!('mediaSession' in navigator) || !track) return;
  try {
    const artwork = track.cover && /^https:/.test(track.cover)
      ? [{ src: track.cover, sizes: '480x480', type: 'image/jpeg' }]
      : [{ src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png' }];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Untitled',
      artist: track.artist || '',
      album: `Universal DJ · ${STYLES[state.style].label} set`,
      artwork,
    });
  } catch { /* unsupported */ }
}

function installMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const safe = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported */ } };
  safe('play', () => { if (state.hasSet && !state.player.playing) els.play.click(); });
  safe('pause', () => { if (state.hasSet && state.player.playing) els.play.click(); });
  safe('nexttrack', () => jumpTrack(1));
  safe('previoustrack', () => jumpTrack(-1));
  safe('seekto', (d) => { if (state.hasSet && d && Number.isFinite(d.seekTime)) state.player.seek(d.seekTime); });
}

/* ------------------------------------------------------------------ *
 * wiring                                                              *
 * ------------------------------------------------------------------ */

function fillSelects() {
  const shapeLabels = { peak: 'peak time', build: 'slow build', journey: 'journey', steady: 'steady' };
  els.optShape.innerHTML = ARC_NAMES.map((n) => `<option value="${n}">${shapeLabels[n] || n}</option>`).join('');
  els.optShape.value = 'peak';
  els.optKit.innerHTML = '<option value="">auto (genre)</option>'
    + KIT_NAMES.map((n) => `<option value="${n}">${KITS[n].label.toLowerCase()}</option>`).join('');
  els.optKit.value = '';

  els.genres.innerHTML = GENRES.map((g) => {
    const s = STYLES[g.id];
    const [lo, hi] = getRig(g.id).range;
    return `<button class="genre" role="radio" data-genre="${g.id}" style="--g:${g.color}">
      <span class="g-text">
        <span class="g-name">${esc(s.label)}</span>
        <span class="g-bpm">${lo === hi ? lo : `${lo}–${hi}`} BPM</span>
      </span>
    </button>`;
  }).join('');
  els.lengthSeg.innerHTML = LENGTH_NAMES.map((n) => `<button role="radio" data-len="${n}">
      ${esc(LENGTHS[n].label)}<small>${esc(LENGTHS[n].desc)}</small></button>`).join('');
  const SCENE_HINT = { global: 'any language', bollywood: 'Hindi · Punjabi', latin: 'Spanish · reggaeton' };
  els.sceneSeg.innerHTML = SCENE_NAMES.map((n) => `<button role="radio" data-scene="${n}">
      ${esc(SCENES[n].label)}<small>${esc(SCENE_HINT[n] || '')}</small></button>`).join('');

  const prefs = loadPrefs();
  if (typeof prefs.full === 'boolean') els.optFull.checked = prefs.full;
  if (Number.isFinite(prefs.flip)) {
    state.flip = Math.max(0, Math.min(1, prefs.flip));
    els.flip.value = String(Math.round(state.flip * 100));
    els.flipVal.textContent = `${els.flip.value}%`;
  }
  setScene(SCENES[prefs.scene] ? prefs.scene : 'global', true);
  setGenre(STYLES[prefs.style] ? prefs.style : 'techno', true);
  setLength(LENGTHS[prefs.length] ? prefs.length : 'club', true);
}

function setGenre(id, quiet = false) {
  if (!STYLES[id]) return;
  state.style = id;
  const g = GENRES.find((x) => x.id === id) || GENRES[0];
  document.documentElement.style.setProperty('--genre', g.color);
  els.genres.querySelectorAll('[data-genre]').forEach((b) => {
    const on = b.dataset.genre === id;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  syncRovingTabindex(els.genres, '[data-genre]');
  els.genreDesc.textContent = STYLES[id].desc;
  updateInstantLabel();
  if (!quiet) {
    savePrefs();
    toast(state.hasSet ? `${STYLES[id].label} wristband on — mix the list to flip the set` : `${STYLES[id].label} wristband on`);
  }
}

function updateInstantLabel() {
  const genre = STYLES[state.style].label;
  els.instantGenre.textContent = state.scene === 'global' ? genre : `${SCENES[state.scene].label} ${genre}`;
}

function setScene(id, quiet = false) {
  if (!SCENES[id]) return;
  state.scene = id;
  els.sceneSeg.querySelectorAll('[data-scene]').forEach((b) => {
    const on = b.dataset.scene === id;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  syncRovingTabindex(els.sceneSeg, '[data-scene]');
  if (state.style) updateInstantLabel();
  if (!quiet) savePrefs();
}

function setLength(id, quiet = false) {
  if (!LENGTHS[id]) return;
  state.length = id;
  els.lengthSeg.querySelectorAll('[data-len]').forEach((b) => {
    const on = b.dataset.len === id;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
  syncRovingTabindex(els.lengthSeg, '[data-len]');
  if (!quiet) savePrefs();
}

function wire() {
  els.input.addEventListener('input', previewHint);
  els.add.addEventListener('click', addToCrate);
  els.demo.addEventListener('click', () => {
    els.input.value = DEMO;
    previewHint();
    addToCrate();
  });
  els.clear.addEventListener('click', () => {
    state.entries = [];
    state.results = [];
    els.input.value = '';
    previewHint();
    renderCrate();
  });

  els.crate.addEventListener('click', (e) => {
    const rm = e.target.closest('.ci-remove');
    if (rm) removeFromCrate(Number(rm.dataset.i));
  });

  // local files: browse + drag and drop
  els.files.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', () => {
    addLibraryFiles(els.fileInput.files);
    els.fileInput.value = '';
  });
  els.dropZone.addEventListener('click', (e) => {
    if (e.target === els.dropZone || e.target.closest('.dz-text')) els.fileInput.click();
  });
  ['dragenter', 'dragover'].forEach((ev) => {
    els.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropZone.classList.add('over');
    });
  });
  ['dragleave', 'dragend'].forEach((ev) => {
    els.dropZone.addEventListener(ev, () => els.dropZone.classList.remove('over'));
  });
  els.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('over');
    addLibraryFiles(e.dataTransfer && e.dataTransfer.files);
  });
  // never let a stray drop navigate away from the booth
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  els.mix.addEventListener('click', mixIt);

  els.play.addEventListener('click', () => {
    ensureAudio();
    if (!state.hasSet) return;
    const on = state.player.toggle();
    setPlaying(on);
    els.waveWrap.classList.add('live');
  });

  els.stop.addEventListener('click', () => {
    if (!state.player) return;
    state.player.stop();
    setPlaying(false);
    els.seek.value = '0';
    els.tNow.textContent = '0:00';
    updateHeaderAt(0);
  });

  els.seek.addEventListener('pointerdown', () => { state.dragging = true; });
  // a drag the browser takes back (scroll gesture, lost capture, tab switch)
  // must not leave the clock frozen in "dragging"
  const dropDrag = () => { state.dragging = false; };
  els.seek.addEventListener('pointercancel', dropDrag);
  els.seek.addEventListener('lostpointercapture', dropDrag);
  window.addEventListener('blur', dropDrag);
  window.addEventListener('pointerup', () => {
    if (!state.dragging) return;
    state.dragging = false;
    if (state.player && state.hasSet) {
      state.player.seek((Number(els.seek.value) / 1000) * state.player.duration);
    }
  });
  els.seek.addEventListener('input', () => {
    if (!state.hasSet) return;
    const t = (Number(els.seek.value) / 1000) * state.player.duration;
    els.tNow.textContent = fmtTime(t);
    els.cursor.style.left = `${(Number(els.seek.value) / 10)}%`;
    if (state.dragging) updateHeaderAt(t);
  });
  els.seek.addEventListener('change', () => {
    if (!state.hasSet) return;
    state.player.seek((Number(els.seek.value) / 1000) * state.player.duration);
  });

  els.wav.addEventListener('click', exportWav);
  els.rec.addEventListener('click', toggleRecording);
  els.instant.addEventListener('click', instantSet);
  els.flip.addEventListener('input', () => {
    state.flip = Number(els.flip.value) / 100;
    els.flipVal.textContent = `${els.flip.value}%`;
    savePrefs();
  });
  els.optFull.addEventListener('change', savePrefs);
  wireRadioGroup(els.genres, '[data-genre]');
  wireRadioGroup(els.lengthSeg, '[data-len]');
  wireRadioGroup(els.sceneSeg, '[data-scene]');
  els.sceneSeg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scene]');
    if (b) setScene(b.dataset.scene);
  });
  installPointerFoil();
  state.print = mountGuilloche(document.querySelector('#ticket-stub'));
  els.guide.addEventListener('click', openGuide);
  try { if (!localStorage.getItem(GUIDE_SEEN)) els.guide.classList.add('is-new'); } catch { /* fine */ }
  els.genres.addEventListener('click', (e) => {
    const b = e.target.closest('[data-genre]');
    if (b) setGenre(b.dataset.genre);
  });
  els.lengthSeg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-len]');
    if (b) setLength(b.dataset.len);
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installPrompt = e;
    els.install.classList.remove('hidden');
  });
  els.install.addEventListener('click', async () => {
    if (!state.installPrompt) return;
    state.installPrompt.prompt();
    try { await state.installPrompt.userChoice; } catch { /* ignore */ }
    state.installPrompt = null;
    els.install.classList.add('hidden');
  });
  window.addEventListener('appinstalled', () => { els.install.classList.add('hidden'); toast('installed — find Universal DJ on your home screen'); });
  els.share.addEventListener('click', shareSet);
  els.ovClose.addEventListener('click', cancelBuild);

  window.addEventListener('keydown', (e) => {
    if (trapOverlayKeys(e)) return;
    if (!isShortcutTarget(e)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      els.play.click();
    } else if (e.code === 'ArrowRight' && state.hasSet) {
      e.preventDefault();
      jumpTrack(1);
    } else if (e.code === 'ArrowLeft' && state.hasSet) {
      e.preventDefault();
      jumpTrack(-1);
    }
  });

  // unlock the audio graph on the first real gesture
  const unlock = () => {
    try { ensureAudio(); } catch { /* handled */ }
    window.removeEventListener('pointerdown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
}

/* ------------------------------------------------------------------ *
 * shared sets                                                         *
 * ------------------------------------------------------------------ */

function loadShared(recipe) {
  const text = (recipe.tracks || [])
    .map((t) => (t.artist ? `${t.artist} - ${t.title}` : t.title || t.query))
    .filter(Boolean)
    .join('\n');
  els.input.value = text;
  if (recipe.bpm) els.optBpm.value = recipe.bpm;
  if (recipe.shape && ARC_NAMES.includes(recipe.shape)) els.optShape.value = recipe.shape;
  if (recipe.kit && KIT_NAMES.includes(recipe.kit)) els.optKit.value = recipe.kit;
  if (recipe.style && STYLES[recipe.style]) setGenre(recipe.style, true);
  if (recipe.length && LENGTHS[recipe.length]) setLength(recipe.length, true);

  // show the journey immediately, even before the audio is re-rendered
  state.plan = recipe;
  renderPlan(recipe);
  drawArc(recipe);
  els.planSub.textContent = `${recipe.bpm || '?'} bpm · ${(recipe.tracks || []).length} tracks · shared`;

  previewHint();
  addToCrate();
  toast(`shared set "${recipe.name}" loaded — press MIX IT to render it here`);
}

/* ------------------------------------------------------------------ *
 * boot                                                                *
 * ------------------------------------------------------------------ */

function boot() {
  window.dbg = installDebug();
  startAnalytics();
  window.__UDJ = state;
  fillSelects();
  placeSections('empty');
  wire();
  installMediaSession();
  renderCrate();
  previewHint();
  setStatus('idle');

  const shared = readShareFromHash();
  if (shared) {
    try { loadShared(shared); track('opened-from-share'); } catch (err) { console.warn(err); }
    clearHash();
  }

  requestAnimationFrame(loop);
  window.dbg.ok('booth ready');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
