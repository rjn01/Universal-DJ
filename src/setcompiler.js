// THE DJ BRAIN.
//
// A playlist is not a set. A set is a journey: energy has to rise, keys have to
// agree, tempos have to lock, and every transition has to be a deliberate
// choice. This module turns a bag of tracks into a plan — the sequence, the
// warp on each track, and the transition into the next one.
//
// Everything here is pure and deterministic, so it can be unit-tested and the
// UI can explain every decision ("why did it do that?").

import { camelotDistance, harmonicScore, transposeCamelot } from './camelot.js';
import { buildArc } from './recipe.js';
import { getRig, styleTempo, getStyle } from './config.js';

// How long each track plays. 'quick' is the original 30-second-preview set;
// 'club' gives every song ~2 minutes like a real DJ; 'full' plays each song
// from (almost) the top to (almost) the end — a continuous, beat-matched album.
export const LENGTHS = {
  quick: { label: 'Quick', desc: '~30 s per track' },
  club: { label: 'Club', desc: '~2 min per track' },
  full: { label: 'Full songs', desc: 'whole tracks, mixed' },
};
export const LENGTH_NAMES = Object.keys(LENGTHS);
export const MAX_TRACK_BARS = 320;

export const TRANSITIONS = {
  blend: { bars: 16, label: 'Long blend', glyph: '⇄' },
  filter: { bars: 8, label: 'Filter sweep', glyph: '≋' },
  echo: { bars: 8, label: 'Echo out', glyph: '↝' },
  drop: { bars: 4, label: 'Hard drop', glyph: '⇩' },
  cut: { bars: 2, label: 'Cut', glyph: '✂' },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Map a tempo into a workable range by octaves. One pass each way, so nothing
// can oscillate around a boundary (a 107 BPM track must stay 107).
export function foldTempo(bpm) {
  if (!(bpm > 0)) return 0;
  let b = bpm;
  for (let i = 0; i < 5 && b < 95; i++) b *= 2;
  for (let i = 0; i < 5 && b >= 190; i++) b /= 2;
  return b;
}

// A geometric median: tempo is perceived logarithmically, so averaging in log
// space spreads the warp cost fairly across the crate.
export function targetTempo(tracks) {
  const folded = tracks.map((t) => foldTempo(Number(t.bpm))).filter((v) => v > 0);
  if (!folded.length) return 0;
  const logs = folded.map((v) => Math.log2(v)).sort((a, b) => a - b);
  const n = logs.length;
  const mid = n % 2 ? logs[(n - 1) / 2] : (logs[n / 2 - 1] + logs[n / 2]) / 2;
  return clamp(Math.round(Math.pow(2, mid)), 122, 148);
}

/* ------------------------------------------------------------------ *
 * Tempo                                                               *
 * ------------------------------------------------------------------ */

// Fit a source tempo onto the set tempo using musical ratios (half / double
// time and their 3:2 cousins) before applying fine warp.
export function warpPlan(sourceBpm, targetBpm) {
  if (!(sourceBpm > 0) || !(targetBpm > 0)) {
    return { ratio: 1, warp: 1, playbackRate: 1, pitch: 0, penalty: 0, effective: targetBpm || 140 };
  }
  const ratios = [0.5, 0.75, 1, 1.5, 2];
  let best = ratios[0];
  let bestDiff = Infinity;
  for (const r of ratios) {
    const diff = Math.abs(sourceBpm * r - targetBpm);
    if (diff < bestDiff - 1e-9) { bestDiff = diff; best = r; }
  }
  const effective = sourceBpm * best;
  const warp = targetBpm / effective;
  // Octave ratios (half/double time) lock to the grid WITHOUT changing speed:
  // an 87 BPM song already sits on a 174 BPM kick, every other beat. Playing
  // it at 2x would just make it an octave-up chipmunk. 3:2 ratios do not lock
  // on their own, so those still play at the matched speed.
  const octave = best === 0.5 || best === 2;
  const playbackRate = octave ? warp : best * warp;
  // Only a *full* semitone changes the effective key enough to matter for
  // harmonic mixing; sub-semitone drift is what every DJ's pitch fader does.
  const semis = 12 * Math.log2(playbackRate);
  const pitch = Math.abs(semis) >= 0.9 ? Math.round(semis) : 0;
  // Penalise big stretches: they smear transients and shift the key.
  const penalty = Math.abs(Math.log2(warp)) * 14 + (best === 1 ? 0 : 1.2) + Math.abs(pitch) * 0.8;
  return {
    ratio: best, warp, playbackRate, pitch, penalty,
    effective: Math.round(effective * 10) / 10,
    diff: Math.round(bestDiff * 10) / 10,
  };
}

/* ------------------------------------------------------------------ *
 * Transitions                                                         *
 * ------------------------------------------------------------------ */

export function transitionCost(a, b, targetBpm) {
  const ka = a.effectiveCamelot || a.camelot;
  const kb = b.effectiveCamelot || b.camelot;
  const keyCost = (1 - harmonicScore(ka, kb)) * 10;
  const energyJump = Math.abs((a.energy ?? 0.5) - (b.energy ?? 0.5)) * 8;
  const warpCost = warpPlan(b.bpm, targetBpm).penalty * 0.6;
  return keyCost + energyJump + warpCost;
}

export function pickTransition(a, b, targetBpm, prevType = null) {
  const ka = a.effectiveCamelot || a.camelot;
  const kb = b.effectiveCamelot || b.camelot;
  const distance = camelotDistance(ka, kb);
  const dE = (b.energy ?? 0.5) - (a.energy ?? 0.5);
  const wp = warpPlan(b.bpm, targetBpm);

  let choice;
  if (dE > 0.26) {
    choice = { type: 'drop', bars: TRANSITIONS.drop.bars, reason: 'energy jump — cut in on the downbeat' };
  } else if (dE < -0.28) {
    choice = { type: 'echo', bars: TRANSITIONS.echo.bars, reason: 'cooling down — echo the outgoing tail' };
  } else if (distance >= 3) {
    choice = { type: 'filter', bars: TRANSITIONS.filter.bars, reason: `key clash (${distance} step${distance === 1 ? '' : 's'}) — mask it with a filter sweep` };
  } else if (wp.ratio !== 1) {
    choice = {
      type: 'blend', bars: TRANSITIONS.blend.bars,
      reason: wp.ratio === 0.5 || wp.ratio === 2 ? 'half/double-time blend' : 'harmonic tempo blend',
    };
  } else if (Math.abs(wp.warp - 1) > 0.06) {
    choice = { type: 'filter', bars: TRANSITIONS.filter.bars, reason: `${Math.round((wp.warp - 1) * 100)}% warp — sweep instead of a hard match` };
  } else {
    choice = { type: 'blend', bars: TRANSITIONS.blend.bars, reason: 'compatible key and tempo' };
  }

  // Two identical moves in a row reads as a mistake, not a style. Swap in a
  // different texture while keeping the musical intent.
  if (choice.type === 'filter' && prevType === 'filter') {
    choice = { type: 'echo', bars: TRANSITIONS.echo.bars, reason: `key clash (${distance} step${distance === 1 ? '' : 's'}) — echo tail instead of a second sweep` };
  } else if (choice.type === 'drop' && prevType === 'drop') {
    choice = { type: 'cut', bars: TRANSITIONS.cut.bars, reason: 'second jump in a row — hard cut on the one' };
  } else if (choice.type === 'echo' && prevType === 'echo') {
    choice = { type: 'filter', bars: TRANSITIONS.filter.bars, reason: 'release — close the filter down instead' };
  }

  return choice;
}

// How many bars of overlap a transition eats.
export function overlapBars(out) {
  if (!out) return 0;
  if (out.type === 'drop' || out.type === 'cut') return 0.25;
  return out.bars || 8;
}

export function barSeconds(bpm) {
  return (4 * 60) / (bpm || 140);
}

/* ------------------------------------------------------------------ *
 * Ordering                                                            *
 * ------------------------------------------------------------------ */

// Assign tracks to arc slots by energy, then polish key clashes with a
// bounded 2-opt so the energy shape survives.
export function orderTracks(tracks, { arc, targetBpm }) {
  if (tracks.length <= 1) return [...tracks];
  const slots = arc.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value || a.index - b.index);
  const byEnergy = [...tracks].sort((a, b) => (a.energy ?? 0.5) - (b.energy ?? 0.5));
  const assigned = new Array(tracks.length);
  byEnergy.forEach((track, i) => { assigned[slots[i].index] = track; });
  return polishOrder(assigned, targetBpm, 2);
}

