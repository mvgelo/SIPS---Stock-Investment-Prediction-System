// Router + session handling.
import { api } from './api.js';
import { accountPage } from './pages/account.js';
import { loginPage } from './pages/login.js';
import { predictPage } from './pages/predict.js';
import { reportsPage } from './pages/reports.js';
import { stockPage } from './pages/stock.js';
import { watchlistPage } from './pages/watchlist.js';
import { bootSkeleton, go, modal, toast } from './ui.js';
import { forecastLength, h, state } from './util.js';

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [name = '', arg = ''] = path.split('/');
  return { name: name || 'watchlist', arg: decodeURIComponent(arg), params: Object.fromEntries(new URLSearchParams(query)) };
}

async function loadFx() {
  try { state.fx = await api.fx(); } catch { /* keep the default */ }
}

let navId = 0;
async function route() {
  const { name, arg, params } = parseHash();
  const mine = ++navId;
  if (name === 'login') { if (state.user) return go('#/watchlist'); return loginPage({ expired: params.expired === '1' }); }
  if (!state.user) return go('#/login');
  window.scrollTo(0, 0);
  try {
    if (name === 'watchlist') await watchlistPage();
    else if (name === 'stock' && arg) await stockPage(arg);
    else if (name === 'predict') await predictPage(arg, params);
    else if (name === 'reports') await reportsPage(params);
    else if (name === 'account') accountPage();
    else go('#/watchlist');
  } catch (e) {
    if (mine === navId) { console.error(e); toast(e.message || 'Something went wrong.', 'error'); }
  }
}

// ---------- session: heartbeat + inactivity warning (SRS FR-AUTH02) ----------
let sessionMs = 15 * 60000, lastActivity = Date.now(), lastPing = 0, warn = null;
const bump = () => {
  if (warn || !state.user) return;
  lastActivity = Date.now();
  if (Date.now() - lastPing > 4 * 60000) { lastPing = Date.now(); api.me().catch(() => {}); }   // keeps the server session alive while the user is active
};
['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, bump, { passive: true }));

function expire() {
  forecastLength.reset();
  if (warn) { warn.close(); warn = null; }
  state.user = null;
  api.logout().catch(() => {});
  go('#/login?expired=1');
}
setInterval(() => {
  if (!state.user) return;
  const idle = Date.now() - lastActivity;
  if (idle >= sessionMs) return expire();
  if (idle >= sessionMs - 60000 && !warn) {
    const left = h('b', {}, '60');
    const tick = setInterval(() => { left.textContent = String(Math.max(0, Math.ceil((sessionMs - (Date.now() - lastActivity)) / 1000))); }, 500);
    const done = () => { clearInterval(tick); warn = null; };
    warn = modal({
      title: 'Still there?', dismissible: false,
      body: h('p', { class: 'muted' }, 'You have been inactive. You will be signed out in ', left, ' seconds.'),
      actions: [
        { label: 'Log out', onClick: (close) => { close(); done(); window.dispatchEvent(new Event('logout')); } },
        { label: 'Stay signed in', kind: 'primary', onClick: (close) => { close(); done(); lastActivity = Date.now(); lastPing = Date.now(); api.me().catch(() => {}); } },
      ],
    });
    const orig = warn.close; warn.close = () => { orig(); done(); };
  }
}, 1000);

window.addEventListener('hashchange', route);
window.addEventListener('logged-in', async (e) => {
  forecastLength.reset();
  state.user = e.detail; lastActivity = Date.now(); lastPing = Date.now();
  try { sessionMs = (await api.me()).session_minutes * 60000; } catch { /* default */ }
  await loadFx();
  go('#/watchlist');
});
window.addEventListener('logout', async () => {
  forecastLength.reset();
  try { await api.logout(); } catch { /* already gone */ }
  state.user = null;
  go('#/login');
});
window.addEventListener('session-expired', () => { if (!state.user) return; state.user = null; location.hash = '#/login?expired=1'; });

(async function boot() {
  bootSkeleton();                                         // placeholder layout until we know whether you are signed in
  try {
    const me = await api.me();
    state.user = me.user; sessionMs = me.session_minutes * 60000;
    await loadFx();
  } catch { state.user = null; }
  if (!location.hash || location.hash === '#') location.hash = state.user ? '#/watchlist' : '#/login';
  else route();
})();
