// On-screen debugger. Logs every step of the DJ pipeline (search -> enqueue ->
// resolve -> convert -> ready -> play) in a floating panel so you can watch where
// things go wrong without digging through browser DevTools. Also exposes a global
// `window.dbg` you can call from the console, e.g. `dbg.log('x')` or `dbg.dump()`.

const COLORS = {
  info: '#3b82f6',
  ok: '#16a34a',
  warn: '#d97706',
  error: '#dc2626',
  step: '#7c3aed',
};

export class Debugger {
  constructor({ max = 200 } = {}) {
    this.enabled = true;
    this.max = max;
    this.entries = [];
    this._createUI();
  }

  _createUI() {
    const host = document.createElement('div');
    host.id = 'debug-host';
    host.innerHTML = `
      <button id="dbg-toggle">🐞 Debug</button>
      <div id="dbg-panel" class="hidden">
        <div class="dbg-head">
          <strong>Debug log</strong>
          <span class="dbg-dot" id="dbg-dot"></span>
          <div class="dbg-actions">
            <button id="dbg-dump">Dump state</button>
            <button id="dbg-clear">Clear</button>
          </div>
        </div>
        <div id="dbg-body"></div>
      </div>`;
    document.body.appendChild(host);

    const panel = this.panelEl = host.querySelector('#dbg-panel');
    const body = this.bodyEl = host.querySelector('#dbg-body');
    const toggle = host.querySelector('#dbg-toggle');
    const dot = host.querySelector('#dbg-dot');

    toggle.addEventListener('click', () => {
      panel.classList.toggle('hidden');
      toggle.classList.toggle('on');
      if (!panel.classList.contains('hidden')) this._render();
    });
    host.querySelector('#dbg-clear').addEventListener('click', () => { this.entries.length = 0; this._render(); });
    host.querySelector('#dbg-dump').addEventListener('click', () => this._dumpState());

    // live badge: flashes on new entries
    this._flash = (color) => {
      dot.style.background = color;
      dot.style.animation = 'none';
      requestAnimationFrame(() => { dot.style.animation = 'dbgFlash .8s ease'; });
    };
    void body;
    this._tickColor = '#3b82f6';
  }

  log(level = 'info', message) {
    const e = { t: new Date().toLocaleTimeString('en-GB', { hour12: false }), level, message: String(message) };
    this.entries.push(e);
    if (this.entries.length > this.max) this.entries.shift();
    this._flash(COLORS[level] || COLORS.info);
    if (!this.panelEl.classList.contains('hidden')) this._render();
  }

  info(message) { this.log('info', message); }
  ok(message) { this.log('ok', message); }
  warn(message) { this.log('warn', message); }
  error(message) { this.log('error', message); }

  // Friendly labels for every dj event so you can follow the pipeline.
  listen(dj) {
    dj.setListener((ev) => {
      switch (ev.type) {
        case 'style': this.info(`style -> ${ev.name}`); break;
        case 'enqueued': this.step(`queued #${ev.index + 1} "${ev.title}" — ${ev.artist}`); break;
        case 'status':
          if (ev.status === 'converting') this.step(`converting "${ev.title}"…`);
          if (ev.status === 'error') this.error(`conversion failed: "${ev.title}" → ${ev.error || ''}`);
          break;
        case 'ready':
          this.ok(`ready  ✓ "${ev.title}"${ev.fallback ? '  (synth fallback)' : ''}`);
          break;
        case 'playing': this.ok(`playing ▶ #${ev.index + 1} "${ev.title}"`); break;
        case 'paused': this.info(`paused: ${ev.paused}`); break;
        case 'loop': this.info(`loop ${ev.on}`); break;
        case 'crossfade': this.info(`crossfade ${ev.on}`); break;
        case 'error': this.error(`search: ${ev.message}`); break;
        default: this.info(ev.type);
      }
    });
  }

  step(message) { this.log('step', message); }

  // Dump current app/engine state as JSON for inspection.
  dump(payload) {
    this._render(payload);
  }

  _dumpState() {
    const w = window;
    const dj = w.__DJ__ || null;
    const base = {
      location: `${location.origin}${location.pathname}`,
      userAgent: navigator.userAgent,
      audioCtxState: dj?.engine?.ctx?.state ?? 'n/a',
    };
    const djState = dj ? {
      style: dj.style,
      currentId: dj.currentId,
      headIdx: dj.headIdx,
      queueSize: dj.conveyor?.order?.length ?? 0,
      states: dj.conveyor ? Object.fromEntries([...dj.conveyor.states]) : {},
      playedIds: [...(dj.playedIds || [])],
    } : 'no DJ app created yet';
    this._render({ base, dj: djState });
  }

  _render(payload) {
    if (!this.bodyEl) return;
    const el = this.bodyEl;
    el.innerHTML = '';
    if (payload) {
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(payload, null, 2);
      el.appendChild(pre);
      const hr = document.createElement('hr');
      el.appendChild(hr);
    }
    for (const e of [...this.entries].reverse()) {
      const div = document.createElement('div');
      div.className = `dbg-line ${e.level}`;
      div.innerHTML = `<span class="dbg-t">${e.t}</span><span class="dbg-lv">${e.level}</span>${escapeHtml(e.message)}`;
      el.appendChild(div);
    }
    el.scrollTop = el.scrollHeight;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

// Install a single global debugger and expose it.
export function installDebug() {
  if (window.dbg) return window.dbg;
  window.dbg = new Debugger();
  return window.dbg;
}

export default Debugger;