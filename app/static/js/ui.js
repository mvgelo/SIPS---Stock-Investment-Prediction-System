
import { api } from './api.js';
import { append, clear, h, icon, initials, state, titleCase } from './util.js';

export const go = (hash) => { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; };

export function btn(label, { kind = 'secondary', ico, onClick, small, full, disabled, title } = {}) {
  const b = h('button', { class: `btn ${kind}${small ? ' small' : ''}${full ? ' full' : ''}`, type: 'button', disabled, title, onClick },
    ico && icon(ico, small ? 14 : 16), h('span', { class: 'lbl' }, titleCase(label)));
  b.busy = (on, text) => {
    b.disabled = on;
    clear(b);
    append(b, on ? [h('span', { class: 'spin' }), titleCase(text || label)] : [ico && icon(ico, small ? 14 : 16), h('span', { class: 'lbl' }, titleCase(label))]);
  };
  return b;
}
const TIMING = {
  favorable: ['Favorable', 'check', 'favorable'],
  neutral: ['Neutral', 'minus', 'neutral'],
  unfavorable: ['Unfavorable', 'alert', 'unfavorable'],
};
export function timingBadge(timing) {
  const t = TIMING[timing];
  if (!t) return h('span', { class: 'badge pending' }, '—');
  return h('span', { class: `badge ${t[2]}` }, icon(t[1], 16, 'currentColor', 2.25), t[0]);
}

export const pendingBadge = () => h('span', { class: 'skel', title: 'Analyzing', 'aria-label': 'Analyzing', style: { display: 'inline-block', width: '96px', height: '30px', borderRadius: '999px' } });
export const TIMING_INFO = TIMING;

export function segmented(items, value, onChange) {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': 'Display options' });
  const set = (v) => { for (const b of el.children) { b.classList.toggle('active', b.dataset.v === v); b.setAttribute('aria-pressed', String(b.dataset.v === v)); } };
  for (const it of items) {
    el.append(h('button', { type: 'button', 'data-v': it.value, 'aria-pressed': String(it.value === value), class: it.value === value ? 'active' : '', onClick: () => { set(it.value); onChange(it.value); } }, titleCase(it.label)));
  }
  el.set = set;
  return el;
}

export const skeleton = (height = 20, width = '100%') => h('div', { class: 'skel', style: { height: height + 'px', width } });

export function chartSkeleton(height = 300) {
  const el = h('div', { class: 'skel-chart', style: { height: height + 'px' }, role: 'status', 'aria-label': 'Loading chart' });
  el.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 800 300" preserveAspectRatio="none" aria-hidden="true">
    ${[40, 100, 160, 220].map((y) => `<line x1="0" x2="800" y1="${y}" y2="${y}" stroke="#EEF1F6" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')}
    <path class="skel-wave" d="M0 210 C 70 150, 130 230, 210 175 S 340 85, 430 140 S 590 220, 670 125 S 760 95, 800 85" fill="none" stroke="#E2E8F0" stroke-width="4" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    ${[40, 170, 300, 430, 560, 690].map((x) => `<rect class="skel-wave" x="${x}" y="272" width="60" height="9" rx="4" fill="#EEF1F6"/>`).join('')}
  </svg>`;
  return el;
}

export const skelText = (width = '60%', height = 12) => h('div', { class: 'skel', style: { width, height: height + 'px', borderRadius: '6px' } });

export function tableSkeletonRows(count, widths) {
  return Array.from({ length: count }, () => h('tr', { 'aria-hidden': 'true' },
    widths.map((w, i) => h('td', { class: i ? 'r' : '', style: i ? { textAlign: 'right' } : null }, h('div', { class: 'skel', style: { width: w, height: '14px', borderRadius: '6px', marginLeft: i ? 'auto' : null } })))));
}

export const statCardSkeleton = () => h('div', { class: 'card stat', 'aria-hidden': 'true' }, skelText('45%', 12), skelText('70%', 26), skelText('55%', 12));
export const chartCardSkeleton = (height = 290) => h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' }, 'aria-hidden': 'true' },
  h('div', { class: 'card-head' }, skelText('240px', 18), skelText('220px', 14)), chartSkeleton(height));

export function bootSkeleton() {
  const app = clear(document.getElementById('app'));
  app.append(h('div', { class: 'app', 'aria-busy': 'true' },
    h('aside', { class: 'sidebar' }, h('div', { class: 'logo' }, h('div', { class: 'logo-mark' }, icon('chart', 20, '#fff', 2.25))),
      ...[1, 2, 3].map(() => h('div', { class: 'skel dark', style: { height: '40px', margin: '0 0 8px' } }))),
    h('div', { class: 'main' }, h('header', { class: 'topbar' }, skelText('160px', 20)),
      h('div', { class: 'content' }, skelText('340px', 40), h('div', { class: 'card', style: { padding: '24px', display: 'grid', gap: '14px' } }, ...[1, 2, 3, 4].map(() => skeleton(44)))))));
}
export function emptyState(ico, title, text, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'ring' }, icon(ico, 26, '#2563EB')), h('h3', {}, titleCase(title)), text && h('p', { class: 'muted' }, text), action);
}
export function statCard(label, value, sub) {
  const v = h('div', { class: 'v num' }, value);
  const s = h('div', { class: 's num' }, sub || '');
  return Object.assign(h('div', { class: 'card stat' }, h('div', { class: 'l' }, titleCase(label)), v, s), { v, s });
}

