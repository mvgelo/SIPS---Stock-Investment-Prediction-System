import { api } from '../api.js';
import { drawChart } from '../charts.js';
import { dailyRows } from '../daily.js';
import { btn, chartSkeleton, confirmDialog, emptyState, go, segmented, shell, skelText, statCard, statCardSkeleton, tableSkeletonRows, toast } from '../ui.js';
import { chgClass, clear, COLORS, compact, dayLabel, h, icon, initials, intFmt, php, pct, titleCase, usd } from '../util.js';

const RANGES = ['1W', '1M', '3M', '6M', '1Y', 'ALL'];
const PAGE = 10;

export async function stockPage(ticker) {
  ticker = ticker.toUpperCase();
  const content = shell('watchlist', 'Stock Detail');
  const cache = {};
  let range = '1M', kind = 'line', rows = [], page = 0;

  const headSlot = h('div', { class: 'stock-actions' }, h('div', { class: 'card stock-head', role: 'status', 'aria-label': 'Loading stock' },
    h('div', { class: 'skel', style: { width: '56px', height: '56px', borderRadius: '14px' } }),
    h('div', { style: { display: 'grid', gap: '8px' } }, skelText('90px', 22), skelText('150px', 12)),
    h('div', { style: { display: 'grid', gap: '8px', paddingLeft: '24px' } }, skelText('170px', 28), skelText('110px', 12)),
    h('div', { class: 'spacer' }), h('div', { class: 'skel', style: { width: '170px', height: '40px' } }), h('div', { class: 'skel', style: { width: '130px', height: '40px' } })));
  const statsSlot = h('div', { class: 'stat-grid', 'aria-hidden': 'true' }, ...[1, 2, 3, 4].map(statCardSkeleton));
  const chartHost = h('div', { class: 'chart-host' }, chartSkeleton(320));
  const TABLE_COLS = ['90px', '46px', '46px', '46px', '50px', '84px', '44px'];
  const tbody = h('tbody', {}, tableSkeletonRows(PAGE, TABLE_COLS)), foot = h('div', { class: 'table-foot' }, skelText('180px', 12), skelText('70px', 28));
  const prev = h('button', { class: 'btn secondary small', 'aria-label': 'Previous page', onClick: () => { page--; renderTable(); } }, icon('left', 16));
  const next = h('button', { class: 'btn secondary small', 'aria-label': 'Next page', onClick: () => { page++; renderTable(); } }, icon('right', 16));
  const rangeSeg = segmented(RANGES.map((r) => ({ value: r, label: r === 'ALL' ? 'All' : r })), range, (v) => { range = v; page = 0; loadRange(); });
  const typeSeg = segmented([{ value: 'line', label: 'Line' }, { value: 'candle', label: 'Candlestick' }], kind, (v) => { kind = v; drawPrice(); });

  const chartCard = h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    h('div', { class: 'card-head' }, h('span', { class: 'card-title' }, 'Price History'), h('div', { class: 'row gap-12' }, rangeSeg, typeSeg)), chartHost);
  const tableCard = h('div', { class: 'card', style: { overflow: 'hidden' } },
    h('div', { class: 'card-head', style: { padding: '16px 24px' } }, h('span', { class: 'card-title' }, 'Historical Data')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {},
      h('th', {}, 'DATE'), ...['OPEN', 'HIGH', 'LOW', 'CLOSE', 'CLOSE (₱)', 'VOLUME'].map((t) => h('th', { class: 'r' }, t)))), tbody)), foot);
  content.fixed.append(headSlot);
  content.scroller.append(statsSlot, chartCard, tableCard);

  function header(s) {
    const up = s.change >= 0;
    clear(headSlot).append(h('div', { class: 'card stock-head' },
      h('div', { class: 'tile lg' }, initials(ticker)),
      h('div', {}, h('div', { style: { fontSize: '24px', fontWeight: 700 } }, ticker), h('div', { class: 'muted' }, s.name)),
      h('div', { style: { paddingLeft: '24px' } },
        h('div', { class: 'row gap-12' }, h('span', { class: 'big num' }, usd(s.price)),
          h('span', { class: `chg-chip ${up ? 'up' : 'down'} ${chgClass(s.change)}` }, icon(up ? 'up' : 'down', 14, 'currentColor', 2.5), `${pct(s.change_pct)} (${usd(s.change)})`)),
        h('div', { class: 'num', style: { fontWeight: 500, marginTop: '2px' } }, `≈ ${php(s.price)}`)),
      h('div', { class: 'spacer' }),
      btn('Remove from watchlist', { kind: 'danger', onClick: () => confirmDialog(`Remove ${ticker}?`, `${ticker} will be removed from your watchlist.`, 'Remove', async () => {
        try { await api.removeStock(ticker); toast(`${ticker} removed.`); go('#/watchlist'); } catch (e) { toast(e.message, 'error'); }
      }) }),
      btn('Run prediction', { kind: 'primary', ico: 'trend', onClick: () => go(`#/predict/${ticker}`) })));
  }

  function stats() {
    const r = rows[rows.length - 1];
    if (!r) { clear(statsSlot); return; }
    statsSlot.removeAttribute('aria-hidden');
    clear(statsSlot).append(statCard('Open', usd(r.open), dayLabel(r.date)), statCard('High', usd(r.high), `≈ ${php(r.high)}`),
      statCard('Low', usd(r.low), `≈ ${php(r.low)}`), statCard('Volume', compact(r.volume), 'shares traded'));
  }
  function tooltip(p) {
    const kv = (k, v) => h('div', { class: 'kv' }, h('span', {}, titleCase(k)), h('b', { class: 'num' }, v));
    const r = p.row;
    if (!r) return h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), h('div', { class: 'closed' }, 'Market Closed'),
      kv('Last close', usd(p.last.close)), kv('Last close (₱)', php(p.last.close)));
    return h('div', {}, h('div', { class: 't' }, dayLabel(r.date)), kv('Open', usd(r.open)), kv('High', usd(r.high)), kv('Low', usd(r.low)),
      kv('Close', usd(r.close)), kv('Close (₱)', php(r.close)), kv('Volume', compact(r.volume)));
  }
  function drawPrice() {
    const days = dailyRows(rows, 'close');
    const opts = { height: 320, label: `${ticker} price history`, daily: true,
      hover: { points: days.map((p) => ({ x: p.x, y: p.y, data: p })), tooltip } };
    if (kind === 'candle') opts.candles = rows.map((r) => ({ x: r.date, o: r.open, h: r.high, l: r.low, c: r.close }));
    else opts.series = [{ name: 'Close', color: COLORS.actual, width: 2.5, area: true, points: days.map((p) => ({ x: p.x, y: p.y, real: p.real })) }];
    drawChart(chartHost, opts);
  }
  function renderTable() {
    const desc = [...rows].reverse();
    const pages = Math.max(1, Math.ceil(desc.length / PAGE));
    page = Math.min(Math.max(page, 0), pages - 1);
    const slice = desc.slice(page * PAGE, page * PAGE + PAGE);
    clear(tbody);
    for (const r of slice) {
      tbody.append(h('tr', {}, h('td', {}, dayLabel(r.date)),
        ...[r.open, r.high, r.low].map((v) => h('td', { class: 'r num' }, v.toFixed(2))),
        h('td', { class: 'r num', style: { fontWeight: 600 } }, r.close.toFixed(2)), h('td', { class: 'r num', style: { fontWeight: 600 } }, php(r.close)),
        h('td', { class: 'r num muted' }, compact(r.volume))));
    }
    prev.disabled = page === 0; next.disabled = page >= pages - 1;
    clear(foot).append(h('span', {}, desc.length ? `Showing ${page * PAGE + 1}–${page * PAGE + slice.length} of ${intFmt(desc.length)} trading days` : 'No rows'),
      h('div', { class: 'row gap-8' }, prev, next));
  }

  async function loadRange() {
    if (!cache[range]) {
      clear(chartHost).append(chartSkeleton(320));
      clear(tbody).append(...tableSkeletonRows(PAGE, TABLE_COLS));
    }
    try {
      const r = cache[range] || (cache[range] = await api.history(ticker, range));
      rows = r.rows;
      if (!headSlot.querySelector('.stock-head .big')) header(r.summary);
      drawPrice(); renderTable(); stats();
    } catch (e) {
      if (e.status === 403) {
        content.fixed.replaceChildren();
        content.scroller.replaceChildren(h('div', { class: 'card' }, emptyState('star', `${ticker} isn't on your watchlist`, 'Add it from the Watchlist page to see its history and predictions.', btn('Go to watchlist', { kind: 'primary', onClick: () => go('#/watchlist') }))));
      } else { clear(chartHost).append(h('div', { class: 'banner error' }, e.message)); clear(tbody); clear(headSlot); clear(statsSlot); }
    }
  }
  await loadRange();
}
