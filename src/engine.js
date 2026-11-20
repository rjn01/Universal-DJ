// Producer audio engine. Decodes a track into an AudioBuffer, runs it through the
// style FX chain, and manages two active slots so we can crossfade to a
// pre-converted next track with no gap.
//
// Pure orchestration pieces are exported separately for Node tests; the concrete
// audio parts need a real Web Audio AudioContext.

import { buildFxChain } from './effects.js';
import { tuneRateForSource } from './playlist.js';

/* ------------------------------------------------------------------ *
 * Pure, testable helpers                                              *
 * ------------------------------------------------------------------ */

// Crossfade curve generator: an equal-power-ish fade-in shape over N samples.
export function crossfadeCurve(n = 128, curve = 'cos') {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1 || 1); // 0..1 (newer fades in)
    out[i] = curve === 'linear' ? t : 0.5 - 0.5 * Math.cos(Math.PI * t);
  }
  return out;
}

// The convex "is this newest side louder" decision: fade-in weight for the
// incoming slot over the last <fade> seconds vs the outgoing slot.
export function fadeWeights(now, changeAt, fade) {
  const elapsed = now - changeAt;
  const k = Math.max(0, Math.min(1, elapsed / fade));
  return { incoming: k, outgoing: 1 - k };
}

export function bufferDuration(buffer) {
  return buffer && buffer.duration ? buffer.duration : 0;
}

// Compose a playback bundle from a decoded AudioBuffer and its analysis.
export function makeBundle({ buffer, source={}, bpm=0, key='N', styleName='techno', params=null, title='', artist='' }) {
  const styleTempo = params?.tempo ?? 128;
  const rate = tuneRateForSource(bpm, styleTempo);
  return {
    buffer,
    rate,
    sourceBpm: bpm,
    effectiveBpm: Math.round((bpm || styleTempo) * (bpm ? rate : 1)),
    key,
    styleName,
    params,
    title,
    artist,
    duration: bufferDuration(buffer),
  };
}

/* ------------------------------------------------------------------ *
 * Engine (AudioContext back end)                                      *
 * ------------------------------------------------------------------ */