export function modal({ title, body, actions = [], dismissible = true }) {
  const root = document.getElementById('overlay-root');
  const close = () => { overlay.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape' && dismissible) close(); };
  const bar = h('div', { class: 'actions' }, actions.map((a) => btn(a.label, { kind: a.kind || 'secondary', onClick: () => { if (a.onClick) a.onClick(close); else close(); } })));
  const overlay = h('div', { class: 'overlay', onClick: (e) => { if (e.target === overlay && dismissible) close(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('h3', {}, titleCase(title)), body, bar));
  document.addEventListener('keydown', esc);
  root.append(overlay);
  return { close, el: overlay };
}
export function toast(message, kind = 'info') {
  const t = h('div', { class: `toast ${kind}` }, kind === 'error' ? icon('alert', 18) : icon('check', 18), message);
  document.getElementById('toast-root').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3500);
}
export function confirmDialog(title, text, confirmLabel, onConfirm) {
  modal({ title, body: h('p', { class: 'muted' }, text),
    actions: [{ label: 'Cancel' }, { label: confirmLabel, kind: 'danger', onClick: (close) => { close(); onConfirm(); } }] });
}

export function tickerSearch({ placeholder = 'Search', onPick, onSubmit, withIcon = true, big = false }) {
  const input = h('input', { type: 'text', placeholder, autocomplete: 'off', spellcheck: false, 'aria-label': placeholder });
  const list = h('div', { class: 'suggest', hidden: true });
  const wrap = h('div', { class: `search${big ? ' big' : ''}` }, withIcon && icon('search', 16, '#64748B'), input, list);
  let items = [], hot = -1, timer = 0, seq = 0;
  const close = () => { list.hidden = true; hot = -1; };
  const paint = () => {
    clear(list);
    if (!items.length) return close();
    items.forEach((it, i) => list.append(h('button', { type: 'button', class: i === hot ? 'hot' : '', onMouseDown: (e) => { e.preventDefault(); pick(it); } },
      h('span', { class: 'tile', style: { width: '32px', height: '32px', fontSize: '11px', borderRadius: '8px' } }, initials(it.ticker)),
      h('span', {}, h('div', { class: 'tk' }, it.ticker), h('div', { class: 'nm' }, it.name)),
      h('span', { class: 'tag' }, it.on_watchlist ? 'On Watchlist' : 'Add'))));
    list.hidden = false;
  };
  const pick = (it) => { close(); input.value = onPick && onPick(it) === 'keep' ? it.ticker : ''; };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (!text) { items = []; return close(); }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try { const r = await api.suggest(text); if (mine === seq) { items = r.items; hot = -1; paint(); } } catch {  }
    }, 140);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && items.length) { hot = (hot + 1) % items.length; paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && items.length) { hot = (hot - 1 + items.length) % items.length; paint(); e.preventDefault(); }
    else if (e.key === 'Escape') close();
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (hot >= 0) pick(items[hot]);
      else if (onSubmit && input.value.trim()) { const v = input.value.trim(); close(); onSubmit(v); }
    }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  return { el: wrap, input, value: () => input.value.trim(), clear: () => { input.value = ''; close(); } };
}

