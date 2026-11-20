// Web Audio FX chain builder. Splits pure/calculable parts (exported for testing)
// from duck-typed graph construction so Node tests don't need a real AudioContext.

/* ------------------------------------------------------------------ *
 * Pure, unit-testable math                                            *
 * ------------------------------------------------------------------ */

// Distortion / soft-clip transfer curve (waveshaper). amount 0..2.2.
// amount 0 => approximately linear (clean), higher => hard knee, brighter drive.
export function makeDriveCurve(amount, size = 1024) {
  const curve = new Float32Array(size);
  if (!(amount > 0)) {
    // identity / linear
    for (let i = 0; i < size; i++) {
      const x = (i / (size - 1)) * 2 - 1;
      curve[i] = x;
    }
    return curve;
  }
  const k = 1 + amount * 1.8;
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    // tanh asymmetric soft clip; k scales the knee
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

// Resonant lowpass center as a fraction of nyquist -> Hz.
export function filterFreq(lowpassFrac, sampleRate = 44100) {
  const frac = Number.isFinite(lowpassFrac) ? lowpassFrac : 0.5;
  const nyquist = sampleRate / 2;
  return Math.max(60, Math.min(nyquist * 0.98, frac * nyquist));
}

// highpass fraction -> Hz (guarded so we keep sub context).
export function highpassFreq(highpassFrac, sampleRate = 44100) {
  const frac = Number.isFinite(highpassFrac) ? highpassFrac : 0.02;
  return Math.max(20, frac * (sampleRate / 2));
}

// Frequency spread for the phaser's all-pass stages (log spaced).
export function phaserFreqs(stages = 4, low = 350, high = 1800) {
  const out = [];
  for (let i = 0; i < stages; i++) {
    const t = i / (stages - 1 || 1);
    out.push(low * Math.pow(high / low, t));
  }
  return out;
}

// LFO wobble rate derived from BPM subdivisions (Hz).
export function wobbleRate(bpm, subdivision = 0.5) {
  if (!(bpm > 0)) return 1;
  // subdivision: 0.5 = half-beat, 1 = per beat, 2 = two wobbles/beat
  return (bpm / 60) * subdivision;
}

// Stereo-exponential decay impulse for a convolution reverb.
export function makeImpulse(size = 1 << 15, decay = 2.5) {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const t = i / size;
    const e = Math.exp(-decay * t);
    // dense pseudo-noise around an early reflection
    buf[i] = (Math.random() * 2 - 1) * e * (1 + 8 * Math.exp(-t * 40));
  }
  return buf;
}

// Dry/wet mix helper returns safe gain in [0, 1].
export function clampMix(v) { return Math.max(0, Math.min(1, v)); }

/* ------------------------------------------------------------------ *
 * Graph builders (need a Web Audio AudioContext)                      *
 *                                                                     *
 * Chain:                                                              *
 *   input -> highpass -> drive(shaper) -> lowpass(->wobble LFO)       *
 *          -> phaser -> dry                                           *
 *          |__-> delay -> delay g                                  _|  \
 *          |__-> convolver(reverb) -> reverb g                   /     \-> output
 *          \--------------------------------------------\       /      /
 *   output -> (caller) analyser -> gain                   ->sum\______/
 * ------------------------------------------------------------------ */

