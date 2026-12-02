import Icon from './Icon.jsx';
import { formatBytes } from '../format.js';

function driveHealth(percent) {
  if (percent >= 95) return { cls: 'danger', text: '空间告急' };
  if (percent >= 85) return { cls: 'warn', text: '空间偏紧' };
  return { cls: 'good', text: '空间健康' };
}

export default function DriveCard({ drive }) {
  const percent = drive ? Math.max(0, Math.min(100, drive.usedPercent)) : 0;
  const health = driveHealth(percent);
  const circumference = 2 * Math.PI * 60;

  return (
    <div className="hero-drive">
      <div className="ring-wrap">
        <svg className="drive-ring" viewBox="0 0 140 140" aria-hidden="true">
          <circle className="ring-track" cx="70" cy="70" r="60" />
          <circle
            className="ring-value"
            cx="70"
            cy="70"
            r="60"
            style={{ strokeDasharray: circumference, strokeDashoffset: circumference * (1 - percent / 100) }}
          />
        </svg>
        <div className="ring-center">
          <strong>
            {drive ? percent : '--'}
            <small>%</small>
          </strong>
          <span>已使用</span>
        </div>
      </div>

      <div className="drive-meta">
        <h2>C 盘</h2>
        <p className="drive-free">
          <strong>{drive ? formatBytes(drive.free) : '--'}</strong> 可用
        </p>
        <p className="drive-sub">
          {drive ? `已用 ${formatBytes(drive.used)} / 共 ${formatBytes(drive.total)}` : '读取磁盘信息…'}
        </p>
        {drive ? (
          <span className={`drive-health ${health.cls}`}>{health.text}</span>
        ) : (
          <span className="drive-health">
            <Icon name="i-scan" /> 读取中
          </span>
        )}
      </div>
    </div>
  );
}
