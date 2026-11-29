import { api } from '../api.js';
import { btn, shell, toast } from '../ui.js';
import { h, icon, state } from '../util.js';

export function accountPage() {
  const content = shell('account', 'Account');
  const field = (label, id, autocomplete) => {
    const input = h('input', { class: 'input', id, type: 'password', autocomplete });
    const err = h('div', { class: 'field-error', hidden: true });
    const toggle = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Show ${label.toLowerCase()}`, 'aria-pressed': 'false', onClick: () => {
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      toggle.setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`);
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.replaceChildren(icon(visible ? 'eyeoff' : 'eye', 18));
    } }, icon('eye', 18));
    err.id = `${id}-error`; err.setAttribute('aria-live', 'polite'); input.setAttribute('aria-describedby', err.id);
    return { input, err, el: h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'pw-wrap' }, input, toggle), err) };
  };
  const cur = field('Current Password', 'pw-cur', 'current-password');
  const nw = field('New Password', 'pw-new', 'new-password');
  const cf = field('Confirm New Password', 'pw-cf', 'new-password');
  const save = btn('Update password', { kind: 'primary', full: true });
  save.type = 'submit';
  const show = (f, msg) => { f.input.classList.toggle('error', !!msg); f.err.textContent = msg || ''; f.err.hidden = !msg; };

  const form = h('form', { class: 'account-form', novalidate: true, onSubmit: async (e) => {
    e.preventDefault();
    [cur, nw, cf].forEach((f) => show(f, ''));
    if (!cur.input.value) return show(cur, 'Enter your current password.');
    if (nw.input.value.length < 6) return show(nw, 'Use at least 6 characters.');
    if (nw.input.value !== cf.input.value) return show(cf, 'Passwords do not match.');
    save.busy(true, 'Saving…');
    try {
      await api.changePassword(cur.input.value, nw.input.value);
      toast('Password updated.'); form.reset();
    } catch (ex) { show(/current/i.test(ex.message) ? cur : nw, ex.message); }
    finally { save.busy(false); }
  } }, cur.el, nw.el, cf.el, h('div', {}, save));

  const nu = h('input', { class: 'input', id: 'un-new', type: 'text', autocomplete: 'username', value: state.user.name, maxlength: 32 });
  const nuErr = h('div', { class: 'field-error', hidden: true });
  const upw = field('Current Password', 'un-pw', 'current-password');
  const saveName = btn('Update username', { kind: 'primary', full: true });
  saveName.type = 'submit';
  const showName = (f, input, msg) => { input.classList.toggle('error', !!msg); f.textContent = msg || ''; f.hidden = !msg; };
  const nameForm = h('form', { class: 'account-form', novalidate: true, onSubmit: async (e) => {
    e.preventDefault();
    showName(nuErr, nu, ''); show(upw, '');
    const name = nu.value.trim();
    if (name.length < 3) return showName(nuErr, nu, 'Use at least 3 characters.');
    if (/\s/.test(name)) return showName(nuErr, nu, 'Username cannot contain spaces.');
    if (name === state.user.name) return showName(nuErr, nu, 'That is already your username.');
    if (!upw.input.value) return show(upw, 'Enter your current password to confirm.');
    saveName.busy(true, 'Saving…');
    try {
      const r = await api.changeUsername(name, upw.input.value);
      state.user = r.user; toast('Username updated.');
      accountPage();
    } catch (ex) { if (/password/i.test(ex.message)) show(upw, ex.message); else showName(nuErr, nu, ex.message); }
    finally { saveName.busy(false); }
  } }, h('div', { class: 'field' }, h('label', { for: 'un-new' }, 'New Username'), nu, nuErr), upw.el, h('div', {}, saveName));

  content.classList.add('account-page');
  content.fixed.append(
      h('div', { class: 'card account-profile' },
        h('div', { class: 'avatar', style: { width: '48px', height: '48px', fontSize: '18px', flex: 'none' } }, (state.user.name[0] || 'U').toUpperCase()),
        h('div', { class: 'account-who' }, h('div', { class: 'account-name' }, state.user.name), h('div', { class: 'muted' }, `Account ID ${state.user.id}`)),
        h('div', { class: 'spacer' }),
        btn('Log out', { ico: 'logout', onClick: () => window.dispatchEvent(new Event('logout')) })));
  content.scroller.append(
    h('div', { class: 'account-grid' },
      h('div', { class: 'card card-pad account-card' }, h('div', { class: 'card-title' }, 'Change Username'), nameForm),
      h('div', { class: 'card card-pad account-card' }, h('div', { class: 'card-title' }, 'Change Password'), form)));
}
