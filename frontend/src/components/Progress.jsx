import { formatCount, formatDuration } from '../format.js';

export default function Progress({ progress, mode }) {
  const percent = Math.max(0, Math.min(100, Number(progress?.percent) || 0));

  const parts = [];
  if (progress?.ruleTotal) parts.push(`规则 ${progress.ruleIndex || 0}/${progress.ruleTotal}`);
  if (progress?.scannedDirs != null) {
    parts.push(`${formatCount(progress.scannedDirs)} 个目录 · ${formatCount(progress.scannedFiles)} 个文件`);
  }
  if (progress?.itemsFound != null) parts.push(`已发现 ${formatCount(progress.itemsFound)} 项`);
  if (progress?.elapsedMs != null) parts.push(`已用时 ${formatDuration(progress.elapsedMs)}`);
  if (progress?.deepTruncated) parts.push('达到上限，结果可能不完整');

  return (
    <div className="scan-progress">
      <div className="progress-top">
        <div className="progress-label">
          <span className="pulse-dot" />
          <span>{progress?.label || (mode === 'deep' ? '深度扫描中…' : '正在扫描…')}</span>
        </div>
        <span className="progress-percent">{Math.round(percent)}%</span>
      </div>

      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>

      <div className="progress-meta">
        <span className="progress-current" title={progress?.current || ''}>
          {progress?.current ? `当前：${progress.current}` : ''}
        </span>
        <span className="progress-counts">{parts.join(' · ')}</span>
      </div>
    </div>
  );
}
