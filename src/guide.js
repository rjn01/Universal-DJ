// "How it works": a guided walk through the page. Each step spotlights one
// real control, points at it with a brass arrow and explains it on a small
// ticket-stub card. Steps whose control is hidden right now (the transport
// before a set exists, for example) are skipped, so the walk always matches
// what the visitor can actually see.

const PAD = 8;       // spotlight padding around the target
const GAP = 18;      // space between target and card (the arrow lives here)
const MARGIN = 12;   // keep the card this far from the viewport edge

// Pure: where the card goes relative to a target rect, inside the viewport.
// Prefers below, then above, then right, then left; always clamped on screen.
export function placeCard(target, card, view, gap = GAP, margin = MARGIN) {
  const clampX = (x) => Math.max(margin, Math.min(view.width - card.width - margin, x));
  const clampY = (y) => Math.max(margin, Math.min(view.height - card.height - margin, y));
  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  const fits = {
    below: target.bottom + gap + card.height + margin <= view.height,
    above: target.top - gap - card.height - margin >= 0,
    right: target.right + gap + card.width + margin <= view.width,
    left: target.left - gap - card.width - margin >= 0,
  };
  if (fits.below) return { side: 'below', left: clampX(cx - card.width / 2), top: target.bottom + gap };
  if (fits.above) return { side: 'above', left: clampX(cx - card.width / 2), top: target.top - gap - card.height };
  if (fits.right) return { side: 'right', left: target.right + gap, top: clampY(cy - card.height / 2) };
  if (fits.left) return { side: 'left', left: target.left - gap - card.width, top: clampY(cy - card.height / 2) };
  // target bigger than the screen: float the card over its lower part
  return { side: 'over', left: clampX(cx - card.width / 2), top: clampY(view.height - card.height - margin) };
}

// Pure: the arrow sits in the gap and points from the card to the target.
export function placePointer(target, placed, card, view) {
  const cx = Math.max(target.left + 16, Math.min(target.right - 16, placed.left + card.width / 2));
  const cy = Math.max(target.top + 16, Math.min(target.bottom - 16, placed.top + card.height / 2));
  switch (placed.side) {
    case 'below': return { x: cx, y: target.bottom + 2, angle: -90 };
    case 'above': return { x: cx, y: target.top - 2, angle: 90 };
    case 'right': return { x: target.right + 2, y: cy, angle: 180 };
    case 'left': return { x: target.left - 2, y: cy, angle: 0 };
    default: return { x: Math.min(view.width - 24, cx), y: placed.top - 6, angle: -90 };
  }
}

