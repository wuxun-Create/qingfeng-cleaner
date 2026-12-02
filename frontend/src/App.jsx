import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { MAX_RENDERED_ROWS } from './constants.js';
import { clockLabel, formatBytes, formatCount } from './format.js';
import { BrandMark, default as Icon } from './components/Icon.jsx';
import DriveCard from './components/DriveCard.jsx';
import Progress from './components/Progress.jsx';
import Summary from './components/Summary.jsx';
import Toolbar from './components/Toolbar.jsx';
import ItemTable from './components/ItemTable.jsx';
import CleanBar from './components/CleanBar.jsx';
import ContextMenu from './components/ContextMenu.jsx';
import Toast from './components/Toast.jsx';
import SystemStrip from './components/SystemStrip.jsx';
import UsageChart from './components/UsageChart.jsx';
import BigFilesView from './components/BigFilesView.jsx';
import DuplicatesView from './components/DuplicatesView.jsx';
import HistoryView from './components/HistoryView.jsx';
import ExclusionsModal from './components/ExclusionsModal.jsx';
import { ConfirmModal, DetailModal, ElevateModal, ResultModal } from './components/Modals.jsx';

const VIEWS = [
  { key: 'cache', label: '缓存清理', icon: 'i-trash' },
  { key: 'bigfiles', label: '大文件', icon: 'i-file' },
  { key: 'duplicates', label: '重复文件', icon: 'i-copy' },
  { key: 'history', label: '清理历史', icon: 'i-check' },
];

