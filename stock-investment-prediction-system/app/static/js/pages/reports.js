import { api } from '../api.js';
import { btn, confirmDialog, emptyState, horizonPicker, shell, skelText, tableSkeletonRows, toast } from '../ui.js';
import { clear, h, icon, stamp, forecastLength } from '../util.js';

const TYPE_LABEL = { prediction: 'Prediction', trend: 'Trend' };

// Placeholder with the same layout as the page, shown while reports and the watchlist load.
function reportsSkeleton() {
  const field = () => h('div', { style: { display: 'grid', gap: '8px' } }, skelText('70px', 12), h('div', { class: 'skel', style: { height: '42px' } }));
  return h('div', { class: 'reports-grid', role: 'status', 'aria-label': 'Loading reports' },
    h('div', { class: 'stack' },
      h('div', { class: 'card', style: { overflow: 'hidden' } }, h('div', { class: 'card-head', style: { padding: '16px 24px' } }, skelText('160px', 18)),
        h('table', { class: 'tbl' }, h('tbody', {}, tableSkeletonRows(3, ['220px', '70px', '120px', '120px'])))),
      h('div', { class: 'card card-pad', style: { display: 'grid', gap: '16px' } }, skelText('90px', 18), h('div', { class: 'skel', style: { height: '360px' } }))),
    h('div', { class: 'card card-pad', style: { display: 'grid', gap: '20px' } }, skelText('150px', 18), field(), field(), field(), field(),
      h('div', { class: 'skel', style: { height: '44px' } })));
}

