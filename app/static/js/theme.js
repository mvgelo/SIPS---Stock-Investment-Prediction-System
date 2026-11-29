const KEY = 'sips.theme';
const MODES = ['light', 'dark'];

export const theme = {
  current() {
    try {
      const saved = localStorage.getItem(KEY);
      return MODES.includes(saved) ? saved : 'light';
    } catch { return 'light'; }
  },
  apply() {
    document.documentElement.dataset.theme = this.current();
    window.dispatchEvent(new Event('theme-change'));
    window.dispatchEvent(new Event('resize'));
  },
  set(mode) {
    if (!MODES.includes(mode)) return;
    try { localStorage.setItem(KEY, mode); } catch {  }
    this.apply();
  },
  init() { this.apply(); },
};
