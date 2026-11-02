// Small helpers shared by every page: DOM builder, icons, number/date formatting, global state.

export const state = {
  user: null,                         // {id, name}
  fx: { rate: 61.82, date: null, source: 'fallback' },
};

// ---------- forecast length (shared by the Prediction Center and Reports; survives page changes and reloads) ----------
const LEN_MAX = { days: 365, weeks: 52, months: 12 };
const LEN_KEY = 'sips.forecastLength';
const LEN_DEFAULT = { amount: 1, unit: 'weeks' };
export const forecastLength = {
  valid(v) { return !!v && LEN_MAX[v.unit] && Number.isInteger(v.amount) && v.amount >= 1 && v.amount <= LEN_MAX[v.unit]; },
  get() {
    try { const v = JSON.parse(sessionStorage.getItem(LEN_KEY)); if (this.valid(v)) return { amount: v.amount, unit: v.unit }; } catch { /* none saved */ }
    return { ...LEN_DEFAULT };
  },
  set(v) { if (this.valid(v)) { try { sessionStorage.setItem(LEN_KEY, JSON.stringify({ amount: v.amount, unit: v.unit })); } catch { /* storage blocked */ } } },
  fromParams(params = {}) {            // ?n=2&u=weeks in the URL wins over the saved value (and becomes the saved value)
    const v = { amount: Number(params.n), unit: params.u };
    if (this.valid(v)) { this.set(v); return v; }
    return this.get();
  },
  reset() { try { sessionStorage.removeItem(LEN_KEY); } catch { /* ignore */ } },
};

// ---------- DOM ----------
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;                 // only ever used with static icon markup
    else if (k in el && k !== 'list' && typeof v !== 'object') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return el;
}
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

// ---------- icons (Lucide paths) ----------
const P = {
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
  file: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  minus: '<circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/>',
  chart: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
  down: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  chev: '<polyline points="6 9 12 15 18 9"/>',
  right: '<polyline points="9 18 15 12 9 6"/>',
  left: '<polyline points="15 18 9 12 15 6"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
};
export function icon(name, size = 20, color = 'currentColor', sw = 2) {
  const s = h('span', { class: 'ico', style: { display: 'inline-grid', flex: 'none', width: size + 'px', height: size + 'px' } });
  s.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return s;
}

// ---------- formatting ----------
const nf = (v, d = 2) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const usd = (v) => (v == null || isNaN(v) ? '—' : (v < 0 ? '−$' : '$') + nf(Math.abs(v)));
export const php = (v, rate = state.fx.rate) => (v == null || isNaN(v) ? '—' : (v < 0 ? '−₱' : '₱') + nf(Math.abs(v * rate)));
export const pct = (v, d = 2) => (v == null || isNaN(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + '%');
export const intFmt = (v) => Number(v).toLocaleString('en-US');
export function compact(v) {
  const a = Math.abs(v);
  return a >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : String(v);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
export const parseDay = (s) => Date.parse(s + 'T00:00:00Z');             // 'YYYY-MM-DD' -> ms (UTC, no timezone drift)
export function dayLabel(s) { const d = new Date(parseDay(s)); return `${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCDate())}, ${d.getUTCFullYear()}`; }
export function shortDay(s) { const d = new Date(parseDay(s)); return `${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCDate())}`; }
export function mmdd(ms) { const d = new Date(ms); return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
export function dayNum(ms) { return pad(new Date(ms).getUTCDate()); }
export function monthName(ms) { return MONTHS[new Date(ms).getUTCMonth()]; }
export function monDay(ms) { const d = new Date(ms); return `${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCDate())}`; }
export function monYear(ms) { const d = new Date(ms); return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`; }
export function stamp(unix) {                                             // 2026-10-20 21:13 (local time)
  const d = new Date(unix * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function stampShort(unix) {
  const d = new Date(unix * 1000);
  return `${MONTHS[d.getMonth()]} ${pad(d.getDate())}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// "forecast: current → next 1 week" -> "Forecast: Current → Next 1 Week" (first letter of every word; used for labels, not sentences)
export const titleCase = (s) => String(s).replace(/(^|[\s(\-/])([a-z])/g, (m, a, b) => a + b.toUpperCase());
export const initials = (t) => t.slice(0, 2).toUpperCase();
export const chgClass = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
