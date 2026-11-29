import { shell } from '../ui.js';
import { h, icon } from '../util.js';
import { theme } from '../theme.js';

const MODES = [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']];

export function settingsPage() {
  const content = shell('settings', 'Settings');
  content.scroller.classList.add('settings-scroll');
  const options = MODES.map(([value, label, ico]) => {
    const input = h('input', { type: 'radio', name: 'theme', value, checked: theme.current() === value });
    input.addEventListener('change', () => { if (input.checked) theme.set(value); });
    return h('label', { class: 'theme-choice' }, input, icon(ico, 20), h('b', {}, label));
  });

  content.scroller.append(h('div', { class: 'settings-stack' },
    h('section', { class: 'card card-pad settings-section', 'aria-labelledby': 'appearance-title' },
      h('div', { class: 'card-title', id: 'appearance-title' }, 'Appearance'),
      h('div', { class: 'theme-options', role: 'group', 'aria-label': 'Color mode' }, options)),
    h('section', { class: 'card card-pad settings-section', 'aria-labelledby': 'about-title' },
      h('div', { class: 'card-title', id: 'about-title' }, 'About SIPS'),
      h('p', {}, 'Stock Investment Prediction System helps you track stocks, review price history and timing signals, explore forecasts, and export reports as PDF.'),
      h('div', { class: 'about-list' },
        h('div', {}, icon('star', 17), h('span', {}, 'Watchlist and stock history')),
        h('div', {}, icon('trend', 17), h('span', {}, 'Prediction Center')),
        h('div', {}, icon('file', 17), h('span', {}, 'PDF reports'))))));
}
