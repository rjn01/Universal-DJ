// Offline set renderer.
//
// This is the part that makes the output a *track* rather than a live stream:
// the whole set is rendered in one pass through an OfflineAudioContext (faster
// than real time, no scheduling jitter), then played back or exported as WAV.
//
// Signal flow per track:
//   buffer -> lowpass (transition sweeps) -> duck (kick sidechain)
//          -> fade in -> fade out -> master compressor
//   techno bed (looped, level follows the energy arc) -> master compressor

import { encodeWav16 } from './wav.js';
import { overlapBars } from './setcompiler.js';

export const MAX_SET_SECONDS = 600; // 10 minutes — keeps memory sane in a tab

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
  return { items, totalSeconds: Math.min(t, MAX_SET_SECONDS), barSec, bpm: plan.bpm || 140 };
}

export function levelAt(timeline, time) {
  const { items } = timeline;
  if (!items.length) return 0.5;
  for (let i = items.length - 1; i >= 0; i--) {
    if (time >= items[i].start) {
      const level = items[i].track.level;
      return Number.isFinite(level) ? level : 0.5;
    }
  }
  const first = items[0].track.level;
  return Number.isFinite(first) ? first : 0.5;
}

function fadeCurve(points, up, scale = 0.85) {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const t = points === 1 ? 1 : i / (points - 1);
    const v = up ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2);
    curve[i] = v * scale;
  }
  return curve;
}

function makeBedBuffer(ctx, bedPcm) {
  if (!bedPcm || !bedPcm.left) return null;
  const frames = Math.min(bedPcm.left.length, bedPcm.right ? bedPcm.right.length : bedPcm.left.length);
  const buffer = ctx.createBuffer(2, frames, bedPcm.sr || 22050);
  buffer.copyToChannel(bedPcm.left.subarray(0, frames), 0);
  buffer.copyToChannel((bedPcm.right || bedPcm.left).subarray(0, frames), 1);
  return buffer;
}

export async function renderMix({
  plan, buffers, bedPcm, sampleRate = 44100, onProgress = () => {},
}) {
  const Offline = (typeof globalThis !== 'undefined')
    && (globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext);
  if (!Offline) throw new Error('OfflineAudioContext is not available in this browser');

  const timeline = buildTimeline(plan);
  const total = timeline.totalSeconds;
  if (!(total > 0.5)) throw new Error('nothing to render — the set is empty');

  const sr = sampleRate;
  const frames = Math.ceil((total + 1.2) * sr);
  const ctx = new Offline(2, frames, sr);

  const master = ctx.createGain();
  master.gain.value = 0.82;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 8;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.22;
  comp.connect(master);
  master.connect(ctx.destination);

  // ---------- techno bed: one loop, level + brightness follow the arc -------
  const bedBuffer = makeBedBuffer(ctx, bedPcm);
  if (bedBuffer) {
    const bedGain = ctx.createGain();
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.Q.value = 0.6;

    const bedSrc = ctx.createBufferSource();
    bedSrc.buffer = bedBuffer;
    bedSrc.loop = true;
    bedSrc.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(comp);

    const startLevel = levelAt(timeline, 0);
    bedGain.gain.setValueAtTime(0.2 + startLevel * 0.5, 0);
    bedFilter.frequency.setValueAtTime(600 + Math.pow(startLevel, 1.3) * 19000, 0);

    for (let t = timeline.barSec; t <= total; t += timeline.barSec) {
      const level = levelAt(timeline, t);
      bedGain.gain.linearRampToValueAtTime(0.2 + level * 0.5, t);
      bedFilter.frequency.linearRampToValueAtTime(600 + Math.pow(level, 1.3) * 19000, t);
    }
    bedSrc.start(0);
    bedSrc.stop(total + 1);
  }

  // ---------- tracks ----------
  const beat = 60 / (plan.bpm || 140);
  let placed = 0;

  for (const item of timeline.items) {
    const tr = item.track;
    const buffer = buffers instanceof Map ? buffers.get(tr.id) : buffers[tr.id];
    if (!buffer) continue;

    const warp = Math.max(0.5, Math.min(2.2, tr.warp || 1));
    const playable = buffer.duration / warp;
    const playDur = Math.max(0.3, Math.min(item.dur, playable));
    const start = Math.min(item.start, Math.max(0, total - 0.2));

    const prev = item.index > 0 ? timeline.items[item.index - 1] : null;
    const fadeIn = Math.min(prev ? prev.overlap : 1.5, playDur * 0.5);
    const fadeOut = Math.min(item.overlap, playDur * 0.5);
    const inType = prev ? prev.track.out && prev.track.out.type : null;
    const outType = tr.out ? tr.out.type : null;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = warp;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    filter.frequency.value = 20000;

    const duck = ctx.createGain();
    duck.gain.value = 1;

    const fadeInNode = ctx.createGain();
    const fadeOutNode = ctx.createGain();

    src.connect(filter);
    filter.connect(duck);
    duck.connect(fadeInNode);
    fadeInNode.connect(fadeOutNode);
    fadeOutNode.connect(comp);

    // transition filtering
    if ((inType === 'filter' || inType === 'drop') && fadeIn > 0.05) {
      const from = inType === 'drop' ? 900 : 320;
      filter.frequency.setValueAtTime(from, start);
      filter.frequency.exponentialRampToValueAtTime(20000, start + fadeIn);
    }
    if (outType === 'filter' && fadeOut > 0.05) {
      filter.frequency.setValueAtTime(20000, Math.max(start, start + playDur - fadeOut));
      filter.frequency.exponentialRampToValueAtTime(320, start + playDur);
    }

    // kick sidechain: the techno kick owns the low end, the song breathes around it
    if (playDur > beat * 2) {
      for (let t = 0; t < playDur - 0.05; t += beat) {
        const at = start + t;
        duck.gain.setValueAtTime(1, at);
        duck.gain.linearRampToValueAtTime(0.68, at + 0.008);
        duck.gain.linearRampToValueAtTime(1, at + Math.min(0.2, beat * 0.85));
      }
    }

    // fades
    if (fadeIn > 0.02) {
      fadeInNode.gain.setValueAtTime(0, start);
      fadeInNode.gain.setValueCurveAtTime(fadeCurve(48, true), start, fadeIn);
    } else {
      fadeInNode.gain.value = 0.85;
    }

    if (fadeOut > 0.02 && playDur - fadeOut >= 0) {
      const at = start + Math.max(0, playDur - fadeOut);
      fadeOutNode.gain.setValueAtTime(0.85, at);
      fadeOutNode.gain.setValueCurveAtTime(fadeCurve(48, false), at, fadeOut);
    }

    src.start(start, 0);
    src.stop(start + playDur);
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
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default { renderMix, buildTimeline, bufferToWav, mixPeaks, downloadWav, levelAt, MAX_SET_SECONDS };
