// On-screen debugger. Logs every step of the DJ pipeline in a floating panel so
// you can watch where things go wrong without digging through DevTools. Visitors
// never see it: the panel only appears on localhost, with ?debug in the URL, or
// after `localStorage.setItem('udj:debug','1')`. Without the panel, `window.dbg`
// still keeps the log, so `dbg.dump()` works from the console anywhere.

const COLORS = {
  info: '#3b82f6',
  ok: '#16a34a',
  warn: '#d97706',
  error: '#dc2626',
  step: '#7c3aed',
};

export class Debugger {
  constructor({ max = 200, ui = true } = {}) {
    this.enabled = true;
    this.max = max;
    this.entries = [];
    this._flash = () => {};
    if (ui) this._createUI();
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
    if (this.panelEl && !this.panelEl.classList.contains('hidden')) this._render();
  }

  info(message) { this.log('info', message); }
  ok(message) { this.log('ok', message); }
  warn(message) { this.log('warn', message); }
  error(message) { this.log('error', message); }

  step(message) { this.log('step', message); }

  // Dump current app/engine state as JSON for inspection.
  dump(payload) {
    if (!this.bodyEl) return payload || this.entries;
    this._render(payload);
    return undefined;
  }

  _dumpState() {
    const app = window.__UDJ || null;
    this._render({
      location: `${location.origin}${location.pathname}`,
      userAgent: navigator.userAgent,
      audioCtxState: app?.ctx?.state ?? 'n/a',
      engine: app?.engine ?? 'n/a',
      tracks: app?.plan?.tracks?.length ?? 0,
    });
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
export function debugVisible(loc = location, store = null) {
  try {
    if (/(^|[?&])debug(=|&|$)/.test(loc.search || '')) return true;
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname || '')) return true;
    const ls = store || (typeof localStorage !== 'undefined' ? localStorage : null);
    return !!(ls && ls.getItem('udj:debug') === '1');
  } catch { return false; }
}

export function installDebug() {
  if (window.dbg) return window.dbg;
  window.dbg = new Debugger({ ui: debugVisible() });
  return window.dbg;
}

export default Debugger;