export class ProducerEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.master = null;

    this.slots = new Map(); // key -> { key, path, gain, source, startedAt }
    this.activeKey = null;
    this.loop = false;
    this.crossfade = true;
    this.fade = 1.2;
    this.data = new Uint8Array(0);
    this.timeData = new Uint8Array(0);
    this.onended = null;
    this.onstate = null;
  }

  static async create() {
    return new ProducerEngine();
  }

  // The AudioContext is only created inside a user gesture (first interaction),
  // so the browser never blocks it and no "prevented from starting" warning
  // is emitted. Returns the (shared) context.
  ensureCtx() {
    if (this.ctx) return this.ctx;
    const win = typeof window !== 'undefined' ? window : globalThis;
    const AC = win.AudioContext || win.webkitAudioContext;
    if (!AC) throw new Error('Web Audio not supported');
    this.ctx = new AC();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.82;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.analyser.connect(this.master);
    this.master.connect(this.ctx.destination);
    this.data = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
    return this.ctx;
  }

  resume() {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  // Decode a resolved source into an AudioBuffer.
  async decode({ kind, subject } = {}) {
    if (subject == null) throw new Error(`decode: no audio payload (kind=${kind})`);
    const ctx = this.ensureCtx();
    if (kind === 'blob') {
      const ab = await subject.arrayBuffer();
      return ctx.decodeAudioData(ab);
    }
    // kind === 'pcm' -> synth descriptor {sr, left, right}
    const { sr, left, right } = subject;
    const buf = ctx.createBuffer(2, left.length, sr);
    buf.copyToChannel(left, 0);
    buf.copyToChannel(right, 1);
    return buf;
  }

  disposeSlot(key) {
    const s = this.slots.get(key);
    if (!s) return;
    try { s.source.stop(); } catch {}
    try { s.path.drop(); } catch {}
    try { s.gain.disconnect(); } catch {}
    this.slots.delete(key);
  }

  clear() {
    for (const k of [...this.slots.keys()]) this.disposeSlot(k);
    this.activeKey = null;
  }

  // Begin playback of a bundle (optionally crossfading out of an existing one).
  start(bundle) {
    const ctx = this.ensureCtx();
    const key = bundle.key || `k${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const prev = this.activeKey ? this.slots.get(this.activeKey) : null;

    const src = ctx.createBufferSource();
    src.buffer = bundle.buffer;
    src.playbackRate.value = bundle.rate;

    const gain = ctx.createGain();
    const path = buildFxChain(ctx, bundle.params || {}, bundle.effectiveBpm || bundle.sourceBpm, this.analyser);
    src.connect(path.input);
    path.output.connect(gain);
    gain.connect(this.analyser);

    // loop / end wiring
    src.loop = this.loop;
    src.onended = () => {
      const still = this.slots.get(key);
      if (!still) return;
      // if never crossfaded-out (still active), treat as ended -> advance
      if (key === this.activeKey) {
        this.markEnded(key);
      }
    };

    this.slots.set(key, { key, src, path, gain, startedAt: ctx.currentTime, bundle });
    this.activeKey = key;

    const now = ctx.currentTime;
    if (prev && prev !== this.slots.get(key)) {
      if (!this.crossfade) {
        // hard cut: kill old slot instantly
        try { prev.src.stop(); } catch {}
        try { prev.path.drop(); } catch {}
        try { prev.gain.disconnect(); } catch {}
        this.slots.delete(prev.key);
        gain.gain.value = 0;
        gain.gain.linearRampToValueAtTime(0.9, now + 0.04);
      } else {
        // crossfade: ramp down old, ramp up new
        const t0 = now + 0.02;
        prev.gain.gain.linearRampToValueAtTime(0, t0 + this.fade);
        gain.gain.value = 0;
        gain.gain.linearRampToValueAtTime(0.9, t0 + this.fade);
        setTimeout(() => {
          try { prev.src.stop(); } catch {}
          this.slots.delete(prev.key);
        }, (this.fade + 0.15) * 1000);
      }
    } else {
      gain.gain.value = 0;
      gain.gain.linearRampToValueAtTime(0.9, now + 0.04);
    }

    src.start(now + 0.03);
    this.notify('playing', bundle);
    return key;
  }

  markEnded(key) {
    this.disposeSlot(key);
    this.activeKey = null;
    this.notify('ended', { key });
  }

  notify(type, payload) {
    if (this.onstate) this.onstate({ type, payload });
  }

  stop() {
    this.clear();
    this.notify('stopped', {});
  }

  pause() {
    if (!this.ctx) return;
    if (this.ctx.state === 'running') this.ctx.suspend();
  }

  togglePause() {
    if (!this.ctx) return false;
    if (this.ctx.state === 'running') { this.ctx.suspend(); return true; }
    if (this.ctx.state === 'suspended') { this.ctx.resume(); return false; }
    return false;
  }

  resumePlayback() {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setLoop(on) {
    this.loop = !!on;
    if (!this.ctx) return;
    for (const s of this.slots.values()) s.src.loop = this.loop;
  }

  seekGuard(){ return { current: this.ctx ? this.ctx.currentTime : 0 }; }

  // Live-reshape the active slot's FX by re-applying params.
  updateParams(params) {
    for (const s of this.slots.values()) s.path.update(params);
  }

  // Pull analyser data for the visualiser. Returns { spectrum, time }.
  // Never creates the AudioContext (called every animation frame).
  visual() {
    if (!this.ctx) return { spectrum: this.data, time: this.timeData, bins: 0 };
    this.analyser.getByteFrequencyData(this.data);
    this.analyser.getByteTimeDomainData(this.timeData);
    return { spectrum: this.data, time: this.timeData, bins: this.analyser.frequencyBinCount };
  }

  // Playback progress of the current active slot: [elapsedSec, durationSec].
  progress() {
    if (!this.ctx) return [0, 0];
    const s = this.activeKey ? this.slots.get(this.activeKey) : null;
    if (!s) return [0, 0];
    const elapsed = Math.max(0, this.ctx.currentTime - (s.startedAt + 0.03));
    return [elapsed, s.bundle.duration || 0];
  }
}

export default ProducerEngine;