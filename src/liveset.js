// LIVE engine for long sets.
//
// A one-hour set rendered into one AudioBuffer would need ~1.3 GB of RAM. So
// long sets are never rendered: each song streams from its own compressed
// file (a blob: URL — the bytes already sit in memory, only ~5 MB per song)
// through a MediaElementAudioSourceNode, into the same mixing desk the offline
// renderer uses. Only the songs that are audible right now are decoding.
//
// The API mirrors SetPlayer, so the UI does not care which engine is running.

import {
  buildMasterBus, scheduleBed, wireTrack, trackEnvelope, makeBedBuffer, bedBufferSegments,
} from './mixgraph.js';

const LOOKAHEAD = 8;      // seconds: open + buffer the next song this early
const TICK_MS = 200;

// Pure: which items should be alive at set time `t`? Unit-tested.
export function activeItems(timeline, t, lookahead = LOOKAHEAD) {
  return timeline.items.filter((it) => it.start - lookahead <= t && it.start + it.dur > t);
}

// Pure: where inside the source file playback should be at set time `t`.
export function sourceOffset(item, t, inSec = 0) {
  const rate = item.track.warp || 1;
  return inSec + Math.max(0, t - item.start) * rate;
}

// Media elements start late by a variable 20–150 ms. A voice is started a
// little early behind a closed gate, then kept on the set clock: small drift is
// pulled in with a tiny pitch-fader nudge, large drift is a seek.
export const PREROLL = 0.35;
export const DRIFT_OK = 0.02;      // under this: leave it alone
export const DRIFT_SEEK = 0.25;    // over this: jump
export const NUDGE_MAX = 0.02;     // at most ±2 % speed while catching up

export function driftCorrection(expected, actual, rate) {
  const err = actual - expected;   // > 0: the song is ahead of the set
  if (!Number.isFinite(err)) return { action: 'ok', rate };
  if (Math.abs(err) >= DRIFT_SEEK) return { action: 'seek', to: expected, rate };
  if (Math.abs(err) <= DRIFT_OK) return { action: 'ok', rate };
  // close the gap over ~1 s, clamped
  const nudge = Math.max(-NUDGE_MAX, Math.min(NUDGE_MAX, -err));
  return { action: 'nudge', rate: rate * (1 + nudge) };
}

export class LiveSet {
  constructor(ctx, { plan, timeline, sources, bedPcm, beds = null, bedRoots = null, style, flip = 0.7 }) {
    this.ctx = ctx;
    this.plan = plan;
    this.timeline = timeline;
    this.sources = sources;        // Map id -> { url, inSec }
    this.style = style || plan.style || 'techno';
    this.flip = flip;
    this.bedBuffer = makeBedBuffer(ctx, bedPcm);
    this.bedSegs = bedBufferSegments(ctx, timeline, beds, bedRoots, timeline.totalSeconds);
    this.beat = 60 / (plan.bpm || 140);

    this.offset = 0;
    this.t0 = 0;
    this.playing = false;
    this.onended = null;
    this.onerror = null;
    this.session = null;

    this.gain = ctx.createGain();
    this.gain.gain.value = 0.95;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.55; // quick enough to see kicks
    this.gain.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    this.data = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
  }

  get duration() { return this.timeline.totalSeconds; }

  get time() {
    if (!this.playing) return this.offset;
    return Math.max(0, Math.min(this.duration, this.ctx.currentTime - this.t0));
  }

  play(from = this.offset) {
    this.teardown();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const start = Math.max(0, Math.min(this.duration - 0.05, from));
    this.offset = start;
    this.t0 = this.ctx.currentTime + 0.12 - start;
    this.playing = true;

    const bus = buildMasterBus(this.ctx, { style: this.style, flip: this.flip, bpm: this.plan.bpm || 140 });
    bus.output.connect(this.gain);
    const session = { bus, voices: new Map(), bed: null, timer: 0, from: start };
    this.session = session;

    if (this.bedBuffer) {
      session.bed = scheduleBed(this.ctx, bus.bedBus, this.bedBuffer, this.timeline, {
        t0: this.t0, from: start, total: this.duration, segments: this.bedSegs,
      });
    }
    this.tick();
    session.timer = setInterval(() => this.tick(), TICK_MS);
    return true;
  }

  tick() {
    const s = this.session;
    if (!s) return;
    const t = this.time;
    if (t >= this.duration - 0.02) {
      this.teardown();
      this.playing = false;
      this.offset = this.duration;
      if (this.onended) this.onended();
      return;
    }
    const wanted = new Set();
    for (const item of activeItems(this.timeline, t)) {
      wanted.add(item.index);
      if (!s.voices.has(item.index)) this.spawn(item, s);
    }
    for (const [index, voice] of s.voices) {
      if (!wanted.has(index) && t > voice.end + 0.5 + voice.tail) this.kill(voice, s, index);
      else this.keepInTime(voice, t);
    }
  }

  keepInTime(voice, t) {
    const { el, item, inSec, rate } = voice;
    if (!item || el.paused || el.seeking || t < item.start || t > voice.end) return;
    const fix = driftCorrection(sourceOffset(item, t, inSec), el.currentTime, rate);
    if (fix.action === 'seek') { el.currentTime = fix.to; el.playbackRate = rate; }
    else el.playbackRate = fix.rate;
  }