// Pure: keep only the steps whose target is on the page and visible now.
export function visibleSteps(steps, resolve) {
  return steps.filter((s) => {
    const el = resolve(s);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

const ARROW = `<svg viewBox="0 0 48 24" width="48" height="24" aria-hidden="true" focusable="false">
  <path d="M2 12h34" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
  <path d="M30 4l12 8-12 8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

export class Guide {
  constructor(steps, { onClose } = {}) {
    this.allSteps = steps;
    this.onClose = onClose;
    this.steps = [];
    this.i = 0;
    this.root = null;
    this.returnFocus = null;
    this.raf = 0;
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.onKey = this.onKey.bind(this);
    this.reflow = this.reflow.bind(this);
  }

  get open() { return !!this.root; }

  start() {
    this.steps = visibleSteps(this.allSteps, (s) => document.querySelector(s.target));
    if (!this.steps.length) return;
    this.returnFocus = document.activeElement;
    this.build();
    this.i = 0;
    this.show();
  }

  build() {
    const root = document.createElement('div');
    root.className = 'guide';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'guide-title');
    root.setAttribute('aria-describedby', 'guide-body');
    root.innerHTML = `
      <div class="guide-spot" aria-hidden="true"></div>
      <div class="guide-pointer" aria-hidden="true">${ARROW}</div>
      <section class="guide-card">
        <p class="guide-count"><span>How it works</span><b class="guide-step"></b></p>
        <h2 class="guide-title" id="guide-title"></h2>
        <p class="guide-body" id="guide-body"></p>
        <div class="guide-actions">
          <button type="button" class="guide-skip">Skip</button>
          <span class="guide-nav">
            <button type="button" class="guide-back">Back</button>
            <button type="button" class="guide-next">Next</button>
          </span>
        </div>
      </section>`;
    // clicks on the dimmed page do nothing: the walk is modal until closed
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.classList.contains('guide-skip')) this.close();
      else if (b.classList.contains('guide-back')) this.go(-1);
      else if (b.classList.contains('guide-next')) this.go(1);
    });
    document.body.appendChild(root);
    document.addEventListener('keydown', this.onKey, true);
    window.addEventListener('resize', this.reflow);
    window.addEventListener('scroll', this.reflow, { passive: true, capture: true });
    this.root = root;
    this.card = root.querySelector('.guide-card');
    this.spot = root.querySelector('.guide-spot');
    this.pointer = root.querySelector('.guide-pointer');
  }

  go(dir) {
    const next = this.i + dir;
    if (next >= this.steps.length) { this.close(); return; }
    if (next < 0) return;
    this.i = next;
    this.show();
  }

  show() {
    const step = this.steps[this.i];
    const el = document.querySelector(step.target);
    if (!el) { this.go(1); return; }
    this.root.querySelector('.guide-step').textContent = `${this.i + 1} / ${this.steps.length}`;
    this.root.querySelector('.guide-title').textContent = step.title;
    this.root.querySelector('.guide-body').textContent = step.body;
    this.root.querySelector('.guide-back').disabled = this.i === 0;
    this.root.querySelector('.guide-next').textContent = this.i === this.steps.length - 1 ? 'Done' : 'Next';
    this.root.classList.remove('settled');
    el.scrollIntoView({ block: 'center', behavior: this.still ? 'auto' : 'smooth' });
    // place once the scroll has (mostly) landed, then keep it glued
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.reflow();
      this.root.classList.add('settled');
      this.root.querySelector('.guide-next').focus({ preventScroll: true });
    }, this.still ? 0 : 380);
    this.reflow();
  }

  reflow() {
    if (!this.root) return;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      const step = this.steps[this.i];
      const el = step && document.querySelector(step.target);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const target = {
        top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2,
        right: r.right + PAD, bottom: r.bottom + PAD,
      };
      Object.assign(this.spot.style, {
        top: `${target.top}px`, left: `${target.left}px`, width: `${target.width}px`, height: `${target.height}px`,
      });
      const view = { width: window.innerWidth, height: window.innerHeight };
      const card = { width: this.card.offsetWidth, height: this.card.offsetHeight };
      const placed = placeCard(target, card, view);
      this.card.style.left = `${placed.left}px`;
      this.card.style.top = `${placed.top}px`;
      const p = placePointer(target, placed, card, view);
      this.pointer.style.setProperty('--px', `${p.x}px`);
      this.pointer.style.setProperty('--py', `${p.y}px`);
      this.pointer.style.setProperty('--angle', `${p.angle}deg`);
      this.root.dataset.side = placed.side;
    });
  }

  onKey(e) {
    if (!this.root) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    const inCard = this.card.contains(e.target);
    if (e.key === 'ArrowRight' || (e.key === 'Enter' && !inCard)) { e.preventDefault(); e.stopPropagation(); this.go(1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.go(-1); return; }
    if (e.key === ' ' && !inCard) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Tab') {
      const f = [...this.card.querySelectorAll('button:not(:disabled)')];
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (!inCard) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  close() {
    if (!this.root) return;
    clearTimeout(this.settleTimer);
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.reflow);
    window.removeEventListener('scroll', this.reflow, { capture: true });
    this.root.remove();
    this.root = null;
    const back = this.returnFocus;
    if (back && document.contains(back)) back.focus({ preventScroll: true });
    if (this.onClose) this.onClose();
  }
}

export default { Guide, placeCard, placePointer, visibleSteps };
