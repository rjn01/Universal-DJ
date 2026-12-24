// Offline set renderer.
//
// This is the part that makes the output a *track* rather than a live stream:
// the whole set is rendered in one pass through an OfflineAudioContext (faster
// than real time, no scheduling jitter), then played back or exported as WAV.
//
// Signal flow per track:
//   buffer -> lowpass (transition sweeps) -> duck (kick sidechain)
//          -> fade in -> fade out -> genre-flip FX -> master compressor
//   techno bed (looped, level follows the energy arc) -> master compressor

import { encodeWav16 } from './wav.js';
import { overlapBars } from './setcompiler.js';
import { buildMasterBus, scheduleBed, wireTrack, trackEnvelope, makeBedBuffer, arcLevelAt, bedBufferSegments } from './mixgraph.js';

export const MAX_SET_SECONDS = 600; // 10 minutes — keeps quick renders light
// Long sets stream live, so bouncing one to WAV is optional and only happens
// when the user asks. 20 minutes covers a worst-case Club set; Full sets are
// truncated to this and the UI says so.
export const MAX_BOUNCE_SECONDS = 1200;

export function barSeconds(bpm) {
  return 240 / (bpm || 140);
}

// Where every track sits on the set timeline. Overlaps are whole bars.
export function buildTimeline(plan) {
  const barSec = barSeconds(plan.bpm);
  const tracks = plan.tracks || [];
  const items = [];
  let t = 0;
  tracks.forEach((tr, index) => {
    const dur = Math.max(0.5, (tr.bars || 16) * barSec);
    const isLast = index === tracks.length - 1;
    const overlap = isLast ? 0 : Math.min(overlapBars(tr.out) * barSec, dur * 0.5);
    items.push({ index, track: tr, start: t, dur, overlap, barSec });
    t += dur - overlap;
  });
  return { items, totalSeconds: t, barSec, bpm: plan.bpm || 140 };
}

export const levelAt = arcLevelAt;

export async function renderMix({
  plan, buffers, bedPcm, beds = null, bedRoots = null, sampleRate = 44100, onProgress = () => {}, style, flip = 0.7,
  maxSeconds = MAX_SET_SECONDS,
}) {
  const Offline = (typeof globalThis !== 'undefined')
    && (globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext);
  if (!Offline) throw new Error('OfflineAudioContext is not available in this browser');

  const timeline = buildTimeline(plan);
  const total = Math.min(timeline.totalSeconds, maxSeconds);
  if (!(total > 0.5)) throw new Error('nothing to render — the set is empty');

  const sr = sampleRate;
  const frames = Math.ceil((total + 1.2) * sr);
  const ctx = new Offline(2, frames, sr);

  const bus = buildMasterBus(ctx, { style: style || plan.style || 'techno', flip, bpm: plan.bpm || 140 });
  bus.output.connect(ctx.destination);

  // ---------- generated bed: one loop, level + brightness follow the arc ----
  const bedBuffer = makeBedBuffer(ctx, bedPcm);
  const segments = bedBufferSegments(ctx, timeline, beds, bedRoots, total);
  if (bedBuffer) scheduleBed(ctx, bus.bedBus, bedBuffer, timeline, { t0: 0, from: 0, total, segments });

  // ---------- tracks ----------
  const beat = 60 / (plan.bpm || 140);
  let placed = 0;

  for (const item of timeline.items) {
    const tr = item.track;
    const buffer = buffers instanceof Map ? buffers.get(tr.id) : buffers[tr.id];
    if (!buffer) continue;
    if (item.start >= total - 0.2) break;

    const warp = Math.max(0.5, Math.min(2.2, tr.warp || 1));
    const playable = buffer.duration / warp;
    item.playDur = Math.max(0.3, Math.min(item.dur, playable, total - item.start));
    const prev = item.index > 0 ? timeline.items[item.index - 1] : null;
    const env = trackEnvelope(item, prev);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = warp;
    const strip = wireTrack(ctx, { at: item.start, env, beat, now: 0 });
    src.connect(strip.input);
    strip.output.connect(bus.songBus);

    src.start(item.start, 0);
    src.stop(item.start + item.playDur);
    placed++;
    onProgress(0.1 + 0.6 * (placed / Math.max(1, timeline.items.length)));
  }

  if (!placed) throw new Error('no audio could be attached to the set');

  onProgress(0.75);
  const rendered = await ctx.startRendering();
  onProgress(1);
  return { buffer: rendered, timeline };
}

export function bufferToWav(buffer) {
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  return encodeWav16(left, right, buffer.sampleRate);
}

// Peak envelope for drawing, computed on the stereo sum so it matches what
// people hear.
export function mixPeaks(buffer, buckets = 1400) {
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const out = new Float32Array(buckets);
  const size = Math.max(1, Math.floor(left.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let max = 0;
    const end = Math.min(left.length, (b + 1) * size);
    for (let i = b * size; i < end; i++) {
      const v = Math.max(Math.abs(left[i]), Math.abs(right[i]));
      if (v > max) max = v;
    }
    out[b] = max;
  }
  return out;
}

export function downloadWav(buffer, filename) {
  const bytes = bufferToWav(buffer);
  const blob = new Blob([bytes], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'universal-dj-set.wav';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Long WAVs can still be streaming out of the blob store when the click
  // returns. Revoking too early aborts the download on some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export default { renderMix, buildTimeline, bufferToWav, mixPeaks, downloadWav, levelAt, MAX_SET_SECONDS, MAX_BOUNCE_SECONDS };
