// The techno generator. Not samples, not a model: a drum machine + bassline
// synthesised from scratch in plain JS, deterministic per seed.
//
// Why synth instead of sample packs? Licence safety (every "free" sample pack
// has a paragraph of maybes) and zero megabytes of downloads. A 909 kick is a
// sine wave with a pitch envelope — we can do that ourselves.
//
// Output matches the producer engine's `decode({ kind: 'pcm', subject })`
// shape: { sr, dur, bpm, left, right }.

import { mulberry32 } from './synth.js';

export const KITS = {
  warehouse: {
    label: 'Warehouse',
    kick: { f0: 165, f1: 46, pitchTau: 0.028, decay: 7.0, click: 0.28 },
    hat: { decay: 46, hp: 0.62 },
    open: { decay: 8, hp: 0.55 },
    clap: { decay: 26 },
    bass: { cut: 0.18, decay: 12, sub: 0.55 },
    rumble: 0.6,
    drive: 1.15,
  },
  hard: {
    label: 'Hard',
    kick: { f0: 190, f1: 52, pitchTau: 0.018, decay: 9.5, click: 0.55 },
    hat: { decay: 26, hp: 0.68 },
    open: { decay: 5, hp: 0.6 },
    clap: { decay: 18 },
    bass: { cut: 0.34, decay: 9, sub: 0.75 },
    rumble: 0.35,
    drive: 2.1,
  },
  minimal: {
    label: 'Minimal',
    kick: { f0: 140, f1: 42, pitchTau: 0.04, decay: 6.0, click: 0.14 },
    hat: { decay: 60, hp: 0.5 },
    open: { decay: 11, hp: 0.45 },
    clap: { decay: 34 },
    bass: { cut: 0.12, decay: 16, sub: 0.7 },
    rumble: 0.8,
    drive: 0.9,
  },
  melodic: {
    label: 'Melodic',
    kick: { f0: 150, f1: 44, pitchTau: 0.032, decay: 7.5, click: 0.22 },
    hat: { decay: 50, hp: 0.58 },
    open: { decay: 9, hp: 0.5 },
    clap: { decay: 28 },
    bass: { cut: 0.16, decay: 14, sub: 0.6 },
    rumble: 0.7,
    drive: 1.0,
  },
};

export const KIT_NAMES = Object.keys(KITS);

// Which layers belong at this energy level? 0 = intro, 1 = peak.
export function layerPlan(energy) {
  const e = Math.max(0, Math.min(1, energy));
  return {
    kick: true,
    rumble: e > 0.05,
    hat: e > 0.16,
    bass: e > 0.3,
    clap: e > 0.4,
    open: e > 0.5,
    stab: e > 0.58,
    ride: e > 0.72,
    crash: e > 0.84,
    e,
  };
}

const MINOR = [0, 3, 5, 7, 10];       // minor pentatonic — safe under anything
const BASS_OCT = 0;                    // bass sits at the root octave (55–100 Hz)

