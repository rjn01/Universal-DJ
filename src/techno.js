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
  metal: {
    label: 'Metal',
    kick: { f0: 230, f1: 62, pitchTau: 0.01, decay: 16, click: 0.75 },
    hat: { decay: 38, hp: 0.7 },
    open: { decay: 6, hp: 0.62 },
    clap: { decay: 20 },
    snare: { tone: 196, decay: 15, body: 0.55 },
    chug: { drive: 7, decay: 9, level: 0.5 },
    bass: { cut: 0.4, decay: 10, sub: 0.45 },
    rumble: 0.08,
    drive: 1.7,
  },
};

export const KIT_NAMES = Object.keys(KITS);

// Grooves turn the same synth voices into different genres. 'four' is the
// original techno pattern and stays byte-for-byte identical.
export const GROOVES = ['four', 'house', 'metal', 'rock', 'halftime', 'breaks', 'sparse'];

const DEFAULT_SNARE = { tone: 180, decay: 18, body: 0.4 };
const DEFAULT_CHUG = { drive: 5, decay: 10, level: 0.42 };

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
export function buildPattern({ bars = 8, energy = 0.6, seed = 1, root = 55, groove = 'four' } = {}) {
  if (groove && groove !== 'four' && GROOVE_BUILDERS[groove]) {
    const events = GROOVE_BUILDERS[groove]({ bars, L: layerPlan(energy), rng: mulberry32((seed | 0) + 7), root });
    events.sort((a, b) => a.step - b.step);
    return events;
  }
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
 * Genre grooves                                                       *
 * ------------------------------------------------------------------ */

const note = (root, degree, oct = 0) => root * Math.pow(2, (degree + oct * 12) / 12);
const pickDegree = (rng) => MINOR[Math.floor(rng() * MINOR.length)];

const GROOVE_BUILDERS = {
  // four-on-the-floor, offbeat open hats, offbeat bass: the house bounce
  house({ bars, L, rng, root }) {
    const ev = [];
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 16;
      const degree = bar % 4 === 3 ? 5 : 0;
      for (let b = 0; b < 4; b++) {
        const step = base + b * 4;
        ev.push({ step, type: 'kick', vel: 0.85 + rng() * 0.1 });
        if (L.clap && (b === 1 || b === 3)) ev.push({ step, type: 'clap', vel: 0.6 + rng() * 0.2 });
        if (L.hat) ev.push({ step: step + 2, type: 'open', vel: 0.38 + rng() * 0.18 });
        if (L.bass) ev.push({ step: step + 2, type: 'bass', vel: 0.55, freq: note(root, degree) });
      }
      if (L.open) for (let s = 1; s < 16; s += 2) ev.push({ step: base + s, type: 'hat', vel: 0.1 + rng() * 0.1 });
      if (L.stab && bar % 2 === 1) ev.push({ step: base + 10, type: 'stab', vel: 0.35, freq: note(root, pickDegree(rng), 2) });
      if (L.crash && bar % 8 === 0) ev.push({ step: base, type: 'crash', vel: 0.45 });
    }
    return ev;
  },

  // double-kick, backbeat snare, palm-muted power-chord chugs
  metal({ bars, L, rng, root }) {
    const ev = [];
    const kickEvery = L.e >= 0.5 ? 1 : 2;            // 16ths at peak, 8ths otherwise
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 16;
      const riff = [0, 0, 3, 5][bar % 4];             // a simple four-bar riff
      for (let s = 0; s < 16; s += kickEvery) {
        if (s === 4 || s === 12) continue;            // leave room for the snare
        ev.push({ step: base + s, type: 'kick', vel: (s % 4 === 0 ? 0.95 : 0.78) + rng() * 0.05 });
      }
      ev.push({ step: base + 4, type: 'snare', vel: 0.9 + rng() * 0.08 });
      ev.push({ step: base + 12, type: 'snare', vel: 0.9 + rng() * 0.08 });
      if (L.hat) for (let s = 0; s < 16; s += 2) ev.push({ step: base + s, type: L.ride ? 'ride' : 'hat', vel: 0.3 + rng() * 0.15 });
      if (L.bass) {
        for (let s = 0; s < 16; s += 2) {
          if (rng() < 0.12) continue;
          ev.push({ step: base + s, type: 'chug', vel: 0.75 + rng() * 0.2, freq: note(root, riff) });
        }
      }
      if ((L.crash || L.clap) && bar % 4 === 0) ev.push({ step: base, type: 'crash', vel: 0.6 });
    }
    return ev;
  },

  // straight rock beat: kick 1 & 3 (+ the "and" of 3), snare 2 & 4, 8th hats
  rock({ bars, L, rng, root }) {
    const ev = [];
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 16;
      ev.push({ step: base, type: 'kick', vel: 0.92 });
      ev.push({ step: base + 8, type: 'kick', vel: 0.88 });
      if (rng() < 0.6) ev.push({ step: base + 10, type: 'kick', vel: 0.7 });
      ev.push({ step: base + 4, type: 'snare', vel: 0.85 });
      ev.push({ step: base + 12, type: 'snare', vel: 0.88 });
      if (L.hat) for (let s = 0; s < 16; s += 2) ev.push({ step: base + s, type: L.ride ? 'ride' : 'hat', vel: 0.28 + rng() * 0.14 });
      if (L.open) for (let s = 0; s < 16; s += 2) ev.push({ step: base + s, type: 'chug', vel: 0.55 + rng() * 0.15, freq: note(root, [0, 0, 5, 3][bar % 4]) });
      if (L.crash && bar % 4 === 0) ev.push({ step: base, type: 'crash', vel: 0.55 });
    }
    return ev;
  },

  // dubstep half-time: kick on 1, snare on 3, wobbling sub
  halftime({ bars, L, rng, root }) {
    const ev = [];
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 16;
      ev.push({ step: base, type: 'kick', vel: 0.98 });
      if (rng() < 0.5) ev.push({ step: base + 10, type: 'kick', vel: 0.8 });
      ev.push({ step: base + 8, type: 'snare', vel: 0.95 });
      if (L.hat) for (let s = 2; s < 16; s += 4) ev.push({ step: base + s, type: 'hat', vel: 0.2 + rng() * 0.15 });
      if (L.bass) {
        ev.push({ step: base, type: 'wob', vel: 0.8, freq: note(root, 0), beats: 2, rate: L.e > 0.7 ? 4 : 2 });
        ev.push({ step: base + 8, type: 'wob', vel: 0.75, freq: note(root, pickDegree(rng)), beats: 2, rate: L.e > 0.8 ? 6 : 3 });
      }
      if (L.crash && bar % 4 === 0) ev.push({ step: base, type: 'crash', vel: 0.5 });
    }
    return ev;
  },

  // two-step breakbeat: drum & bass at 174, electro at 128
  breaks({ bars, L, rng, root }) {
    const ev = [];
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 16;
      ev.push({ step: base, type: 'kick', vel: 0.95 });
      ev.push({ step: base + 10, type: 'kick', vel: 0.85 });
      ev.push({ step: base + 4, type: 'snare', vel: 0.92 });
      ev.push({ step: base + 12, type: 'snare', vel: 0.92 });
      if (L.clap) {
        ev.push({ step: base + 7, type: 'snare', vel: 0.25 });
        if (rng() < 0.5) ev.push({ step: base + 14, type: 'snare', vel: 0.22 });
      }
      if (L.hat) for (let s = 0; s < 16; s += 2) ev.push({ step: base + s, type: 'hat', vel: 0.2 + rng() * 0.18 });
      if (L.bass) ev.push({ step: base, type: 'wob', vel: 0.7, freq: note(root, bar % 2 ? pickDegree(rng) : 0), beats: 3, rate: 0.5 });
      if (L.crash && bar % 8 === 0) ev.push({ step: base, type: 'crash', vel: 0.5 });
    }
    return ev;
  },

  // ambient: a heartbeat kick, rumble and slow chords
  sparse({ bars, L, rng, root }) {
    const ev = [];
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 16;
      if (L.e > 0.25) ev.push({ step: base, type: 'kick', vel: 0.55 });
      if (L.e > 0.6) ev.push({ step: base + 8, type: 'kick', vel: 0.45 });
      if (L.hat && bar % 2 === 1) ev.push({ step: base + 6, type: 'hat', vel: 0.12 });
      ev.push({ step: base, type: 'stab', vel: 0.3, freq: note(root, pickDegree(rng), 2) });
      ev.push({ step: base + 8, type: 'stab', vel: 0.22, freq: note(root, pickDegree(rng), 2) });
    }
    return ev;
  },
};