// Local search: swap neighbours within `window` while it lowers total cost.
export function polishOrder(seq, targetBpm, window = 2, maxPasses = 40) {
  const order = [...seq];
  if (order.length < 3) return order;
  let improved = true;
  let passes = 0;
  while (improved && passes < maxPasses) {
    improved = false;
    passes++;
    for (let i = 1; i < order.length - 1; i++) {
      for (let j = i + 1; j <= Math.min(order.length - 1, i + window); j++) {
        const before = localCost(order, i, targetBpm);
        [order[i], order[j]] = [order[j], order[i]];
        const after = localCost(order, i, targetBpm);
        if (after + 1e-9 < before) improved = true;
        else [order[i], order[j]] = [order[j], order[i]];
      }
    }
  }
  return order;
}

function localCost(order, i, targetBpm) {
  let cost = 0;
  if (i - 1 >= 0) cost += transitionCost(order[i - 1], order[i], targetBpm);
  if (i + 1 < order.length) cost += transitionCost(order[i], order[i + 1], targetBpm);
  return cost;
}

/* ------------------------------------------------------------------ *
 * Compile                                                             *
 * ------------------------------------------------------------------ */

export function pickBars(arcValue, index, total, mode = 'quick', track = null, barSec = 0) {
  if (mode === 'quick' || !track) return quickBars(arcValue, index, total);
  const available = availableSeconds(track);
  const maxBars = barSec > 0 && available > 0 ? Math.floor(available / barSec) : MAX_TRACK_BARS;
  let want;
  if (mode === 'full') {
    want = maxBars;
  } else {
    // ~2 minutes of each song once the blends are taken out
    want = 64;
    if (index === 0 || index === total - 1) want = 48;
    else if (arcValue >= 0.85) want = 80;
    else if (arcValue < 0.3) want = 48;
  }
  let bars = Math.min(want, maxBars, MAX_TRACK_BARS);
  // land transitions on a phrase: 8-bar blocks counted from the (downbeat) in-point
  if (bars >= 16) bars -= bars % 8;
  else if (bars >= 8) bars -= bars % 4;
  return Math.max(4, bars);
}

