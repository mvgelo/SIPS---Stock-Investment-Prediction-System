import { api } from '../api.js';
import { btn, shell, toast } from '../ui.js';
import { h, icon, state } from '../util.js';

export function accountPage() {
  const content = shell('account', 'Account');
  const field = (label, id, autocomplete) => {
    const input = h('input', { class: 'input', id, type: 'password', autocomplete });
    const err = h('div', { class: 'field-error', hidden: true });
    return { input, err, el: h('div', { class: 'field' }, h('label', { for: id }, label), input, err) };
  };
  const cur = field('Current Password', 'pw-cur', 'current-password');
  const nw = field('New Password', 'pw-new', 'new-password');
  const cf = field('Confirm New Password', 'pw-cf', 'new-password');
  const save = btn('Update password', { kind: 'primary' });
  const show = (f, msg) => { f.input.classList.toggle('error', !!msg); f.err.textContent = msg || ''; f.err.hidden = !msg; };

  const form = h('form', { class: 'panel-stack', novalidate: true, onSubmit: async (e) => {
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

  content.classList.add('account-page');                // everything centred (see .account-page / .account-card in app.css)
  content.append(
    h('div', { class: 'card card-pad panel-stack account-card' },
      h('div', { class: 'avatar', style: { width: '64px', height: '64px', fontSize: '20px' } }, (state.user.name[0] || 'U').toUpperCase()),
      h('div', {}, h('div', { style: { fontSize: '18px', fontWeight: 600 } }, state.user.name), h('div', { class: 'muted' }, `Account ID ${state.user.id}`)),
      btn('Log out', { ico: 'logout', onClick: () => window.dispatchEvent(new Event('logout')) })),
    h('div', { class: 'card card-pad panel-stack account-card' }, h('div', { class: 'card-title' }, 'Change Password'), form));
}
