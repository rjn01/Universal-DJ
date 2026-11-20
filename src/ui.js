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

const $ = (sel) => document.querySelector(sel);

const DEMO = `Daft Punk - One More Time
Moderat - A New Error
Charlotte de Witte - Doppler
Amelie Lens - Higher
Gesaffelstein - Pursuit
Boys Noize - Overthrow
Reinier Zonneveld - Move Your Body
I Hate Models - Daydream`.trim();

const state = {
  ctx: null,
  player: null,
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
  ovKicker: $('#ov-kicker'),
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
  els.status.className = `pill ${cls}`.trim();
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
  state.player = new SetPlayer(ctx);
  state.player.onended = () => setPlaying(false);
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
  ok: ['matched', 'ok'],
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
      subParts.push(e.kind === 'ref' ? `${e.provider} link` : e.kind === 'local' ? 'full file' : 'search');
    }
    return `
      <li class="crate-item">
        <span class="ci-index">${String(i + 1).padStart(2, '0')}</span>
        <div class="ci-main">
          <span class="ci-title">${esc(title)}</span>
          <span class="ci-sub">${esc(subParts.join(' · '))}</span>
        </div>
        <span class="ci-state ${cls}">${label}</span>
        <button class="ci-remove" data-i="${i}" title="Remove" aria-label="Remove">&times;</button>
      </li>`;
  }).join('');
}

/* ------------------------------------------------------------------ *
 * mix flow                                                            *
 * ------------------------------------------------------------------ */

function showOverlay(title) {
  els.ovKicker.textContent = 'producing set';
  els.ovTitle.textContent = title || 'reading the crate…';
  els.ovBar.style.width = '0%';
  els.ovLog.innerHTML = '';
  els.ovClose.classList.add('hidden');
  els.overlay.classList.remove('hidden');
}

function hideOverlay() {
  els.overlay.classList.add('hidden');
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
    const kind = ev.fidelity === 'synth' ? 'gen' : ev.match < 0.3 ? 'loose' : 'ok';
    state.results[ev.index] = {
      ...(state.results[ev.index] || {}),
      state: kind,
      title: ev.title,
    };
    logLine(`${kind === 'gen' ? 'generated' : kind === 'loose' ? 'loose match' : 'matched'} · ${ev.title}`);
    renderCrate();
  } else if (ev.phase === 'compile') {
    setProgress(0.68, 'choosing the order…');
    logLine('ordering the crate · keys · energy arc');
  } else if (ev.phase === 'render') {
    setProgress(0.72 + (ev.progress || 0) * 0.26, 'rendering the mix…');
    if (ev.progress === 0) logLine('laying the techno bed under the set');
  }
}

