// The mixing desk, shared by both engines:
//   * the offline renderer (short sets -> one AudioBuffer -> WAV), and
//   * the live streamer (long / full-length sets, played as they go).
//
// Every function takes absolute context times, plus `now` — the earliest time
// that may still be scheduled. Offline renders pass now = 0. The live engine
// passes ctx.currentTime so a seek into the middle of a fade picks up at the
// right level instead of replaying the fade from the top.

import { buildFxChain } from './effects.js';
import { flipParams, resolveDelayTime } from './config.js';

const FADE_SCALE = 0.85;

export function fadeValue(t, up, scale = FADE_SCALE) {
  const x = Math.max(0, Math.min(1, t));
  return (up ? Math.sin((x * Math.PI) / 2) : Math.cos((x * Math.PI) / 2)) * scale;
}

// Equal-power fade, clipped to whatever part of it is still in the future.
export function scheduleFade(param, { up, start, dur, now = 0, points = 48, scale = FADE_SCALE }) {
  const end = start + dur;
  if (end <= now) {
    param.setValueAtTime(fadeValue(1, up, scale), now);
    return;
  }
  const from = Math.max(start, now);
  const t0 = (from - start) / dur;
  const n = Math.max(2, Math.round(points * (1 - t0)));
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = fadeValue(t0 + ((1 - t0) * i) / (n - 1), up, scale);
  param.setValueAtTime(curve[0], from);
  param.setValueCurveAtTime(curve, from, end - from);
}

// Pure plan of the fades/filters for one timeline item. Unit-tested.
export function trackEnvelope(item, prev) {
  const tr = item.track;
  const playDur = item.playDur;
  return {
    playDur,
    fadeIn: Math.min(prev ? prev.overlap : 1.5, playDur * 0.5),
    fadeOut: Math.min(item.overlap, playDur * 0.5),
    inType: prev ? prev.track.out && prev.track.out.type : null,
    outType: tr.out ? tr.out.type : null,
  };
}

// Per-track strip: lowpass (transition sweeps) -> kick duck -> fade in -> fade out.
// Returns { input, output, nodes }.
export function wireTrack(ctx, { at, env, beat, now = 0 }) {
  const { playDur, fadeIn, fadeOut, inType, outType } = env;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.5;
  filter.frequency.value = 20000;
  const duck = ctx.createGain();
  duck.gain.value = 1;
  const fadeInNode = ctx.createGain();
  const fadeOutNode = ctx.createGain();
  filter.connect(duck);
  duck.connect(fadeInNode);
  fadeInNode.connect(fadeOutNode);

  const end = at + playDur;

  // transition filtering
  if ((inType === 'filter' || inType === 'drop') && fadeIn > 0.05 && at + fadeIn > now) {
    const from = inType === 'drop' ? 900 : 320;
    const s = Math.max(at, now);
    const frac = (s - at) / fadeIn;
    filter.frequency.setValueAtTime(from * Math.pow(20000 / from, frac), s);
    filter.frequency.exponentialRampToValueAtTime(20000, at + fadeIn);
  }
  if (outType === 'filter' && fadeOut > 0.05 && end > now) {
    const s = Math.max(end - fadeOut, now);
    const frac = (s - (end - fadeOut)) / fadeOut;
    filter.frequency.setValueAtTime(20000 * Math.pow(320 / 20000, frac), s);
    filter.frequency.exponentialRampToValueAtTime(320, end);
  }

  // kick sidechain: the generated kick owns the low end, the song breathes around it
  if (playDur > beat * 2) {
    const first = Math.max(0, Math.ceil((now - at) / beat));
    for (let k = first; k * beat < playDur - 0.05; k++) {
      const t = at + k * beat;
      duck.gain.setValueAtTime(1, t);
      duck.gain.linearRampToValueAtTime(0.68, t + 0.008);
      duck.gain.linearRampToValueAtTime(1, t + Math.min(0.2, beat * 0.85));
    }
  }

  if (fadeIn > 0.02) {
    if (at > now) fadeInNode.gain.setValueAtTime(0, Math.max(now, 0));
    scheduleFade(fadeInNode.gain, { up: true, start: at, dur: fadeIn, now });
  } else {
    fadeInNode.gain.value = FADE_SCALE;
  }
  fadeOutNode.gain.value = 1;
  if (fadeOut > 0.02) {
    scheduleFade(fadeOutNode.gain, { up: false, start: end - fadeOut, dur: fadeOut, now, scale: 1 });
  }

  return { input: filter, output: fadeOutNode, nodes: [filter, duck, fadeInNode, fadeOutNode] };
}