function renderSnare(L, R, sr, start, vel, kit, rng) {
  const sn = kit.snare || DEFAULT_SNARE;
  const len = Math.min(L.length - start, Math.floor(sr * 0.3));
  let lp = 0;
  const a = 1 - Math.exp((-TAU * 6000) / sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const white = rng() * 2 - 1;
    lp += a * (white - lp);
    const noise = (white - lp * 0.3) * Math.exp(-t * sn.decay);
    const tone = Math.sin(TAU * sn.tone * t) * Math.exp(-t * 30) * sn.body;
    addTo(L, R, start + i, 0.04, (noise * 0.55 + tone) * vel * 0.6);
  }
}

// Palm-muted power chord: root + fifth + octave, saw, hard clipped.
function renderChug(L, R, sr, start, vel, freq, kit, stepSec) {
  const ch = kit.chug || DEFAULT_CHUG;
  const len = Math.min(L.length - start, Math.floor(sr * Math.min(0.2, stepSec * 1.9)));
  let f = freq;
  while (f < 70) f *= 2;
  const voices = [f, f * 1.4983, f * 2];
  let lp = 0;
  const cut = 1 - Math.exp((-TAU * 1800) / sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let s = 0;
    for (let v = 0; v < voices.length; v++) {
      const ph = (voices[v] * (1 + v * 0.002) * t) % 1;
      s += 2 * ph - 1;
    }
    s = Math.tanh(s * ch.drive) * 0.7;
    lp += cut * (s - lp);
    const env = Math.exp(-t * ch.decay) * (i < 40 ? i / 40 : 1);
    const out = lp * env * vel * ch.level;
    // a touch of width: guitars are double-tracked
    if (start + i < L.length) {
      L[start + i] += out * 1.05;
      R[start + i] += out * 0.95;
    }
  }
}