async function mixIt() {
  if (state.busy || !state.entries.length) return;
  ensureAudio();
  state.busy = true;
  els.mix.disabled = true;
  els.add.disabled = true;
  setStatus('producing', 'busy');
  showOverlay('reading the crate…');

  try {
    const bpmValue = Number(els.optBpm.value);
    const result = await state.producer.build(state.entries, {
      bpm: Number.isFinite(bpmValue) && bpmValue >= 60 && bpmValue <= 200 ? bpmValue : undefined,
      shape: els.optShape.value,
      kit: els.optKit.value,
      library: state.library,
      onProgress: onBuildProgress,
    });

    state.plan = result.plan;
    state.recipe = result.recipe;
    state.mix = result.mix;
    state.timeline = result.timeline || buildTimeline(result.plan);
    state.peaks = mixPeaks(result.mix, 1400);
    state.currentIdx = -1;

    // reflect the real analysis back into the crate
    (result.analysed || []).forEach((a, i) => {
      state.results[i] = {
        state: a.fidelity === 'synth' ? 'gen' : (a.match ?? 0) < 0.3 ? 'loose' : 'ok',
        title: a.track.title,
        artist: a.track.artist,
        bpm: a.analysis.bpm,
        camelot: a.analysis.camelot,
      };
    });

    renderCrate();
    renderPlan(result.plan);
    renderArc(result.plan);
    state.player.load(result.mix);
    enableTransport(true);
    els.share.disabled = false;
    setStatus('set ready', 'on');
    setProgress(1, 'set ready');
    logLine(`done · ${result.plan.tracks.length} tracks · ${fmtTime(result.mix.duration)}`);
    hideOverlay();
    toast('set rendered — press play');

    updateHeaderAt(0);
    state.player.play(0);
    setPlaying(true);
    els.waveWrap.classList.add('live');
    els.waveEmpty.style.display = 'none';
  } catch (err) {
    console.error(err);
    setStatus('failed', 'err');
    els.ovKicker.textContent = 'could not produce the set';
    els.ovTitle.textContent = (err && err.message) || String(err);
    els.ovClose.classList.remove('hidden');
    logLine((err && err.message) || String(err), true);
  } finally {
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
  els.planSub.textContent = `${plan.bpm || '?'} bpm · ${tracks.length} tracks · ~${mins} min`;

  const warnHtml = (plan.warnings || []).map((w) => `<li class="plan-warn">${esc(w)}</li>`).join('');

  els.planList.innerHTML = warnHtml + tracks.map((t, i) => {
    const slotLevel = plan.arc && plan.arc.length === tracks.length ? plan.arc[i] : (t.level ?? t.energy ?? 0.5);
    const level = slotLevel;
    const sourceEnergy = t.energy ?? level;
    const eff = t.effectiveCamelot || t.camelot;
    const out = t.out;
    const meta = [];
    if (t.bpm) meta.push({ text: `${Math.round(t.bpm)} bpm` });
    if (t.camelot) {
      const label = `${t.camelot}${eff && eff !== t.camelot ? `→${eff}` : ''}`;
      meta.push({ text: label, cls: 'cam' });
    }
    meta.push({ text: `slot ${Math.round(level * 100)}%` });
    meta.push({ text: `src ${Math.round(sourceEnergy * 100)}%` });
    if (Math.abs(t.pitch || 0) >= 1) {
      meta.push({ text: `${t.pitch > 0 ? '+' : ''}${t.pitch} st`, cls: 'pitch' });
    } else if (Math.abs((t.warp || 1) - 1) > 0.015) {
      const pct = Math.round(((t.warp || 1) - 1) * 100);
      meta.push({ text: `${pct > 0 ? '+' : ''}${pct}%`, cls: 'pitch' });
    }
    const trans = out
      ? `<div class="pi-transition">
           <span class="chip">${TRANSITIONS[out.type]?.glyph || '→'} ${TRANSITIONS[out.type]?.label || out.type} ${out.bars}</span>
           <span>${esc(out.reason || '')}</span>
         </div>`
      : '';
    return `
      <li class="plan-item" data-i="${i}">
        <div class="pi-head">
          <span class="pi-num">${String(i + 1).padStart(2, '0')}</span>
          <span class="pi-title">${esc(t.title || 'Untitled')}</span>
          <span class="pi-artist">${esc(t.artist || '')}</span>
        </div>
        <div class="pi-meta">${meta.map((m) => `<span${m.cls ? ` class="${m.cls}"` : ''}>${esc(m.text)}</span>`).join('')}</div>
        ${trans}
      </li>`;
  }).join('');
}

function drawArc(plan) {
  const canvas = els.arc;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const padX = 28;
  const padY = 30;
  const w = W - padX * 2;
  const h = H - padY * 2;

  // grid
  ctx.strokeStyle = 'rgba(255,255,255,.06)';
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
  if (!arc.length) return;
  if (arc.length === 1) arc = [arc[0], arc[0]];

  const n = arc.length;
  const pts = arc.map((v, i) => [
    padX + (w * i) / (n - 1),
    padY + h * (1 - Math.max(0, Math.min(1, v))),
  ]);

  // area
  const grad = ctx.createLinearGradient(0, padY, 0, padY + h);
  grad.addColorStop(0, 'rgba(255,45,120,.34)');
  grad.addColorStop(0.55, 'rgba(168,85,247,.18)');
  grad.addColorStop(1, 'rgba(34,224,255,.02)');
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
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.shadowColor = 'rgba(34,224,255,.9)';
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // track dots
  pts.forEach((p, i) => {
    const active = i === state.currentIdx;
    ctx.beginPath();
    ctx.arc(p[0], p[1], active ? 6 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#22e0ff' : 'rgba(255,255,255,.85)';
    if (active) {
      ctx.shadowColor = '#22e0ff';
      ctx.shadowBlur = 16;
    }
    ctx.fill();
    ctx.shadowBlur = 0;
  });

  // labels
  ctx.font = '10px ui-monospace, Menlo, monospace';
  ctx.fillStyle = 'rgba(139,137,161,.9)';
  ctx.fillText('WARM UP', padX, H - 9);
  ctx.textAlign = 'right';
  ctx.fillText('RELEASE', padX + w, H - 9);
  ctx.textAlign = 'center';
  ctx.fillText('ENERGY ARC', padX + w / 2, H - 9);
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
  if (on) {
    const dur = state.player.duration;
    els.tTotal.textContent = fmtTime(dur);
  }
}

function setPlaying(on) {
  els.play.querySelector('span').textContent = on ? '❚❚' : '▶';
  els.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
  els.booth.classList.toggle('playing', on);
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
    });
  }
}

