// Tiny SVG charting (no libraries). One function: drawChart(host, options).
//
// options = {
//   height: 300,
//   series:  [{ name, color, dashed, width, area, markerR, points: [{x:'YYYY-MM-DD', y, real?}] }],   // real:false = interpolated, no marker
//   candles: [{ x, o, h, l, c }],                       // optional, drawn instead of/in addition to lines
//   marks:   [{ x, y, r, fill, stroke, shape:'circle'|'diamond' }],
//   notes:   [{ x, y, text, dx, dy, anchor, color, weight }],
//   xDomain: ['YYYY-MM-DD', 'YYYY-MM-DD'],              // force the x axis to cover at least this span (e.g. the whole calendar month)
//   daily:   true,                                      // one x tick per calendar day (thinned automatically when crowded)
//   xTicks:  ['YYYY-MM-DD', ...],                       // optional fixed x ticks (default: evenly spaced)
//   hover:   { points: [{ x, y, data }], tooltip: (data) => Node },
// }
import { clear, dayNum, h, mmdd, monthName, monYear, parseDay, titleCase } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  return e;
};
const UP = '#15803D', DOWN = '#B91C1C', GRID = '#E2E8F0', LABEL = '#64748B';

function niceTicks(min, max, count) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(10));
  return { ticks, step };
}

