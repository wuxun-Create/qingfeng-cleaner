import Icon from './Icon.jsx';
import { CONFIDENCE_LABEL, VERDICTS } from '../constants.js';
import { formatBytes, formatCount, formatDate } from '../format.js';

function VerdictBadge({ verdict }) {
  const meta = VERDICTS[verdict] || VERDICTS.review;
  return (
    <span className={`verdict-badge ${verdict}`}>
      <Icon name={meta.icon} />
      {meta.label}
    </span>
  );
}

function Row({ item, selected, onToggle, onOpen, onContextMenu }) {
  const owner = item.owner || {};
  const confidence = owner.confidence || 'low';
  const ownerTitle = [owner.basis || '来源判断', `置信度 ${CONFIDENCE_LABEL[confidence] || '低'}`]
    .concat(owner.exePath ? [owner.exePath] : [])
    .join(' · ');
  const risky = item.verdict === 'risky';

  return (
    <tr
      className={`${selected ? 'is-selected' : ''} ${risky ? 'is-risky' : ''}`}
      onClick={(event) => {
        if (event.target.closest('input, button, a')) return;
        onOpen(item);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event, item);
      }}
    >
      <td className="col-check">
        <input
          type="checkbox"
          className="row-check"
          aria-label={`选择 ${item.name}`}
          checked={selected}
          disabled={risky}
          onChange={() => onToggle(item.id)}
        />
      </td>

      <td>
        <div className="file-cell">
          <span className={`file-ico ${item.isDir ? 'dir' : 'file'}`}>
            <Icon name={item.isDir ? 'i-folder' : 'i-file'} />
          </span>
          <div className="file-main">
            <div className="file-name">
              <span className="name-text" title={item.name}>
                {item.name}
              </span>
              {item.foundBy === 'deep' && <span className="tag-deep">深度</span>}
              {item.needsAdmin && (
                <span className="tag-admin" title="需要管理员权限">
                  <Icon name="i-lock" />
                  需管理员
                </span>
              )}
            </div>
            <div className="file-path" title={item.path}>
              {item.path}
            </div>
          </div>
        </div>
      </td>

      <td>
        <div className="exe-cell">
          <div className="exe-line">
            <span className={`exe-chip ${owner.exe ? '' : 'unknown'}`} title={owner.exePath || owner.label || '来源未知'}>
              {owner.exe || owner.label || '未能确定'}
            </span>
            {owner.exe && <span className={`conf-dot ${confidence}`} title={ownerTitle} />}
          </div>
          <div className="owner-sub" title={ownerTitle}>
            {owner.exe ? owner.label || owner.basis || '' : owner.basis || '无法定位来源'}
          </div>
        </div>
      </td>

      <td>
        <span className="cat-pill" data-cat={item.category}>
          {item.categoryLabel}
        </span>
      </td>

      <td>
        <div className="verdict-line">
          <VerdictBadge verdict={item.verdict} />
        </div>
        <div className="reason-text" title={item.reason}>
          {item.reason}
        </div>
      </td>

      <td className="col-size">
        <div className="size-cell">
          <strong>
            {item.sizeTruncated ? '≥ ' : ''}
            {formatBytes(item.size)}
          </strong>
          <span>{item.isDir ? `${formatCount(item.fileCount)} 个文件` : '单个文件'}</span>
        </div>
      </td>

      <td className="time-cell">{formatDate(item.modified)}</td>
    </tr>
  );
}

export default function ItemTable({
  items,
  allEmpty,
  selected,
  onToggle,
  onOpen,
  onContextMenu,
  onToggleAll,
  selectAllRef,
  selectAllState,
}) {
  const emptyText = allEmpty ? '这次扫描没有发现可清理的项目，C 盘挺干净。' : '没有符合当前筛选条件的项目，换个筛选试试。';

  return (
    <div className="table-card card">
      {items.length > 0 && (
        <div className="table-scroll">
          <table className="file-table">
            <thead>
              <tr>
                <th className="col-check">
                  <input
                    type="checkbox"
                    ref={selectAllRef}
                    aria-label="全选当前列表"
                    checked={selectAllState.checked}
                    disabled={selectAllState.disabled}
                    onChange={(event) => onToggleAll(event.target.checked)}
                  />
                </th>
                <th className="col-name">文件 / 文件夹</th>
                <th className="col-owner">来源程序</th>
                <th className="col-category">类型</th>
                <th className="col-verdict">智能判断</th>
                <th className="col-size">大小</th>
                <th className="col-modified">最后修改</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <Row
                  key={item.id}
                  item={item}
                  selected={selected.has(item.id)}
                  onToggle={onToggle}
                  onOpen={onOpen}
                  onContextMenu={onContextMenu}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {items.length === 0 && (
        <div className="table-empty">
          <div className="empty-icon">
            <Icon name="i-leaf" />
          </div>
          <p>{emptyText}</p>
        </div>
      )}
    </div>
  );
}
