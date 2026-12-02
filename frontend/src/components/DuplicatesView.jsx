import Icon from './Icon.jsx';
import Progress from './Progress.jsx';
import { formatBytes, formatCount } from '../format.js';

const SCOPES = [
  { value: 'user', label: '用户文件夹（快）' },
  { value: 'all', label: '整个 C 盘（慢）' },
];

export default function DuplicatesView({
  groups,
  stats,
  scanning,
  progress,
  scope,
  onScope,
  onScan,
  picked,
  onPick,
  onAutoPick,
  onReveal,
  onClean,
  cleaning,
}) {
  const pickedCount = picked.size;
  const pickedSize = groups.reduce((sum, group) => {
    return sum + group.files.filter((f) => picked.has(f.path)).length * group.size;
  }, 0);

  return (
    <section className="analyze-view">
      <div className="analyze-head card">
        <div className="analyze-intro">
          <div className="analyze-icon">
            <Icon name="i-copy" />
          </div>
          <div>
            <h3>重复文件</h3>
            <p>按内容比对找出完全相同的文件，每组保留一份、其余可删除。默认只扫用户文件夹。</p>
          </div>
        </div>

        <div className="analyze-actions">
          <label className="select-wrap">
            <select className="select" value={scope} disabled={scanning} onChange={(e) => onScope(e.target.value)}>
              {SCOPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn primary-solid" disabled={scanning} onClick={onScan}>
            {scanning ? '扫描中…' : groups.length ? '重新扫描' : '开始扫描'}
          </button>
        </div>
      </div>

      {scanning && <Progress progress={progress} mode="duplicates" />}

      {!scanning && stats && (
        <>
          <div className="analyze-stats">
            <div>
              <strong>{formatCount(stats.groupCount)}</strong>
              <span>组重复</span>
            </div>
            <div>
              <strong>{formatCount(stats.redundantCount)}</strong>
              <span>个多余副本</span>
            </div>
            <div>
              <strong>{formatBytes(stats.wastedBytes)}</strong>
              <span>可回收</span>
            </div>
            <div>
              <strong>{(stats.durationMs / 1000).toFixed(1)}s</strong>
              <span>用时</span>
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="table-card card">
              <div className="table-empty">
                <div className="empty-icon">
                  <Icon name="i-check" />
                </div>
                <p>没有发现重复文件，挺干净</p>
              </div>
            </div>
          ) : (
            <>
              <div className="dup-toolbar card">
                <button type="button" className="btn ghost" onClick={onAutoPick}>
                  <Icon name="i-spark" />
                  自动选中多余副本
                </button>
                <span className="dup-hint">每组会保留路径最短的一份，建议删除前先确认</span>
              </div>

              <div className="dup-list">
                {groups.map((group) => (
                  <div className="dup-group card" key={group.id}>
                    <div className="dup-head">
                      <span className="dup-size">{formatBytes(group.size)}</span>
                      <span className="dup-count">{group.files.length} 个相同文件</span>
                      <span className="dup-waste">可省 {formatBytes(group.wasted)}</span>
                    </div>
                    <div className="dup-files">
                      {group.files.map((file, index) => (
                        <label
                          className={`dup-file ${picked.has(file.path) ? 'is-picked' : ''} ${index === 0 ? 'is-keeper' : ''}`}
                          key={file.path}
                        >
                          <input
                            type="checkbox"
                            checked={picked.has(file.path)}
                            onChange={() => onPick(file.path)}
                          />
                          <span className="dup-index">{index === 0 ? '保留' : '副本'}</span>
                          <span className="dup-path" title={file.path}>
                            {file.path}
                          </span>
                          {file.sensitive && <span className="tag-sensitive">聊天记录</span>}
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={(e) => {
                              e.preventDefault();
                              onReveal(file.path);
                            }}
                          >
                            <Icon name="i-folder-open" />
                          </button>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {groups.length > 0 && (
            <p className="result-note">
              共 {formatCount(stats.groupCount)} 组 · 扫描 {formatCount(stats.scannedFiles)} 个文件 · 哈希比对{' '}
              {formatCount(stats.hashedFiles)} 次
              {stats.truncated && ' · 达到时间上限，结果可能不完整'}
            </p>
          )}
        </>
      )}

      {pickedCount > 0 && (
        <div className="analyze-bar">
          <div>
            <strong>已选择 {formatCount(pickedCount)} 个副本</strong>
            <span>删除后每组至少保留一份</span>
          </div>
          <div className="analyze-bar-right">
            <strong className="analyze-bar-size">{formatBytes(pickedSize)}</strong>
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