const NAV = [
  { key: 'watchlist', label: 'Watchlist', ico: 'star', hash: '#/watchlist' },
  { key: 'predict', label: 'Prediction Center', ico: 'trend', hash: '#/predict' },
  { key: 'reports', label: 'Reports', ico: 'file', hash: '#/reports' },
];
const navItem = (n, active) => h('button', { class: `nav${n.key === active ? ' active' : ''}`, type: 'button', title: n.label, 'aria-label': n.label, 'aria-current': n.key === active ? 'page' : null, onClick: () => go(n.hash) },
  icon(n.ico, 20), h('span', { class: 'label' }, n.label));

function userMenu() {
  const menu = h('div', { class: 'user-menu', role: 'menu', hidden: true },
    h('div', { class: 'who' }, 'Signed in as', h('b', {}, state.user.name)),
    h('button', { type: 'button', role: 'menuitem', onClick: () => { close(); go('#/account'); } }, icon('user', 16, '#64748B'), 'Account'),
    h('button', { type: 'button', role: 'menuitem', onClick: () => { close(); window.dispatchEvent(new Event('logout')); } }, icon('logout', 16, '#64748B'), 'Log out'));
  const trigger = h('button', { class: 'user-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onClick: (e) => { e.stopPropagation(); menu.hidden ? open() : close(); } },
    h('div', { class: 'avatar' }, (state.user.name[0] || 'U').toUpperCase()), h('span', { class: 'nm-text' }, state.user.name), icon('chev', 14, '#64748B'));
  const away = (e) => { if (!wrap.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === 'Escape') { close(); trigger.focus(); } };
  const wrap = h('div', { class: 'user-wrap' }, trigger, menu);
  function open() { menu.hidden = false; trigger.setAttribute('aria-expanded', 'true'); document.addEventListener('click', away); document.addEventListener('keydown', esc); }
  function close() { menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', away); document.removeEventListener('keydown', esc); }
  return wrap;
}

export function shell(active, title) {
  const app = clear(document.getElementById('app'));
  const side = h('aside', { class: 'sidebar' },
    h('div', { class: 'logo' }, h('div', { class: 'logo-mark' }, icon('chart', 20, '#fff', 2.25)),
      h('div', { class: 'logo-text' }, h('div', { class: 'logo-name' }, 'SIPS'), h('div', { class: 'logo-sub' }, 'Investment Prediction'))),
    h('div', { class: 'menu-label' }, 'WORKSPACE'),
    NAV.map((n) => navItem(n, active)),
    h('div', { class: 'nav-spacer' }),
    h('div', { class: 'menu-label' }, 'PERSONAL'),
    navItem({ key: 'account', label: 'Account', ico: 'user', hash: '#/account' }, active),
    navItem({ key: 'settings', label: 'Settings', ico: 'settings', hash: '#/settings' }, active),
    h('button', { class: 'nav', type: 'button', title: 'Log out', onClick: () => window.dispatchEvent(new Event('logout')) }, icon('logout', 20), h('span', { class: 'label' }, 'Log Out')));

  const search = tickerSearch({
    placeholder: 'Search stocks…',
    onPick: async (it) => {
      if (it.on_watchlist) return go(`#/stock/${it.ticker}`);
      try { toast(`Adding ${it.ticker}…`); await api.addStock(it.ticker); go(`#/stock/${it.ticker}`); }
      catch (e) { toast(e.message, 'error'); }
    },
  });
  const collapse = h('button', { class: 'icon-btn sidebar-toggle', type: 'button', 'aria-label': 'Collapse sidebar', 'aria-expanded': 'true' }, icon('left', 18));
  const top = h('header', { class: 'topbar' }, collapse, h('h1', { class: 'topbar-title' }, titleCase(title)), h('div', { class: 'spacer' }), search.el,
    h('div', { class: 'rate-chip', title: state.fx.date ? `USD/PHP as of ${state.fx.date}` : 'Fallback USD/PHP rate' }, `$1 = ₱${state.fx.rate.toFixed(2)}`),
    userMenu());
  const content = h('main', { class: 'content', id: 'main-content', tabindex: -1 });
  content.fixed = h('div', { class: 'page-fixed' });
  content.scroller = h('div', { class: 'page-scroll', tabindex: 0, 'aria-label': `${title} content` });
  content.append(content.fixed, content.scroller);
  const layout = h('div', { class: 'app' }, side, h('div', { class: 'main' }, top, content));
  const setCollapsed = (value) => {
    layout.classList.toggle('sidebar-collapsed', value);
    collapse.setAttribute('aria-expanded', String(!value));
    collapse.setAttribute('aria-label', value ? 'Expand sidebar' : 'Collapse sidebar');
    collapse.title = value ? 'Expand sidebar' : 'Collapse sidebar';
    collapse.replaceChildren(icon(value ? 'right' : 'left', 18));
    try { localStorage.setItem('sips.sidebarCollapsed', String(value)); } catch {  }
    window.dispatchEvent(new Event('resize'));
  };
  let collapsed = false;
  try { collapsed = localStorage.getItem('sips.sidebarCollapsed') === 'true'; } catch {  }
  collapse.addEventListener('click', () => setCollapsed(!layout.classList.contains('sidebar-collapsed')));
  app.append(h('a', { class: 'skip-link', href: '#main-content', onClick: (e) => { e.preventDefault(); content.focus(); } }, 'Skip to content'), layout);
  setCollapsed(collapsed);
  return content;
}

export const HORIZON_MAX = { days: 365, weeks: 52, months: 12 };
export function horizonPicker({ amount = 1, unit = 'weeks', onChange = () => {}, onSubmit = null } = {}) {
  if (!HORIZON_MAX[unit]) unit = 'weeks';
  const num = h('input', { class: 'input', type: 'number', min: 1, max: HORIZON_MAX[unit], step: 1, value: String(amount), 'aria-label': 'Forecast length' });
  const sel = h('select', { class: 'select', 'aria-label': 'Forecast unit' },
    Object.keys(HORIZON_MAX).map((u) => h('option', { value: u, selected: u === unit }, u[0].toUpperCase() + u.slice(1))));
  const err = h('div', { class: 'field-error', hidden: true });
  let timer, current = { amount, unit };
  const read = () => {
    const n = Number(num.value), max = HORIZON_MAX[sel.value];
    return num.value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= max ? { amount: n, unit: sel.value } : null;
  };
  const validate = () => {
    const v = read();
    num.classList.toggle('error', !v);
    err.hidden = !!v;
    err.textContent = v ? '' : `Enter a whole number from 1 to ${HORIZON_MAX[sel.value]}.`;
    if (v) current = v;
    return v;
  };
  const fire = (delay) => { clearTimeout(timer); timer = setTimeout(() => { const v = validate(); if (v) onChange(v); }, delay); };
  num.addEventListener('input', () => fire(250));
  num.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); const v = validate(); if (v) { onChange(v); if (onSubmit) onSubmit(v); } }
  });
  sel.addEventListener('change', () => {
    num.max = HORIZON_MAX[sel.value];
    if (Number(num.value) > HORIZON_MAX[sel.value]) num.value = HORIZON_MAX[sel.value];
    fire(0);
  });
  return { el: h('div', {}, h('div', { class: 'horizon-row' }, num, sel), err), get: () => current, validate };
}