function updateClock() {
  if (!state.mix) return;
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
  ctx.strokeStyle = 'rgba(255,255,255,.04)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (H * i) / 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  if (!state.peaks || !state.mix) return;

  const duration = state.player ? state.player.duration : state.mix.duration;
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
      ctx.fillStyle = 'rgba(255,255,255,.05)';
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
      g.addColorStop(0, 'rgba(255,45,120,.95)');
      g.addColorStop(0.5, 'rgba(190,120,255,.95)');
      g.addColorStop(1, 'rgba(34,224,255,.95)');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.16)';
    }
    ctx.fillRect(x, y, Math.max(1, barW - gap), h);
  }
}

let rafId = 0;
let lastDraw = 0;
function loop(ts) {
  rafId = requestAnimationFrame(loop);
  if (ts - lastDraw < 33) return; // ~30fps is plenty for the booth
  lastDraw = ts;

  if (state.mix) {
    updateClock();
    drawWave();
    if (state.player) {
      const bass = state.player.playing ? state.player.bass() : 0;
      document.documentElement.style.setProperty('--pulse', bass.toFixed(3));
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
  toast(ok ? 'link copied — anyone can re-render this set' : 'could not copy — the URL is in the address bar');
}

function exportWav() {
  if (!state.mix) return;
  const name = `${slug(state.plan?.name || 'universal-dj-set')}.wav`;
  downloadWav(state.mix, name);
  toast(`downloading ${name}`);
}

/* ------------------------------------------------------------------ *
 * wiring                                                              *
 * ------------------------------------------------------------------ */

function fillSelects() {
  const shapeLabels = { peak: 'peak time', build: 'slow build', journey: 'journey', steady: 'steady' };
  els.optShape.innerHTML = ARC_NAMES.map((n) => `<option value="${n}">${shapeLabels[n] || n}</option>`).join('');
  els.optShape.value = 'peak';
  els.optKit.innerHTML = KIT_NAMES.map((n) => `<option value="${n}">${KITS[n].label.toLowerCase()}</option>`).join('');
  els.optKit.value = 'warehouse';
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
    if (!state.mix) return;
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
  window.addEventListener('pointerup', () => {
    if (!state.dragging) return;
    state.dragging = false;
    if (state.player && state.mix) {
      state.player.seek((Number(els.seek.value) / 1000) * state.player.duration);
    }
  });
  els.seek.addEventListener('input', () => {
    if (!state.mix) return;
    const t = (Number(els.seek.value) / 1000) * state.player.duration;
    els.tNow.textContent = fmtTime(t);
    els.cursor.style.left = `${(Number(els.seek.value) / 10)}%`;
    if (state.dragging) updateHeaderAt(t);
  });
  els.seek.addEventListener('change', () => {
    if (!state.mix) return;
    state.player.seek((Number(els.seek.value) / 1000) * state.player.duration);
  });

  els.wav.addEventListener('click', exportWav);
  els.share.addEventListener('click', shareSet);
  els.ovClose.addEventListener('click', hideOverlay);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'INPUT') {
      e.preventDefault();
      els.play.click();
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
  window.__UDJ = state;
  fillSelects();
  wire();
  renderCrate();
  previewHint();
  setStatus('idle');

  const shared = readShareFromHash();
  if (shared) {
    try { loadShared(shared); } catch (err) { console.warn(err); }
    clearHash();
  }

  requestAnimationFrame(loop);
  window.dbg.ok('booth ready');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
