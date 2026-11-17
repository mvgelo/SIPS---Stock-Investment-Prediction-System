

import { parseDay } from './util.js';

const DAY = 864e5;
export const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export function fillDaily(points) {
  if (points.length < 2) return points.map((p) => ({ ...p, real: true }));
  const sorted = [...points].sort((a, b) => parseDay(a.x) - parseDay(b.x));
  const out = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1], t0 = parseDay(a.x), gap = Math.round((parseDay(b.x) - t0) / DAY);
    out.push({ x: a.x, y: a.y, real: true });
    for (let d = 1; d < gap; d++) out.push({ x: isoDay(t0 + d * DAY), y: a.y + ((b.y - a.y) * d) / gap, real: false });
  }
  const last = sorted[sorted.length - 1];
  out.push({ x: last.x, y: last.y, real: true });
  return out;
}

export function dailyRows(rows, key, opts = {}) {
  const src = opts.before ? [opts.before, ...rows] : rows;
  const byDate = new Map(src.map((r) => [r.date, r]));
  let last = null;
  const all = fillDaily(src.map((r) => ({ x: r.date, y: r[key] }))).map((p) => {
    const row = byDate.get(p.x) || null;
    if (row) last = row;
    return { x: p.x, y: p.y, real: p.real, row, last };
  });
  return opts.from ? all.filter((p) => p.x >= opts.from) : all;
}
