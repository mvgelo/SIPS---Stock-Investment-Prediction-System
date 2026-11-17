
async function request(method, url, body) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {  }
  if (!res.ok) {
    const e = new Error((data && data.error) || `Request failed (${res.status})`);
    e.status = res.status;
    if (res.status === 401 && !url.endsWith('/api/login') && !url.endsWith('/api/me')) window.dispatchEvent(new Event('session-expired'));
    throw e;
  }
  return data;
}
const q = (o) => new URLSearchParams(o).toString();

export const api = {
  login: (username, password) => request('POST', '/api/login', { username, password }),
  logout: () => request('POST', '/api/logout'),
  me: () => request('GET', '/api/me'),
  changePassword: (current, next) => request('POST', '/api/account/password', { current, new: next }),
  changeUsername: (username, password) => request('POST', '/api/account/username', { username, password }),
  fx: () => request('GET', '/api/fx'),
  suggest: (text) => request('GET', '/api/suggest?' + q({ q: text })),
  watchlist: () => request('GET', '/api/watchlist'),
  watchlistItem: (ticker) => request('GET', '/api/watchlist/' + encodeURIComponent(ticker)),
  addStock: (ticker) => request('POST', '/api/watchlist', { ticker }),
  removeStock: (ticker) => request('DELETE', '/api/watchlist/' + encodeURIComponent(ticker)),
  history: (ticker, range) => request('GET', `/api/stocks/${encodeURIComponent(ticker)}/history?` + q({ range })),
  prediction: (ticker, amount = 1, unit = 'weeks', refresh = false) =>
    request('GET', `/api/stocks/${encodeURIComponent(ticker)}/prediction?` + q({ amount, unit, refresh: refresh ? 1 : 0 })),
  reports: () => request('GET', '/api/reports'),
  createReport: (payload) => request('POST', '/api/reports', payload),
  deleteReport: (id) => request('DELETE', '/api/reports/' + id),
  reportUrl: (id, download = false) => `/api/reports/${id}/pdf${download ? '?download=1' : ''}`,
};
