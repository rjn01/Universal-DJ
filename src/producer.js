// Orchestrates the whole job: playlist entries -> resolved audio -> analysis ->
// compiled plan -> rendered mix. The UI only talks to this.

import { resolveEntry } from './resolve.js';
import { analyzeChannel, computePeaks, energyCurve } from './analyze.js';
import { compileSet } from './setcompiler.js';
import { renderMix, buildTimeline, MAX_BOUNCE_SECONDS } from './render.js';
import { renderBed } from './techno.js';
import { resolveAudioSource, genTrack } from './api.js';
import { hash31 } from './synth.js';
import { compact } from './recipe.js';
import { NOTE_NAMES } from './camelot.js';
import { timelinePeaks } from './mixgraph.js';
import { encodeWav16 } from './wav.js';

// Live (streamed) engine for anything longer than a quick set. Short sets are
// rendered offline so they can be bounced to WAV instantly.
export function engineFor(length) {
  return length === 'club' || length === 'full' ? 'live' : 'offline';
}

// Slice a whole-track peak envelope down to the part of the song that plays.
export function regionPeaks(peaks, duration, inSec, lengthSec) {
  if (!peaks || !peaks.length || !(duration > 0)) return peaks;
  const a = Math.max(0, Math.floor((inSec / duration) * peaks.length));
  const b = Math.min(peaks.length, Math.max(a + 1, Math.ceil(((inSec + lengthSec) / duration) * peaks.length)));
  return peaks.slice(a, b);
}

export const BED_SAMPLE_RATE = 22050;

export function pcmToBuffer(ctx, pcm) {
  const frames = pcm.left.length;
  const buffer = ctx.createBuffer(2, frames, pcm.sr);
  buffer.copyToChannel(pcm.left, 0);
  buffer.copyToChannel(pcm.right || pcm.left, 1);
  return buffer;
}

export function sliceBuffer(ctx, buffer, startSec, lengthSec) {
  const sr = buffer.sampleRate;
  const start = Math.max(0, Math.min(Math.max(0, buffer.length - 1), Math.round(startSec * sr)));
  const length = Math.max(1, Math.min(buffer.length - start, Math.round(lengthSec * sr)));
  const out = ctx.createBuffer(buffer.numberOfChannels, length, sr);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(start, start + length), c);
  }
  return out;
}

// The slice of a source file a plan track actually plays. Pure, so the offline
// render and the on-demand WAV bounce always cut the same region.
export function trackRegion(plan, tr, duration) {
  const barSec = 240 / (plan.bpm || 140);
  const needSec = (tr.bars || 16) * barSec * (tr.warp || 1) + 0.4;
  const startSec = Math.max(0, Math.min(tr.inSec || 0, Math.max(0, duration - 0.5)));
  const lengthSec = Math.max(0.1, Math.min(needSec, duration - startSec));
  return { startSec, lengthSec };
}

// Techno bass root that follows the set's key, in a usable sub range.
export function rootForNote(note) {
  const idx = Math.max(0, NOTE_NAMES.indexOf(note));
  let f = 55 * Math.pow(2, (idx - 9) / 12); // A1 = 55 Hz
  while (f < 50) f *= 2;
  while (f > 100) f /= 2;
  return Math.round(f * 10) / 10;
}

// Pure: the bass root (Hz) each track is heard in, after any pitch shift.
export function trackRoots(plan) {
  return (plan.tracks || []).map((t) => {
    const idx = NOTE_NAMES.indexOf(t.key);
    if (idx < 0) return rootForNote('A');
    return rootForNote(NOTE_NAMES[(((idx + (t.pitch || 0)) % 12) + 12) % 12]);
  });
}

