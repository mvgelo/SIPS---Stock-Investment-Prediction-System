import { api } from '../api.js';
import { btn, confirmDialog, emptyState, go, pendingBadge, segmented, shell, skelText, tickerSearch, timingBadge, toast } from '../ui.js';
import { chgClass, clear, COLORS, h, icon, initials, php, pct, usd } from '../util.js';

function spark(values, endDate) {
  const w = 104, hgt = 32;
  const mn = Math.min(...values), mx = Math.max(...values), rng = mx - mn || 1;
  const pts = values.map((v, i) => `${(2 + (i * (w - 4)) / Math.max(values.length - 1, 1)).toFixed(1)},${(hgt - 3 - ((v - mn) / rng) * (hgt - 6)).toFixed(1)}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  const d = h('span', { title: endDate ? `Closing prices up to ${endDate}` : '', style: { display: 'block', width: w + 'px', height: hgt + 'px' } });
  const col = up ? COLORS.up : COLORS.down, first = pts.split(' ')[0].split(',')[0], last = pts.split(' ').pop().split(',')[0];
  d.innerHTML = `<svg width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><polygon points="${first},${hgt} ${pts} ${last},${hgt}" fill="${col}" fill-opacity=".10"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return d;
}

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
  let items = [], filter = 'all', sortKey = 'ticker', asc = true;
  const cells = {};

  const addBtn = btn('Add to watchlist', { kind: 'primary', ico: 'plus' });
  const search = tickerSearch({ placeholder: 'Search Ticker Or Company', big: true, onPick: () => 'keep', onSubmit: (v) => add(v) });
  search.input.id = 'add-stock';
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
  content.fixed.append(h('div', { class: 'controls watchlist-controls' },
    h('div', { class: 'field', style: { width: '440px', maxWidth: '100%' } }, h('label', { for: 'add-stock' }, 'Add A Stock'), search.el), addBtn));

  const countPill = h('span', { class: 'pill count' }, '');
  const seg = segmented([{ value: 'all', label: 'All' }, { value: 'favorable', label: 'Favorable' }, { value: 'neutral', label: 'Neutral' }, { value: 'unfavorable', label: 'Unfavorable' }],
    'all', (v) => { filter = v; renderRows(); });
  const tbody = h('tbody');
  const ths = {};
  const sortable = (key, label) => {
    const th = h('th', { class: 'sortable', 'aria-sort': 'none', tabindex: 0, onClick: () => setSort(key), onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSort(key); } } }, label, h('span', { class: 'sort-ico' }, icon('chev', 13, 'currentColor', 2.5)));
    ths[key] = th;
    return th;
  };
  function setSort(key) { if (sortKey === key) asc = !asc; else { sortKey = key; asc = true; } renderRows(); }
  const paintSort = () => { for (const [k, th] of Object.entries(ths)) { const on = k === sortKey; th.classList.toggle('sorted', on); th.setAttribute('aria-sort', on ? (asc ? 'ascending' : 'descending') : 'none'); th.querySelector('.sort-ico').style.transform = on && !asc ? 'rotate(180deg)' : ''; } };
  const TIMING_RANK = { favorable: 0, neutral: 1, unfavorable: 2 };
  const sortVal = (it, key) => (key === 'ticker' ? it.ticker : key === 'price' ? (it.price ?? -Infinity) : key === 'change' ? (it.change_pct ?? -Infinity) : (TIMING_RANK[it.timing] ?? 9));
  const columns = () => h('colgroup', {}, [22, 19, 14, 16, 17, 12].map((width) => h('col', { style: { width: `${width}%` } })));
  const headWrap = h('div', { class: 'table-wrap watchlist-head-scroll' }, h('table', { class: 'tbl tbl-watch watchlist-table' },
    columns(), h('thead', {}, h('tr', {}, sortable('ticker', 'STOCK'), sortable('price', 'PRICE (USD / PHP)'), sortable('change', 'DAY CHANGE'), h('th', {}, 'LAST 8 TRADING DAYS'), sortable('timing', 'TIMING - NEXT WEEK'), h('th', {})))));
  const rowsWrap = h('div', { class: 'table-wrap watchlist-row-scroll' }, h('table', { class: 'tbl tbl-watch watchlist-table' }, columns(), tbody));
  headWrap.addEventListener('scroll', () => { if (rowsWrap.scrollLeft !== headWrap.scrollLeft) rowsWrap.scrollLeft = headWrap.scrollLeft; });
  rowsWrap.addEventListener('scroll', () => { if (headWrap.scrollLeft !== rowsWrap.scrollLeft) headWrap.scrollLeft = rowsWrap.scrollLeft; });
  const headerCard = h('div', { class: 'card watchlist-header-card', hidden: true },
    h('div', { class: 'card-head' }, h('div', { class: 'row gap-12' }, h('span', { class: 'card-title' }, 'Your Watchlist'), countPill), seg), headWrap);
  const bodyCard = h('div', { class: 'card watchlist-body-card' }, rowsWrap);
  const summary = h('div', { class: 'summary', hidden: true });
  const SUM = [['all', 'Tracked', 'star', null], ['favorable', 'Favorable', 'check', 'fav'], ['neutral', 'Neutral', 'minus', ''], ['unfavorable', 'Unfavorable', 'alert', 'unfav']];
  const sumBtns = {};
  const setFilter = (v) => { filter = v; seg.set(v); renderRows(); };
  function syncSummary() { for (const [k, b] of Object.entries(sumBtns)) { b.classList.toggle('on', k === filter && filter !== 'all'); b.setAttribute('aria-pressed', String(k === filter && filter !== 'all')); } }
  function renderSummary() {
    const n = (t) => items.filter((i) => i.timing === t).length;
    const sub = { all: `stock${items.length === 1 ? '' : 's'} on your list`, favorable: 'good time to buy', neutral: 'hold and watch', unfavorable: 'consider waiting' };
    summary.hidden = !items.length;
    summary.replaceChildren(...SUM.map(([key, label, ico, cls]) => {
      const b = h('button', { type: 'button', class: `card stat ${cls || ''}`, title: key === 'all' ? 'Show all stocks' : `Show ${label.toLowerCase()} stocks only`, onClick: () => setFilter(filter === key ? 'all' : key) },
        h('span', { class: 'l' }, label, icon(ico, 16, 'currentColor', 2.25)),
        h('span', { class: 'v num' }, String(key === 'all' ? items.length : n(key))), h('span', { class: 's' }, sub[key]));
      sumBtns[key] = b;
      return b;
    }));
    syncSummary();
  }
  const holder = h('div', {}, watchlistSkeleton());
  content.fixed.append(summary, headerCard);
  content.scroller.append(holder);

  function renderRows() {
    clear(tbody);
    paintSort(); syncSummary();
    const list = items.filter((i) => filter === 'all' || i.timing === filter).sort((a, b) => {
      const x = sortVal(a, sortKey), y = sortVal(b, sortKey);
      const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return (asc ? 1 : -1) * (c || a.ticker.localeCompare(b.ticker));
    });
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
          h('td', {}, spark(it.spark, it.date)), timingTd];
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
    renderSummary();
    headerCard.hidden = !items.length;
    if (!items.length) {
      holder.replaceChildren(h('div', { class: 'card' }, emptyState('star', 'Your watchlist is empty', 'Search for a ticker above to add your first stock.')));
      return;
    }
    holder.replaceChildren(bodyCard);
    renderRows();
    loadTimings();
  }

  let run = 0;
  async function loadTimings() {
    const mine = ++run;
    for (const it of items) {
      if (it.timing || it.error) continue;
      if (!content.isConnected || mine !== run) return;
      try {
        const p = await api.prediction(it.ticker, 1, 'weeks');
        it.timing = p.timing;

        try { Object.assign(it, await api.watchlistItem(it.ticker)); } catch {  }
        renderSummary();
      } catch { it.timingError = true; }
      if (!content.isConnected || mine !== run) return;
      renderRows();
    }
  }

  await load();
}
