import { api } from '../api.js';
import { btn } from '../ui.js';
import { clear, h, icon } from '../util.js';

export function loginPage({ expired = false } = {}) {
  const app = clear(document.getElementById('app'));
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
      h('div')),
    h('div', { class: 'login-form-area' }, form)));
  user.focus();
}
