import { api } from '../api.js';
import { drawChart, legendItem } from '../charts.js';
import { dailyRows, fillDaily } from '../daily.js';
import { btn, chartCardSkeleton, emptyState, go, horizonPicker, shell, skelText, statCard, statCardSkeleton, TIMING_INFO } from '../ui.js';
import { chgClass, clear, dayLabel, forecastLength, h, icon, pct, php, shortDay, stampShort, titleCase, usd } from '../util.js';

const VERDICT_TEXT = {
  favorable: 'This looks like a favorable entry point right now.',
  neutral: 'The model sees no strong move either way.',
  unfavorable: 'This is not an ideal entry point right now.',
};

const kv = (k, v) => h('div', { class: 'kv' }, h('span', {}, titleCase(k)), h('b', { class: 'num' }, v));

export async function predictPage(ticker, params = {}) {
  const content = shell('predict', 'Prediction Center');
  let wl;
  try { wl = (await api.watchlist()).items; } catch (e) { content.scroller.append(h('div', { class: 'banner error' }, e.message)); return; }
  if (!wl.length) {
    content.scroller.append(h('div', { class: 'card' }, emptyState('trend', 'Add a stock first', 'Predictions run on the stocks in your watchlist.', btn('Go to watchlist', { kind: 'primary', onClick: () => go('#/watchlist') }))));
    return;
  }
  const tickers = wl.map((i) => i.ticker);
  ticker = ticker && tickers.includes(ticker.toUpperCase()) ? ticker.toUpperCase() : tickers[0];
  let hv = forecastLength.fromParams(params);
  let token = 0;

  const select = h('select', { class: 'select', 'aria-label': 'Stock' }, wl.map((i) => h('option', { value: i.ticker, selected: i.ticker === ticker }, `${i.ticker} — ${i.name}`)));

  const markPending = () => { const v = picker.get(); runBtn.classList.toggle('attention', v.amount !== hv.amount || v.unit !== hv.unit); };
  const picker = horizonPicker({ ...hv, onChange: (v) => { forecastLength.set(v); markPending(); }, onSubmit: () => runBtn.click() });
  const reportBtn = btn('Generate report', { onClick: () => { const v = picker.get(); go(`#/reports?stock=${ticker}&type=prediction&n=${v.amount}&u=${v.unit}`); } });
  const runBtn = btn('Run prediction', { kind: 'primary', ico: 'refresh', onClick: () => {
    const v = picker.validate();
    if (!v) return;
    hv = v; forecastLength.set(v); sync(); run(true);
  } });
  select.addEventListener('change', () => { ticker = select.value; const v = picker.validate(); if (v) hv = v; sync(); run(false); });
  const sync = () => history.replaceState(null, '', `#/predict/${ticker}?n=${hv.amount}&u=${hv.unit}`);

  content.fixed.append(h('div', { class: 'controls prediction-controls' },
    h('div', { class: 'field stock-field' }, h('label', {}, 'Stock'), select),
    h('div', { class: 'field forecast-field' }, h('label', {}, 'Forecast Length'), picker.el),
    h('div', { class: 'spacer' }), h('div', { class: 'control-buttons' }, reportBtn, runBtn)));
  const out = h('div', { class: 'content prediction-output', style: { padding: 0 } });
  content.scroller.append(out);

  const forecastHeight = () => (matchMedia('(max-width: 760px)').matches ? 260 : Math.max(280, Math.min(420, window.innerHeight - 380)));

  function loading() {
    clear(out).append(
      h('div', { class: 'forecast-top', 'aria-hidden': 'true' },
        h('div', { class: 'verdict skel-verdict', role: 'status', 'aria-label': `Running the model for ${ticker}` },
          h('div', { style: { display: 'grid', gap: '8px', flex: 1 } }, skelText('55%', 11), skelText('40%', 22), skelText('85%', 11))),
        h('div', { class: 'stat-grid' }, ...[1, 2, 3, 4].map(statCardSkeleton))),
      chartCardSkeleton(forecastHeight()),
      chartCardSkeleton(300));
  }

  async function run(refresh) {
    const mine = ++token;
    content.scroller.scrollTop = 0;
    loading(); runBtn.classList.remove('attention'); runBtn.busy(true, 'Running…'); reportBtn.disabled = true;
    try {
      const d = await api.prediction(ticker, hv.amount, hv.unit, refresh);
      if (mine !== token) return;
      render(d);
    } catch (e) {
      if (mine !== token) return;
      clear(out).append(h('div', { class: 'banner error' }, icon('alert', 18, 'currentColor', 2.25), h('div', {}, h('div', {}, 'Prediction failed.'), h('div', { style: { fontWeight: 400, marginTop: '2px' } }, e.message))),
        h('div', {}, btn('Try again', { kind: 'primary', ico: 'refresh', onClick: () => run(true) })));
    } finally { if (mine === token) { runBtn.busy(false); reportBtn.disabled = false; markPending(); } }
  }

  function render(d) {
    const cur = d.current, end = d.end, info = TIMING_INFO[d.timing] || TIMING_INFO.neutral;
    clear(out);
    if (d.stale) {
      out.append(h('div', { class: 'banner warn' }, icon('alert', 18, 'currentColor', 2.25),
        h('div', {}, `Live prices couldn't be updated, so this uses stored data through ${dayLabel(cur.date)}.`, d.warning ? h('div', { style: { fontWeight: 400, marginTop: '2px', opacity: .85 } }, d.warning.slice(0, 160)) : null)));
    }
    if (d.days > 90) {
      out.append(h('div', { class: 'banner warn' }, icon('alert', 18, 'currentColor', 2.25), 'Forecasts this far ahead are much less reliable than short-term ones.'));
    }
    const desc = end ? VERDICT_TEXT[d.timing] || '' : 'No forecast is available for this window.';
    const moveCard = statCard('Expected change', pct(d.expected_move_pct), end ? `${usd(d.expected_move_abs)} · ${php(d.expected_move_abs)}` : '');
    moveCard.v.classList.add(chgClass(d.expected_move_pct));
    const updatedCard = statCard('Model last updated', stampShort(d.updated_at), '');
    updatedCard.classList.add('stat-updated');
    out.append(h('div', { class: 'forecast-top' },
      h('div', { class: `verdict ${info[2]}` },
        h('div', {}, h('div', { class: 'kicker' }, `INVESTMENT TIMING · ${d.horizon_label.toUpperCase()}`), h('div', { class: 'word' }, info[0].toUpperCase()), h('div', { class: 'desc' }, desc))),
      h('div', { class: 'stat-grid' },
        statCard('Current price', usd(cur.price), `≈ ${php(cur.price)}`),
        statCard(`Predicted price${end ? ` (${shortDay(end.date)})` : ''}`, end ? usd(end.predicted) : '—', end ? `≈ ${php(end.predicted)}` : ''),
        moveCard, updatedCard)));

    const fcPoints = [{ x: cur.date, y: cur.price }, ...d.forecast.map((f) => ({ x: f.date, y: f.predicted }))];
    const fcDaily = fillDaily(fcPoints);
    const fcHost = h('div', { class: 'chart-host' });
    const forecastCard = h('div', { class: 'card card-pad forecast-card', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
      h('div', { class: 'card-head' }, h('span', { class: 'card-title' }, titleCase(`Forecast: current → ${d.horizon_label}`)),
        h('div', { class: 'legend' }, legendItem('var(--actual)', 'Current price'), legendItem('var(--predicted)', 'Predicted', true))), fcHost,
      d.forecast.length ? h('details', { class: 'fc-details' }, h('summary', {}, icon('right', 14, 'currentColor', 2.5), 'View daily predicted prices'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'DATE'), h('th', { class: 'r' }, 'PREDICTED (USD)'), h('th', { class: 'r' }, 'PREDICTED (₱)'), h('th', { class: 'r' }, 'VS CURRENT'))),
          h('tbody', {}, d.forecast.map((f) => { const ch = (f.predicted - cur.price) / cur.price * 100;
            return h('tr', {}, h('td', {}, dayLabel(f.date)), h('td', { class: 'r num' }, usd(f.predicted)), h('td', { class: 'r num muted' }, php(f.predicted)), h('td', { class: `r num ${chgClass(ch)}` }, pct(ch))); }))))) : null);
    out.append(forecastCard);
    const tipFc = (p) => p.real
      ? h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), kv(p.first ? 'Current' : 'Predicted', usd(p.y)), kv('In pesos', php(p.y)),
        p.first ? null : kv('vs current', pct((p.y - cur.price) / cur.price * 100)))
      : h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), h('div', { class: 'closed' }, 'Market Closed'), kv('Line carries', usd(p.y)));
    drawChart(fcHost, {
      height: forecastHeight(), label: `${d.ticker} forecast`, daily: true, yPad: 0.35,
      series: [{ name: 'Predicted', color: 'var(--predicted)', dashed: true, width: 2.5, markerR: d.forecast.length > 40 ? 0 : 4, points: fcDaily }],
      marks: [{ x: cur.date, y: cur.price, r: 7, fill: 'var(--actual)', stroke: 'var(--bg-surface)' }],
      notes: [{ x: cur.date, y: cur.price, text: `Current ${usd(cur.price)}`, dx: 14, dy: 26 },
        ...(end ? [{ x: end.date, y: end.predicted, text: `${usd(end.predicted)} · ${shortDay(end.date)}`, anchor: 'end', dx: 6, dy: -16, color: 'var(--predicted)' }] : [])],
      hover: { points: fcDaily.map((p) => ({ x: p.x, y: p.y, data: { ...p, first: p.x === cur.date } })), tooltip: tipFc },
    });

    const pm = d.past_month;
    const m = d.metrics;
    const mape = Number(m.mape), naive = Number(m.naive_mape), hit = Math.round(m.directional_accuracy);
    const accuracy = Math.max(0, Math.min(100, 100 - mape));
    const acc = (l, v, sub, tip, bar, purple, good) => h('div', { class: 'acc', title: tip },
      h('span', { class: 'l' }, l), h('span', { class: 'v num' }, v), h('span', { class: `s${good ? ' good' : ''}` }, sub),
      bar == null ? null : h('div', { class: `bar${purple ? ' purple' : ''}`, role: 'img', 'aria-label': `${l}: ${v}` }, h('i', { style: { width: `${bar}%` } })));
    out.append(h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
      h('div', { class: 'card-head' }, h('span', { class: 'card-title' }, 'Model Accuracy'), h('span', { class: 'pill prediction' }, 'Past month')),
      h('div', { class: 'acc-grid' },
        acc('Accuracy (100 − MAPE)', accuracy.toFixed(1) + '%', 'average closeness to actual price', 'Higher is better. Calculated as 100 minus the average percentage error.', accuracy),
        acc('Error (MAPE)', mape.toFixed(2) + '%', mape < naive ? `Beats the simple baseline (${naive.toFixed(2)}%)` : `Simple baseline: ${naive.toFixed(2)}%`, 'Mean absolute percentage error over the past month. Lower is better. The baseline just repeats yesterday’s price.', null, false, mape < naive),
        acc('Mean abs. error', usd(m.mae), 'average miss per day', 'The average dollar difference between predicted and actual price.'),
        acc('Direction hit-rate', hit + '%', 'days the up/down call was right', 'How often the model correctly predicted whether the price would rise or fall.', hit, true))));
    const btHost = h('div', { class: 'chart-host' });
    out.append(h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
      h('div', { class: 'card-head' }, h('span', { class: 'card-title' }, 'Predicted Vs Actual — Past Month'),
        h('div', { class: 'legend' }, legendItem('var(--actual)', 'Actual'), legendItem('var(--predicted)', 'Model prediction', true))), btHost));
    const win = d.month_window;
    const days = dailyRows(pm, 'actual', { before: win.before, from: win.start });
    const tipBt = (p) => p.row
      ? h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), kv('Actual', usd(p.row.actual)), kv('Predicted', usd(p.row.predicted)),
        kv('Error', pct((p.row.predicted - p.row.actual) / p.row.actual * 100)))
      : h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), h('div', { class: 'closed' }, 'Market Closed'),
        kv('Last close', usd(p.last.actual)), p.last.predicted != null ? kv('Last predicted', usd(p.last.predicted)) : null);
    drawChart(btHost, {
      height: 300, label: `${d.ticker} predicted versus actual`, daily: true, yPad: 0.12,
      xDomain: [win.start, win.end],
      series: [{ name: 'Model prediction', color: 'var(--predicted)', dashed: true, width: 2.25, markerR: 3, points: fillDaily(pm.map((r) => ({ x: r.date, y: r.predicted }))) },
        { name: 'Actual', color: 'var(--actual)', width: 2.5, markerR: 3, points: days.map((p) => ({ x: p.x, y: p.y, real: p.real })) }],
      hover: { points: days.map((p) => ({ x: p.x, y: p.y, data: p })), tooltip: tipBt },
    });
  }

  await run(false);
}