export function drawChart(host, o) {
  const render = () => {
    clear(host);
    host.style.position = 'relative';
    const W = host.clientWidth || 800;
    const H = o.height || 300;
    const m = { l: 58, r: 16, t: 14, b: o.daily ? 46 : 32 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;

    const xs = [], ys = [];
    for (const s of o.series || []) for (const p of s.points) { xs.push(parseDay(p.x)); ys.push(p.y); }
    for (const c of o.candles || []) { xs.push(parseDay(c.x)); ys.push(c.h, c.l); }
    for (const k of o.marks || []) { xs.push(parseDay(k.x)); ys.push(k.y); }
    if (!xs.length) { host.append(h('div', { class: 'pdf-empty' }, 'No data for this range.')); return; }

    let dataMin = Math.min(...xs), dataMax = Math.max(...xs);
    if (o.xDomain) { dataMin = Math.min(dataMin, parseDay(o.xDomain[0])); dataMax = Math.max(dataMax, parseDay(o.xDomain[1])); }
    let xMin = dataMin, xMax = dataMax;
    if (xMin === xMax) { xMin -= 864e5; xMax += 864e5; }
    const xPad = (xMax - xMin) * (o.xPad ?? 0.03);
    xMin -= xPad; xMax += xPad;
    let yMin = Math.min(...ys), yMax = Math.max(...ys);
    const yPad = ((yMax - yMin) || Math.abs(yMax) * 0.01 || 1) * (o.yPad ?? 0.12);
    yMin -= yPad; yMax += yPad;

    const X = (ms) => m.l + ((ms - xMin) / (xMax - xMin)) * pw;
    const Y = (v) => m.t + ((yMax - v) / (yMax - yMin)) * ph;

    const svg = S('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.label || 'chart' });
    const { ticks, step } = niceTicks(yMin, yMax, o.yTicks ?? 5);
    const dec = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
    for (const t of ticks) {
      svg.append(S('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: GRID, 'stroke-width': 1 }));
      const lab = S('text', { x: m.l - 10, y: Y(t) + 4, 'text-anchor': 'end', 'font-size': 11, fill: LABEL });
      lab.textContent = t.toFixed(dec);
      svg.append(lab);
    }
    // x ticks
    let xt, dayStep = 0, wide = true;
    const span = Math.round((dataMax - dataMin) / 864e5);
    if (o.xTicks) xt = o.xTicks.map(parseDay);
    else if (o.daily) {
      // every day if its label fits (compact "21" labels need ~22px, "MM-DD" ~54px); otherwise thin to evenly spaced days
      const fit = Math.floor(pw / 22);
      if (span + 1 <= fit) { dayStep = 1; wide = span + 1 <= Math.floor(pw / 54); }
      else { dayStep = Math.max(1, Math.ceil(span / Math.max(2, Math.floor(pw / 56)))); wide = true; }
      xt = [];
      for (let i = 0; i <= span; i += dayStep) xt.push(dataMin + i * 864e5);
    } else {
      const n = Math.max(2, Math.min(9, Math.floor(pw / 95)));
      xt = Array.from({ length: n }, (_, i) => dataMin + ((dataMax - dataMin) * i) / (n - 1 || 1));
    }
    const longRange = dataMax - dataMin > 400 * 864e5;
    xt.forEach((t, i) => {
      if (o.daily) {
        svg.append(S('line', { x1: X(t), x2: X(t), y1: m.t, y2: m.t + ph, stroke: dayStep === 1 ? '#F1F5F9' : 'none', 'stroke-width': 1 }));
        svg.append(S('line', { x1: X(t), x2: X(t), y1: m.t + ph, y2: m.t + ph + 4, stroke: '#CBD5E1', 'stroke-width': 1 }));
      }
      const lab = S('text', { x: X(t), y: H - m.b + 20, 'text-anchor': 'middle', 'font-size': 11, fill: LABEL });
      if (o.daily && dayStep === 1 && !wide) {                       // 21 22 23 … with the month on a second line
        lab.textContent = dayNum(t);
        if (i === 0 || dayNum(t) === '01') {
          const mo = S('text', { x: X(t), y: H - m.b + 34, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 600, fill: '#94A3B8' });
          mo.textContent = monthName(t).toUpperCase();
          svg.append(mo);
        }
      } else lab.textContent = longRange ? monYear(t) : mmdd(t);
      svg.append(lab);
    });

    // candles
    const cs = o.candles || [];
    if (cs.length) {
      const cw = Math.max(1.5, Math.min(14, (pw / cs.length) * 0.62));
      for (const c of cs) {
        const x = X(parseDay(c.x)), up = c.c >= c.o, col = up ? UP : DOWN;
        svg.append(S('line', { x1: x, x2: x, y1: Y(c.h), y2: Y(c.l), stroke: col, 'stroke-width': 1.2 }));
        const top = Y(Math.max(c.o, c.c)), bh = Math.max(1, Math.abs(Y(c.o) - Y(c.c)));
        svg.append(S('rect', { x: x - cw / 2, y: top, width: cw, height: bh, fill: col, rx: 1 }));
      }
    }
    // series
    for (const s of o.series || []) {
      if (!s.points.length) continue;
      const pts = s.points.map((p) => [X(parseDay(p.x)), Y(p.y)]);
      const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      if (s.area) {
        const base = m.t + ph;
        svg.append(S('path', { d: `${d} L${pts[pts.length - 1][0].toFixed(1)} ${base} L${pts[0][0].toFixed(1)} ${base} Z`, fill: s.color, 'fill-opacity': 0.07 }));
      }
      svg.append(S('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2.25, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
        'stroke-dasharray': s.dashed ? '6 5' : null }));
      if (s.markerR) s.points.forEach((pt, i) => { if (pt.real !== false) svg.append(S('circle', { cx: pts[i][0], cy: pts[i][1], r: s.markerR, fill: s.color })); });
    }
    // marks
    for (const k of o.marks || []) {
      const cx = X(parseDay(k.x)), cy = Y(k.y), r = k.r || 5;
      if (k.shape === 'diamond') {
        svg.append(S('path', { d: `M${cx} ${cy - r}L${cx + r} ${cy}L${cx} ${cy + r}L${cx - r} ${cy}Z`, fill: k.fill, stroke: k.stroke || '#fff', 'stroke-width': 1.5 }));
      } else {
        svg.append(S('circle', { cx, cy, r, fill: k.fill, stroke: k.stroke || 'none', 'stroke-width': k.stroke ? 2.5 : 0 }));
      }
    }
    // notes
    for (const n of o.notes || []) {
      const t = S('text', { x: X(parseDay(n.x)) + (n.dx || 0), y: Y(n.y) + (n.dy || 0), 'text-anchor': n.anchor || 'start', 'font-size': 12,
        'font-weight': n.weight || 600, fill: n.color || '#0F172A' });
      t.textContent = n.text;
      svg.append(t);
    }
    host.append(svg);

    // hover
    const hv = o.hover;
    if (hv && hv.points.length) {
      const pts = hv.points.map((p) => ({ ms: parseDay(p.x), y: p.y, data: p.data })).sort((a, b) => a.ms - b.ms);
      const guide = S('line', { y1: m.t, y2: m.t + ph, stroke: '#94A3B8', 'stroke-width': 1, 'stroke-dasharray': '3 3', visibility: 'hidden' });
      const dot = S('circle', { r: 5, fill: '#0F172A', stroke: '#fff', 'stroke-width': 2, visibility: 'hidden' });
      const tip = h('div', { class: 'tooltip', hidden: true });
      const cap = S('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent' });
      svg.append(guide, dot, cap);
      host.append(tip);
      const move = (ev) => {
        const r = svg.getBoundingClientRect();
        const cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
        let best = pts[0];
        for (const p of pts) if (Math.abs(X(p.ms) - cx) < Math.abs(X(best.ms) - cx)) best = p;
        const px = X(best.ms), py = Y(best.y);
        guide.setAttribute('x1', px); guide.setAttribute('x2', px); guide.setAttribute('visibility', 'visible');
        dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible');
        clear(tip); tip.append(hv.tooltip(best.data)); tip.hidden = false;
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        tip.style.left = Math.max(0, px + 14 + tw > W ? px - tw - 14 : px + 14) + 'px';
        tip.style.top = Math.min(Math.max(0, py - 10), H - th) + 'px';
      };
      const leave = () => { guide.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; };
      cap.addEventListener('mousemove', move);
      cap.addEventListener('touchmove', move, { passive: true });
      cap.addEventListener('mouseleave', leave);
      cap.addEventListener('touchend', leave);
    }
  };

  render();
  if (window.ResizeObserver) {
    let last = host.clientWidth;
    const ro = new ResizeObserver(() => {
      if (!host.isConnected) { ro.disconnect(); return; }
      if (Math.abs(host.clientWidth - last) > 2) { last = host.clientWidth; render(); }
    });
    ro.observe(host);
  }
}

// Little legend line used above the charts (solid or dashed sample + label).
export function legendItem(color, label, dashed = false, diamond = false) {
  const sample = document.createElementNS(NS, 'svg');
  sample.setAttribute('width', 30); sample.setAttribute('height', 10); sample.setAttribute('viewBox', '0 0 30 10');
  if (diamond) {
    const p = S('path', { d: 'M15 0L20 5L15 10L10 5Z', fill: color });
    sample.append(p);
  } else {
    sample.append(S('line', { x1: 1, x2: 29, y1: 5, y2: 5, stroke: color, 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-dasharray': dashed ? '6 5' : null }));
  }
  return h('span', { class: 'it' }, sample, titleCase(label));
}
