// The stub's security print: engraved guilloché waves (the fine interlaced
// lines on banknotes and premium concert tickets) plus a barcode made from
// the ticket number. Drawn as SVG at the stub's real size, so the pattern
// never stretches when the stub turns from a column (desktop) into a strip
// (phone).

// Pure: one path per engraved line, running along the stub's long side.
// Lines share a carrier wave and drift in phase and amplitude, which is what
// makes guilloché moiré. Deterministic for a given size and count.
export function guillochePaths(w, h, { lines = 24, step = 3 } = {}) {
  const vertical = h >= w;
  const long = vertical ? h : w;
  const short = vertical ? w : h;
  const mid = short / 2;
  const paths = [];
  for (let k = 0; k < lines; k++) {
    // amplitudes spread from a tight core to the full width of the stub
    const amp = short * Math.min(0.46, 0.12 + 0.34 * (k / Math.max(1, lines - 1)));
    const phase = k * 0.42;
    let d = '';
    for (let t = 0; t <= long; t += step) {
      // a carrier wave, an envelope and a counter-wave: the rosette moiré
      const wave = Math.sin(t / (long / 21) + phase) * (0.62 + 0.38 * Math.cos(t / (long / 4.6)))
        + 0.28 * Math.sin(t / (long / 9) - phase * 1.7);
      const across = Math.max(1, Math.min(short - 1, mid + wave * amp * 0.78));
      const x = vertical ? across : t;
      const y = vertical ? t : across;
      d += `${t === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    paths.push(d);
  }
  return paths;
}

// Pure: bar widths (1..3) for a code string, alternating bar/space, with the
// guard bars a real barcode starts and ends with. Same code, same barcode.
export function barcodeBars(code) {
  const s = String(code || '000000');
  const bars = [1, 1, 1, 1];
  for (const ch of s) {
    const n = ch.charCodeAt(0);
    bars.push(1 + (n % 3), 1 + ((n >> 2) % 2), 1 + ((n >> 1) % 3), 1);
  }
  bars.push(1, 1, 1, 1);
  return bars;
}

const NS = 'http://www.w3.org/2000/svg';

function draw(stub, svg, code) {
  const r = stub.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.replaceChildren();
  const vertical = h >= w;
  guillochePaths(w, h, { lines: vertical ? 40 : 26 }).forEach((d, k) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', k % 3 ? 'g-brass' : 'g-genre');
    svg.appendChild(p);
  });
  // engraved double frame, inset like a security-printed ticket
  for (const inset of [7, 10]) {
    const f = document.createElementNS(NS, 'rect');
    f.setAttribute('x', inset); f.setAttribute('y', inset);
    f.setAttribute('width', Math.max(0, w - inset * 2)); f.setAttribute('height', Math.max(0, h - inset * 2));
    f.setAttribute('rx', 4);
    f.setAttribute('class', 'g-frame');
    svg.appendChild(f);
  }
  // barcode: along the bottom of a column stub, up the right end of a strip
  const bars = barcodeBars(code);
  const total = bars.reduce((a, b) => a + b, 0);
  const span = vertical ? Math.min(w - 36, 120) : Math.min(h - 20, 64);
  const unit = span / total;
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'g-barcode');
  let pos = 0;
  bars.forEach((b, i) => {
    if (i % 2 === 0) {
      const rect = document.createElementNS(NS, 'rect');
      if (vertical) {
        rect.setAttribute('x', ((w - span) / 2 + pos).toFixed(2));
        rect.setAttribute('y', h - 46);
        rect.setAttribute('width', (b * unit).toFixed(2));
        rect.setAttribute('height', 24);
      } else {
        rect.setAttribute('x', w - 40);
        rect.setAttribute('y', ((h - span) / 2 + pos).toFixed(2));
        rect.setAttribute('width', 24);
        rect.setAttribute('height', (b * unit).toFixed(2));
      }
      g.appendChild(rect);
    }
    pos += b * unit;
  });
  svg.appendChild(g);
}

// Mount the print behind the stub's content and keep it fitted.
export function mountGuilloche(stub) {
  if (!stub || stub.querySelector('.guilloche')) return { setCode() {} };
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'guilloche');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  stub.prepend(svg);
  let code = '000000';
  let raf = 0;
  const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => draw(stub, svg, code)); };
  if (typeof ResizeObserver === 'function') new ResizeObserver(redraw).observe(stub);
  else window.addEventListener('resize', redraw);
  redraw();
  return { setCode(next) { code = String(next || '000000'); redraw(); } };
}

export default { guillochePaths, barcodeBars, mountGuilloche };
