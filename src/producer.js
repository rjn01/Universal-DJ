// Orchestrates the whole job: playlist entries -> resolved audio -> analysis ->
// compiled plan -> rendered mix. The UI only talks to this.

import { resolveEntry } from './resolve.js';
import { analyzeChannel, computePeaks } from './analyze.js';
import { compileSet } from './setcompiler.js';
import { renderMix } from './render.js';
import { renderBed } from './techno.js';
import { resolveAudioSource, genTrack } from './api.js';
import { hash31 } from './synth.js';
import { compact } from './recipe.js';
import { NOTE_NAMES } from './camelot.js';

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

// Techno bass root that follows the set's key, in a usable sub range.
export function rootForNote(note) {
  const idx = Math.max(0, NOTE_NAMES.indexOf(note));
  let f = 55 * Math.pow(2, (idx - 9) / 12); // A1 = 55 Hz
  while (f < 50) f *= 2;
  while (f > 100) f /= 2;
  return Math.round(f * 10) / 10;
}

export class SetProducer {
  constructor(ctx) {
    this.ctx = ctx;
    this.cache = new Map();
  }

  async decodeTrack(track) {
    const cached = this.cache.get(track.id);
    if (cached) return cached;
    const src = await resolveAudioSource(track);
    let buffer;
    if (src.kind === 'pcm') {
      buffer = pcmToBuffer(this.ctx, src.subject);
    } else {
      const bytes = await src.subject.arrayBuffer();
      buffer = await this.ctx.decodeAudioData(bytes);
    }
    this.cache.set(track.id, buffer);
    return buffer;
  }

  // entries: parsed playlist entries. opts: { bpm, shape, kit, style, name }
  async build(entries, { onProgress = () => {}, bpm, shape = 'peak', kit = 'warehouse', style = 'techno', name, library = [] } = {}) {
    if (!entries || !entries.length) throw new Error('the crate is empty');

    // 1 — resolve every entry to a playable source -----------------------
    const resolved = [];
    for (let i = 0; i < entries.length; i++) {
      onProgress({ phase: 'resolve', index: i, total: entries.length, title: entries[i].title || entries[i].raw });
      resolved.push(await resolveEntry(entries[i], { library }));
    }

    // 2 — decode + analyse ----------------------------------------------
    const analysed = [];
    for (let i = 0; i < resolved.length; i++) {
      const item = resolved[i];
      onProgress({ phase: 'analyse', index: i, total: resolved.length, title: item.track.title, match: item.match, fidelity: item.fidelity });
      let buffer;
      let track = item.track;
      try {
        buffer = await this.decodeTrack(track);
      } catch (err) {
        const gen = genTrack(`gen-${hash31(track.title)}`, track.title, track.artist);
        track = gen;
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
        ...item, track, buffer, analysis, duration, inSec: start,
        peaks: computePeaks(buffer.getChannelData(0), 96),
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
      key: a.analysis.key,
      mode: a.analysis.mode,
      camelot: a.analysis.camelot,
      energy: a.analysis.energy,
      vocal: a.analysis.vocal,
      duration: a.duration,
      inSec: a.inSec,
      fidelity: a.fidelity,
      match: a.match,
    }));

    const plan = compileSet(tracks, { bpm, shape, kit, style, name: name || 'Untitled set' });

    // 4 — slice just the part we play, then drop the full buffers --------
    const barSec = 240 / plan.bpm;
    const buffers = new Map();
    for (const tr of plan.tracks) {
      const source = analysed.find((a) => (a.track.id || '') === tr.id) || analysed[plan.tracks.indexOf(tr)];
      if (!source) continue;
      const needSec = tr.bars * barSec * (tr.warp || 1) + 0.4;
      const startSec = Math.max(0, Math.min(tr.inSec || 0, source.buffer.duration - 0.5));
      const available = source.buffer.duration - startSec;
      const lengthSec = Math.min(needSec, available);
      buffers.set(tr.id, sliceBuffer(this.ctx, source.buffer, startSec, lengthSec));
      source.buffer = null; // release the full track
    }

    // 5 — render ---------------------------------------------------------
    onProgress({ phase: 'render', progress: 0 });
    const firstKey = plan.tracks[0] ? plan.tracks[0].key : 'A';
    const bedPcm = renderBed({
      sr: BED_SAMPLE_RATE,
      bpm: plan.bpm,
      bars: 8,
      energy: 1,
      kit: plan.kit,
      seed: 7,
      root: rootForNote(firstKey),
    });

    const sampleRate = plan.seconds > 400 ? 32000 : 44100;
    const { buffer, timeline } = await renderMix({
      plan, buffers, bedPcm, sampleRate,
      onProgress: (p) => onProgress({ phase: 'render', progress: p }),
    });

    const recipe = { ...compact({ ...plan, name: plan.name }), name: plan.name || name || 'Untitled set' };

    return { plan, recipe, mix: buffer, timeline, analysed };
  }
}

export default SetProducer;