// One 8-bar bed per key the set visits (at most 6; rarer keys borrow the
// most common one), so the bed's bassline can follow the songs.
const MAX_BED_KEYS = 6;
export function renderBeds(plan) {
  const roots = trackRoots(plan);
  const counts = new Map();
  roots.forEach((r) => counts.set(r, (counts.get(r) || 0) + 1));
  const keep = new Set([...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_BED_KEYS).map((e) => e[0]));
  const common = [...keep][0] ?? rootForNote('A');
  const bedRoots = roots.map((r) => (keep.has(r) ? r : common));
  const beds = new Map();
  for (const root of new Set(bedRoots)) {
    beds.set(root, renderBed({
      sr: BED_SAMPLE_RATE, bpm: plan.bpm, bars: 8, energy: 1,
      kit: plan.kit, groove: plan.groove, seed: 7, root,
    }));
  }
  const first = bedRoots[0] ?? common;
  const bedPcm = beds.get(first) || renderBed({
    sr: BED_SAMPLE_RATE, bpm: plan.bpm, bars: 8, energy: 1, kit: plan.kit, groove: plan.groove, seed: 7, root: first,
  });
  return { bedPcm, beds, bedRoots };
}

// The source cache holds compressed songs (and synth PCM). It is capped by
// bytes, not count: 80 long tracks could pass 500 MB and crash a phone tab.
// The most recently used entries are always kept so the set on screen can
// still be exported.
export const CACHE_MAX_BYTES = 200 * 1024 * 1024;
export const CACHE_KEEP = 24;

export function entryBytes(e) {
  if (!e) return 0;
  if (e.blob && Number.isFinite(e.blob.size)) return e.blob.size;
  const p = e.pcm;
  if (p) return ((p.left && p.left.byteLength) || 0) + ((p.right && p.right !== p.left && p.right.byteLength) || 0);
  return 0;
}

// Evict oldest-first (Map order = least recently used) until under budget.
export function evictToFit(cache, maxBytes = CACHE_MAX_BYTES, keep = CACHE_KEEP) {
  let total = 0;
  for (const e of cache.values()) total += entryBytes(e);
  const dropped = [];
  for (const [id, e] of cache) {
    if (total <= maxBytes || cache.size <= keep) break;
    total -= entryBytes(e);
    cache.delete(id);
    dropped.push(id);
  }
  return { total, dropped };
}

export class SetProducer {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  // Fetch (or reuse) the compressed bytes of a track. Cheap to keep: a 5-minute
  // song is ~5 MB compressed versus ~110 MB decoded.
  async loadSource(track) {
    const cached = this.cache.get(track.id);
    if (cached) {
      // refresh its place: Map order doubles as least-recently-used order
      this.cache.delete(track.id);
      this.cache.set(track.id, cached);
      return cached;
    }
    let entry;
    if (track._file) {
      entry = { blob: track._file, pcm: null };
    } else {
      const src = await resolveAudioSource(track);
      entry = src.kind === 'pcm' ? { blob: null, pcm: src.subject } : { blob: src.subject, pcm: null };
    }
    this.cache.set(track.id, entry);
    // never let the cache grow without bound across many sets
    evictToFit(this.cache);
    return entry;
  }

  // Decode for analysis/rendering. `lean` decodes at 22.05 kHz through a
  // throwaway OfflineAudioContext: half the memory, plenty for BPM and key.
  async decodeTrack(track, { lean = false } = {}) {
    const src = await this.loadSource(track);
    if (src.pcm) return pcmToBuffer(this.ctx, src.pcm);
    const bytes = await src.blob.arrayBuffer();
    const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    const decoder = lean && Offline ? new Offline(2, 1, 22050) : this.ctx;
    return decoder.decodeAudioData(bytes);
  }

