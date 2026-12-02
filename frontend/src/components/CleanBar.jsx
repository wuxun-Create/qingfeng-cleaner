import Icon from './Icon.jsx';
import { formatBytes, formatCount } from '../format.js';

export default function CleanBar({ selectedItems, onClear, onSelectSafe, onClean, busy }) {
  const total = selectedItems.reduce((sum, item) => sum + item.size, 0);
  const adminCount = selectedItems.filter((item) => item.needsAdmin).length;

  let sub = '勾选要清理的项目，或点击“全选安全项”';
  if (selectedItems.length) {
    sub = `预计释放 ${formatBytes(total)}`;
    if (adminCount) sub += ` · ${adminCount} 项需管理员权限`;
  }

  return (
    <div className="clean-bar" role="region" aria-label="清理操作">
      <div className="clean-summary">
        <div className="clean-main">
          <strong>{selectedItems.length ? `已选择 ${formatCount(selectedItems.length)} 项` : '未选择项目'}</strong>
          <span>{sub}</span>
        </div>
        <div className="clean-size">{formatBytes(total)}</div>
      </div>

      <div className="clean-actions">
        <button type="button" className="btn quiet" onClick={onClear}>
          清空
        </button>
        <button type="button" className="btn ghost" onClick={onSelectSafe}>
          全选安全项
        </button>
        <button type="button" className="btn danger" disabled={!selectedItems.length || busy} onClick={onClean}>
          <Icon name="i-trash" />
          <span>一键清理</span>
        </button>
      </div>
    </div>
  );
}
