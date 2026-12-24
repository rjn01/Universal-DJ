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
export const LOUDNESS_TARGET = -14;   // LUFS-ish, a streaming-loud master
export const ECHO_TAIL = 4;           // seconds an echo-out keeps ringing
export const LOW_KILL_DB = -26;       // how far a bass swap pulls the lows down

// Pure: gain (dB) that brings a track to the target loudness, within ±9 dB
// so a mis-measured track can't be blown up or buried.
export function loudnessTrim(lufs, target = LOUDNESS_TARGET, max = 9) {
  if (!Number.isFinite(lufs) || lufs <= -60) return 0;
  return Math.round(Math.max(-max, Math.min(max, target - lufs)) * 10) / 10;
}

// Pure: when the basslines trade places inside an overlap. Halfway through,
// on a bar line, so both tracks compute the same instant.
export function swapTime(overlapStart, overlapDur, bar) {
  if (!(overlapDur > 0)) return overlapStart;
  if (!(bar > 0) || overlapDur < bar * 2) return overlapStart + overlapDur / 2;
  return overlapStart + Math.round(overlapDur / 2 / bar) * bar;
}

export function trackEnvelope(item, prev) {
  const tr = item.track;
  let playDur = item.playDur;
  const inType = prev ? prev.track.out && prev.track.out.type : null;
  const outType = tr.out ? tr.out.type : null;
  let fadeIn = Math.min(prev ? prev.overlap : 1.5, playDur * 0.5);
  let fadeOut = Math.min(item.overlap, playDur * 0.5);
  // a cut is a cut: the outgoing track stops on the bar, the next one is
  // already at full level. A drop keeps its short filter rise on the way in.
  if (outType === 'cut') {
    // stop exactly where the next track comes in, not a beat later
    playDur = Math.max(0.3, playDur - fadeOut);
    fadeOut = 0.012;
  }
  if (inType === 'cut') fadeIn = Math.min(fadeIn, 0.012);
  return {
    playDur,
    fadeIn,
    fadeOut,
    inType,
    outType,
    trimDb: loudnessTrim(tr.loudness),
    tail: outType === 'echo' ? ECHO_TAIL : 0,
  };
}