// Build a pattern of events. 16 steps per bar, 4 beats per bar.
export function buildPattern({ bars = 8, energy = 0.6, seed = 1, root = 55 } = {}) {
  const L = layerPlan(energy);
  const rng = mulberry32((seed | 0) + 7);
  const events = [];
  const steps = bars * 16;

  for (let bar = 0; bar < bars; bar++) {
    const base = bar * 16;

    for (let b = 0; b < 4; b++) {
      const step = base + b * 4;
      events.push({ step, type: 'kick', vel: 0.9 + rng() * 0.1 });

      if (L.clap && (b === 1 || b === 3)) {
        events.push({ step, type: 'clap', vel: 0.75 + rng() * 0.2 });
      }
      if (L.open) events.push({ step: step + 2, type: 'open', vel: 0.5 + rng() * 0.22 });
      if (L.ride) events.push({ step: step + 2, type: 'ride', vel: 0.22 + rng() * 0.12 });
      if (L.crash && bar % 8 === 0 && b === 0) events.push({ step, type: 'crash', vel: 0.55 });
    }

    if (L.hat) {
      for (let s = 1; s < 16; s += 2) {
        events.push({ step: base + s, type: 'hat', vel: 0.16 + rng() * 0.2 });
      }
    }

    if (L.bass) {
      // rolling 16ths, skipping the kick steps (sidechain gap implied)
      for (let s = 0; s < 16; s++) {
        if (s % 4 === 0) continue;
        if (rng() < 0.18) continue;
        const degree = MINOR[Math.floor(rng() * MINOR.length)];
        events.push({
          step: base + s,
          type: 'bass',
          vel: 0.42 + rng() * 0.3,
          freq: root * Math.pow(2, (degree + BASS_OCT) / 12),
        });
      }
    }

    if (L.stab && bar % 4 === 3 && rng() < 0.8) {
      const degree = MINOR[Math.floor(rng() * MINOR.length)];
      events.push({
        step: base + 14, type: 'stab', vel: 0.4,
        freq: root * Math.pow(2, (degree + 24) / 12),
      });
    }
  }

  events.sort((a, b) => a.step - b.step);
  return events;
}

/* ------------------------------------------------------------------ *
 * Synthesis                                                           *
 * ------------------------------------------------------------------ */

const TAU = Math.PI * 2;

function addTo(L, R, start, pan, sample) {
  const i = start;
  if (i < 0 || i >= L.length) return;
  const l = 0.5 + pan * 0.5;
  const r = 0.5 - pan * 0.5;
  L[i] += sample * (0.6 + l * 0.6);
  R[i] += sample * (0.6 + r * 0.6);
}

function softClip(x, k) {
  return Math.tanh(x * k) / Math.tanh(k);
}

function renderKick(L, R, sr, start, vel, kit, rng) {
  const k = kit.kick;
  const len = Math.min(L.length - start, Math.floor(sr * 0.6));
  if (len <= 0) return;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = k.f1 + (k.f0 - k.f1) * Math.exp(-t / k.pitchTau);
    phase += (TAU * f) / sr;
    const amp = Math.exp(-t * k.decay);
    const click = i < 90 ? (rng() * 2 - 1) * k.click * (1 - i / 90) : 0;
    const s = (Math.sin(phase) * amp + click) * vel;
    addTo(L, R, start + i, 0, s);
  }
}

function renderNoise(L, R, sr, start, vel, { decay, hp }, pan, rng) {
  const len = Math.min(L.length - start, Math.floor(sr * 0.35));
  let lp = 0;
  const a = 1 - Math.exp((-TAU * 9000) / sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const white = rng() * 2 - 1;
    lp += a * (white - lp);
    const hi = white - lp * hp;
    const s = hi * Math.exp(-t * decay) * vel * 0.5;
    addTo(L, R, start + i, pan, s);
  }
}

function renderClap(L, R, sr, start, vel, kit, rng) {
  const len = Math.min(L.length - start, Math.floor(sr * 0.4));
  let lp = 0;
  const a = 1 - Math.exp((-TAU * 2000) / sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const burst = t < 0.035 ? (Math.sin(t * 400) > -0.4 ? 1 : 0.2) : 1;
    const white = rng() * 2 - 1;
    lp += a * (white - lp);
    const s = (white - lp * 0.5) * Math.exp(-t * kit.clap.decay) * burst * vel * 0.4;
    addTo(L, R, start + i, 0.05, s);
  }
}

function renderBass(L, R, sr, start, vel, freq, kit, barSec) {
  const len = Math.min(L.length - start, Math.floor(sr * 0.16));
  const cut = kit.bass.cut;
  let lp = 0;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    phase += freq / sr;
    const saw = 2 * (phase - Math.floor(phase + 0.5));
    const sub = Math.sin(TAU * phase);
    lp += cut * (saw - lp);
    const env = Math.exp(-t * kit.bass.decay);
    const s = (lp * 0.5 + sub * kit.bass.sub) * env * vel * 0.55;
    addTo(L, R, start + i, 0, s);
  }
}

