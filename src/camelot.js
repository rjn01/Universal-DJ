// Camelot wheel ("harmonic mixing") helpers. Pure functions, fully testable.
//
// The Camelot wheel is what DJs actually use to know which two tracks can be
// mixed without a key clash. Number = position on the circle, letter = mode
// (A = minor, B = major).

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const NORMALIZE = {
  DB: 'C#', EB: 'D#', GB: 'F#', AB: 'G#', BB: 'A#',
  'C#': 'C#', 'D#': 'D#', 'F#': 'F#', 'G#': 'G#', 'A#': 'A#',
  C: 'C', D: 'D', E: 'E', F: 'F', G: 'G', A: 'A', B: 'B',
};

export function normalizeNote(note) {
  if (!note) return '';
  const n = String(note).trim().toUpperCase().replace(/♯/g, '#').replace(/♭/g, 'B');
  return NORMALIZE[n] || '';
}

const MINOR = {
  'G#': '1A', 'D#': '2A', 'A#': '3A', F: '4A', C: '5A', G: '6A',
  D: '7A', A: '8A', E: '9A', B: '10A', 'F#': '11A', 'C#': '12A',
};

const MAJOR = {
  B: '1B', 'F#': '2B', 'C#': '3B', 'G#': '4B', 'D#': '5B', 'A#': '6B',
  F: '7B', C: '8B', G: '9B', D: '10B', A: '11B', E: '12B',
};

// note + mode -> "8A"
export function camelotFor(note, mode = 'major') {
  const n = normalizeNote(note);
  if (!n) return 'N';
  return (mode === 'minor' ? MINOR[n] : MAJOR[n]) || 'N';
}

export function parseCamelot(value) {
  const m = /^(\d{1,2})\s*([AB])$/i.exec(String(value || '').trim());
  if (!m) return null;
  const num = Number(m[1]);
  if (num < 1 || num > 12) return null;
  return { num, letter: m[2].toUpperCase() };
}

export function camelotNote(value) {
  const c = parseCamelot(value);
  if (!c) return { note: '', mode: 'major' };
  const table = c.letter === 'A' ? MINOR : MAJOR;
  const note = Object.keys(table).find((k) => table[k] === `${c.num}${c.letter}`) || '';
  return { note, mode: c.letter === 'A' ? 'minor' : 'major' };
}

// Shortest distance on the Camelot graph:
//   edges = same letter +/-1 (wrap 12<->1), plus A<->B on the same number.
// 0 = same key, 1 = adjacent / relative, 6 = tritone (maximum clash).
export function camelotDistance(a, b) {
  const A = typeof a === 'string' ? parseCamelot(a) : a;
  const B = typeof b === 'string' ? parseCamelot(b) : b;
  if (!A || !B) return 3; // unknown keys: a neutral, slightly risky cost

  const key = (n, l) => `${n}${l}`;
  const seen = new Map([[key(A.num, A.letter), 0]]);
  const queue = [A];
  while (queue.length) {
    const cur = queue.shift();
    const d = seen.get(key(cur.num, cur.letter));
    if (cur.num === B.num && cur.letter === B.letter) return d;
    const neighbours = [
      { num: (cur.num % 12) + 1, letter: cur.letter },
      { num: ((cur.num + 10) % 12) + 1, letter: cur.letter },
      { num: cur.num, letter: cur.letter === 'A' ? 'B' : 'A' },
    ];
    for (const nb of neighbours) {
      const k = key(nb.num, nb.letter);
      if (!seen.has(k)) {
        seen.set(k, d + 1);
        queue.push(nb);
      }
    }
  }
  return 6;
}

// 1 = perfect mix, 0 = clash. Used for scoring set order.
export function harmonicScore(a, b) {
  const d = camelotDistance(a, b);
  return [1, 0.9, 0.72, 0.5, 0.28, 0.12, 0.02][d] ?? 0.02;
}

export function isCompatible(a, b) {
  return camelotDistance(a, b) <= 1;
}

// Semitones needed to move `fromCamelot` onto `toCamelot` (-6..6).
export function transposeTo(fromCamelot, toCamelot) {
  const a = camelotNote(fromCamelot);
  const b = camelotNote(toCamelot);
  if (!a.note || !b.note) return 0;
  const ia = NOTE_NAMES.indexOf(a.note);
  const ib = NOTE_NAMES.indexOf(b.note);
  if (ia < 0 || ib < 0) return 0;
  let d = (ib - ia + 12) % 12;
  if (d > 6) d -= 12;
  return d;
}

// Move a key by N semitones. This matters because changing playback rate on a
// deck shifts pitch, and a DJ who ignores that lands in the wrong key.
export function transposeCamelot(value, semitones = 0) {
  const { note, mode } = camelotNote(value);
  if (!note || !semitones) return value || 'N';
  const idx = NOTE_NAMES.indexOf(note);
  if (idx < 0) return value || 'N';
  const moved = NOTE_NAMES[(((idx + semitones) % 12) + 12) % 12];
  return camelotFor(moved, mode);
}

// A human explanation for the UI: "8A → 9A: +1 up the wheel".
export function explainTransition(from, to) {
  const d = camelotDistance(from, to);
  const a = parseCamelot(from);
  const b = parseCamelot(to);
  if (!a || !b) return 'key unknown';
  if (d === 0) return 'same key';
  if (a.num === b.num) return 'relative major/minor';
  if (d === 1) return b.num === (a.num % 12) + 1 ? '+1 up the wheel' : '-1 down the wheel';
  if (d === 2) return 'energy boost (+2)';
  return `${d} steps away — risky`;
}

export default {
  NOTE_NAMES, normalizeNote, camelotFor, parseCamelot, camelotNote,
  camelotDistance, harmonicScore, isCompatible, transposeTo, transposeCamelot,
  explainTransition,
};