// Seconds of the source we can actually play from the in-point, at set tempo.
export function availableSeconds(track) {
  const duration = Number(track.duration) || 30;
  const inSec = Number(track.inSec) || 0;
  const rate = (track.warpPlan && track.warpPlan.playbackRate) || track.warp || 1;
  // keep a breath of tail so the last bar never reads past the file
  return Math.max(0, (duration - inSec - 0.5) / Math.max(0.25, rate));
}

function quickBars(arcValue, index, total) {
  if (total <= 1) return 16;
  if (index === 0) return 12;
  if (index === total - 1) return 12;
  if (arcValue >= 0.85) return 24;
  if (arcValue < 0.3) return 12;
  return 16;
}

// Where to drop into a track. Previews are short so we start early; long files
// get skipped past the intro, which is what a DJ actually does.
export function pickInSec(track, mode = 'quick') {
  const duration = Number(track.duration) || 30;
  let at;
  if (duration <= 45) at = Math.min(1.5, duration * 0.08);
  else if (mode === 'full') at = Math.min(2, duration * 0.01);
  else if (mode === 'club') at = Math.min(duration * 0.12, Math.max(0, duration - 150));
  else at = Math.min(duration * 0.22, duration - 40);
  if (duration > 45) at = sectionStart(track.energyCurve, at, mode, duration);
  return snapToDownbeat(at, track.gridOffset, track.bpm, duration);
}