export default function App() {
  const [view, setView] = useState('cache');
  const [system, setSystem] = useState(null);
  const [exclusions, setExclusions] = useState([]);
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  const [exclusionsBusy, setExclusionsBusy] = useState(false);

  /* ---------------- 缓存扫描 ---------------- */
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [jobMode, setJobMode] = useState('smart');
  const [scannedAt, setScannedAt] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [verdict, setVerdict] = useState('all');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('smart');

  /* ---------------- 大文件 ---------------- */
  const [bigItems, setBigItems] = useState([]);
  const [bigStats, setBigStats] = useState(null);
  const [bigScanning, setBigScanning] = useState(false);
  const [bigProgress, setBigProgress] = useState(null);
  const [bigThreshold, setBigThreshold] = useState(100 * 1024 * 1024);
  const [bigSelected, setBigSelected] = useState(() => new Set());

  /* ---------------- 重复文件 ---------------- */
  const [dupGroups, setDupGroups] = useState([]);
  const [dupStats, setDupStats] = useState(null);
  const [dupScanning, setDupScanning] = useState(false);
  const [dupProgress, setDupProgress] = useState(null);
  const [dupScope, setDupScope] = useState('user');
  const [dupPicked, setDupPicked] = useState(() => new Set());

  /* ---------------- 历史 ---------------- */
  const [history, setHistory] = useState([]);
  const [historySummary, setHistorySummary] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  /* ---------------- 弹层 ---------------- */
  const [detail, setDetail] = useState(null);
  const [menu, setMenu] = useState(null);
  const [elevateOpen, setElevateOpen] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [elevateError, setElevateError] = useState('');
  // 提权成功后旧实例会被新实例关掉，这段时间页面会失去连接
  const [handingOff, setHandingOff] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [result, setResult] = useState(null);
  const [cleaning, setCleaning] = useState(false);
  const [toast, setToast] = useState(null);

  const selectAllRef = useRef(null);
  const pollToken = useRef(0);
  const pollTimer = useRef(null);

  const notify = useCallback((message, error = false) => setToast({ message, error, key: Date.now() }), []);

  /* ---------------- 初始化 ---------------- */

  const refreshSystem = useCallback(async () => {
    try {
      setSystem(await api.system());
    } catch {
      /* 静默 */
    }
  }, []);

  const refreshExclusions = useCallback(async () => {
    try {
      const data = await api.exclusions();
      setExclusions(data.rules || []);
    } catch {
      /* 静默 */
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const data = await api.history();
      setHistory(data.entries || []);
      setHistorySummary(data.summary || null);
    } catch {
      /* 静默 */
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSystem();
    refreshExclusions();
  }, [refreshSystem, refreshExclusions]);

  useEffect(() => {
    if (view === 'history') refreshHistory();
  }, [view, refreshHistory]);

  // 提权切换的兜底：新实例没起来就把界面还回去
  useEffect(() => {
    if (!handingOff) return undefined;
    const timer = setTimeout(() => {
      setHandingOff(false);
      setElevating(false);
      notify('切换超时，请手动关闭窗口后重新打开程序', true);
    }, 30000);
    return () => clearTimeout(timer);
  }, [handingOff, notify]);

  /* ---------------- 通用任务轮询 ---------------- */

  const pollJob = useCallback((jobId, token, handlers) => {
    const tick = async () => {
      try {
        const job = await api.scanJob(jobId);
        if (token !== pollToken.current) return;
        handlers.onProgress?.(job.progress);
        if (job.status === 'running') {
          pollTimer.current = setTimeout(tick, 700);
          return;
        }
        handlers.onDone?.(job);
      } catch (err) {
        if (token !== pollToken.current) return;
        handlers.onError?.(err);
      }
    };
    tick();
  }, []);

  /* ---------------- 缓存扫描 ---------------- */

  const cacheCounts = useMemo(() => {
    const next = { all: items.length, safe: 0, review: 0, risky: 0 };
    for (const item of items) {
      if (next[item.verdict] !== undefined) next[item.verdict] += 1;
    }
    return next;
  }, [items]);

  const cacheCategories = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      const entry = map.get(item.category) || { key: item.category, label: item.categoryLabel, count: 0 };
      entry.count += 1;
      map.set(item.category, entry);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [items]);

  const visibleCache = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (verdict !== 'all' && item.verdict !== verdict) return false;
      if (category !== 'all' && item.category !== category) return false;
      if (!keyword) return true;
      const haystack = [
        item.path,
        item.name,
        item.owner?.exe,
        item.owner?.label,
        item.owner?.basis,
        item.ruleName,
        item.reason,
        item.categoryLabel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });

    const rank = { safe: 0, review: 1, risky: 2 };
    const sorted = [...list];
    if (sort === 'size') sorted.sort((a, b) => b.size - a.size);
    else if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    else sorted.sort((a, b) => rank[a.verdict] - rank[b.verdict] || b.size - a.size);
    return sorted;
  }, [items, verdict, category, search, sort]);

  const renderedCache = useMemo(() => visibleCache.slice(0, MAX_RENDERED_ROWS), [visibleCache]);
  const selectableCache = useMemo(() => renderedCache.filter((i) => i.verdict !== 'risky'), [renderedCache]);
  const selectedVisible = useMemo(
    () => selectableCache.filter((i) => selected.has(i.id)).length,
    [selectableCache, selected],
  );
  const selectAllState = useMemo(
    () => ({
      checked: selectableCache.length > 0 && selectedVisible === selectableCache.length,
      disabled: selectableCache.length === 0,
      indeterminate: selectedVisible > 0 && selectedVisible < selectableCache.length,
    }),
    [selectableCache.length, selectedVisible],
  );

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectAllState.indeterminate;
  }, [selectAllState.indeterminate]);

  const selectedCacheItems = useMemo(() => items.filter((i) => selected.has(i.id)), [items, selected]);

  const startScan = useCallback(
    (mode) => {
      if (scanning) return;
      pollToken.current += 1;
      const token = pollToken.current;
      clearTimeout(pollTimer.current);
      setScanning(true);
      setProgress({ phase: 'init', percent: 0, label: '正在启动扫描…' });

      api
        .startScan(mode)
        .then((job) => {
          pollJob(job.jobId, token, {
            onProgress: setProgress,
            onDone: (done) => {
              setScanning(false);
              if (done.status === 'error') {
                notify(done.error || '扫描失败', true);
                return;
              }
              const next = done.items || [];
              const isAdmin = Boolean(system?.admin);
              setItems(next);
              setStats(done.stats || null);
              setJobMode(done.mode || mode);
              setScannedAt(done.finishedAt || Date.now());
              setVerdict('all');
              setCategory('all');
              setSearch('');
              setSelected(
                new Set(
                  next
                    .filter((i) => i.selectByDefault && i.verdict === 'safe' && (!i.needsAdmin || isAdmin))
                    .map((i) => i.id),
                ),
              );
              refreshSystem();
              notify(next.length ? `扫描完成：发现 ${formatCount(next.length)} 个项目` : '扫描完成：没有发现可清理的项目');
            },
            onError: (err) => {
              setScanning(false);
              notify(err.message || '扫描失败', true);
            },
          });
        })
        .catch((err) => {
          setScanning(false);
          notify(err.message || '扫描失败', true);
        });
    },
    [notify, pollJob, refreshSystem, scanning, system?.admin],
  );

  const toggleCacheItem = useCallback((id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllCache = useCallback(
    (checked) => {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const item of selectableCache) {
          if (checked) next.add(item.id);
          else next.delete(item.id);
        }
        return next;
      });
    },
    [selectableCache],
  );

  const selectSafe = useCallback(() => {
    const isAdmin = Boolean(system?.admin);
    const safe = items.filter((i) => i.verdict === 'safe' && (!i.needsAdmin || isAdmin));
    const skipped = items.filter((i) => i.verdict === 'safe' && i.needsAdmin).length;
    if (!safe.length) {
      notify(skipped ? '安全项目都需要管理员权限，请以管理员身份运行' : '这次没有可安全清理的项目');
      return;
    }
    setSelected(new Set(safe.map((i) => i.id)));
    notify(skipped ? `已勾选 ${formatCount(safe.length)} 项，${formatCount(skipped)} 项需管理员已跳过` : `已勾选 ${formatCount(safe.length)} 项`);
  }, [items, notify, system?.admin]);

  /* ---------------- 大文件扫描 ---------------- */

  const startBigScan = useCallback(() => {
    if (bigScanning) return;
    pollToken.current += 1;
    const token = pollToken.current;
    clearTimeout(pollTimer.current);
    setBigScanning(true);
    setBigSelected(new Set());
    setBigProgress({ phase: 'init', percent: 0, label: '准备扫描…' });

    api
      .analyze('bigfiles', { minSize: bigThreshold })
      .then((job) => {
        pollJob(job.jobId, token, {
          onProgress: setBigProgress,
          onDone: (done) => {
            setBigScanning(false);
            if (done.status === 'error') {
              notify(done.error || '扫描失败', true);
              return;
            }
            setBigItems(done.items || []);
            setBigStats(done.stats || null);
            notify(`找到 ${formatCount(done.items?.length || 0)} 个大文件`);
          },
          onError: (err) => {
            setBigScanning(false);
            notify(err.message || '扫描失败', true);
          },
        });
      })
      .catch((err) => {
        setBigScanning(false);
        notify(err.message || '扫描失败', true);
      });
  }, [bigScanning, bigThreshold, notify, pollJob]);

  /* ---------------- 重复文件扫描 ---------------- */

  const startDupScan = useCallback(() => {
    if (dupScanning) return;
    pollToken.current += 1;
    const token = pollToken.current;
    clearTimeout(pollTimer.current);
    setDupScanning(true);
    setDupPicked(new Set());
    setDupProgress({ phase: 'init', percent: 0, label: '准备扫描…' });

    api
      .analyze('duplicates', { scope: dupScope })
      .then((job) => {
        pollJob(job.jobId, token, {
          onProgress: setDupProgress,
          onDone: (done) => {
            setDupScanning(false);
            if (done.status === 'error') {
              notify(done.error || '扫描失败', true);
              return;
            }
            setDupGroups(done.groups || []);
            setDupStats(done.stats || null);
            notify(
              done.groups?.length
                ? `找到 ${formatCount(done.groups.length)} 组重复，可回收 ${formatBytes(done.stats.wastedBytes)}`
                : '没有发现重复文件',
            );
          },
          onError: (err) => {
            setDupScanning(false);
            notify(err.message || '扫描失败', true);
          },
        });
      })
      .catch((err) => {
        setDupScanning(false);
        notify(err.message || '扫描失败', true);
      });
  }, [dupScanning, dupScope, notify, pollJob]);

  const autoPickDuplicates = useCallback(() => {
    const next = new Set();
    let skipped = 0;
    for (const group of dupGroups) {
      // 保留第一份（路径最短），其余选中；聊天记录类不动
      group.files.slice(1).forEach((file) => {
        if (file.sensitive) {
          skipped += 1;
          return;
        }
        next.add(file.path);
      });
    }
    setDupPicked(next);
    if (skipped) notify(`已选中多余副本，跳过 ${skipped} 个聊天记录文件`, false);
    else notify('已自动选中多余副本，建议再确认一遍');
  }, [dupGroups, notify]);

  const toggleDupPick = useCallback((path) => {
    setDupPicked((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  /* ---------------- 删除 ---------------- */

  const askCleanCache = useCallback(() => {
    if (!selectedCacheItems.length) return;
    setConfirm({
      kind: 'cache',
      items: selectedCacheItems,
      title: '确认永久删除？',
      extraNote: '建议先关闭 Chrome、Edge、微信等正在运行的程序，避免文件被占用。',
    });
  }, [selectedCacheItems]);

  const askCleanFiles = useCallback(
    (paths, itemsForDisplay, title, extraNote) => {
      if (!paths.length) return;
      setConfirm({ kind: 'files', paths, items: itemsForDisplay, title, extraNote });
    },
    [],
  );

  const runConfirm = useCallback(async () => {
    if (!confirm || cleaning) return;
    setCleaning(true);
    try {
      let data;
      if (confirm.kind === 'cache') {
        data = await api.clean(confirm.items.map((i) => i.id));
        const removed = new Set((data.results || []).filter((r) => r.ok).map((r) => r.id));
        setItems((prev) => prev.filter((i) => !removed.has(i.id)));
        setSelected((prev) => {
          const next = new Set(prev);
          for (const id of removed) next.delete(id);
          return next;
        });
      } else {
        data = await api.cleanFiles(confirm.paths);
        const removed = new Set((data.results || []).filter((r) => r.ok).map((r) => r.path));
        if (removed.size) {
          setDupGroups((prev) =>
            prev
              .map((group) => ({
                ...group,
                files: group.files.filter((f) => !removed.has(f.path)),
              }))
              .map((group) => ({
                ...group,
                wasted: group.size * Math.max(0, group.files.length - 1),
              }))
              .filter((group) => group.files.length > 1),
          );
          setBigItems((prev) => prev.filter((i) => !removed.has(i.path)));
          setBigSelected((prev) => {
            const next = new Set(prev);
            for (const p of removed) next.delete(p);
            return next;
          });
          setDupPicked((prev) => {
            const next = new Set(prev);
            for (const p of removed) next.delete(p);
            return next;
          });
        }
      }
      setConfirm(null);
      setDetail(null);
      setResult(data);
      refreshSystem();
      if (view === 'history') refreshHistory();
    } catch (err) {
      notify(err.message || '删除失败', true);
    } finally {
      setCleaning(false);
    }
  }, [cleaning, confirm, notify, refreshHistory, refreshSystem, view]);

  /* ---------------- 排除规则 ---------------- */

  const addExclusion = useCallback(
    async (path, note) => {
      setExclusionsBusy(true);
      try {
        await api.addExclusion(path, note);
        await refreshExclusions();
        notify('已添加排除规则');
        return true;
      } catch (err) {
        notify(err.message || '添加失败', true);
        return false;
      } finally {
        setExclusionsBusy(false);
      }
    },
    [notify, refreshExclusions],
  );

  const removeExclusion = useCallback(
    async (path) => {
      setExclusionsBusy(true);
      try {
        await api.removeExclusion(path);
        await refreshExclusions();
        notify('已移除规则');
      } catch (err) {
        notify(err.message || '移除失败', true);
      } finally {
        setExclusionsBusy(false);
      }
    },
    [notify, refreshExclusions],
  );

  /* ---------------- 提权 ---------------- */

  const requestElevate = useCallback(async () => {
    if (elevating) return;
    setElevating(true);
    setElevateError('');
    try {
      await api.elevate();
      // 提权进程已拉起。旧实例随后会被新实例请求退出，
      // 因此这里保持"切换中"状态，让用户知道窗口即将关闭。
      setHandingOff(true);
      setElevateOpen(false);
      notify('已请求管理员权限，正在切换，请稍候');
    } catch (err) {
      setElevating(false);
      const message = err.message || '提权失败';
      setElevateError(message);
      notify(message, true);
    }
  }, [elevating, notify]);

  /* ---------------- 剪切板 ---------------- */

  const copyPath = useCallback(
    async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        notify('路径已复制');
        return;
      } catch {
        /* 回退 */
      }
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        notify('路径已复制');
      } catch {
        notify('复制失败，请手动选择路径', true);
      }
      area.remove();
    },
    [notify],
  );

  /* ---------------- 右键菜单 ---------------- */

  const openMenu = useCallback((event, item) => {
    setMenu({ x: event.clientX, y: event.clientY, item });
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const revealItem = useCallback(
    async (item, mode = 'select') => {
      try {
        await api.reveal(item.id, mode);
        notify(mode === 'select' ? '已在资源管理器中定位' : '已打开所在文件夹');
      } catch (err) {
        notify(err.message || '无法打开资源管理器', true);
      }
    },
    [notify],
  );

  const revealPath = useCallback(
    async (path, mode = 'select') => {
      try {
        await api.revealPath(path, mode);
        notify(mode === 'select' ? '已在资源管理器中定位' : '已打开所在文件夹');
      } catch (err) {
        notify(err.message || '无法打开资源管理器', true);
      }
    },
    [notify],
  );

  const excludeItem = useCallback(
    async (item) => {
      await addExclusion(item.path, item.ruleName || '');
      setItems((prev) => prev.filter((i) => i.path !== item.path && !i.path.startsWith(item.path + '\\')));
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    },
    [addExclusion],
  );

  const handleMenuAction = useCallback(
    (action, item) => {
      setMenu(null);
      if (action === 'select' || action === 'open') revealItem(item, action);
      else if (action === 'copy') copyPath(item.path);
      else if (action === 'detail') setDetail(item);
      else if (action === 'toggle') toggleCacheItem(item.id);
      else if (action === 'exclude') excludeItem(item);
    },
    [copyPath, excludeItem, revealItem, toggleCacheItem],
  );

  /* ---------------- 渲染 ---------------- */

  const hasCacheResults = items.length > 0 || scannedAt != null;
  const modeLabel = jobMode === 'deep' ? '深度' : '智能';

  return (
    <>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark">
              <BrandMark />
            </div>
            <div className="brand-text">
              <h1>清风清理</h1>
              <p>C 盘扫描 · 来源识别 · 智能清理</p>
            </div>
          </div>

          <div className="topbar-right">
            <span className="scan-mode-tag">
              {scannedAt ? `上次扫描 ${clockLabel(scannedAt)} · ${modeLabel}` : '尚未扫描'}
            </span>
            {system && !system.admin ? (
              <button
                type="button"
                className="admin-badge is-user is-action"
                title="点击以管理员身份重新启动，可清理系统级缓存"
                onClick={() => setElevateOpen(true)}
              >
                <span className="dot" />
                普通权限 · 获取管理员权限
                <Icon name="i-shield" className="badge-icon" />
              </button>
            ) : (
              <span className={`admin-badge ${system ? 'is-admin' : ''}`}>
                <span className="dot" />
                {system ? '管理员权限' : '检测权限中…'}
              </span>
            )}
          </div>
        </header>

        <SystemStrip
          system={system}
          exclusionCount={exclusions.length}
          onOpenExclusions={() => setExclusionsOpen(true)}
        />

        <nav className="view-tabs" role="tablist">
          {VIEWS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={view === tab.key}
              className={`view-tab ${view === tab.key ? 'active' : ''}`}
              onClick={() => setView(tab.key)}
            >
              <Icon name={tab.icon} />
              {tab.label}
              {tab.key === 'cache' && items.length > 0 && <span className="view-count">{items.length}</span>}
              {tab.key === 'bigfiles' && bigItems.length > 0 && <span className="view-count">{bigItems.length}</span>}
              {tab.key === 'duplicates' && dupGroups.length > 0 && <span className="view-count">{dupGroups.length}</span>}
            </button>
          ))}
        </nav>

        <main>
          {view === 'cache' && (
            <>
              <section className="hero card">
                <DriveCard drive={system?.drive} />

                <div className="hero-copy">
                  <div className="hero-eyebrow">
                    <Icon name="i-leaf" /> 只读扫描，不动你的文件
                  </div>
                  <h3>扫描并清理 C 盘</h3>
                  <p>识别缓存、临时文件与升级残留，标出每个目录来自哪个程序、能否删除。清理前由你逐项确认。</p>
                  <ul className="hero-points">
                    <li>
                      <Icon name="i-shield" /> 系统关键位置自动锁定
                    </li>
                    <li>
                      <Icon name="i-scan" /> 追溯到具体的 exe
                    </li>
                    <li>
                      <Icon name="i-check" /> 三级安全判断
                    </li>
                  </ul>
                </div>

                <div className="hero-actions">
                  <button type="button" className="scan-btn primary" disabled={scanning} onClick={() => startScan('smart')}>
                    <span className="scan-btn-icon">
                      <Icon name="i-spark" />
                    </span>
                    <span className="scan-btn-text">
                      <strong>智能扫描</strong>
                      <small>已知缓存位置 · 通常几秒</small>
                    </span>
                  </button>
                  <button type="button" className="scan-btn secondary" disabled={scanning} onClick={() => startScan('deep')}>
                    <span className="scan-btn-icon">
                      <Icon name="i-scan" />
                    </span>
                    <span className="scan-btn-text">
                      <strong>深度扫描</strong>
                      <small>全盘查找缓存与残留 · 较慢</small>
                    </span>
                  </button>
                  <p className="scan-note">扫描过程只读取文件信息，不会上传任何数据</p>
                </div>

                {scanning && <Progress progress={progress} mode={jobMode} />}
              </section>

              {hasCacheResults && (
                <section className="results">
                  <Summary items={items} stats={stats} />
                  <UsageChart items={items} />

                  <Toolbar
                    counts={cacheCounts}
                    verdict={verdict}
                    onVerdict={setVerdict}
                    category={category}
                    categories={cacheCategories}
                    onCategory={setCategory}
                    sort={sort}
                    onSort={setSort}
                    search={search}
                    onSearch={setSearch}
                  />

                  <ItemTable
                    items={renderedCache}
                    allEmpty={items.length === 0}
                    selected={selected}
                    onToggle={toggleCacheItem}
                    onOpen={setDetail}
                    onContextMenu={openMenu}
                    onToggleAll={toggleAllCache}
                    selectAllRef={selectAllRef}
                    selectAllState={selectAllState}
                  />

                  <p className="result-note">
                    {buildCacheNote({ items, stats, jobMode, filteredCount: visibleCache.length })}
                    <span className="note-hint"> · 右键任意项目可在资源管理器中定位</span>
                  </p>
                </section>
              )}

              {!hasCacheResults && (
                <section className="features">
                  <div className="feature card">
                    <div className="feature-icon">
                      <Icon name="i-scan" />
                    </div>
                    <h3>只读扫描</h3>
                    <p>遍历已知缓存位置与应用数据目录，只统计大小和来源，不读取内容、不修改文件。</p>
                  </div>
                  <div className="feature card">
                    <div className="feature-icon">
                      <Icon name="i-shield" />
                    </div>
                    <h3>来源可追溯</h3>
                    <p>结合缓存规则、安装目录与 Windows 应用包，判断缓存属于哪个 exe，并标出确认程度。</p>
                  </div>
                  <div className="feature card">
                    <div className="feature-icon">
                      <Icon name="i-alert" />
                    </div>
                    <h3>分级判断</h3>
                    <p>安全、需确认、不建议删除。微信记录、聊天文件、pnpm 仓库等会被锁住，无法勾选。</p>
                  </div>
                  <div className="feature card">
                    <div className="feature-icon">
                      <Icon name="i-lock" />
                    </div>
                    <h3>白名单删除</h3>
                    <p>只接受本次扫描生成的项目，路径与判断经过二次校验，系统关键文件不在删除范围。</p>
                  </div>
                </section>
              )}
            </>
          )}

          {view === 'bigfiles' && (
            <BigFilesView
              items={bigItems}
              stats={bigStats}
              scanning={bigScanning}
              progress={bigProgress}
              threshold={bigThreshold}
              onThreshold={setBigThreshold}
              onScan={startBigScan}
              selected={bigSelected}
              onSelect={(path) =>
                setBigSelected((prev) => {
                  const next = new Set(prev);
                  if (next.has(path)) next.delete(path);
                  else next.add(path);
                  return next;
                })
              }
              onReveal={revealPath}
              cleaning={cleaning}
              onClean={() => {
                const chosen = bigItems.filter((i) => bigSelected.has(i.path));
                askCleanFiles(
                  chosen.map((i) => i.path),
                  chosen,
                  '确认删除这些文件？',
                  '这些是普通数据文件，删除后站点、游戏或软件可能需要重新下载。',
                );
              }}
            />
          )}

          {view === 'duplicates' && (
            <DuplicatesView
              groups={dupGroups}
              stats={dupStats}
              scanning={dupScanning}
              progress={dupProgress}
              scope={dupScope}
              onScope={setDupScope}
              onScan={startDupScan}
              picked={dupPicked}
              onPick={toggleDupPick}
              onAutoPick={autoPickDuplicates}
              onReveal={revealPath}
              cleaning={cleaning}
              onClean={() => {
                const chosen = dupGroups.flatMap((g) => g.files.filter((f) => dupPicked.has(f.path)));
                askCleanFiles(
                  chosen.map((f) => f.path),
                  chosen.map((f) => ({ ...f, size: 0 })),
                  '确认删除这些副本？',
                  '每组至少保留一份，删除的只是重复副本。',
                );
              }}
            />
          )}

          {view === 'history' && (
            <HistoryView
              entries={history}
              summary={historySummary}
              loading={historyLoading}
              onRefresh={refreshHistory}
              onClear={async () => {
                try {
                  await api.clearHistory();
                  await refreshHistory();
                  notify('已清空清理记录');
                } catch (err) {
                  notify(err.message || '清空失败', true);
                }
              }}
            />
          )}
        </main>

        <footer className="app-footer">
          <span>Python 后端 + React 前端 · 本地运行，不上传数据</span>
          <span>删除操作不可撤销</span>
        </footer>
      </div>

      {view === 'cache' && !scanning && items.length > 0 && (
        <CleanBar
          selectedItems={selectedCacheItems}
          busy={cleaning}
          onClear={() => setSelected(new Set())}
          onSelectSafe={selectSafe}
          onClean={askCleanCache}
        />
      )}

      {confirm && (
        <ConfirmModal
          items={confirm.items}
          busy={cleaning}
          title={confirm.title}
          extraNote={confirm.extraNote}
          onCancel={() => setConfirm(null)}
          onConfirm={runConfirm}
        />
      )}

      {menu && (
        <ContextMenu
          menu={menu}
          isSelected={selected.has(menu.item.id)}
          onClose={closeMenu}
          onAction={handleMenuAction}
        />
      )}

      {detail && (
        <DetailModal
          item={detail}
          onClose={() => setDetail(null)}
          onCopy={copyPath}
          onReveal={(item, mode) => revealItem(item, mode)}
        />
      )}

      {exclusionsOpen && (
        <ExclusionsModal
          rules={exclusions}
          busy={exclusionsBusy}
          onClose={() => setExclusionsOpen(false)}
          onAdd={addExclusion}
          onRemove={removeExclusion}
        />
      )}

      {elevateOpen && (
        <ElevateModal
          busy={elevating}
          error={elevateError}
          onCancel={() => {
            setElevateOpen(false);
            setElevateError('');
          }}
          onConfirm={requestElevate}
        />
      )}

      {handingOff && (
        <div className="modal-mask">
          <div className="modal handoff-modal" role="alertdialog" aria-live="assertive">
            <div className="modal-badge">
              <Icon name="i-shield" />
            </div>
            <h3>正在切换到管理员模式</h3>
            <p className="modal-desc">
              新窗口马上会打开，这个窗口随后自动关闭。如果 30 秒后没有任何变化，请手动关掉窗口重新打开程序。
            </p>
            <div className="handoff-bar">
              <span />
            </div>
          </div>
        </div>
      )}

      {result && <ResultModal result={result} onClose={() => setResult(null)} />}

      <Toast toast={toast} onDone={() => setToast(null)} />
    </>
  );
}

function buildCacheNote({ items, stats, jobMode, filteredCount }) {
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const parts = [`共 ${formatCount(items.length)} 个项目 · ${formatBytes(total)}`];

  if (jobMode === 'deep' && stats?.scannedDirs != null) {
    parts.push(`深度扫描 ${formatCount(stats.scannedDirs)} 个目录 / ${formatCount(stats.scannedFiles)} 个文件`);
    if (stats.truncated) parts.push('达到时间或数量上限，结果可能不完整');
  } else {
    parts.push('智能扫描：已知缓存位置 + 应用数据目录');
    if (stats?.truncated) parts.push('达到时间上限，结果可能不完整');
  }

  if (stats?.excludedCount) parts.push(`已按排除规则跳过 ${formatCount(stats.excludedCount)} 项`);
  if (items.some((item) => item.sizeTruncated)) parts.push('标有 ≥ 的大小为统计上限，实际可能更大');
  if (filteredCount > MAX_RENDERED_ROWS) {
    parts.push(`当前筛选 ${formatCount(filteredCount)} 项，仅展示前 ${MAX_RENDERED_ROWS} 项`);
  }
  return parts.join(' · ');
}