  // A URL the live engine can stream from.
  sourceUrl(track) {
    const src = this.cache.get(track.id);
    if (track._file && track.preview) return { url: track.preview, owned: false };
    if (src && src.blob) return { url: URL.createObjectURL(src.blob), owned: true };
    if (src && src.pcm) {
      const wav = encodeWav16(src.pcm.left, src.pcm.right || src.pcm.left, src.pcm.sr);
      return { url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), owned: true };
    }
    return null;
  }

  // Render a live (streamed) set to one AudioBuffer on demand, so the WAV
  // button also works for Club/Full sets. The compressed sources are still in
  // the cache; decode one song at a time, slice what the plan plays, release
  // the full buffer before moving on. Peak memory stays one song + the mixdown.
  async bounce(plan, { style, flip = 0.7, onProgress = () => {} } = {}) {
    if (!plan || !plan.tracks || !plan.tracks.length) throw new Error('nothing to export');
    const timeline = buildTimeline(plan);
    const seconds = Math.min(timeline.totalSeconds, MAX_BOUNCE_SECONDS);
    // Long bounces trade some top end for memory. A 20-minute stereo mixdown is
    // still ~200 MB at 22.05 kHz, versus ~1.3 GB at 44.1 kHz.
    const sampleRate = seconds > 900 ? 22050 : seconds > 400 ? 32000 : 44100;

    const buffers = new Map();
    for (let i = 0; i < plan.tracks.length; i++) {
      const tr = plan.tracks[i];
      onProgress({ phase: 'decode', index: i, total: plan.tracks.length, title: tr.title });
      const src = this.cache.get(tr.id);
      if (!src) continue;
      let buffer;
      if (src.pcm) buffer = pcmToBuffer(this.ctx, src.pcm);
      else if (src.blob) buffer = await this.ctx.decodeAudioData(await src.blob.arrayBuffer());
      else continue;
      const { startSec, lengthSec } = trackRegion(plan, tr, buffer.duration);
      buffers.set(tr.id, sliceBuffer(this.ctx, buffer, startSec, lengthSec));
    }
    if (!buffers.size) throw new Error('the audio for this set is gone — mix it again first');

    const { bedPcm, beds, bedRoots } = renderBeds(plan);

    const { buffer } = await renderMix({
      plan,
      buffers,
      bedPcm,
      beds,
      bedRoots,
      sampleRate,
      style: style || plan.style || 'techno',
      flip,
      maxSeconds: MAX_BOUNCE_SECONDS,
      onProgress: (p) => onProgress({ phase: 'render', progress: p }),
    });
    return buffer;
  }

  // entries: parsed playlist entries. opts: { bpm, shape, kit, style, name }
  async build(entries, {
    onProgress = () => {}, bpm, shape = 'peak', kit, style = 'techno', name, library = [],
    length = 'quick', flip = 0.7, fullSources = true,
  } = {}) {
    if (!entries || !entries.length) throw new Error('the crate is empty');
    const engine = engineFor(length);

    // 1 — resolve every entry to a playable source -----------------------
    const resolved = [];
    for (let i = 0; i < entries.length; i++) {
      onProgress({ phase: 'resolve', index: i, total: entries.length, title: entries[i].title || entries[i].raw });
      resolved.push(await resolveEntry(entries[i], { library, full: fullSources }));
    }

    // 2 — decode + analyse ----------------------------------------------
    const analysed = [];
    for (let i = 0; i < resolved.length; i++) {
      const item = resolved[i];
      onProgress({ phase: 'analyse', index: i, total: resolved.length, title: item.track.title, match: item.match, fidelity: item.fidelity });
      let buffer;
      let track = item.track;
      let fidelity = item.fidelity;
      try {
        buffer = await this.decodeTrack(track, { lean: engine === 'live' });
      } catch (err) {
        onProgress({ phase: 'warn', index: i, title: track.title, message: (err && err.message) || 'decode failed' });
        const gen = genTrack(`gen-${hash31(track.title)}`, track.title, track.artist);
        track = gen;
        fidelity = 'synth';
        this.cache.set(gen.id, { blob: null, pcm: gen._pcm });
        evictToFit(this.cache);
        buffer = pcmToBuffer(this.ctx, gen._pcm);
      }
      const duration = buffer.duration;
      // analyse the region we're going to play, not always the intro
      const start = duration > 90 ? Math.min(duration * 0.22, duration - 60) : 0;
      const windowSec = Math.min(45, Math.max(4, duration - start));
      const channel = buffer.getChannelData(0).subarray(
        Math.floor(start * buffer.sampleRate),
        Math.floor((start + windowSec) * buffer.sampleRate),
      );
      const analysis = analyzeChannel(channel, buffer.sampleRate, { maxSeconds: 45 });
      analysed.push({
        ...item, track, fidelity, buffer: engine === 'live' ? null : buffer, analysis, duration, windowStart: start,
        peaks: computePeaks(buffer.getChannelData(0), engine === 'live' ? 480 : 96),
        curve: energyCurve(buffer.getChannelData(0), buffer.sampleRate, 1),
      });
    }

    // 3 — compile the set ------------------------------------------------
    onProgress({ phase: 'compile', total: analysed.length });
    const tracks = analysed.map((a, i) => ({
      id: a.track.id || `t${i}`,
      title: a.track.title,
      artist: a.track.artist || '',
      provider: a.track.provider || 'query',
      providerId: a.track.id || '',
      query: `${a.entry.artist || a.track.artist || ''} ${a.entry.title || a.track.title || ''}`.trim(),
      bpm: a.analysis.bpm,
      // first downbeat in file time: the analysis window started at a.windowStart
      gridOffset: Number.isFinite(a.analysis.downbeat) && a.analysis.beatConfidence > 0
        ? (a.windowStart || 0) + a.analysis.downbeat : null,
      loudness: a.analysis.loudness,
      energyCurve: a.curve,
      key: a.analysis.key,
      mode: a.analysis.mode,
      camelot: a.analysis.camelot,
      energy: a.analysis.energy,
      vocal: a.analysis.vocal,
      duration: a.duration,
      fidelity: a.fidelity,
      match: a.match,
      link: a.track.link || '',
      cover: a.track.cover || '',
    }));

    const plan = compileSet(tracks, { bpm, shape, kit, style, length, name: name || 'Untitled set' });
    const { bedPcm, beds, bedRoots } = renderBeds(plan);
    const recipe = { ...compact({ ...plan, name: plan.name }), name: plan.name || name || 'Untitled set' };
    const findSource = (tr, i) => analysed.find((a) => (a.track.id || '') === tr.id) || analysed[i];

    // LIVE: stream every song from its compressed bytes, nothing rendered ----
    if (engine === 'live') {
      onProgress({ phase: 'render', progress: 0.5 });
      const timeline = buildTimeline(plan);
      const sources = new Map();
      const peaksById = new Map();
      const barSec = 240 / plan.bpm;
      plan.tracks.forEach((tr, i) => {
        const source = findSource(tr, i);
        if (!source) return;
        const url = this.sourceUrl(source.track);
        if (url) sources.set(tr.id, { ...url, inSec: tr.inSec || 0 });
        peaksById.set(tr.id, regionPeaks(source.peaks, source.duration, tr.inSec || 0, tr.bars * barSec * (tr.warp || 1)));
      });
      onProgress({ phase: 'render', progress: 1 });
      return {
        plan, recipe, engine, analysed, timeline,
        live: { plan, timeline, sources, bedPcm, beds, bedRoots, style, flip },
        peaks: timelinePeaks(timeline, peaksById, 1400),
      };
    }

    // 4 — slice just the part we play, then drop the full buffers --------
    const buffers = new Map();
    for (const tr of plan.tracks) {
      const source = findSource(tr, plan.tracks.indexOf(tr));
      if (!source || !source.buffer) continue;
      const { startSec, lengthSec } = trackRegion(plan, tr, source.buffer.duration);
      buffers.set(tr.id, sliceBuffer(this.ctx, source.buffer, startSec, lengthSec));
      source.buffer = null; // release the full track
    }

    // 5 — render ---------------------------------------------------------
    onProgress({ phase: 'render', progress: 0 });

    const sampleRate = plan.seconds > 400 ? 32000 : 44100;
    const { buffer, timeline } = await renderMix({
      plan, buffers, bedPcm, beds, bedRoots, sampleRate, style, flip,
      onProgress: (p) => onProgress({ phase: 'render', progress: p }),
    });

    return { plan, recipe, engine, mix: buffer, timeline, analysed };
  }
}

export default SetProducer;
