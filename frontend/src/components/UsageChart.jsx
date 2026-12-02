import { useMemo } from 'react';
import { formatBytes } from '../format.js';

const COLORS = {
  browser: '#3b82f6',
  app: '#8b5cf6',
  dev: '#06b6d4',
  system: '#f59e0b',
  log: '#ef4444',
  leftover: '#f97316',
  temp: '#64748b',
  userdata: '#dc2626',
};

export default function UsageChart({ items }) {
  const { buckets, total } = useMemo(() => {
    const map = new Map();
    let sum = 0;
    for (const item of items) {
      sum += item.size;
      const entry = map.get(item.category) || {
        key: item.category,
        label: item.categoryLabel,
        size: 0,
        count: 0,
      };
      entry.size += item.size;
      entry.count += 1;
      map.set(item.category, entry);
    }
    const list = [...map.values()].sort((a, b) => b.size - a.size);
    return { buckets: list, total: sum };
  }, [items]);

  if (!buckets.length) return null;

  const top = buckets.slice(0, 7);
  const rest = buckets.slice(7);
  if (rest.length) {
    top.push({
      key: 'other',
      label: '其他',
      size: rest.reduce((s, b) => s + b.size, 0),
      count: rest.reduce((s, b) => s + b.count, 0),
    });
  }

  return (
    <div className="usage card">
      <div className="usage-head">
        <h3>空间分布</h3>
        <span>共 {formatBytes(total)}</span>
      </div>

      <div className="usage-bar" role="img" aria-label="按类型统计的空间占比">
        {top.map((bucket) => {
          const percent = total ? (bucket.size / total) * 100 : 0;
          if (percent < 0.5) return null;
          return (
            <span
              key={bucket.key}
              className="usage-seg"
              style={{ width: `${percent}%`, background: COLORS[bucket.key] || '#94a3b8' }}
              title={`${bucket.label} ${formatBytes(bucket.size)}（${percent.toFixed(1)}%）`}
            />
          );
        })}
      </div>

      <div className="usage-legend">
        {top.map((bucket) => {
          const percent = total ? (bucket.size / total) * 100 : 0;
          return (
            <div className="legend-item" key={bucket.key}>
              <span className="legend-dot" style={{ background: COLORS[bucket.key] || '#94a3b8' }} />
              <span className="legend-label">{bucket.label}</span>
              <span className="legend-size">{formatBytes(bucket.size)}</span>
              <span className="legend-percent">{percent.toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