// Wobble bass: saw + sub through a lowpass that an LFO sweeps.
function renderWob(L, R, sr, start, vel, freq, beats, rate, beatSec) {
  const len = Math.min(L.length - start, Math.floor(sr * beats * beatSec * 0.96));
  let lp = 0;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    phase += freq / sr;
    const saw = 2 * (phase - Math.floor(phase + 0.5));
    const sub = Math.sin(TAU * phase);
    const lfo = 0.5 - 0.5 * Math.cos(TAU * (rate / beatSec) * t);
    const cut = 0.02 + 0.3 * lfo;
    lp += cut * (saw - lp);
    const env = Math.min(1, i / 200) * Math.min(1, (len - i) / 400);
    addTo(L, R, start + i, 0, (Math.tanh(lp * 2.2) * 0.45 + sub * 0.5) * env * vel * 0.55);
  }
}

/* ------------------------------------------------------------------ *
 * Render                                                              *
 * ------------------------------------------------------------------ */

export function bedDuration(bpm, bars) {
  return (bars * 4 * 60) / (bpm || 140);
}

export function renderBed({
  sr = 44100, bpm = 140, bars = 8, energy = 0.6, kit = 'warehouse', seed = 1, root = 55, groove = 'four',
} = {}) {
  const dur = bedDuration(bpm, bars);
  const frames = Math.max(1, Math.round(dur * sr));
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);
  const events = buildPattern({ bars, energy, seed, root, groove });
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
      case 'snare':
        renderSnare(L, R, sr, start, ev.vel, K, rng);
        break;
      case 'chug':
        renderChug(L, R, sr, start, ev.vel, ev.freq, K, stepSec);
        break;
      case 'wob':
        renderWob(L, R, sr, start, ev.vel, ev.freq, ev.beats || 2, ev.rate || 2, stepSec * 4);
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

  return { sr, dur, bpm, bars, energy, kit, groove, left: L, right: R, peak };
}

export default { KITS, KIT_NAMES, GROOVES, layerPlan, buildPattern, renderBed, bedDuration };
