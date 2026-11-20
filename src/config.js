// Style engine definitions. Pure data/config so it can be validated in tests.
// Each style describes how the FX chain should be tuned to "convert" a track into that genre.

export const STYLES = {
  techno: {
    label: 'Techno',
    tempo: 140,
    drive: 1.4,      // waveshaper distortion amount (0 = none, 2 = heavy)
    lowpass: 0.55,   // fraction of nyquist
    highpass: 0.014,
    delay: { time: 'dotted-8th', feedback: 0.32, mix: 0.22 },
    reverb: { size: 0.9, mix: 0.18 },
    wobble: 0,       // LFO wobble depth 0..1
    phaser: 0,       // phaser mix 0..1
    desc: 'Driving 4/4, focused lows, tight delay.',
  },
  house: {
    label: 'House',
    tempo: 124,
    drive: 0.6,
    lowpass: 0.42,
    highpass: 0.012,
    delay: { time: '8th', feedback: 0.28, mix: 0.24 },
    reverb: { size: 0.5, mix: 0.12 },
    wobble: 0.18,
    phaser: 0.1,
    desc: 'Smooth filter, warm swing, subtle groove wobble.',
  },
  metal: {
    label: 'Metal',
    tempo: 168,
    drive: 1.9,
    lowpass: 0.85,
    highpass: 0.05, // cut mud, keep crunch
    delay: { time: '8th', feedback: 0.12, mix: 0.1 },
    reverb: { size: 0.2, mix: 0.05 },
    wobble: 0,
    phaser: 0,
    desc: 'High-gain crunch, bright, aggressive attack.',
  },
  rock: {
    label: 'Rock',
    tempo: 132,
    drive: 0.9,
    lowpass: 0.7,
    highpass: 0.03,
    delay: { time: 'dotted-8th', feedback: 0.18, mix: 0.15 },
    reverb: { size: 0.35, mix: 0.1 },
    wobble: 0,
    phaser: 0,
    desc: 'Balanced overdrive, punchy mids, open highs.',
  },
  dubstep: {
    label: 'Dubstep',
    tempo: 140,
    drive: 1.6,
    lowpass: 0.45,
    highpass: 0.02,
    delay: { time: '16th', feedback: 0.3, mix: 0.18 },
    reverb: { size: 0.6, mix: 0.14 },
    wobble: 1.0,     // heavy LFO filter wobble
    phaser: 0.3,
    desc: 'Bass wobble, heavy side-band, spaced out.',
  },
  ambient: {
    label: 'Ambient',
    tempo: 90,
    drive: 0,
    lowpass: 0.4,
    highpass: 0.01,
    delay: { time: 'dotted-8th', feedback: 0.55, mix: 0.4 },
    reverb: { size: 1.0, mix: 0.6 },
    wobble: 0,
    phaser: 0.15,
    desc: 'Huge space, wash, slow-moving textures.',
  },
  electro: {
    label: 'Electro',
    tempo: 126,
    drive: 0.8,
    lowpass: 0.6,
    highpass: 0.02,
    delay: { time: '8th', feedback: 0.24, mix: 0.2 },
    reverb: { size: 0.5, mix: 0.12 },
    wobble: 0.4,
    phaser: 0.25,
    desc: 'Robotic phaser sheen over cold synth line.',
  },
  hardtechno: {
    label: 'Hard Techno',
    tempo: 150,
    drive: 2.2,      // maximum distortion — hard, clamped, raw
    lowpass: 0.62,
    highpass: 0.02,
    delay: { time: '16th', feedback: 0.5, mix: 0.3 }, // fast bouncing echoes
    reverb: { size: 0.3, mix: 0.12 },
    wobble: 0.85,    // heavy pumping LFO -> "boom boom"
    phaser: 0.2,
    desc: 'Propulsive 150 BPM, max-gain drive and pumping bass for serious boom.',
  },
};

export const STYLE_NAMES = Object.keys(STYLES);

export function getStyle(name) {
  return STYLES[name] || STYLES.techno;
}

// Resolve a symbolic delay time (e.g. 'dotted-8th', '8th', '16th') into seconds given bpm.
export function resolveDelayTime(symbol, bpm) {
  const beatSec = bpm ? 60 / bpm : 0.5;
  const table = {
    '16th': beatSec / 4,
    '8th': beatSec / 2,
    'quarter': beatSec,
    'dotted-8th': (beatSec / 2) * 1.5,
    'dotted-quarter': beatSec * 1.5,
  };
  return table[symbol] || beatSec / 2;
}

// Build a user-adjustable live parameter set snapshot for the FX rack UI.
export function defaultFxParams(styleName) {
  const s = getStyle(styleName);
  return {
    drive: s.drive,
    lowpass: s.lowpass,
    highpass: s.highpass,
    delayMix: s.delay.mix,
    delayFeedback: s.delay.feedback,
    reverbMix: s.reverb.mix,
    reverbSize: s.reverb.size,
    wobble: s.wobble,
    phaser: s.phaser,
  };
}

export function validateStyles() {
  const errors = [];
  for (const [name, s] of Object.entries(STYLES)) {
    if (!s.label) errors.push(`${name}: no label`);
    if (!(s.tempo > 60 && s.tempo < 220)) errors.push(`${name}: tempo out of range`);
    if (s.drive < 0 || s.drive > 2.2) errors.push(`${name}: drive out of range`);
    if (s.wobble < 0 || s.wobble > 1.1) errors.push(`${name}: wobble out of range`);
    if (!['16th', '8th', 'quarter', 'dotted-8th', 'dotted-quarter'].includes(s.delay.time)) {
      errors.push(`${name}: bad delay symbol`);
    }
  }
  return errors;
}