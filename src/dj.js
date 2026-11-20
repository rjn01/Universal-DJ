// DJ controller. Orchestrates: search -> playlist -> "pre-convert next while this
// plays" pipeline (via Conveyor) -> ProducerEngine playback, with skip / loop /
// crossfade and live FX updates. Dependencies are injected so the whole flow can
// be exercised in Node tests with stub api/engine/analysis.

import { Conveyor, STATUS } from './scheduler.js';
import { resolveDelayTime, getStyle, defaultFxParams } from './config.js';
import { makeBundle } from './engine.js';

const isBrowser = typeof window !== 'undefined';

export class DJApp {
  constructor({ api, analysis, engine, makeStores = () => null } = {}) {
    this.api = api;                       // { searchSongs, resolveAudioSource }
    this.analysis = analysis;             // (AudioBuffer) -> {bpm, key}
    this._listeners = [];
    this.setEngine(engine);               // ProducerEngine (or null until ready)
    this.conveyor = new Conveyor({ preloadWindow: 1 });
    this.stores = makeStores ? makeStores() : null;
    this.tracksById = new Map();          // id -> api track metadata
    this.style = 'techno';
    this.currentId = null;
    this.currentKey = null;
    this.headIdx = -1;
    this.playedIds = new Set();
    this._bump = false;
    this._pumpTail = null;
  }

  setEngine(engine) {
    this.engine = engine;
    if (engine) engine.onstate = (ev) => this._onEngine(ev);
  }

  // Multiple listeners are supported (UI + debug log + tests can coexist).
  setListener(fn) {
    if (fn && !this._listeners.includes(fn)) this._listeners.push(fn);
  }
  emit(ev) {
    for (const fn of this._listeners) {
      try { fn(ev); } catch (err) { console.error(err); }
    }
  }

  setStyle(name) {
    this.style = name;
    this.emit({ type: 'style', name });
    return name;
  }

  /* ---- adding songs ---- */
  async addSong(query, opts = {}) {
    if (!query || !query.trim()) return [];
    let tracks;
    try { tracks = await this.api.searchSongs(query, 8, opts); }
    catch { tracks = this.api.fallbackSearch ? this.api.fallbackSearch(query) : []; }
    if (!tracks.length) { this.emit({ type: 'error', message: 'No tracks found' }); return []; }

    const added = [];
    for (const t of tracks) {
      if (this.conveyor.enqueue(t.id)) {
        this.tracksById.set(t.id, t);
        added.push(t);
        this.emit({ type: 'enqueued', id: t.id, title: t.title, artist: t.artist, index: this.conveyor.order.length - 1 });
      }
    }
    // fire the pipeline so head becomes ready ASAP
    this._pump();
    this._maybePlayNext();
    return added;
  }

  // Add an arbitrary pre-built track (local file, direct URL, …) straight into
  // the same search -> convert -> preload pipeline. Returns true if queued.
  enqueueTrack(track) {
    if (!track || !track.id || !track.preview) return false;
    if (this.conveyor.enqueue(track.id)) {
      this.tracksById.set(track.id, track);
      this.emit({ type: 'enqueued', id: track.id, title: track.title, artist: track.artist, index: this.conveyor.order.length - 1 });
      this._pump();
      this._maybePlayNext();
      return true;
    }
    return false;
  }

  /* ---- production pipeline: pre-convert next while current plays ---- */
  async _pump() {
    const run = async () => {
      if (this._bump) return;
      this._bump = true;
      try {
        for (;;) {
          const ids = this.conveyor.nextToProduce();
          if (!ids.length) break;
          for (const id of ids) {
            if (this.conveyor.states.get(id) === STATUS.READY) continue;
            const ok = await this._convert(id);
            if (ok) this._bumpCount = (this._bumpCount || 0) + 1;
            else this.conveyor.setState(id, STATUS.ERROR);
            this._maybePlayNext();            // as soon as a head is ready, start it
          }
          // keep the window topped up while the cursor has more
          if (this.conveyor.cursor >= this.conveyor.order.length - 1) break;
        }
      } finally {
        this._bump = false;
      }
      this._maybePlayNext();
    };
    this._pumpTail = this._pumpTail || Promise.resolve();
    const p = this._pumpTail.then(run);
    this._pumpTail = p.then(() => { this._pumpTail = null; });
    return p;
  }

  async _convert(id) {
    const track = this.tracksById.get(id);
    if (!track) return false;
    this.conveyor.setState(id, STATUS.CONVERTING);
    this.emit({ type: 'status', id, status: STATUS.CONVERTING, title: track.title });
    try {
      const bundle = await this._buildBundle(track);
      this.conveyor.setState(id, STATUS.READY, bundle);
      this.emit({ type: 'ready', id, status: STATUS.READY, bundle, title: track.title });
      return true;
    } catch (err) {
      const why = (err && err.message) || String(err);
      this.emit({ type: 'status', id, status: STATUS.ERROR, title: track.title, error: why });
      // last resort: force the synthesized PCM path so the queue still plays
      try {
        const src = await this.api.resolveAudioSource({ ...track, preview: '' });
        const buffer = await this.engine.decode(src);
        const bundle = await this._buildBundle(track, buffer);
        bundle.synth = true;
        this.conveyor.setState(id, STATUS.READY, bundle);
        this.emit({ type: 'ready', id, status: STATUS.READY, bundle, title: track.title, fallback: 'synth' });
        return true;
      } catch (err2) {
        this.conveyor.setState(id, STATUS.ERROR);
        this.emit({
          type: 'status', id, status: STATUS.ERROR, title: track.title,
          error: `${why} // ${(err2 && err2.message) || err2}`,
        });
        return false;
      }
    }
  }