// Per-track strip: lowpass (transition sweeps) -> kick duck -> fade in -> fade out.
// Returns { input, output, nodes }.
export function wireTrack(ctx, { at, env, beat, now = 0 }) {
  const { playDur, fadeIn, fadeOut, inType, outType } = env;
  const bar = beat * 4;

  // loudness trim first, so everything after it sees a level-matched track
  const trim = ctx.createGain();
  trim.gain.value = Math.pow(10, (env.trimDb || 0) / 20);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.5;
  filter.frequency.value = 20000;
  // the "bass" knob of a DJ mixer: a low shelf the blends swap over
  const lows = ctx.createBiquadFilter();
  lows.type = 'lowshelf';
  lows.frequency.value = 150;
  lows.gain.value = 0;
  const duck = ctx.createGain();
  duck.gain.value = 1;
  const fadeInNode = ctx.createGain();
  const fadeOutNode = ctx.createGain();
  const out = ctx.createGain();
  trim.connect(filter);
  filter.connect(lows);
  lows.connect(duck);
  duck.connect(fadeInNode);
  fadeInNode.connect(fadeOutNode);
  fadeOutNode.connect(out);
  const nodes = [trim, filter, lows, duck, fadeInNode, fadeOutNode, out];

  const end = at + playDur;

  // bass swap on long blends: the incoming track enters with its lows cut,
  // and on one bar line the two basslines trade places over a single beat
  const kill = (t, up) => {
    const s0 = Math.max(t, now);
    if (t + beat <= now) { lows.gain.setValueAtTime(up ? 0 : LOW_KILL_DB, now); return; }
    lows.gain.setValueAtTime(up ? LOW_KILL_DB : 0, s0);
    lows.gain.linearRampToValueAtTime(up ? 0 : LOW_KILL_DB, t + beat);
  };
  if (inType === 'blend' && fadeIn >= bar * 2) {
    lows.gain.setValueAtTime(LOW_KILL_DB, Math.max(0, Math.min(at, now)));
    kill(swapTime(at, fadeIn, bar), true);
  }
  if (outType === 'blend' && fadeOut >= bar * 2) {
    kill(swapTime(end - fadeOut, fadeOut, bar), false);
  }

  // echo out: a tempo-synced, thinned delay is opened as the dry fades, then
  // keeps ringing after the track has stopped
  if (outType === 'echo' && fadeOut > 0.05) {
    const send = ctx.createGain();
    const delay = ctx.createDelay(4);
    const fb = ctx.createGain();
    const thin = ctx.createBiquadFilter();
    delay.delayTime.value = Math.min(3.9, beat * 0.75);
    fb.gain.value = 0.55;
    thin.type = 'highpass';
    thin.frequency.value = 300;
    send.gain.value = 0;
    duck.connect(send);
    send.connect(delay);
    delay.connect(thin);
    thin.connect(fb);
    fb.connect(delay);
    thin.connect(out);
    const open = Math.max(end - fadeOut, now);
    send.gain.setValueAtTime(0, open);
    send.gain.linearRampToValueAtTime(0.9, Math.max(open + 0.01, end - fadeOut + beat));
    nodes.push(send, delay, fb, thin);
  }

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

  return { input: trim, output: out, nodes };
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
  // a brick-wall-ish limiter after the glue: louder tracks can't clip
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.08;
  const master = ctx.createGain();
  master.gain.value = 0.82;
  comp.connect(limiter);
  limiter.connect(master);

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
      for (const n of [songBus, bedBus, comp, limiter, master]) { try { n.disconnect(); } catch { /* ignore */ } }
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
// Pure: which bed (by key root) plays when. The bed's bass changes key with
// the songs, on the bar where their basslines swap, so it never fights the
// track on top. rootsByIndex[i] is the root for timeline item i.
export function bedSegments(timeline, rootsByIndex, total = timeline.totalSeconds) {
  const items = timeline.items || [];
  if (!items.length || !rootsByIndex || !rootsByIndex.length) return [];
  const bar = timeline.barSec || 2;
  const segs = [];
  let from = 0;
  let root = rootsByIndex[0];
  for (let i = 1; i < items.length; i++) {
    const r = rootsByIndex[i];
    if (r == null || r === root) continue;
    const prev = items[i - 1];
    let at = swapTime(items[i].start, prev.overlap, bar);
    at = Math.max(from, Math.round(at / bar) * bar);
    if (at >= total) break;
    if (at > from) segs.push({ root, from, to: at });
    from = at;
    root = r;
  }
  segs.push({ root, from, to: total });
  // a key that lasts under 4 bars is a flicker, not a change: keep the old one
  const out = [];
  for (const g of segs) {
    const last = out[out.length - 1];
    if (last && (g.to - g.from < bar * 4 || g.root === last.root)) last.to = g.to;
    else out.push({ ...g });
  }
  return out;
}

export function scheduleBed(ctx, dest, bedBuffer, timeline, { t0 = 0, from = 0, total, segments = null }) {
  const bedGain = ctx.createGain();
  const bedFilter = ctx.createBiquadFilter();
  bedFilter.type = 'lowpass';
  bedFilter.Q.value = 0.6;
  bedFilter.connect(bedGain);
  bedGain.connect(dest);
  const nodes = [bedFilter, bedGain];
  // one looping source per key segment; all loops share length and phase,
  // so a switch on a bar line is seamless. 10 ms crossfade, no click.
  const segs = (segments && segments.length ? segments : [{ buffer: bedBuffer, from: 0, to: total }])
    .filter((g) => g.buffer && g.to > from);
  const XF = 0.01;
  const srcs = [];
  for (const g of segs) {
    const src = ctx.createBufferSource();
    src.buffer = g.buffer;
    src.loop = true;
    const gate = ctx.createGain();
    src.connect(gate);
    gate.connect(bedFilter);
    const a = Math.max(from, g.from);
    const b = Math.min(total, g.to);
    gate.gain.setValueAtTime(a > from ? 0 : 1, t0 + a);
    if (a > from) gate.gain.linearRampToValueAtTime(1, t0 + a + XF);
    if (b < total) {
      gate.gain.setValueAtTime(1, t0 + b);
      gate.gain.linearRampToValueAtTime(0, t0 + b + XF);
    }
    src.start(t0 + a, a % g.buffer.duration);
    src.stop(t0 + (b < total ? b + XF + 0.02 : total + 0.5));
    srcs.push(src);
    nodes.push(src, gate);
  }
  const src = srcs[0] || { stop() {} };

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
  return { src, srcs, nodes };
}

// Real buffers for bedSegments(): `beds` maps root -> pcm.
export function bedBufferSegments(ctx, timeline, beds, roots, total) {
  if (!beds || !roots || !roots.length) return null;
  const cache = new Map();
  const bufFor = (root) => {
    if (!cache.has(root)) cache.set(root, beds.has(root) ? makeBedBuffer(ctx, beds.get(root)) : null);
    return cache.get(root);
  };
  const segs = bedSegments(timeline, roots, total).map((g) => ({ ...g, buffer: bufFor(g.root) }));
  return segs.every((g) => g.buffer) ? segs : null;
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
  loudnessTrim, swapTime, LOUDNESS_TARGET, ECHO_TAIL, bedSegments, bedBufferSegments,
  fadeValue, scheduleFade, trackEnvelope, wireTrack, buildMasterBus, scheduleBed,
  arcLevelAt, makeBedBuffer, timelinePeaks,
};