export function buildFxChain(ctx, params, bpm, analyserNode) {
  const p = {
    drive: params.drive ?? 0,
    lowpass: params.lowpass ?? 0.5,
    highpass: params.highpass ?? 0.02,
    delayMix: params.delayMix ?? 0.2,
    delayFeedback: params.delayFeedback ?? 0.3,
    delayTimeSec: params.delayTimeSec ?? 0.25,
    reverbMix: params.reverbMix ?? 0.15,
    reverbSize: params.reverbSize ?? 0.6,
    wobble: params.wobble ?? 0,
    phaser: params.phaser ?? 0,
  };

  const dryGain = ctx.createGain();
  dryGain.gain.value = 1;

  // --- filters
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = highpassFreq(p.highpass, ctx.sampleRate);
  hpf.Q.value = 0.71;

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = filterFreq(p.lowpass, ctx.sampleRate);
  lpf.Q.value = 0.6;

  // --- drive
  const shaper = ctx.createWaveShaper();
  shaper.curve = makeDriveCurve(p.drive);

  // --- series core: input (highpass) -> drive -> lowpass
  hpf.connect(shaper);
  shaper.connect(lpf);

  // --- phaser (all-pass series)
  const phaser = [];
  let tail = lpf;
  if (p.phaser > 0) {
    const freqs = phaserFreqs(4);
    const mix = ctx.createGain();
    mix.gain.value = 1;
    let prev = lpf;
    for (let i = 0; i < freqs.length; i++) {
      const ap = ctx.createBiquadFilter();
      ap.type = 'allpass';
      ap.frequency.value = freqs[i];
      ap.Q.value = 0.35;
      prev.connect(ap);
      phaser.push(ap);
      prev = ap;
    }
    // phase-shifted copy is mixed against dry at the phaser-mix level
    prev.connect(mix);            // wet (phase-y)
    lpf.connect(mix);             // dry reference
    tail = mix;
  }
  tail.connect(dryGain);

  // --- delay
  const delay = ctx.createDelay(2);
  delay.delayTime.value = p.delayTimeSec;
  const fb = ctx.createGain();
  fb.gain.value = p.delayFeedback;
  const delayGain = ctx.createGain();
  delayGain.gain.value = p.delayMix;
  tail.connect(delay);
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(delayGain);

  // --- reverb
  let reverbGain = ctx.createGain();
  reverbGain.gain.value = p.reverbMix;
  const convolver = ctx.createConvolver();
  convolver.buffer = ctx.createBuffer(2, p.reverbSize > 0 ? 1 << 15 : 256, ctx.sampleRate);
  convolver.buffer.copyToChannel(makeImpulse(convolver.buffer.length, p.reverbSize * 3.2), 0);
  if (convolver.buffer.numberOfChannels > 1) {
    convolver.buffer.copyToChannel(makeImpulse(convolver.buffer.length, p.reverbSize * 3.2), 1);
  }
  tail.connect(convolver);
  convolver.connect(reverbGain);

  // ---- sum
  const sum = ctx.createGain();
  sum.gain.value = 1;
  dryGain.connect(sum);
  delayGain.connect(sum);
  reverbGain.connect(sum);
  if (analyserNode) sum.connect(analyserNode);

  // Wobble LFO sweeping lpf.frequency (dubstep/house groove), depth = wobble * 0.5 octaves
  let wobbleOsc = null, wobbleGain = null;
  if (p.wobble > 0 && bpm > 0) {
    wobbleOsc = ctx.createOscillator();
    wobbleOsc.type = 'sawtooth';
    wobbleOsc.frequency.value = wobbleRate(bpm, 0.5);
    wobbleGain = ctx.createGain();
    const base = filterFreq(p.lowpass, ctx.sampleRate);
    wobbleGain.gain.value = base * 0.6 * p.wobble;
    wobbleOsc.connect(wobbleGain);
    wobbleGain.connect(lpf.frequency);
    wobbleOsc.start();
  }

  function update(next) {
    const q = next;
    hpf.frequency.value = highpassFreq(q.highpass ?? p.highpass, ctx.sampleRate);
    lpf.frequency.value = filterFreq(q.lowpass ?? p.lowpass, ctx.sampleRate);
    shaper.curve = makeDriveCurve(q.drive ?? p.drive);
    delay.delayTime.value = q.delayTimeSec ?? p.delayTimeSec;
    fb.gain.value = q.delayFeedback ?? p.delayFeedback;
    delayGain.gain.value = q.delayMix ?? p.delayMix;
    reverbGain.gain.value = q.reverbMix ?? p.reverbMix;
    if (wobbleGain) wobbleGain.gain.value = filterFreq(q.lowpass ?? p.lowpass, ctx.sampleRate) * 0.6 * Math.max(0, Math.min(1, Number.isFinite(q.wobble ?? p.wobble) ? (q.wobble ?? p.wobble) : 0));
  }

  function drop() {
    try { if (wobbleOsc) wobbleOsc.stop(); } catch {}
    try { dryGain.disconnect(); delayGain.disconnect(); reverbGain.disconnect(); sum.disconnect(); } catch {}
  }

  // returns: source connects to `input` (hpf) and the mixed bus is read at `output` (sum).
  return { input: hpf, output: sum, dryGain, shaper, lpf, hpf, delay, fb, reverbGain, sum, update, drop, noop: analyserNode, params: p };
}

export default { buildFxChain, makeDriveCurve, filterFreq, highpassFreq, phaserFreqs, wobbleRate, makeImpulse, clampMix };