// Move an in-point to the top of a section, the way a DJ cues: the nearest
// clear rise in energy (a drop, a chorus) around where we meant to start.
// Full-length mode only skips a silent lead-in. Curve is one value a second.
export function sectionStart(curve, target, mode = 'quick', duration = Infinity) {
  if (!Array.isArray(curve) || curve.length < 12) return target;
  if (mode === 'full') {
    const first = curve.findIndex((v) => v > 0.08);
    return first > 0 && first < 20 ? Math.max(target, first) : target;
  }
  const win = mode === 'club' ? 20 : 25;
  const latest = Math.min(curve.length - 2, duration - (mode === 'club' ? 150 : 40));
  let best = -1;
  let bestScore = 0;
  for (let i = Math.max(4, Math.round(target - win)); i <= Math.min(latest, Math.round(target + win)); i++) {
    const before = (curve[i - 1] + curve[i - 2] + curve[i - 3] + curve[i - 4]) / 4;
    const after = (curve[i] + curve[i + 1]) / 2;
    const rise = after - before;
    if (rise < 0.12 || after < 0.45) continue;
    // a clear rise wins; among similar rises, the one closest to the plan
    const score = rise - Math.abs(i - target) * 0.004;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best >= 0 ? best : target;
}

// Move an in-point onto the nearest downbeat of the track's own bar grid, so
// its kick lands on the set's grid (the set places tracks on bar lines).
// Without a detected grid the in-point is left as it was.
export function snapToDownbeat(inSec, gridOffset, bpm, duration = Infinity) {
  if (!(bpm > 0) || !Number.isFinite(gridOffset)) return inSec;
  const bar = 240 / bpm;
  let n = Math.round((inSec - gridOffset) / bar);
  let t = gridOffset + n * bar;
  while (t < 0) t += bar;
  while (t > duration - bar && t - bar >= 0) t -= bar;
  return Math.round(t * 1000) / 1000;
}

// Geometric median of the crate, no clamping (genres decide the pocket).
export function medianTempo(tracks) {
  const folded = tracks.map((t) => foldTempo(Number(t.bpm))).filter((v) => v > 0);
  if (!folded.length) return 0;
  const logs = folded.map((v) => Math.log2(v)).sort((a, b) => a - b);
  const n = logs.length;
  const mid = n % 2 ? logs[(n - 1) / 2] : (logs[n / 2 - 1] + logs[n / 2]) / 2;
  return Math.pow(2, mid);
}

export function compileSet(tracks, {
  bpm, shape = 'peak', style = 'techno', kit, name = 'Untitled set', arc, length = 'quick',
} = {}) {
  const mode = LENGTHS[length] ? length : 'quick';
  const rig = getRig(style);
  kit = kit || rig.kit;
  const list = (tracks || []).filter(Boolean);
  if (!list.length) {
    return { name, bpm: bpm || 140, style, kit, shape, length: mode, groove: rig.groove, arc: [], tracks: [], warnings: ['empty playlist'] };
  }

  // set tempo: user choice, else the geometric median folded into club range
  const autoBpm = style === 'techno' ? (targetTempo(list) || 140) : styleTempo(style, medianTempo(list));
  const targetBpm = Math.round(bpm || autoBpm || 140);
  const barSecs = barSeconds(targetBpm);

  // effective key after the pitch shift caused by warping
  const prepared = list.map((t) => {
    const wp = warpPlan(t.bpm, targetBpm);
    const camelot = t.camelot || 'N';
    const effectiveCamelot = transposeCamelot(camelot, wp.pitch);
    return { ...t, warpPlan: wp, camelot, effectiveCamelot, energy: t.energy ?? 0.5 };
  });

  const curve = arc && arc.length === prepared.length ? arc : buildArc(prepared.length, shape);
  const ordered = orderTracks(prepared, { arc: curve, targetBpm });

  const sequence = ordered.map((t, index) => ({
    ...t,
    index,
    bars: pickBars(curve[index], index, ordered.length, mode,
      { ...t, inSec: t.inSec != null ? t.inSec : pickInSec(t, mode) }, barSecs),
    warp: t.warpPlan.playbackRate,
    warpRatio: t.warpPlan.ratio,
    pitch: t.warpPlan.pitch,
    inSec: t.inSec != null ? t.inSec : pickInSec(t, mode),
    out: null,
    level: curve[index],
  }));

  for (let i = 0; i < sequence.length - 1; i++) {
    const prevType = i > 0 ? sequence[i - 1].out?.type : null;
    sequence[i].out = pickTransition(sequence[i], sequence[i + 1], targetBpm, prevType);
  }

  const barSec = barSeconds(targetBpm);
  let seconds = 0;
  sequence.forEach((t, i) => {
    const dur = t.bars * barSec;
    seconds += dur;
    // mirror the renderer: a transition can never eat more than half a track
    if (i < sequence.length - 1) seconds -= Math.min(overlapBars(t.out) * barSec, dur * 0.5);
  });

  const warnings = [];
  const [lo, hi] = style === 'techno' ? [125, 155] : rig.range;
  if (targetBpm < lo - 3 || targetBpm > hi + 3) {
    warnings.push(`set tempo ${targetBpm} BPM is outside the usual ${getStyle(style).label.toLowerCase()} pocket`);
  }
  const shaky = sequence.filter((t) => t.bpm && Math.abs(t.warp - 1) > 0.12);
  if (shaky.length) {
    warnings.push(
      `${shaky.length === 1 ? '1 track is' : `${shaky.length} tracks are`} sped up or slowed more than 12%, so ${shaky.length === 1 ? 'it shifts' : 'they shift'} in pitch: ${shaky.map((t) => t.title).join(', ')}`,
    );
  }

  const short = lengthShortfall(sequence, mode, seconds);
  if (short) warnings.unshift(short);

  return {
    name,
    bpm: targetBpm,
    style,
    kit,
    shape,
    length: mode,
    groove: rig.groove,
    arc: curve,
    tracks: sequence,
    seconds: Math.round(seconds),
    warnings,
  };
}

export function planSummary(plan) {
  const tracks = plan.tracks || [];
  return {
    tracks: tracks.length,
    transitions: Math.max(0, tracks.length - 1),
    seconds: plan.seconds || 0,
    minutes: Math.round(((plan.seconds || 0) / 60) * 10) / 10,
    bpm: plan.bpm,
    peak: tracks.reduce((m, t) => Math.max(m, t.level || 0), 0),
  };
}

// Human-readable "why", used by the set plan panel.
export function explainTrack(track, prev) {
  const bits = [];
  if (!prev) bits.push('opener — sets the tone');
  else if (track.energy > prev.energy + 0.2) bits.push('energy up');
  else if (track.energy < prev.energy - 0.2) bits.push('release');
  if (track.camelot && track.effectiveCamelot && track.camelot !== track.effectiveCamelot) {
    bits.push(`${track.camelot} → ${track.effectiveCamelot} after warp`);
  }
  if (Math.abs((track.warp || 1) - 1) > 0.03) bits.push(`${Math.round((track.warp - 1) * 100)}% pitch`);
  return bits.join(' · ');
}

// Honest length: in Club/Full mode, 30-second previews and generated stand-ins
// can't play for minutes, so the set comes out shorter than chosen. Say so,
// with numbers. Returns a sentence or ''.
export const PER_TRACK_SEC = { club: 120, full: 240 };
export function lengthShortfall(tracks, mode, seconds) {
  if (!PER_TRACK_SEC[mode] || !tracks.length) return '';
  const short = tracks.filter((t) => t.fidelity === 'preview' || t.fidelity === 'synth');
  if (!short.length) return '';
  const full = tracks.filter((t) => !short.includes(t));
  const fullSec = full.reduce((sum, t) => sum + Math.min(PER_TRACK_SEC[mode] * (mode === 'full' ? 2 : 1), Math.max(60, Number(t.duration) || PER_TRACK_SEC[mode])), 0);
  const expected = fullSec + short.length * PER_TRACK_SEC[mode] * 0.85;
  if (seconds >= expected * 0.8) return '';
  const mins = (x) => Math.max(1, Math.round(x / 60));
  const kind = short.every((t) => t.fidelity === 'synth') ? 'stand-ins' : '30-second previews';
  return `${short.length} of ${tracks.length} songs are ${kind}, so this set runs ~${mins(seconds)} min instead of ~${mins(expected)}.`;
}

export default {
  TRANSITIONS, warpPlan, transitionCost, pickTransition, overlapBars, barSeconds,
  orderTracks, polishOrder, compileSet, planSummary, explainTrack, pickInSec,
  foldTempo, targetTempo, medianTempo, pickBars, lengthShortfall, snapToDownbeat, sectionStart, availableSeconds, LENGTHS, LENGTH_NAMES,
};