// Master bus: songs pass through the GENRE FLIP chain, the generated bed goes
// straight in, both hit one glue compressor.
export function buildMasterBus(ctx, { style = 'techno', flip = 0.7, bpm = 140 } = {}) {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 8;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.22;
  const master = ctx.createGain();
  master.gain.value = 0.82;
  comp.connect(master);

  const songBus = ctx.createGain();
  songBus.gain.value = 1;
  const bedBus = ctx.createGain();
  bedBus.gain.value = 1;
  bedBus.connect(comp);

  let fx = null;
  const p = flipParams(style, flip);
  if (flip > 0.01) {
    fx = buildFxChain(ctx, { ...p, delayTimeSec: resolveDelayTime(p.delayTime, bpm) }, bpm);
    const trim = ctx.createGain();
    // drive and the phaser's dry+wet sum both add level; keep the bus honest
    trim.gain.value = 1 / (1 + p.phaser * 0.6 + p.drive * 0.08);
    songBus.connect(fx.input);
    fx.output.connect(trim);
    trim.connect(comp);
  } else {
    songBus.connect(comp);
  }

  return {
    songBus, bedBus, output: master, comp, fx,
    drop() {
      try { if (fx) fx.drop(); } catch { /* ignore */ }
      for (const n of [songBus, bedBus, comp, master]) { try { n.disconnect(); } catch { /* ignore */ } }
    },
  };
}

// Level of the arc at a set time (0..1).
export function arcLevelAt(timeline, time) {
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

// Bed loop + arc automation from set time `from` to `total`. t0 is the context
// time of set time 0. Returns the source node so the caller can stop it.
export function scheduleBed(ctx, dest, bedBuffer, timeline, { t0 = 0, from = 0, total }) {
  const bedGain = ctx.createGain();
  const bedFilter = ctx.createBiquadFilter();
  bedFilter.type = 'lowpass';
  bedFilter.Q.value = 0.6;
  const src = ctx.createBufferSource();
  src.buffer = bedBuffer;
  src.loop = true;
  src.connect(bedFilter);
  bedFilter.connect(bedGain);
  bedGain.connect(dest);

  const gainFor = (l) => 0.2 + l * 0.5;
  const freqFor = (l) => 600 + Math.pow(l, 1.3) * 19000;
  const startLevel = arcLevelAt(timeline, from);
  bedGain.gain.setValueAtTime(gainFor(startLevel), t0 + from);
  bedFilter.frequency.setValueAtTime(freqFor(startLevel), t0 + from);
  const bar = timeline.barSec;
  for (let t = Math.ceil(from / bar + 1e-9) * bar; t <= total; t += bar) {
    const level = arcLevelAt(timeline, t);
    bedGain.gain.linearRampToValueAtTime(gainFor(level), t0 + t);
    bedFilter.frequency.linearRampToValueAtTime(freqFor(level), t0 + t);
  }
  // fade the bed out over the last two bars so the set ends, not stops
  const tail = Math.min(bar * 2, total * 0.2);
  if (total - tail > from) {
    bedGain.gain.setValueAtTime(gainFor(arcLevelAt(timeline, total - tail)), t0 + total - tail);
    bedGain.gain.linearRampToValueAtTime(0.0001, t0 + total);
  }
  const offset = from % bedBuffer.duration;
  src.start(t0 + from, offset);
  src.stop(t0 + total + 0.5);
  return { src, nodes: [src, bedFilter, bedGain] };
}

export function makeBedBuffer(ctx, bedPcm) {
  if (!bedPcm || !bedPcm.left) return null;
  const frames = Math.min(bedPcm.left.length, bedPcm.right ? bedPcm.right.length : bedPcm.left.length);
  const buffer = ctx.createBuffer(2, frames, bedPcm.sr || 22050);
  buffer.copyToChannel(bedPcm.left.subarray(0, frames), 0);
  buffer.copyToChannel((bedPcm.right || bedPcm.left).subarray(0, frames), 1);
  return buffer;
}

// Overview waveform for a set that is never rendered as one buffer: place each
// track's own peak envelope on the timeline and take the louder of overlaps.
export function timelinePeaks(timeline, peaksById, buckets = 1400) {
  const out = new Float32Array(buckets);
  const total = timeline.totalSeconds || 1;
  for (const item of timeline.items) {
    const peaks = peaksById.get ? peaksById.get(item.track.id) : peaksById[item.track.id];
    const b0 = Math.floor((item.start / total) * buckets);
    const b1 = Math.min(buckets, Math.ceil(((item.start + item.dur) / total) * buckets));
    for (let b = b0; b < b1; b++) {
      const local = (b - b0) / Math.max(1, b1 - b0);
      let v = 0.35;
      if (peaks && peaks.length) v = peaks[Math.min(peaks.length - 1, Math.floor(local * peaks.length))];
      // ride the envelope with the fades so overlaps read as blends
      const edge = Math.min(1, local * 8, (1 - local) * 8);
      out[b] = Math.max(out[b], v * (0.45 + 0.55 * edge));
    }
  }
  return out;
}

export default {
  fadeValue, scheduleFade, trackEnvelope, wireTrack, buildMasterBus, scheduleBed,
  arcLevelAt, makeBedBuffer, timelinePeaks,
};
