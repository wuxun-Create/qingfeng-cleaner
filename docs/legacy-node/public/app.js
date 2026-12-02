/* 清风清理 · 前端逻辑 */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  system: null,
  job: null,
  jobMode: 'smart',
  items: [],
  selected: new Set(),
  verdict: 'all',
  category: 'all',
  search: '',
  sort: 'smart',
  scanning: false,
  cleaning: false,
  pendingClean: [],
  pollTimer: null,
  pollToken: 0,
  toastTimer: null,
};

const VERDICT_META = {
  safe: { label: '可安全清理', short: '安全', icon: 'i-check' },
  review: { label: '需确认', short: '需确认', icon: 'i-alert' },
  risky: { label: '不建议删除', short: '勿删', icon: 'i-lock' },
};

const CONFIDENCE_LABEL = { high: '高', medium: '中', low: '低' };

/* ---------- 工具函数 ---------- */

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = n;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[i]}`;
}

function formatCount(n) {
  return Number(n || 0).toLocaleString('zh-CN');
}

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (x) => String(x).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function clockLabel(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (x) => String(x).padStart(2, '0');
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay
    ? `${pad(d.getHours())}:${pad(d.getMinutes())}`
    : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function verdictBadge(item) {
  const meta = VERDICT_META[item.verdict] || VERDICT_META.review;
  return `<span class="verdict-badge ${item.verdict}"><svg class="icon"><use href="#${meta.icon}"/></svg>${meta.label}</span>`;
}

function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('error', !!isError);
  el.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

async function fetchJson(url, options) {
  const res = await fetch(url, { cache: 'no-store', ...options });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = (data && data.error) || `请求失败（${res.status}）`;
    throw new Error(message);
  }
  return data;
}

/* ---------- 系统信息 ---------- */

function renderSystem(system) {
  state.system = system;
  const drive = system.drive;
  if (drive) {
    const percent = Math.max(0, Math.min(100, drive.usedPercent));
    $('#drivePercent').innerHTML = `${percent}<small>%</small>`;
    $('#freeSpace').textContent = formatBytes(drive.free);
    $('#driveSub').textContent = `已用 ${formatBytes(drive.used)} / 共 ${formatBytes(drive.total)}`;
    $('#ringValue').style.strokeDashoffset = String(377 * (1 - percent / 100));

    const health = $('#driveHealth');
    health.className = 'drive-health';
    if (percent >= 95) {
      health.classList.add('danger');
      health.textContent = '空间告急';
    } else if (percent >= 85) {
      health.classList.add('warn');
      health.textContent = '空间偏紧';
    } else {
      health.classList.add('good');
      health.textContent = '空间健康';
    }
  }

  const badge = $('#adminBadge');
  const text = $('#adminText');
  badge.classList.remove('is-admin', 'is-user');
  if (system.admin) {
    badge.classList.add('is-admin');
    text.textContent = '管理员权限';
    badge.title = '可以清理 Windows 更新缓存等系统级项目';
  } else {
    badge.classList.add('is-user');
    text.textContent = '普通权限 · 系统缓存受限';
    badge.title = '部分系统级缓存需要以管理员身份运行才能删除';
  }
}

async function refreshSystem() {
  try {
    const system = await fetchJson('/api/system');
    renderSystem(system);
  } catch {
    /* ignore */
  }
}

/* ---------- 扫描 ---------- */

function setScanningUi(scanning) {
  state.scanning = scanning;
  $('#smartScanBtn').disabled = scanning;
  $('#deepScanBtn').disabled = scanning;
  $('#cleanBar').classList.toggle('hidden', scanning || !state.items.length);
  if (scanning) $('#scanProgress').classList.remove('hidden');
}

function renderProgress(progress, mode) {
  const p = progress || {};
  $('#scanProgress').classList.remove('hidden');
  $('#progressLabel').textContent = p.label || (mode === 'deep' ? '深度扫描中…' : '正在扫描…');
  const percent = Math.max(0, Math.min(100, Number(p.percent) || 0));
  $('#progressPercent').textContent = `${Math.round(percent)}%`;
  $('#progressFill').style.width = `${percent}%`;

  const current = p.current ? `当前：${p.current}` : '';
  $('#progressCurrent').textContent = current;
  $('#progressCurrent').title = current;

  const parts = [];
  if (p.ruleTotal) parts.push(`规则 ${p.ruleIndex || 0}/${p.ruleTotal}`);
  if (p.scannedDirs != null) parts.push(`${formatCount(p.scannedDirs)} 个目录 · ${formatCount(p.scannedFiles)} 个文件`);
  if (p.itemsFound != null) parts.push(`已发现 ${formatCount(p.itemsFound)} 项`);
  if (p.elapsedMs != null) parts.push(`已用时 ${Math.max(0, Math.round(p.elapsedMs / 1000))}s`);
  if (p.deepTruncated) parts.push('达到上限，结果可能不完整');
  $('#progressCounts').textContent = parts.join(' · ');
}

async function startScan(mode) {
  if (state.scanning) return;
  state.pollToken += 1;
  const token = state.pollToken;
  clearTimeout(state.pollTimer);

  setScanningUi(true);
  renderProgress({ phase: 'init', percent: 0, label: '正在启动扫描…' }, mode);
  $('#progressCurrent').textContent = '';

  try {
    const data = await fetchJson('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    state.jobMode = data.mode || mode;
    pollJob(data.jobId, state.jobMode, token);
  } catch (err) {
    scanFailed(err.message);
  }
}

async function pollJob(jobId, mode, token) {
  if (token !== state.pollToken) return;
  try {
    const job = await fetchJson(`/api/scan/${jobId}`);
    if (token !== state.pollToken) return;
    state.job = job;
    renderProgress(job.progress, job.mode);

    if (job.status === 'running') {
      state.pollTimer = setTimeout(() => pollJob(jobId, job.mode, token), 650);
      return;
    }
    if (job.status === 'error') {
      scanFailed(job.error || '扫描失败');
      return;
    }
    scanDone(job);
  } catch (err) {
    scanFailed(err.message);
  }
}

function scanFailed(message) {
  setScanningUi(false);
  $('#scanProgress').classList.add('hidden');
  $('#cleanBar').classList.toggle('hidden', !state.items.length);
  toast(message || '扫描失败，请重试', true);
}

function scanDone(job) {
  state.scanning = false;
  state.job = job;
  state.jobMode = job.mode || 'smart';
  state.items = Array.isArray(job.items) ? job.items : [];
  state.category = 'all';
  state.verdict = 'all';
  state.search = '';
  $('#searchInput').value = '';
  $('#categoryFilter').value = 'all';

  const isAdmin = !!(state.system && state.system.admin);
  state.selected = new Set(
    state.items
      .filter((item) => item.selectByDefault && item.verdict === 'safe' && (!item.needsAdmin || isAdmin))
      .map((item) => item.id),
  );

  setScanningUi(false);
  $('#scanProgress').classList.add('hidden');
  $('#welcomeSection').classList.add('hidden');
  $('#resultsSection').classList.remove('hidden');

  const finished = job.finishedAt || Date.now();
  const modeLabel = state.jobMode === 'deep' ? '深度' : '智能';
  $('#lastScanTag').textContent = `上次扫描 ${clockLabel(finished)} · ${modeLabel}`;

  renderAll();
  refreshSystem();

  const total = state.items.length;
  toast(total ? `扫描完成：发现 ${formatCount(total)} 个项目` : '扫描完成：没有发现可清理的项目');
}

/* ---------- 渲染 ---------- */

function renderAll() {
  renderSummary();
  renderTabs();
  renderCategoryOptions();
  renderTable();
  updateSelectionUi();
  renderResultNote();
  $('#cleanBar').classList.toggle('hidden', state.scanning || !state.items.length);
}

function renderSummary() {
  const counts = { safe: 0, review: 0, risky: 0 };
  const sizes = { safe: 0, review: 0, risky: 0 };
  let total = 0;
  for (const item of state.items) {
    total += item.size;
    if (counts[item.verdict] != null) {
      counts[item.verdict] += 1;
      sizes[item.verdict] += item.size;
    }
  }

  const duration = state.job && state.job.stats ? state.job.stats.durationMs : 0;
  const safeAdmin = state.items.filter((item) => item.verdict === 'safe' && item.needsAdmin).length;
  const cards = [
    {
      cls: 'safe',
      icon: 'i-check',
      label: '可安全清理',
      value: formatBytes(sizes.safe),
      sub: `${formatCount(counts.safe)} 项 · 缓存可重建${safeAdmin ? ` · ${safeAdmin} 项需管理员` : ''}`,
    },
    {
      cls: 'review',
      icon: 'i-alert',
      label: '需要你确认',
      value: formatBytes(sizes.review),
      sub: `${formatCount(counts.review)} 项 · 逐项判断`,
    },
    {
      cls: 'risky',
      icon: 'i-lock',
      label: '不建议删除',
      value: formatBytes(sizes.risky),
      sub: `${formatCount(counts.risky)} 项 · 已锁定`,
    },
    {
      cls: 'total',
      icon: 'i-scan',
      label: '本次发现',
      value: formatBytes(total),
      sub: `${formatCount(state.items.length)} 项 · 用时 ${Math.max(1, Math.round(duration / 1000))}s`,
    },
  ];

  $('#summaryGrid').innerHTML = cards
    .map(
      (card) => `
      <div class="summary-card ${card.cls}">
        <div class="summary-label"><svg class="icon"><use href="#${card.icon}"/></svg>${card.label}</div>
        <div class="summary-value">${card.value}</div>
        <div class="summary-sub">${card.sub}</div>
      </div>`,
    )
    .join('');
}

function renderTabs() {
  const counts = { all: state.items.length, safe: 0, review: 0, risky: 0 };
  for (const item of state.items) {
    if (counts[item.verdict] != null) counts[item.verdict] += 1;
  }
  const tabs = [
    { key: 'all', label: '全部' },
    { key: 'safe', label: '可安全清理' },
    { key: 'review', label: '需确认' },
    { key: 'risky', label: '不建议删除' },
  ];
  $('#verdictTabs').innerHTML = tabs
    .map(
      (tab) => `
      <button type="button" class="tab-btn ${state.verdict === tab.key ? 'active' : ''}" data-verdict="${tab.key}" role="tab" aria-selected="${state.verdict === tab.key}">
        ${tab.label}<span class="tab-count">${counts[tab.key]}</span>
      </button>`,
    )
    .join('');
}

function renderCategoryOptions() {
  const map = new Map();
  for (const item of state.items) {
    if (!map.has(item.category)) map.set(item.category, { label: item.categoryLabel, count: 0 });
    map.get(item.category).count += 1;
  }
  const entries = Array.from(map.entries()).sort((a, b) => b[1].count - a[1].count);
  if (!map.has(state.category)) state.category = 'all';
  const html = ['<option value="all">全部类型</option>']
    .concat(entries.map(([key, info]) => `<option value="${esc(key)}">${esc(info.label)}（${info.count}）</option>`))
    .join('');
  const select = $('#categoryFilter');
  select.innerHTML = html;
  select.value = state.category;
}

function getFilteredItems() {
  const keyword = state.search.trim().toLowerCase();
  return state.items.filter((item) => {
    if (state.verdict !== 'all' && item.verdict !== state.verdict) return false;
    if (state.category !== 'all' && item.category !== state.category) return false;
    if (!keyword) return true;
    const haystack = [
      item.path,
      item.name,
      item.owner && item.owner.exe,
      item.owner && item.owner.label,
      item.owner && item.owner.basis,
      item.ruleName,
      item.reason,
      item.categoryLabel,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(keyword);
  });
}

function sortItems(items) {
  const rank = { safe: 0, review: 1, risky: 2 };
  const sorted = items.slice();
  if (state.sort === 'size') {
    sorted.sort((a, b) => b.size - a.size);
  } else if (state.sort === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  } else {
    sorted.sort((a, b) => (rank[a.verdict] - rank[b.verdict]) || (b.size - a.size));
  }
  return sorted;
}

function rowHtml(item) {
  const selected = state.selected.has(item.id);
  const risky = item.verdict === 'risky';
  const owner = item.owner || {};
  const exe = owner.exe || null;
  const label = owner.label || '';
  const confidence = owner.confidence || 'low';
  const confLabel = CONFIDENCE_LABEL[confidence] || '低';
  const confTitle = `${owner.basis || '来源判断'} · 置信度 ${confLabel}${owner.exePath ? ` · ${owner.exePath}` : ''}`;
  const adminTag = item.needsAdmin
    ? '<span class="tag-admin" title="需要管理员权限"><svg class="icon"><use href="#i-lock"/></svg>需管理员</span>'
    : '';
  const deepTag = item.foundBy === 'deep' ? '<span class="tag-deep">深度</span>' : '';

  return `
    <tr data-id="${item.id}" class="${selected ? 'is-selected' : ''} ${risky ? 'is-risky' : ''}">
      <td class="col-check">
        <input type="checkbox" class="row-check" ${selected ? 'checked' : ''} ${risky ? 'disabled' : ''} aria-label="选择 ${esc(item.name)}" />
      </td>
      <td>
        <div class="file-cell">
          <span class="file-ico ${item.isDir ? 'dir' : 'file'}">
            <svg class="icon"><use href="#${item.isDir ? 'i-folder' : 'i-file'}"/></svg>
          </span>
          <div class="file-main">
            <div class="file-name"><span class="name-text" title="${esc(item.name)}">${esc(item.name)}</span>${deepTag}${adminTag}</div>
            <div class="file-path" title="${esc(item.path)}">${esc(item.path)}</div>
          </div>
        </div>
      </td>
      <td>
        <div class="exe-cell">
          <div class="exe-line">
            <span class="exe-chip ${exe ? '' : 'unknown'}" title="${esc(owner.exePath || label || '来源未知')}">${esc(exe || label || '未能确定')}</span>
            ${exe ? `<span class="conf-dot ${confidence}" title="${esc(confTitle)}"></span>` : ''}
          </div>
          <div class="owner-sub" title="${esc(confTitle)}">${esc(exe ? (label || owner.basis || '') : (owner.basis || '无法定位来源'))}</div>
        </div>
      </td>
      <td><span class="cat-pill" data-cat="${esc(item.category)}">${esc(item.categoryLabel)}</span></td>
      <td>
        <div class="verdict-line">${verdictBadge(item)}</div>
        <div class="reason-text" title="${esc(item.reason)}">${esc(item.reason)}</div>
      </td>
      <td class="col-size">
        <div class="size-cell">
          <strong>${item.sizeTruncated ? '≥ ' : ''}${formatBytes(item.size)}</strong>
          <span>${item.isDir ? `${formatCount(item.fileCount)} 个文件` : '单个文件'}</span>
        </div>
      </td>
      <td class="time-cell">${formatDate(item.modified)}</td>
    </tr>`;
}

function renderTable() {
  const filtered = sortItems(getFilteredItems());
  const display = filtered.slice(0, 1500);
  const tbody = $('#tableBody');
  tbody.innerHTML = display.map(rowHtml).join('');
  if (!display.length) tbody.innerHTML = '';

  const empty = $('#tableEmpty');
  const emptyText = $('#tableEmptyText');
  empty.classList.toggle('hidden', filtered.length > 0);
  $('.table-scroll').classList.toggle('hidden', filtered.length === 0);

  if (filtered.length === 0) {
    if (!state.items.length) {
      emptyText.textContent = '这次扫描没有发现可清理的项目，C 盘挺干净。';
    } else {
      emptyText.textContent = '没有符合当前筛选条件的项目，换个筛选试试。';
    }
  }

  const selectAll = $('#selectAll');
  const visibleSelectable = display.filter((item) => item.verdict !== 'risky');
  const selectedVisible = visibleSelectable.filter((item) => state.selected.has(item.id));
  selectAll.disabled = visibleSelectable.length === 0;
  selectAll.checked = visibleSelectable.length > 0 && selectedVisible.length === visibleSelectable.length;
  selectAll.indeterminate = selectedVisible.length > 0 && selectedVisible.length < visibleSelectable.length;
}

function renderResultNote() {
  const note = $('#resultNote');
  const stats = (state.job && state.job.stats) || {};
  const totalSize = state.items.reduce((sum, item) => sum + item.size, 0);
  const parts = [
    `共 ${formatCount(state.items.length)} 个项目 · ${formatBytes(totalSize)}`,
  ];
  if (state.jobMode === 'deep' && stats.scannedDirs != null) {
    parts.push(`深度扫描 ${formatCount(stats.scannedDirs)} 个目录 / ${formatCount(stats.scannedFiles)} 个文件`);
    if (stats.truncated) parts.push('达到时间或数量上限，结果可能不完整');
  } else {
    parts.push('智能扫描：已知缓存位置 + 应用数据目录');
    if (stats.truncated) parts.push('达到时间上限，结果可能不完整');
  }
  if (state.items.some((item) => item.sizeTruncated)) {
    parts.push('标有 ≥ 的大小为统计上限，实际可能更大');
  }
  const filteredCount = getFilteredItems().length;
  if (filteredCount > 1500) {
    parts.push(`当前筛选 ${formatCount(filteredCount)} 项，仅展示前 1500 项`);
  }
  note.textContent = parts.join(' · ');
}

/* ---------- 选择与清理 ---------- */

function getSelectedItems() {
  return state.items.filter((item) => state.selected.has(item.id));
}

function updateSelectionUi() {
  const selected = getSelectedItems();
  const total = selected.reduce((sum, item) => sum + item.size, 0);
  const adminCount = selected.filter((item) => item.needsAdmin).length;

  $('#selectedInfo').textContent = selected.length ? `已选择 ${formatCount(selected.length)} 项` : '未选择项目';
  $('#selectedSize').textContent = formatBytes(total);

  let sub = '勾选要清理的项目，或点击“全选安全项”';
  if (selected.length) {
    sub = `预计释放 ${formatBytes(total)}`;
    if (adminCount) sub += ` · ${adminCount} 项需管理员权限`;
  }
  $('#selectedSub').textContent = sub;
  $('#cleanBtn').disabled = selected.length === 0 || state.scanning || state.cleaning;

  const itemById = new Map(state.items.map((item) => [item.id, item]));
  const visibleRows = $$('#tableBody tr[data-id]');
  const visibleSelectable = [];
  for (const tr of visibleRows) {
    const item = itemById.get(tr.dataset.id);
    const isSelected = state.selected.has(tr.dataset.id);
    tr.classList.toggle('is-selected', isSelected);
    if (item && item.verdict !== 'risky') visibleSelectable.push({ tr, isSelected });
  }

  const selectedVisible = visibleSelectable.filter((entry) => entry.isSelected);
  const selectAll = $('#selectAll');
  selectAll.checked = visibleSelectable.length > 0 && selectedVisible.length === visibleSelectable.length;
  selectAll.indeterminate = selectedVisible.length > 0 && selectedVisible.length < visibleSelectable.length;

  $('#cleanBar').classList.toggle('hidden', state.scanning || !state.items.length);
}

function syncRowCheckboxes() {
  $$('#tableBody tr[data-id]').forEach((tr) => {
    const input = $('.row-check', tr);
    if (input) input.checked = state.selected.has(tr.dataset.id);
    tr.classList.toggle('is-selected', state.selected.has(tr.dataset.id));
  });
}

function initEvents() {
  $('#smartScanBtn').addEventListener('click', () => startScan('smart'));
  $('#deepScanBtn').addEventListener('click', () => startScan('deep'));

  $('#verdictTabs').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-verdict]');
    if (!btn) return;
    state.verdict = btn.dataset.verdict;
    renderTabs();
    renderTable();
  });

  $('#categoryFilter').addEventListener('change', (event) => {
    state.category = event.target.value;
    renderTable();
  });

  $('#sortSelect').addEventListener('change', (event) => {
    state.sort = event.target.value;
    renderTable();
  });

  let searchTimer = null;
  $('#searchInput').addEventListener('input', (event) => {
    const value = event.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = value;
      renderTable();
    }, 120);
  });

  $('#tableBody').addEventListener('change', (event) => {
    const input = event.target.closest('.row-check');
    if (!input) return;
    const tr = input.closest('tr[data-id]');
    if (!tr) return;
    if (input.checked) state.selected.add(tr.dataset.id);
    else state.selected.delete(tr.dataset.id);
    syncRowCheckboxes();
    updateSelectionUi();
  });

  $('#tableBody').addEventListener('click', (event) => {
    if (event.target.closest('input, button, a')) return;
    const tr = event.target.closest('tr[data-id]');
    if (tr) openDetail(tr.dataset.id);
  });

  $('#selectAll').addEventListener('change', (event) => {
    const checked = event.target.checked;
    const filtered = sortItems(getFilteredItems()).slice(0, 1500);
    for (const item of filtered) {
      if (item.verdict === 'risky') continue;
      if (checked) state.selected.add(item.id);
      else state.selected.delete(item.id);
    }
    syncRowCheckboxes();
    updateSelectionUi();
  });

  $('#selectSafeBtn').addEventListener('click', () => {
    const isAdmin = !!(state.system && state.system.admin);
    const safe = state.items.filter((item) => item.verdict === 'safe' && (!item.needsAdmin || isAdmin));
    const skipped = state.items.filter((item) => item.verdict === 'safe' && item.needsAdmin).length;
    if (!safe.length) {
      toast(skipped ? '安全项目都需要管理员权限，请以管理员身份运行' : '这次没有可安全清理的项目');
      return;
    }
    for (const item of safe) state.selected.add(item.id);
    syncRowCheckboxes();
    updateSelectionUi();
    toast(skipped ? `已勾选 ${formatCount(safe.length)} 项，${formatCount(skipped)} 项需管理员已跳过` : `已勾选 ${formatCount(safe.length)} 项安全项目`);
  });

  $('#clearSelection').addEventListener('click', () => {
    state.selected.clear();
    syncRowCheckboxes();
    updateSelectionUi();
  });

  $('#cleanBtn').addEventListener('click', openConfirm);

  $('#confirmCancel').addEventListener('click', () => {
    if (!state.cleaning) hideMask('#confirmMask');
  });
  $('#confirmOk').addEventListener('click', doClean);
  $('#resultClose').addEventListener('click', () => hideMask('#resultMask'));
  $('#detailClose').addEventListener('click', () => hideMask('#detailMask'));

  for (const id of ['#confirmMask', '#resultMask', '#detailMask']) {
    $(id).addEventListener('mousedown', (event) => {
      if (event.target === event.currentTarget) {
        if (id === '#confirmMask' && state.cleaning) return;
        hideMask(id);
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('#detailMask').classList.contains('hidden')) return hideMask('#detailMask');
    if (!$('#resultMask').classList.contains('hidden')) return hideMask('#resultMask');
    if (!$('#confirmMask').classList.contains('hidden') && !state.cleaning) return hideMask('#confirmMask');
  });

  $('#detailBody').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-copy]');
    if (btn) copyText(btn.dataset.copy);
  });
}

function openConfirm() {
  const selected = getSelectedItems();
  if (!selected.length) return;
  state.pendingClean = selected;
  const total = selected.reduce((sum, item) => sum + item.size, 0);
  const adminCount = selected.filter((item) => item.needsAdmin).length;

  $('#confirmCount').textContent = formatCount(selected.length);
  $('#confirmSize').textContent = formatBytes(total);

  const top = selected.slice().sort((a, b) => b.size - a.size).slice(0, 8);
  let listHtml = top
    .map(
      (item) => `
      <div class="confirm-item">
        <span class="ci-name" title="${esc(item.path)}">${esc(item.name)}</span>
        <span class="ci-size">${item.sizeTruncated ? '≥ ' : ''}${formatBytes(item.size)}</span>
      </div>`,
    )
    .join('');
  if (selected.length > top.length) {
    listHtml += `<div class="confirm-item ci-more">还有 ${formatCount(selected.length - top.length)} 项…</div>`;
  }
  $('#confirmList').innerHTML = listHtml;

  const notes = ['建议先关闭 Chrome、Edge、微信等正在运行的程序，避免文件被占用。'];
  if (adminCount) notes.push(`其中 ${adminCount} 项需要管理员权限，普通权限下可能删除失败。`);
  notes.push('删除不会进入回收站，操作不可撤销。');
  $('#confirmNote').textContent = notes.join(' ');

  const ok = $('#confirmOk');
  ok.disabled = false;
  ok.textContent = '确认清理';
  $('#confirmCancel').disabled = false;
  showMask('#confirmMask');
}

async function doClean() {
  if (state.cleaning) return;
  const items = state.pendingClean || [];
  if (!items.length) return;

  state.cleaning = true;
  const okBtn = $('#confirmOk');
  okBtn.disabled = true;
  okBtn.textContent = '正在清理…';
  $('#confirmCancel').disabled = true;
  $('#cleanBtn').disabled = true;

  try {
    const data = await fetchJson('/api/clean', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: items.map((item) => item.id) }),
    });
    hideMask('#confirmMask');
    applyCleanResult(data);
  } catch (err) {
    toast(err.message || '清理失败', true);
  } finally {
    state.cleaning = false;
    okBtn.disabled = false;
    okBtn.textContent = '确认清理';
    $('#confirmCancel').disabled = false;
    updateSelectionUi();
  }
}

function applyCleanResult(data) {
  const okIds = new Set((data.results || []).filter((r) => r.ok).map((r) => r.id));
  state.items = state.items.filter((item) => !okIds.has(item.id));
  for (const id of okIds) state.selected.delete(id);
  state.pendingClean = [];

  renderAll();
  refreshSystem();
  showResultModal(data);
}

function showResultModal(data) {
  const failed = Number(data.failed) || 0;
  const deleted = Number(data.deleted) || 0;
  const freed = Number(data.freedBytes) || 0;

  const badge = $('#resultBadge');
  badge.className = 'modal-badge ' + (failed ? 'danger' : 'success');
  badge.innerHTML = `<svg class="icon"><use href="#${failed ? 'i-alert' : 'i-check'}"/></svg>`;

  $('#resultTitle').textContent = failed ? '部分项目未能删除' : '清理完成';
  $('#resultDesc').textContent = failed
    ? `成功清理 ${formatCount(deleted)} 项，${formatCount(failed)} 项因被占用或权限不足保留。关闭相关程序后可重新扫描再试。`
    : `成功清理 ${formatCount(deleted)} 项，所选项目已全部删除。`;
  $('#resultFreed').textContent = formatBytes(freed);
  $('#resultDeleted').textContent = formatCount(deleted);
  $('#resultFailed').textContent = formatCount(failed);

  const failures = (data.results || []).filter((r) => !r.ok);
  const failList = $('#failList');
  if (failures.length) {
    failList.innerHTML = failures
      .slice(0, 60)
      .map(
        (f) => `
        <div class="fail-item">
          <div class="fi-path" title="${esc(f.path)}">${esc(f.path)}</div>
          <div class="fi-err">${esc(f.error || '删除失败')}</div>
        </div>`,
      )
      .join('');
    failList.classList.remove('hidden');
  } else {
    failList.innerHTML = '';
    failList.classList.add('hidden');
  }

  showMask('#resultMask');
}

/* ---------- 详情 ---------- */

function openDetail(id) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  const owner = item.owner || {};

  $('#detailIcon').className = `detail-fileicon ${item.isDir ? 'dir' : 'file'}`;
  $('#detailIcon').innerHTML = `<svg class="icon"><use href="#${item.isDir ? 'i-folder' : 'i-file'}"/></svg>`;
  $('#detailTitle').textContent = item.name;
  $('#detailSubtitle').textContent = `${item.categoryLabel} · ${item.isDir ? '文件夹' : '文件'} · ${item.ruleName}`;

  const confLabel = CONFIDENCE_LABEL[owner.confidence] || '低';
  const adminText = item.needsAdmin ? '需要管理员权限' : '普通权限即可';

  const rows = [
    {
      key: '完整路径',
      value: `<div class="path-box"><code>${esc(item.path)}</code><button type="button" class="copy-btn" data-copy="${esc(item.path)}"><svg class="icon"><use href="#i-copy"/></svg>复制</button></div>`,
    },
    {
      key: '大小',
      value: `${item.sizeTruncated ? '≥ ' : ''}${formatBytes(item.size)}${item.sizeTruncated ? ' <span style="color:var(--muted-2)">（统计达到上限，实际可能更大）</span>' : ''}`,
    },
    {
      key: '文件数量',
      value: item.isDir ? `${formatCount(item.fileCount)} 个文件` : '单个文件',
    },
    {
      key: '来源程序',
      value: `<div class="owner-detail">
        <div class="exe-big">${esc(owner.exe || owner.label || '未能定位 exe')}</div>
        ${owner.exe && owner.label ? `<div>${esc(owner.label)}</div>` : ''}
        ${owner.exePath ? `<div class="owner-path">${esc(owner.exePath)}</div>` : ''}
        <div class="owner-path">判断依据：${esc(owner.basis || '未知')} · 置信度 ${confLabel}</div>
      </div>`,
    },
    {
      key: '智能判断',
      value: `<div class="detail-badges">${verdictBadge(item)}${item.needsAdmin ? '<span class="tag-admin"><svg class="icon"><use href="#i-lock"/></svg>需管理员</span>' : ''}</div>
        <div class="reason-full" style="margin-top:6px">${esc(item.reason)}</div>`,
    },
    {
      key: '类型 / 规则',
      value: `<span class="cat-pill" data-cat="${esc(item.category)}">${esc(item.categoryLabel)}</span>
        <span style="margin-left:7px;color:var(--muted-2)">${esc(item.ruleName)}${item.foundBy === 'deep' ? ' · 深度扫描发现' : ''}</span>`,
    },
    { key: '最后修改', value: formatDateTime(item.modified) },
    { key: '权限要求', value: adminText },
    { key: '扫描方式', value: item.foundBy === 'deep' ? '深度扫描' : '智能扫描' },
  ];

  $('#detailBody').innerHTML = rows
    .map(
      (row) => `
      <div class="detail-row">
        <div class="detail-key">${row.key}</div>
        <div class="detail-val">${row.value}</div>
      </div>`,
    )
    .join('');

  showMask('#detailMask');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('路径已复制');
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('路径已复制');
    } catch {
      toast('复制失败，请手动选择路径', true);
    }
    area.remove();
  }
}

/* ---------- 弹层 ---------- */

function showMask(selector) {
  $(selector).classList.remove('hidden');
}

function hideMask(selector) {
  $(selector).classList.add('hidden');
}

/* ---------- 启动 ---------- */

async function init() {
  initEvents();
  try {
    const system = await fetchJson('/api/system');
    renderSystem(system);
  } catch {
    toast('无法读取磁盘信息，扫描功能可能不可用', true);
  }

  const params = new URLSearchParams(location.search);
  if (params.get('noauto') !== '1') {
    setTimeout(() => {
      if (!state.items.length && !state.scanning) startScan('smart');
    }, 550);
  }
}

init();
