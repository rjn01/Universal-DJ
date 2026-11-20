// Pure deterministic state machine for "pre-convert the next track while current plays".
// Model: portrait of each track's production status and the head index.
// Fully testable — the audio engine plugs into it.

export const STATUS = {
  PENDING: 'pending',
  CONVERTING: 'converting',   // being produced (analysis -> decode -> fx build)
  READY: 'ready',             // converted & buffered, can play instantly
  PLAYING: 'playing',
  ERROR: 'error',
  SKIPPED: 'skipped',
};

export class Conveyor {
  constructor({ preloadWindow = 1 } = {}) {
    this.head = -1;               // index currently in audition (playing)
    this.states = new Map();      // trackId -> STATUS
    this.order = [];              // insertion-ordered ids
    this.stash = new Map();       // trackId -> prepared audio graph
    this.loop = false;
    this.cursor = -1;             // last returned production index
    this.preloadWindow = preloadWindow;
  }

  get length() { return this.order.length; }

  reset(cursor = -1) {
    this.head = -1;
    this.cursor = cursor;
  }

  enqueue(track) {
    // accept a track object or a bare id string
    const id = typeof track === 'string' ? track : (track && track.id);
    if (!id) return false;
    if (this.states.has(id)) return false;
    this.states.set(id, STATUS.PENDING);
    this.order.push(id);
    return true;
  }

  setState(id, status, stashValue) {
    if (!this.states.has(id)) return false;
    this.states.set(id, status);
    if (status === STATUS.READY || status === STATUS.PLAYING) this.stash.set(id, stashValue);
    if (status === STATUS.SKIPPED || status === STATUS.ERROR) this.stash.delete(id);
    return true;
  }

  isReady(id) { return this.states.get(id) === STATUS.READY || this.states.get(id) === STATUS.PLAYING; }

  // Production queue: returns ids that should be produced next, advancing cursor.
  // Returns up to preloadWindow*2 items so head + one lookahead get converted.
  nextToProduce(from = this.cursor) {
    const out = [];
    for (let i = from + 1; i < this.order.length && out.length < this.preloadWindow * 2; i++) {
      const id = this.order[i];
      const st = this.states.get(id);
      if (st === STATUS.PENDING || st === STATUS.ERROR) out.push(id);
    }
    this.cursor = from + out.length;
    return out;
  }

  // When played, promote head and re-queue production from there.
  promoteToHead(id) {
    const idx = this.order.indexOf(id);
    if (idx === -1) return false;
    this.head = idx;
    this.setState(id, STATUS.PLAYING, this.stash.get(id));
    return true;
  }

  advanceReady() {
    const idx = this.head + 1;
    if (idx >= this.order.length) return this.loop ? this.order[0] : null;
    const id = this.order[idx];
    return this.isReady(id) ? id : null;
  }

  // Skip: gives next playable id or first READY after head; null if nothing.
  skip(fromId) {
    this.setState(fromId, STATUS.SKIPPED);
    const start = this.order.indexOf(fromId);
    for (let i = start + 1; i < this.order.length; i++) {
      if (this.isReady(this.order[i])) { return this.order[i]; }
    }
    return null;
  }
}

export function stoppedWhenNothingReady(conveyor) {
  return conveyor.order.every((id) => {
    const s = conveyor.states.get(id);
    return s === STATUS.SKIPPED || s === STATUS.ERROR;
  });
}