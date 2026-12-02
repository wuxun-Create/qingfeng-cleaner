async function request(path, { method = 'GET', body } = {}) {
  const options = { method, cache: 'no-store', headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('无法连接本地服务，请确认程序正在运行');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error((data && data.error) || `请求失败（${response.status}）`);
  }
  return data;
}

export const api = {
  system: () => request('/api/system'),
  startScan: (mode) => request('/api/scan', { method: 'POST', body: { mode } }),
  scanJob: (id) => request(`/api/scan/${id}`),
  analyze: (kind, options = {}) => request('/api/analyze', { method: 'POST', body: { kind, ...options } }),
  clean: (ids) => request('/api/clean', { method: 'POST', body: { ids } }),
  cleanFiles: (paths) => request('/api/clean/files', { method: 'POST', body: { paths } }),
  reveal: (id, mode = 'select') => request('/api/reveal', { method: 'POST', body: { id, mode } }),
  revealPath: (path, mode = 'select') => request('/api/reveal-path', { method: 'POST', body: { path, mode } }),
  elevate: () => request('/api/elevate', { method: 'POST', body: {} }),

  history: () => request('/api/history'),
  clearHistory: () => request('/api/history/clear', { method: 'POST', body: {} }),

  exclusions: () => request('/api/exclusions'),
  addExclusion: (path, note = '') => request('/api/exclusions', { method: 'POST', body: { path, note } }),
  removeExclusion: (path) => request('/api/exclusions/remove', { method: 'POST', body: { path } }),
};