function renderStab(L, R, sr, start, vel, freq, kit, rng) {
  const len = Math.min(L.length - start, Math.floor(sr * 0.5));
  const cut = Math.max(0.05, kit.bass.cut);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let s = 0;
    for (const det of [1, 1.005, 0.995]) s += Math.sin(TAU * freq * det * t);
    s /= 3;
    lp += cut * (s - lp);
    const env = Math.exp(-t * 6) * vel * 0.4;
    addTo(L, R, start + i, (rng() - 0.5) * 0.5, lp * env);
  }
}

function renderRumble(L, R, sr, start, vel, kit) {
  const len = Math.min(L.length - start, Math.floor(sr * 0.7));
  let lp = 0;
  let phase = 0;
  const a = 1 - Math.exp((-TAU * 90) / sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    phase += 48 / sr;
    const env = Math.exp(-t * 3.4) * kit.rumble;
    const noise = Math.sin(TAU * phase) * 0.6 + (Math.sin(TAU * phase * 3.01) * 0.2);
    lp += a * (noise - lp);
    addTo(L, R, start + i, 0, lp * env * vel * 0.5);
  }
}

/* ------------------------------------------------------------------ *
 * Render                                                              *
 * ------------------------------------------------------------------ */

export function bedDuration(bpm, bars) {
  return (bars * 4 * 60) / (bpm || 140);
}

export function renderBed({
  sr = 44100, bpm = 140, bars = 8, energy = 0.6, kit = 'warehouse', seed = 1, root = 55,
} = {}) {
  const dur = bedDuration(bpm, bars);
  const frames = Math.max(1, Math.round(dur * sr));
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  const events = buildPattern({ bars, energy, seed, root });
  const K = KITS[kit] || KITS.warehouse;
  const rng = mulberry32((seed | 0) + 991);
  const stepSec = dur / (bars * 16);
  const barSec = dur / bars;
  const layers = layerPlan(energy);

  for (const ev of events) {
    const start = Math.round(ev.step * stepSec * sr);
    switch (ev.type) {
      case 'kick':
        renderKick(L, R, sr, start, ev.vel, K, rng);
        if (layers.rumble) renderRumble(L, R, sr, start, ev.vel, K);
        break;
      case 'hat':
        renderNoise(L, R, sr, start, ev.vel, K.hat, -0.25, rng);
        break;
      case 'open':
        renderNoise(L, R, sr, start, ev.vel, K.open, 0.25, rng);
        break;
      case 'ride':
        renderNoise(L, R, sr, start, ev.vel, { decay: 18, hp: 0.4 }, 0.45, rng);
        break;
      case 'crash':
        renderNoise(L, R, sr, start, ev.vel, { decay: 4, hp: 0.35 }, -0.4, rng);
        break;
      case 'clap':
        renderClap(L, R, sr, start, ev.vel, K, rng);
        break;
      case 'bass':
        renderBass(L, R, sr, start, ev.vel, ev.freq, K, barSec);
        break;
      case 'stab':
        renderStab(L, R, sr, start, ev.vel, ev.freq, K, rng);
        break;
      default:
        break;
    }
  }

  // gentle drive + normalise so the bed always sits at a usable level
  const drive = K.drive;
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    L[i] = softClip(L[i], drive);
    R[i] = softClip(R[i], drive);
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
  }
  // Keep the energy arc audible: a peak-time bed is louder than an intro bed.
  const targetPeak = 0.52 + 0.4 * Math.max(0, Math.min(1, energy));
  const gain = peak > 0 ? targetPeak / peak : 1;
  for (let i = 0; i < frames; i++) {
    L[i] *= gain;
    R[i] *= gain;
  }

  return { sr, dur, bpm, bars, energy, kit, left: L, right: R, peak };
}

export default { KITS, KIT_NAMES, layerPlan, buildPattern, renderBed, bedDuration };