  async _buildBundle(track, buffer) {
    if (!buffer) {
      const src = await this.api.resolveAudioSource(track);
      buffer = await this.engine.decode(src);
    }
    const analysis = await (this.analysis ? this.analysis(buffer) : { bpm: 0, key: 'N' });
    const style = getStyle(this.style);
    const bpm = analysis.bpm || style.tempo;
    const params = this._styleParams(style, bpm);
    return makeBundle({
      buffer, bpm, key: analysis.key || 'N',
      styleName: this.style, params,
      title: track.title, artist: track.artist,
    });
  }

  _styleParams(style, bpm) {
    const p = defaultFxParams(this.style);
    p.tempo = style.tempo;
    p.delayTimeSec = resolveDelayTime(style.delay.time, bpm);
    return p;
  }

  /* ---- playback ---- */
  _maybePlayNext() {
    if (this.currentId != null) return;
    const order = this.conveyor.order;
    for (let i = Math.max(0, this.headIdx); i < order.length; i++) {
      const id = order[i];
      if (this.playedIds.has(id)) continue;
      if (this.conveyor.isReady(id)) {
        if (this._play(id, i)) return true;
      }
    }
    return false;
  }

  _play(id, idx) {
    const bundle = this.conveyor.stash.get(id);
    if (!bundle) return false;
    this.currentId = id;
    this.headIdx = idx;
    this.conveyor.promoteToHead(id);
    this.currentKey = this.engine.start(bundle);
    this.emit({ type: 'playing', id, index: idx, bundle, title: bundle.title, artist: bundle.artist });
    return true;
  }

  _onEngine(ev) {
    if (ev.type === 'ended') {
      if (this.currentId) this.playedIds.add(this.currentId);
      this.currentId = null;
      this.currentKey = null;
      this.headIdx += 1;
      this._pump();
      this._maybePlayNext();
    }
  }

  /* ---- transport ---- */
  togglePlay() {
    if (!this.engine) return false;
    if (this.currentId != null) {
      this.engine.togglePause();
      this.emit({ type: 'paused', paused: this.engine.ctx.state !== 'running' });
      return true;
    }
    return this._maybePlayNext();
  }

  async skip() {
    if (!this.currentId) return this._maybePlayNext();
    this.playedIds.add(this.currentId);
    this.engine.stop();
    this.currentId = null;
    this.currentKey = null;
    this.headIdx += 1;
    this._maybePlayNext();
    this._pump();
    return this.currentId != null;
  }

  toggleLoop() {
    const next = !(this.engine?.loop);
    if (this.engine) this.engine.setLoop(next);
    this.emit({ type: 'loop', on: next });
    return next;
  }

  toggleCrossfade() {
    const next = !this.engine?.crossfade;
    if (this.engine) this.engine.crossfade = next;
    this.emit({ type: 'crossfade', on: next });
    return next;
  }

  setFx(params) {
    if (!this.engine) return;
    const stash = this.currentId ? this.conveyor.stash.get(this.currentId) : null;
    if (stash) stash.params = { ...stash.params, ...params };
    this.engine.updateParams(params);
    this.emit({ type: 'fx', params });
  }

  stopAll() {
    if (this.engine) this.engine.stop();
    this.currentId = null; this.currentKey = null;
  }

  // Ordered snapshot of the queue for UI rendering.
  queueSnapshot() {
    return this.conveyor.order.map((id, index) => {
      const t = this.tracksById.get(id) || {};
      return {
        id, index,
        title: t.title || id,
        artist: t.artist || '',
        status: this.conveyor.states.get(id),
        playing: id === this.currentId,
        ready: this.conveyor.isReady(id),
      };
    });
  }

  // Remove a queued track. Removing the currently-playing one skips it.
  removeTrack(id) {
    if (this.currentId === id) { this.skip(); return true; }
    const idx = this.conveyor.order.indexOf(id);
    if (idx === -1) return false;
    this.conveyor.order.splice(idx, 1);
    this.conveyor.states.delete(id);
    this.conveyor.stash.delete(id);
    this.tracksById.delete(id);
    if (idx <= this.headIdx) this.headIdx = Math.max(-1, this.headIdx - 1);
    this.emit({ type: 'removed', id });
    return true;
  }
}

export async function createDJ() {
  // lazily pull the browser-only api + engine + analysis
  const api = await import('./api.js');
  const engineMod = await import('./engine.js');
  const analysisMod = await import('./analysis.js');
  const engine = await engineMod.ProducerEngine.create();
  const dj = new DJApp({ api, analysis: analysisMod.analyzeBuffer, engine, makeStores: () => null });
  if (isBrowser) {
    // unlock audio on first gesture: create + resume the AudioContext here so
    // the browser never blocks it.
    const unlock = () => {
      try { engine.ensureCtx(); engine.resume(); } catch {}
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }
  return dj;
}

export default DJApp;