  spawn(item, s) {
    const src = this.sources.get(item.track.id);
    if (!src || !src.url) return;
    const ctx = this.ctx;
    const prev = item.index > 0 ? this.timeline.items[item.index - 1] : null;
    item.playDur = item.dur;
    const env = trackEnvelope(item, prev);

    const el = new Audio();
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.preservesPitch = false;       // a DJ pitch fader, not a time-stretch
    el.mozPreservesPitch = false;
    el.webkitPreservesPitch = false;
    el.src = src.url;
    const rate = Math.max(0.5, Math.min(2.2, item.track.warp || 1));

    const node = ctx.createMediaElementSource(el);
    const at = this.t0 + item.start;
    const strip = wireTrack(ctx, { at, env, beat: this.beat, now: ctx.currentTime });
    // closed until the song's slot, so the pre-roll is never heard
    const gate = ctx.createGain();
    gate.gain.value = 0;
    gate.gain.setValueAtTime(at <= ctx.currentTime ? 1 : 0, ctx.currentTime);
    if (at > ctx.currentTime) gate.gain.setValueAtTime(1, at);
    node.connect(gate);
    gate.connect(strip.input);
    strip.output.connect(s.bus.songBus);
    strip.nodes.push(gate);

    const voice = {
      el, node, strip, item, rate, inSec: src.inSec || 0,
      end: item.start + env.playDur, tail: env.tail || 0, timers: [],
    };
    s.voices.set(item.index, voice);

    const begin = () => {
      if (this.session !== s) return;
      el.playbackRate = rate;
      // start a pre-roll early (gate closed), so element start-up latency is
      // spent before the slot; keepInTime() then holds it on the set clock
      const nowSet = ctx.currentTime - this.t0;
      const inSec = src.inSec || 0;
      const roll = Math.min(PREROLL, inSec / rate);
      const startSet = Math.max(item.start - roll, nowSet);
      el.currentTime = Math.max(0, inSec + (startSet - item.start) * rate);
      const wait = (this.t0 + startSet - ctx.currentTime) * 1000;
      voice.timers.push(setTimeout(() => {
        if (this.session !== s) return;
        el.play().catch((err) => { if (this.onerror) this.onerror(err, item); });
      }, Math.max(0, wait)));
      const stopIn = (this.t0 + voice.end - ctx.currentTime) * 1000;
      voice.timers.push(setTimeout(() => { try { el.pause(); } catch { /* ignore */ } }, Math.max(0, stopIn) + 60));
    };
    if (el.readyState >= 2) begin();
    else el.addEventListener('loadedmetadata', begin, { once: true });
    el.addEventListener('error', () => { if (this.onerror) this.onerror(el.error, item); }, { once: true });
  }

  kill(voice, s, index) {
    voice.timers.forEach(clearTimeout);
    try { voice.el.pause(); } catch { /* ignore */ }
    try { voice.node.disconnect(); } catch { /* ignore */ }
    for (const n of voice.strip.nodes) { try { n.disconnect(); } catch { /* ignore */ } }
    try { voice.el.removeAttribute('src'); voice.el.load(); } catch { /* ignore */ }
    s.voices.delete(index);
  }

  teardown() {
    const s = this.session;
    if (!s) return;
    this.session = null;
    clearInterval(s.timer);
    for (const [index, voice] of s.voices) this.kill(voice, s, index);
    if (s.bed) {
      for (const x of s.bed.srcs || [s.bed.src]) { try { x.stop(); } catch { /* ignore */ } }
      for (const n of s.bed.nodes) { try { n.disconnect(); } catch { /* ignore */ } }
    }
    s.bus.drop();
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.time;
    this.teardown();
    this.playing = false;
  }

  toggle() {
    if (this.playing) { this.pause(); return false; }
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    return this.play();
  }

  seek(seconds) {
    const target = Math.max(0, Math.min(this.duration, seconds));
    if (this.playing) this.play(target);
    else this.offset = target;
  }

  stop() {
    this.teardown();
    this.playing = false;
    this.offset = 0;
  }

  // release blob URLs when a new set replaces this one
  dispose() {
    this.stop();
    for (const src of this.sources.values()) {
      if (src.owned && src.url) { try { URL.revokeObjectURL(src.url); } catch { /* ignore */ } }
    }
    try { this.gain.disconnect(); this.analyser.disconnect(); } catch { /* ignore */ }
  }

  visual() {
    this.analyser.getByteFrequencyData(this.data);
    this.analyser.getByteTimeDomainData(this.timeData);
    return { spectrum: this.data, time: this.timeData };
  }

  bass() {
    this.analyser.getByteFrequencyData(this.data);
    // bins 1..6 ≈ 40–260 Hz at 44.1 kHz: kick and sub, without the DC bin.
    // Unclamped 0..1, so the UI can tell a kick from a held bassline.
    let sum = 0;
    const n = Math.min(7, this.data.length);
    for (let i = 1; i < n; i++) sum += this.data[i];
    return sum / ((n - 1) * 255);
  }

  setVolume(v) {
    this.gain.gain.value = Math.max(0, Math.min(1.5, v));
  }
}

export default LiveSet;
