import { api } from '../api.js';
import { btn } from '../ui.js';
import { clear, h, icon } from '../util.js';
import { theme } from '../theme.js';

function art() {
  const el = h('div', { class: 'login-art', 'aria-hidden': 'true' });
  el.innerHTML = `<div class="cap"><span>Predicted vs actual</span><b>Favorable</b></div>
    <svg viewBox="0 0 440 110" width="100%" height="110" preserveAspectRatio="none">
      <g stroke="#94A3B8" stroke-opacity=".18"><line x1="0" x2="440" y1="25" y2="25"/><line x1="0" x2="440" y1="60" y2="60"/><line x1="0" x2="440" y1="95" y2="95"/></g>
      <path d="M0 80 C40 70 60 85 100 62 S170 50 210 58 S280 40 320 44" fill="none" stroke="#F8FAFC" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M320 44 C350 40 380 30 440 16" fill="none" stroke="#60A5FA" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="6 5"/>
      <circle cx="320" cy="44" r="5" fill="#2563EB" stroke="#0F172A" stroke-width="2"/>
    </svg>`;
  return el;
}

export function loginPage({ expired = false } = {}) {
  const app = clear(document.getElementById('app'));
  const modes = [['light', 'sun', 'Light mode'], ['dark', 'moon', 'Dark mode']];
  const modeButtons = modes.map(([mode, ico, label]) => h('button', {
    type: 'button', class: 'theme-switch-btn', title: label, 'aria-label': label,
    onClick: () => { theme.set(mode); syncModes(); },
  }, icon(ico, 18, 'currentColor', 2.25)));
  const syncModes = () => modeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(theme.current() === modes[i][0])));
  syncModes();
  const err = h('div', { class: 'banner error', hidden: true }, icon('alert', 18, 'currentColor', 2.25), h('span', { class: 'msg' }));
  const warn = h('div', { class: 'banner warn', hidden: !expired }, icon('clock', 18, 'currentColor', 2.25), h('span', {}, 'Your session expired due to inactivity. Please sign in again.'));

  const user = h('input', { class: 'input', id: 'login-user', type: 'text', placeholder: 'Enter your username', autocomplete: 'username', autofocus: true });
  const pass = h('input', { class: 'input', id: 'login-pass', type: 'password', placeholder: 'Enter your password', autocomplete: 'current-password' });
  const eye = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Show password', onClick: () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    clear(eye).append(icon(show ? 'eyeoff' : 'eye', 18, '#64748B'));
  } }, icon('eye', 18, '#64748B'));
  const userErr = h('div', { class: 'field-error', hidden: true });
  const passErr = h('div', { class: 'field-error', hidden: true });
  const submit = btn('Sign in', { kind: 'primary', full: true });
  submit.type = 'submit';

  const fail = (msg, field) => {
    err.hidden = !!field; err.querySelector('.msg').textContent = msg;
    for (const [el, e] of [[user, userErr], [pass, passErr]]) { el.classList.remove('error'); e.hidden = true; }
    if (field === 'user') { user.classList.add('error'); userErr.textContent = msg; userErr.hidden = false; }
    else if (field === 'pass') { pass.classList.add('error'); passErr.textContent = msg; passErr.hidden = false; }
  };

  const form = h('form', { class: 'login-card card', novalidate: true, onSubmit: async (e) => {
    e.preventDefault();
    err.hidden = true; warn.hidden = true;
    if (!user.value.trim()) return fail('Enter your username.', 'user');
    if (!pass.value) return fail('Enter your password.', 'pass');
    submit.busy(true, 'Signing in…');
    try {
      const r = await api.login(user.value.trim(), pass.value);
      window.dispatchEvent(new CustomEvent('logged-in', { detail: r.user }));
    } catch (ex) {
      submit.busy(false);
      if (ex.status === 401) { fail('Invalid username or password.'); pass.classList.add('error'); passErr.textContent = 'Incorrect username or password.'; passErr.hidden = false; }
      else fail(ex.message);
    }
  } },
    h('h2', {}, 'Sign In'), warn, err,
    h('div', { class: 'field' }, h('label', { for: 'login-user' }, 'Username'), user, userErr),
    h('div', { class: 'field' }, h('label', { for: 'login-pass' }, 'Password'), h('div', { class: 'pw-wrap' }, pass, eye), passErr),
    submit);

  const feat = (ic, text) => h('li', {}, icon(ic, 20, '#60A5FA'), text);
  app.append(h('div', { class: 'login' },
    h('div', { class: 'login-brand' },
      h('div', { class: 'logo', style: { padding: 0 } }, h('div', { class: 'logo-mark', style: { padding: '10px', borderRadius: '12px' } }, icon('chart', 24, '#fff', 2.25)),
        h('div', {}, h('div', { class: 'logo-name', style: { fontSize: '22px' } }, 'SIPS'), h('div', { class: 'logo-sub', style: { fontSize: '12px' } }, 'Stock Investment Prediction System'))),
      h('div', {}, h('h1', {}, 'Know when the timing is right.'),
        h('p', {}, 'Track your watchlist, review price history, and get a machine learning forecast with a clear investment timing signal.'),
        h('ul', {}, feat('star', 'Personal watchlist of the stocks you follow'), feat('trend', 'Price forecast with a past-month backtest'), feat('check', 'Favorable / Unfavorable timing indicator'))),
      art()),
    h('div', { class: 'login-form-area' },
      h('div', { class: 'theme-switch', role: 'group', 'aria-label': 'Color mode' }, ...modeButtons), form)));
  user.focus();
}
