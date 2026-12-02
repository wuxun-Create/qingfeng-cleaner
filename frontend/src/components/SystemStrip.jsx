import Icon from './Icon.jsx';
import { formatBytes } from '../format.js';

function uptimeText(seconds) {
  if (seconds == null) return '—';
  const hours = Math.floor(seconds / 3600);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days} 天 ${hours % 24} 小时`;
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours} 小时 ${minutes} 分` : `${minutes} 分`;
}

function Metric({ label, value, sub, ratio, tone }) {
  return (
    <div className="metric">
      <div className="metric-top">
        <span className="metric-label">{label}</span>
        <span className="metric-value">{value}</span>
      </div>
      {ratio != null ? (
        <div className="metric-track">
          <div className={`metric-fill ${tone || ''}`} style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }} />
        </div>
      ) : null}
      <div className="metric-sub">{sub}</div>
    </div>
  );
}

export default function SystemStrip({ system, onOpenExclusions, exclusionCount }) {
  if (!system) {
    return (
      <div className="system-strip card">
        <div className="strip-loading">正在读取系统信息…</div>
      </div>
    );
  }

  const memory = system.memory;
  const drive = system.drive;
  const memoryRatio = memory ? memory.usedPercent : null;
  const driveRatio = drive ? drive.usedPercent : null;

  return (
    <div className="system-strip card">
      <div className="strip-metrics">
        <Metric
          label="磁盘 C:"
          value={drive ? `${drive.usedPercent}%` : '—'}
          sub={drive ? `${formatBytes(drive.free)} 可用 / ${formatBytes(drive.total)}` : '—'}
          ratio={driveRatio}
          tone={driveRatio >= 90 ? 'danger' : driveRatio >= 80 ? 'warn' : ''}
        />
        <Metric
          label="内存"
          value={memory ? `${memory.usedPercent}%` : '—'}
          sub={memory ? `${formatBytes(memory.used)} / ${formatBytes(memory.total)}` : '—'}
          ratio={memoryRatio}
          tone={memoryRatio >= 90 ? 'danger' : memoryRatio >= 80 ? 'warn' : ''}
        />
        <Metric
          label="已运行"
          value={uptimeText(system.uptime)}
          sub={system.hostname || '—'}
        />
        <div className="metric">
          <div className="metric-top">
            <span className="metric-label">系统</span>
            <span className="metric-value small">{system.os || '—'}</span>
          </div>
          <div className="metric-sub">
            {system.osVersion ? `${system.osVersion} · ` : ''}
            {system.osBuild ? `Build ${system.osBuild}` : ''}
          </div>
        </div>
      </div>

      <div className="strip-right">
        <div className="cpu-chip" title={system.cpu || ''}>
          <Icon name="i-scan" />
          <span>{system.cpu ? system.cpu.replace(/\(R\)|\(TM\)|CPU|Processor/gi, '').replace(/\s+/g, ' ').trim() : '未知 CPU'}</span>
          {system.cores ? <em>{system.cores} 线程</em> : null}
        </div>
        <button type="button" className="strip-btn" onClick={onOpenExclusions} title="管理不会被扫描的路径">
          <Icon name="i-shield" />
          排除规则
          {exclusionCount > 0 && <span className="strip-badge">{exclusionCount}</span>}
        </button>
      </div>
    </div>
  );
}
