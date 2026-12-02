import Icon from './Icon.jsx';
import { formatBytes, formatCount, formatDuration } from '../format.js';

export default function Summary({ items, stats }) {
  const sizes = { safe: 0, review: 0, risky: 0 };
  const counts = { safe: 0, review: 0, risky: 0 };
  let total = 0;

  for (const item of items) {
    total += item.size;
    if (sizes[item.verdict] !== undefined) {
      sizes[item.verdict] += item.size;
      counts[item.verdict] += 1;
    }
  }

  const safeAdmin = items.filter((item) => item.verdict === 'safe' && item.needsAdmin).length;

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
      sub: `${formatCount(items.length)} 项 · 用时 ${formatDuration(stats?.durationMs)}`,
    },
  ];

  return (
    <div className="summary-grid">
      {cards.map((card) => (
        <div key={card.cls} className={`summary-card ${card.cls}`}>
          <div className="summary-label">
            <Icon name={card.icon} />
            {card.label}
          </div>
          <div className="summary-value">{card.value}</div>
          <div className="summary-sub">{card.sub}</div>
        </div>
      ))}
    </div>
  );
}
