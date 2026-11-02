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
  try { wl = (await api.watchlist()).items; } catch (e) { content.append(h('div', { class: 'banner error' }, e.message)); return; }
  if (!wl.length) {
    content.append(h('div', { class: 'card' }, emptyState('trend', 'Add a stock first', 'Predictions run on the stocks in your watchlist.', btn('Go to watchlist', { kind: 'primary', onClick: () => go('#/watchlist') }))));
    return;
  }
  const tickers = wl.map((i) => i.ticker);
  ticker = ticker && tickers.includes(ticker.toUpperCase()) ? ticker.toUpperCase() : tickers[0];
  let hv = forecastLength.fromParams(params);          // URL value, else the length you last chose
  let token = 0;

  const select = h('select', { class: 'select', 'aria-label': 'Stock' }, wl.map((i) => h('option', { value: i.ticker, selected: i.ticker === ticker }, `${i.ticker} — ${i.name}`)));
  // Changing the number or the unit only records a draft and highlights "Run Prediction".
  // Nothing runs until you click that button (or press Enter in the number box).
  const markPending = () => { const v = picker.get(); runBtn.classList.toggle('attention', v.amount !== hv.amount || v.unit !== hv.unit); };
  const picker = horizonPicker({ ...hv, onChange: (v) => { forecastLength.set(v); markPending(); }, onSubmit: () => runBtn.click() });
  const reportBtn = btn('Generate report', { onClick: () => { const v = picker.get(); go(`#/reports?stock=${ticker}&type=prediction&n=${v.amount}&u=${v.unit}`); } });
  const runBtn = btn('Run prediction', { kind: 'primary', ico: 'refresh', onClick: () => {
    const v = picker.validate();                       // shows the error under the box if the number is not valid
    if (!v) return;
    hv = v; forecastLength.set(v); sync(); run(true);
  } });
  select.addEventListener('change', () => { ticker = select.value; const v = picker.validate(); if (v) hv = v; sync(); run(false); });
  const sync = () => history.replaceState(null, '', `#/predict/${ticker}?n=${hv.amount}&u=${hv.unit}`);

  content.append(h('div', { class: 'controls' },
    h('div', { class: 'field', style: { width: '340px', maxWidth: '100%' } }, h('label', {}, 'Stock'), select),
    h('div', { class: 'field' }, h('label', {}, 'Forecast Length'), picker.el),
    h('div', { class: 'spacer' }), reportBtn, runBtn));
  const out = h('div', { class: 'content', style: { padding: 0 } });
  content.append(out);

  function loading() {                                    // same layout as the finished page, so nothing jumps when it arrives
    clear(out).append(
      h('div', { class: 'verdict skel-verdict', role: 'status', 'aria-label': `Running the model for ${ticker}`, style: { background: 'var(--bg-surface)', border: '1px solid var(--border)' } },
        h('div', { class: 'skel', style: { width: '56px', height: '56px', borderRadius: '50%', flex: 'none' } }),
        h('div', { style: { display: 'grid', gap: '10px', flex: 1 } }, skelText('180px', 12), skelText('260px', 30), skelText('70%', 14))),
      h('div', { class: 'stat-grid', 'aria-hidden': 'true' }, ...[1, 2, 3, 4].map(statCardSkeleton)),
      chartCardSkeleton(290), chartCardSkeleton(300));
  }

  async function run(refresh) {
    const mine = ++token;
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
    // verdict
    const dir = d.expected_move_pct >= 0 ? 'rise' : 'fall';
    const desc = end ? `The model projects ${d.ticker} to ${dir} from ${usd(cur.price)} to ${usd(end.predicted)} (${pct(d.expected_move_pct)}) by ${shortDay(end.date)}. ${VERDICT_TEXT[d.timing] || ''}` : 'No forecast is available for this window.';
    out.append(h('div', { class: `verdict ${info[2]}` },
      h('div', { class: 'circle' }, icon(info[1], 28, 'currentColor', 2.25)),
      h('div', {}, h('div', { class: 'kicker' }, `INVESTMENT TIMING · ${d.horizon_label.toUpperCase()}`), h('div', { class: 'word' }, info[0].toUpperCase()), h('div', { class: 'desc' }, desc))));
    // stat cards
    const moveCard = statCard('Expected change', pct(d.expected_move_pct), end ? `${usd(d.expected_move_abs)} · ${php(d.expected_move_abs)}` : '');
    moveCard.v.classList.add(chgClass(d.expected_move_pct));
    const updatedCard = statCard('Model last updated', stampShort(d.updated_at), '');
    updatedCard.v.style.fontSize = '22px';
    out.append(h('div', { class: 'stat-grid' },
      statCard('Current price', usd(cur.price), `≈ ${php(cur.price)}`),
      statCard(`Predicted price${end ? ` (${shortDay(end.date)})` : ''}`, end ? usd(end.predicted) : '—', end ? `≈ ${php(end.predicted)}` : ''),
      moveCard, updatedCard));

    // forecast chart
    const fcPoints = [{ x: cur.date, y: cur.price }, ...d.forecast.map((f) => ({ x: f.date, y: f.predicted }))];
    const fcDaily = fillDaily(fcPoints);
    const fcHost = h('div', { class: 'chart-host' });
    out.append(h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
      h('div', { class: 'card-head' }, h('span', { class: 'card-title' }, titleCase(`Forecast: current → ${d.horizon_label}`)),
        h('div', { class: 'legend' }, legendItem('#0F172A', 'Current price'), legendItem('#7C3AED', 'Predicted', true))), fcHost));
    const tipFc = (p) => p.real
      ? h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), kv(p.first ? 'Current' : 'Predicted', usd(p.y)), kv('In pesos', php(p.y)),
        p.first ? null : kv('vs current', pct((p.y - cur.price) / cur.price * 100)))
      : h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), h('div', { class: 'closed' }, 'Market Closed'), kv('Line carries', usd(p.y)));
    drawChart(fcHost, {
      height: 290, label: `${d.ticker} forecast`, daily: true, yPad: 0.35,
      series: [{ name: 'Predicted', color: '#7C3AED', dashed: true, width: 2.5, markerR: d.forecast.length > 40 ? 0 : 4, points: fcDaily }],
      marks: [{ x: cur.date, y: cur.price, r: 7, fill: '#0F172A', stroke: '#fff' }],
      notes: [{ x: cur.date, y: cur.price, text: `Current ${usd(cur.price)}`, dx: 14, dy: 26 },
        ...(end ? [{ x: end.date, y: end.predicted, text: `${usd(end.predicted)} · ${shortDay(end.date)}`, anchor: 'end', dx: 6, dy: -16, color: '#7C3AED' }] : [])],
      hover: { points: fcDaily.map((p) => ({ x: p.x, y: p.y, data: { ...p, first: p.x === cur.date } })), tooltip: tipFc },
    });

    // backtest chart
    const pm = d.past_month, tr = d.track_record || [];
    const btHost = h('div', { class: 'chart-host' });
    const m = d.metrics;
    const metric = (l, v) => h('div', { class: 'metric' }, h('span', { class: 'l' }, titleCase(l)), h('span', { class: 'v num' }, v));
    out.append(h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
      h('div', { class: 'card-head' }, h('span', { class: 'card-title' }, 'Predicted Vs Actual — Past Month'),
        h('div', { class: 'legend' }, legendItem('#0F172A', 'Actual'), legendItem('#7C3AED', 'Model prediction', true), tr.length ? legendItem('#7C3AED', 'Live prediction (made day before)', false, true) : null)),
      h('div', { class: 'metrics' }, metric('Mean abs. error', usd(m.mae)), metric('MAPE', m.mape.toFixed(2) + '%'), metric('Naive MAPE', m.naive_mape.toFixed(2) + '%'),
        metric('Direction hit-rate', Math.round(m.directional_accuracy) + '%')), btHost));
    const win = d.month_window;
    const days = dailyRows(pm, 'actual', { before: win.before, from: win.start });
    const tipBt = (p) => p.row
      ? h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), kv('Actual', usd(p.row.actual)), kv('Predicted', usd(p.row.predicted)),
        kv('Error', pct((p.row.predicted - p.row.actual) / p.row.actual * 100)))
      : h('div', {}, h('div', { class: 't' }, dayLabel(p.x)), h('div', { class: 'closed' }, 'Market Closed'),
        kv('Last close', usd(p.last.actual)), p.last.predicted != null ? kv('Last predicted', usd(p.last.predicted)) : null);
    drawChart(btHost, {
      height: 300, label: `${d.ticker} predicted versus actual`, daily: true, yPad: 0.12,
      xDomain: [win.start, win.end],                                    // the whole calendar month, e.g. Sep 27 → Oct 27
      series: [{ name: 'Model prediction', color: '#7C3AED', dashed: true, width: 2.25, markerR: 3, points: fillDaily(pm.map((r) => ({ x: r.date, y: r.predicted }))) },
        { name: 'Actual', color: '#0F172A', width: 2.5, markerR: 3, points: days.map((p) => ({ x: p.x, y: p.y, real: p.real })) }],
      marks: tr.map((r) => ({ x: r.date, y: r.predicted, r: 6, shape: 'diamond', fill: '#7C3AED' })),
      hover: { points: days.map((p) => ({ x: p.x, y: p.y, data: p })), tooltip: tipBt },
    });
  }

  await run(false);
}
