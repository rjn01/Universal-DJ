// Pure playlist + queue logic. No browser APIs, fully unit-testable.

import { clampRate, tempoMap } from './bpmMath.js';

export const QUEUE_LIMIT = 1000; // "unlimited" safety ceiling

export class Playlist {
  constructor() {
    this.items = [];      // array of {id, title, artist, album, cover, duration, preview, bpm, key, rate, style}
    this.byId = new Map();
  }

  get length() { return this.items.length; }

  add(track) {
    if (!track || !track.preview) return null;
    if (this.items.length >= QUEUE_LIMIT) throw new Error('Queue limit reached');
    if (this.byId.has(track.id)) return this.byId.get(track.id); // dedupe
    this.items.push(track);
    this.byId.set(track.id, track);
    return track;
  }

  addMany(tracks) {
    return tracks.map((t) => { try { return this.add(t); } catch { return null; } }).filter(Boolean);
  }

  remove(id) {
    const idx = this.items.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.items.splice(idx, 1);
    this.byId.delete(id);
    return true;
  }

  get(id) { return this.byId.get(id); }

  clear() {
    this.items.length = 0;
    this.byId.clear();
  }

  reorder(from, to) {
    if (from < 0 || from >= this.items.length || to < 0) return false;
    const [t] = this.items.splice(from, 1);
    this.items.splice(to, 0, t);
    return true;
  }
}

// Helps a producer decide how to remap tempo to style, given source bpm.
export function tuneToStyle(sourceBmp, styleTempo) {
  return tempoMap(sourceBmp, styleTempo);
}

export function tuneRateForSource(sourceBpm, styleTempo) {
  return clampRate(tempoMap(sourceBpm, styleTempo).rate);
}

// Round-robin cycle helper for a queue index (supports loop mode).
export function nextIndex(current, size, loop) {
  if (size === 0) return -1;
  if (!loop && current >= size - 1) return -1;
  return (current + 1) % size;
}