import { useMemo } from 'react';
import Icon from './Icon.jsx';
import { formatBytes, formatCount, formatDateTime } from '../format.js';

export default function HistoryView({ entries, summary, loading, onRefresh, onClear }) {
  const peak = useMemo(() => {
    const days = summary?.days || [];
    return days.reduce((max, d) => Math.max(max, d.freed), 0);
  }, [summary]);

  const totalFreed = summary?.totalFreed || 0;

  return (
    <section className="analyze-view">
      <div className="history-hero card">
        <div className="history-total">
          <span className="history-label">累计释放</span>
          <strong>{formatBytes(totalFreed)}</strong>
          <span className="history-sub">
            共 {formatCount(summary?.count || 0)} 次清理 · {formatCount(summary?.totalDeleted || 0)} 个项目
          </span>
        </div>

        <div className="history-chart">
          <div className="chart-title">
            最近 30 天{peak === 0 ? '' : ` · 峰值 ${formatBytes(peak)}`}
          </div>
          {peak === 0 ? (
            <div className="chart-empty">还没有清理记录，清一次就会显示在这里</div>
          ) : (
            <div className="chart-bars">
              {(summary?.days || []).map((day) => {
                const height = Math.max(2, (day.freed / peak) * 100);
                return (
                  <span
                    key={day.date}
                    className={`chart-bar ${day.freed ? '' : 'empty'}`}
                    style={{ height: `${day.freed ? height : 2}%` }}
                    title={`${day.date} · ${formatBytes(day.freed)}`}
                  />
                );
              })}
            </div>
          )}
        </div>

        <div className="history-actions">
          <button type="button" className="btn ghost" onClick={onRefresh} disabled={loading}>
            <Icon name="i-scan" />
            刷新
          </button>
          {entries.length > 0 && (
            <button type="button" className="btn quiet" onClick={onClear}>
              清空记录
            </button>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="table-card card">
          <div className="table-empty">
            <div className="empty-icon">
              <Icon name="i-alert" />
            </div>
            <p>还没有清理记录，清一次就会出现在这里</p>
          </div>
        </div>
      ) : (
        <div className="history-list">
          {entries.map((entry) => (
            <div className="history-item card" key={entry.id}>
              <div className="history-item-head">
                <span className="history-time">{formatDateTime(new Date(entry.at).toISOString())}</span>
                <span className="history-mode">{entry.mode === 'files' ? '文件删除' : '缓存清理'}</span>
                <strong className="history-freed">+{formatBytes(entry.freed)}</strong>
              </div>
              <div className="history-item-meta">
                {formatCount(entry.deleted)} 个成功
                {entry.failed > 0 ? ` · ${formatCount(entry.failed)} 个失败` : ''}
              </div>
              {entry.top?.length > 0 && (
                <div className="history-tops">
                  {entry.top.slice(0, 4).map((item) => (
                    <span className="history-top" key={item.path} title={item.path}>
                      {item.name}
                      <em>{formatBytes(item.size)}</em>
                    </span>
                  ))}
                  {entry.top.length > 4 && <span className="history-more">等 {entry.top.length} 项</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
