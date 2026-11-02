import { api } from '../api.js';
import { btn, confirmDialog, emptyState, go, pendingBadge, segmented, shell, skelText, tickerSearch, timingBadge, toast } from '../ui.js';
import { chgClass, clear, h, icon, initials, php, pct, usd } from '../util.js';

function spark(values) {
  const w = 104, hgt = 32;
  const mn = Math.min(...values), mx = Math.max(...values), rng = mx - mn || 1;
  const pts = values.map((v, i) => `${(2 + (i * (w - 4)) / Math.max(values.length - 1, 1)).toFixed(1)},${(hgt - 3 - ((v - mn) / rng) * (hgt - 6)).toFixed(1)}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  const d = h('span', { style: { display: 'block', width: w + 'px', height: hgt + 'px' } });
  d.innerHTML = `<svg width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}"><polyline points="${pts}" fill="none" stroke="${up ? '#15803D' : '#B91C1C'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return d;
}

// Table-shaped placeholder shown while the watchlist loads.
function watchlistSkeleton() {
  const row = () => h('div', { class: 'skel-row', 'aria-hidden': 'true' },
    h('div', { class: 'skel-cell' }, h('div', { class: 'skel', style: { width: '40px', height: '40px', borderRadius: '10px', flex: 'none' } }),
      h('div', { class: 'skel-col' }, skelText('55%', 14), skelText('80%', 11))),
    h('div', { class: 'skel-col' }, skelText('60%', 14), skelText('45%', 11)), skelText('50%', 14),
    h('div', { class: 'skel', style: { width: '104px', height: '28px' } }),
    h('div', { class: 'skel', style: { width: '96px', height: '30px', borderRadius: '999px' } }),
    h('div', { class: 'skel', style: { width: '110px', height: '30px', marginLeft: 'auto' } }));
  return h('div', { class: 'card', style: { overflow: 'hidden' }, role: 'status', 'aria-label': 'Loading watchlist' },
    h('div', { class: 'card-head', style: { padding: '16px 24px' } }, skelText('160px', 18), skelText('260px', 30)),
    ...[1, 2, 3, 4, 5].map(row));
}

export async function watchlistPage() {
  const content = shell('watchlist', 'Watchlist');
  let items = [], filter = 'all', asc = true;
  const cells = {};                                    // ticker -> <td> for the timing badge

  // ---- add stock ----
  const addBtn = btn('Add to watchlist', { kind: 'primary', ico: 'plus' });
  const search = tickerSearch({ placeholder: 'Search Ticker Or Company', big: true, onPick: () => 'keep', onSubmit: (v) => add(v) });
  async function add(text) {
    text = (text || search.value()).trim();
    if (!text) return toast('Type a ticker symbol first.', 'error');
    addBtn.busy(true, 'Adding…');
    try {
      const r = await api.addStock(text);
      toast(r.added ? `${r.item.ticker} added to your watchlist.` : `${r.item.ticker} is already on your watchlist.`);
      search.clear();
      await load();
    } catch (e) { toast(e.message, 'error'); }
    finally { addBtn.busy(false); }
  }
  addBtn.addEventListener('click', () => add());
  content.append(h('div', { class: 'controls' },
    h('div', { class: 'field', style: { width: '440px', maxWidth: '100%' } }, h('label', {}, 'Add A Stock'), search.el), addBtn));

  // ---- table ----
  const countPill = h('span', { class: 'pill count' }, '');
  const seg = segmented([{ value: 'all', label: 'All' }, { value: 'favorable', label: 'Favorable' }, { value: 'neutral', label: 'Neutral' }, { value: 'unfavorable', label: 'Unfavorable' }],
    'all', (v) => { filter = v; renderRows(); });
  const tbody = h('tbody');
  const sortTh = h('th', { class: 'sortable', onClick: () => { asc = !asc; renderRows(); } }, h('span', { class: 'row', style: { gap: '4px' } }, 'STOCK', icon('chev', 14, '#64748B')));
  const card = h('div', { class: 'card', style: { overflow: 'hidden' } },
    h('div', { class: 'card-head', style: { padding: '16px 24px' } }, h('div', { class: 'row gap-12' }, h('span', { class: 'card-title' }, 'Your Watchlist'), countPill), seg),
    h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, sortTh, h('th', {}, 'PRICE (USD / PHP)'), h('th', {}, 'DAY CHANGE'), h('th', {}, 'LAST 8 DAYS'), h('th', {}, 'TIMING'), h('th', {}))), tbody)));
  const holder = h('div', {}, watchlistSkeleton());
  content.append(holder);

  function renderRows() {
    clear(tbody);
    const list = items.filter((i) => filter === 'all' || i.timing === filter).sort((a, b) => (asc ? 1 : -1) * a.ticker.localeCompare(b.ticker));
    countPill.textContent = `${items.length} Stock${items.length === 1 ? '' : 's'}`;
    if (!list.length) {
      tbody.append(h('tr', {}, h('td', { colspan: 6, style: { textAlign: 'center', padding: '32px', color: 'var(--text-2)' } }, 'No stocks match this filter.')));
      return;
    }
    for (const it of list) {
      const timingTd = h('td', {}, it.timing ? timingBadge(it.timing) : it.timingError ? timingBadge(null) : pendingBadge());
      cells[it.ticker] = timingTd;
      const stockTd = h('td', {}, h('div', { class: 'stock-cell' }, h('div', { class: 'tile' }, initials(it.ticker)), h('div', {}, h('div', { class: 'tk' }, it.ticker), h('div', { class: 'nm' }, it.name))));
      const body = it.error
        ? [stockTd, h('td', { colspan: 3, class: 'muted' }, it.error), timingTd]
        : [stockTd,
          h('td', {}, h('div', { class: 'price-stack num' }, h('b', {}, usd(it.price)), h('span', { class: 'php' }, php(it.price)))),
          h('td', {}, h('span', { class: `chg num ${chgClass(it.change_pct)}` }, it.change_pct ? icon(it.change_pct > 0 ? 'up' : 'down', 14, 'currentColor', 2.5) : null, pct(it.change_pct))),
          h('td', {}, spark(it.spark)), timingTd];
      const actions = h('td', {}, h('div', { class: 'row-actions' },
        btn('Predict', { small: true, ico: 'trend', onClick: (e) => { e.stopPropagation(); go(`#/predict/${it.ticker}`); } }),
        h('button', { class: 'icon-btn', title: `Remove ${it.ticker}`, 'aria-label': `Remove ${it.ticker}`, onClick: (e) => {
          e.stopPropagation();
          confirmDialog(`Remove ${it.ticker}?`, `${it.ticker} will be removed from your watchlist. Your saved reports are kept.`, 'Remove', async () => {
            try { await api.removeStock(it.ticker); toast(`${it.ticker} removed.`); await load(); } catch (ex) { toast(ex.message, 'error'); }
          });
        } }, icon('x', 16, '#64748B'))));
      tbody.append(h('tr', { class: 'clickable', onClick: () => go(`#/stock/${it.ticker}`) }, ...body, actions));
    }
  }

  async function load() {
    let r;
    try { r = await api.watchlist(); }
    catch (e) { holder.replaceChildren(h('div', { class: 'banner error' }, e.message)); return; }
    items = r.items;
    if (!items.length) {
      holder.replaceChildren(h('div', { class: 'card' }, emptyState('star', 'Your watchlist is empty', 'Search for a ticker above to add your first stock.')));
      return;
    }
    holder.replaceChildren(card);
    renderRows();
    loadTimings();
  }

  let run = 0;
  async function loadTimings() {                       // model runs one stock at a time; results are cached server-side
    const mine = ++run;
    for (const it of items) {
      if (it.timing || it.error) continue;
      if (!content.isConnected || mine !== run) return;
      try {
        const p = await api.prediction(it.ticker, 1, 'weeks');      // badge = timing for the next week
        it.timing = p.timing;
      } catch { it.timingError = true; }
      if (!content.isConnected || mine !== run) return;
      if (filter !== 'all') renderRows();
      else if (cells[it.ticker] && cells[it.ticker].isConnected) cells[it.ticker].replaceChildren(it.timing ? timingBadge(it.timing) : timingBadge(null));
    }
  }

  await load();
}
