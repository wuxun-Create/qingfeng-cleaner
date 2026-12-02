import Icon from './Icon.jsx';
import Progress from './Progress.jsx';
import { formatBytes, formatCount, formatDate } from '../format.js';

const THRESHOLDS = [
  { value: 100 * 1024 * 1024, label: '大于 100 MB' },
  { value: 500 * 1024 * 1024, label: '大于 500 MB' },
  { value: 1024 * 1024 * 1024, label: '大于 1 GB' },
];

export default function BigFilesView({
  items,
  stats,
  scanning,
  progress,
  threshold,
  onThreshold,
  onScan,
  onSelect,
  selected,
  onReveal,
  onClean,
  cleaning,
}) {
  const selectedItems = items.filter((item) => selected.has(item.path));
  const selectedSize = selectedItems.reduce((s, i) => s + i.size, 0);

  return (
    <section className="analyze-view">
      <div className="analyze-head card">
        <div className="analyze-intro">
          <div className="analyze-icon">
            <Icon name="i-scan" />
          </div>
          <div>
            <h3>大文件排行</h3>
            <p>扫描 C 盘里最大的文件，按体积排序。适合找出占空间的游戏包、镜像和视频。</p>
          </div>
        </div>

        <div className="analyze-actions">
          <label className="select-wrap">
            <select
              className="select"
              value={threshold}
              disabled={scanning}
              onChange={(e) => onThreshold(Number(e.target.value))}
            >
              {THRESHOLDS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn primary-solid" disabled={scanning} onClick={onScan}>
            {scanning ? '扫描中…' : items.length ? '重新扫描' : '开始扫描'}
          </button>
        </div>
      </div>

      {scanning && <Progress progress={progress} mode="bigfiles" />}

      {!scanning && stats && (
        <>
          <div className="analyze-stats">
            <div>
              <strong>{formatCount(stats.itemCount)}</strong>
              <span>个大文件</span>
            </div>
            <div>
              <strong>{formatBytes(stats.totalBytes)}</strong>
              <span>合计占用</span>
            </div>
            <div>
              <strong>{formatCount(stats.scannedDirs)}</strong>
              <span>扫描目录</span>
            </div>
            <div>
              <strong>{(stats.durationMs / 1000).toFixed(1)}s</strong>
              <span>用时</span>
            </div>
          </div>

          <div className="table-card card">
            {items.length === 0 ? (
              <div className="table-empty">
                <div className="empty-icon">
                  <Icon name="i-leaf" />
                </div>
                <p>没有找到符合条件的文件</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="file-table big-table">
                  <thead>
                    <tr>
                      <th className="col-check" />
                      <th className="col-name">文件</th>
                      <th className="col-size">大小</th>
                      <th className="col-modified">最后修改</th>
                      <th className="col-act">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, index) => (
                      <tr key={item.path} className={selected.has(item.path) ? 'is-selected' : ''}>
                        <td className="col-check">
                          <input
                            type="checkbox"
                            checked={selected.has(item.path)}
                            disabled={item.protected}
                            aria-label={`选择 ${item.name}`}
                            onChange={() => onSelect(item.path)}
                          />
                        </td>
                        <td>
                          <div className="file-cell">
                            <span className="rank">{index + 1}</span>
                            <div className="file-main">
                              <div className="file-name">
                                <span className="name-text" title={item.name}>
                                  {item.name}
                                </span>
                                {item.protected && <span className="tag-lock">系统文件</span>}
                              </div>
                              <div className="file-path" title={item.path}>
                                {item.path}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="col-size">
                          <div className="size-cell">
                            <strong>{formatBytes(item.size)}</strong>
                          </div>
                        </td>
                        <td className="time-cell">{formatDate(item.modified)}</td>
                        <td className="col-act">
                          <button type="button" className="mini-btn" onClick={() => onReveal(item.path)}>
                            <Icon name="i-folder-open" />
                            定位
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {items.length > 0 && (
            <p className="result-note">
              共 {formatCount(items.length)} 个文件 · {formatBytes(stats.totalBytes)}
              {stats.truncated && ' · 达到时间上限，结果可能不完整'}
              {' · 系统文件（pagefile 等）不可删除'}
            </p>
          )}
        </>
      )}

      {selectedItems.length > 0 && (
        <div className="analyze-bar">
          <div>
            <strong>已选择 {formatCount(selectedItems.length)} 个文件</strong>
            <span>将永久删除，不进回收站</span>
          </div>
          <div className="analyze-bar-right">
            <strong className="analyze-bar-size">{formatBytes(selectedSize)}</strong>
            <button type="button" className="btn danger" disabled={cleaning} onClick={onClean}>
              <Icon name="i-trash" />
              删除所选
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