export async function reportsPage(params = {}) {
  const content = shell('reports', 'Reports');
  let reports = [], wl = [], selected = null, generating = false;

  const placeholder = reportsSkeleton();
  content.append(placeholder);
  const [r, w] = await Promise.allSettled([api.reports(), api.watchlist()]);
  placeholder.remove();
  if (r.status === 'fulfilled') reports = r.value.items;
  if (w.status === 'fulfilled') wl = w.value.items.map((i) => i.ticker);
  const failed = r.status === 'rejected' ? r.reason.message : null;

  // ---------- left: list + preview ----------
  const tbody = h('tbody');
  const listCard = h('div', { class: 'card', style: { overflow: 'hidden' } },
    h('div', { class: 'card-head', style: { padding: '16px 24px' } }, h('span', { class: 'card-title' }, 'Generated Reports')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'REPORT'), h('th', {}, 'TYPE'), h('th', {}, 'GENERATED'), h('th', {}))), tbody)));
  const previewTitle = h('div', { class: 'muted', style: { fontSize: '13px' } }, '');
  const stage = h('div', { class: 'pdf-stage' });
  const exportSlot = h('div');
  const previewCard = h('div', { class: 'card card-pad', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    h('div', { class: 'card-head' }, h('div', {}, h('div', { class: 'card-title' }, 'Preview'), previewTitle), exportSlot), stage);

  function renderPreview() {
    const rep = reports.find((x) => x.id === selected);
    clear(stage); clear(exportSlot);
    if (generating) {                                      // a report is being built: show a page-shaped placeholder
      previewTitle.textContent = 'Generating Report…';
      stage.append(h('div', { class: 'skel', style: { height: '760px', borderRadius: '4px' }, role: 'status', 'aria-label': 'Generating report' }));
      return;
    }
    if (!rep) { stage.append(h('div', { class: 'pdf-empty' }, 'Select a report to preview it here.')); previewTitle.textContent = ''; return; }
    previewTitle.textContent = rep.title;
    const loadingBox = h('div', { class: 'skel', style: { height: '760px', borderRadius: '4px' }, role: 'status', 'aria-label': 'Loading preview' });
    const frame = h('iframe', { src: api.reportUrl(rep.id) + '#toolbar=0&view=FitH', title: rep.title, style: { display: 'none' } });
    const show = () => { if (loadingBox.isConnected) { loadingBox.remove(); frame.style.display = 'block'; } };
    frame.addEventListener('load', show);
    setTimeout(show, 5000);                                // never leave the placeholder up if the viewer doesn't fire "load"
    stage.append(loadingBox, frame);
    exportSlot.append(h('a', { class: 'btn primary', href: api.reportUrl(rep.id, true), download: '' }, icon('download', 16), 'Export As PDF'));
  }
  function renderRows() {
    clear(tbody);
    if (generating) tbody.append(...tableSkeletonRows(1, ['220px', '70px', '120px', '120px']));
    if (!reports.length && !generating) {
      tbody.append(h('tr', {}, h('td', { colspan: 4 }, emptyState('file', 'No reports yet', 'Generate one with the panel on the right.'))));
      return;
    }
    for (const rep of reports) {
      tbody.append(h('tr', { class: `clickable${rep.id === selected ? ' selected' : ''}`, onClick: () => { selected = rep.id; renderRows(); renderPreview(); } },
        h('td', {}, h('div', { class: 'stock-cell' }, h('div', { class: 'tile', style: { background: rep.id === selected ? '#fff' : 'var(--bg-app)', color: rep.id === selected ? 'var(--brand)' : 'var(--text-2)' } }, icon('file', 18)),
          h('div', { class: 'tk', style: { fontSize: '13px' } }, rep.title))),
        h('td', {}, h('span', { class: `pill ${rep.type}` }, TYPE_LABEL[rep.type] || rep.type)),
        h('td', { class: 'num muted', style: { whiteSpace: 'nowrap' } }, stamp(rep.created_at)),
        h('td', {}, h('div', { class: 'row-actions' },
          btn('View', { small: true, ico: 'eye', onClick: (e) => { e.stopPropagation(); selected = rep.id; renderRows(); renderPreview(); } }),
          h('a', { class: 'btn secondary small', href: api.reportUrl(rep.id, true), download: '', onClick: (e) => e.stopPropagation() }, icon('download', 14), 'PDF'),
          h('button', { class: 'icon-btn', title: 'Delete Report', 'aria-label': 'Delete Report', onClick: (e) => {
            e.stopPropagation();
            confirmDialog('Delete this report?', `${rep.title} will be permanently deleted.`, 'Delete', async () => {
              try { await api.deleteReport(rep.id); reports = reports.filter((x) => x.id !== rep.id); if (selected === rep.id) selected = null; renderRows(); renderPreview(); toast('Report deleted.'); }
              catch (ex) { toast(ex.message, 'error'); }
            });
          } }, icon('trash', 16, '#64748B'))))));
    }
  }

  // ---------- right: generate panel ----------
  let type = params.type === 'trend' ? 'trend' : 'prediction';
  const initial = forecastLength.fromParams(params);   // URL value, else the length you last chose
  const stockSel = h('select', { class: 'select', 'aria-label': 'Stock' }, wl.map((t) => h('option', { value: t, selected: t === (params.stock || '').toUpperCase() }, t)));
  const radios = ['prediction', 'trend'].map((v) => {
    const input = h('input', { type: 'radio', name: 'rtype', value: v, checked: v === type });
    const lab = h('label', { class: `radio-opt${v === type ? ' on' : ''}` }, input, `${TYPE_LABEL[v]} Report`);
    input.addEventListener('change', () => { type = v; radios.forEach((r2) => r2.classList.toggle('on', r2.querySelector('input').value === v)); });
    return lab;
  });
  const checks = { history: true, forecast: true, timing: true };
  const checkRow = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onChange: (e) => { checks[key] = e.target.checked; } }), label);
  const picker = horizonPicker({ ...initial, onChange: (v) => forecastLength.set(v) });
  const genBtn = btn('Generate report', { kind: 'primary', full: true, disabled: !wl.length, onClick: async () => {
    if (!stockSel.value || !picker.validate()) return;
    genBtn.busy(true, 'Generating…');
    generating = true; renderRows(); renderPreview();
    try {
      const rep = await api.createReport({ ticker: stockSel.value, type, ...picker.get(), include: checks });
      generating = false;
      reports = [rep, ...reports]; selected = rep.id; renderRows(); renderPreview();
      toast(`${rep.title} is ready.`);
    } catch (e) { generating = false; renderRows(); renderPreview(); toast(e.message, 'error'); }
    finally { genBtn.busy(false); }
  } });
  const panel = h('div', { class: 'card card-pad panel-stack' },
    h('div', { class: 'card-title' }, 'Generate New Report'),
    wl.length ? null : h('div', { class: 'banner warn' }, 'Add a stock to your watchlist to generate reports.'),
    h('div', { class: 'field' }, h('label', {}, 'Stock'), stockSel),
    h('div', { class: 'field' }, h('label', {}, 'Report Type'), ...radios),
    h('div', { class: 'field' }, h('label', {}, 'Forecast Length'), picker.el),
    h('div', { class: 'field', style: { gap: '10px' } }, h('label', {}, 'Include'), checkRow('history', 'Historical Price Chart'), checkRow('forecast', 'Predicted Trajectory'), checkRow('timing', 'Timing Evaluation')),
    h('div', { class: 'field' }, h('label', {}, 'Format'), h('select', { class: 'select', disabled: true }, h('option', {}, 'PDF Document'))),
    genBtn);

  if (failed) content.append(h('div', { class: 'banner error' }, failed));
  content.append(h('div', { class: 'reports-grid' }, h('div', { class: 'stack' }, listCard, previewCard), panel));
  if (reports.length) selected = reports[0].id;
  renderRows(); renderPreview();
}
