import { useEffect } from 'react';
import Icon from './Icon.jsx';
import { CONFIDENCE_LABEL } from '../constants.js';
import { formatBytes, formatCount, formatDateTime } from '../format.js';

function Mask({ onClose, children, className = '' }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className={`modal-mask ${className}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------ 确认清理 */

export function ConfirmModal({
  items,
  busy,
  onCancel,
  onConfirm,
  title = '确认永久删除？',
  desc,
  extraNote,
}) {
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const adminCount = items.filter((item) => item.needsAdmin).length;
  const top = [...items].sort((a, b) => b.size - a.size).slice(0, 8);
  const rest = items.length - top.length;

  const note = [];
  if (extraNote) note.push(extraNote);
  if (adminCount) note.push(`其中 ${adminCount} 项需要管理员权限，普通权限下可能删除失败。`);
  note.push('删除不会进入回收站，操作不可撤销。');

  return (
    <Mask onClose={busy ? undefined : onCancel}>
      <div className="modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirmTitle">
        <div className="modal-badge danger">
          <Icon name="i-alert" />
        </div>
        <h3 id="confirmTitle">{title}</h3>
        <p className="modal-desc">
          {desc || (
            <>
              以下项目将被<strong>永久删除，不会进入回收站</strong>。请确认它们不再需要。
            </>
          )}
        </p>

        <div className="confirm-stats">
          <div>
            <strong>{formatCount(items.length)}</strong>
            <span>个项目</span>
          </div>
          <div className="divider" />
          <div>
            <strong>{formatBytes(total)}</strong>
            <span>预计释放</span>
          </div>
        </div>

        <div className="confirm-list">
          {top.map((item) => (
            <div className="confirm-item" key={item.id}>
              <span className="ci-name" title={item.path}>
                {item.name}
              </span>
              <span className="ci-size">
                {item.sizeTruncated ? '≥ ' : ''}
                {formatBytes(item.size)}
              </span>
            </div>
          ))}
          {rest > 0 && <div className="confirm-item ci-more">还有 {formatCount(rest)} 项…</div>}
        </div>

        <p className="modal-note">{note.join(' ')}</p>

        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button type="button" className="btn danger" onClick={onConfirm} disabled={busy}>
            {busy ? '正在清理…' : '确认清理'}
          </button>
        </div>
      </div>
    </Mask>
  );
}

/* ------------------------------------------------ 清理结果 */

export function ResultModal({ result, onClose }) {
  const failures = (result.results || []).filter((entry) => !entry.ok);
  const failed = result.failed || 0;

  return (
    <Mask onClose={onClose}>
      <div className="modal result-modal" role="dialog" aria-modal="true" aria-labelledby="resultTitle">
        <div className={`modal-badge ${failed ? 'danger' : 'success'}`}>
          <Icon name={failed ? 'i-alert' : 'i-check'} />
        </div>
        <h3 id="resultTitle">{failed ? '部分项目未能删除' : '清理完成'}</h3>
        <p className="modal-desc">
          {failed
            ? `成功清理 ${formatCount(result.deleted)} 项，${formatCount(failed)} 项因被占用或权限不足保留。关闭相关程序后可重新扫描再试。`
            : `成功清理 ${formatCount(result.deleted)} 项，所选项目已全部删除。`}
        </p>

        <div className="result-hero">
          <strong>{formatBytes(result.freedBytes)}</strong>
          <span>已释放空间</span>
        </div>

        <div className="result-stats">
          <div>
            <strong>{formatCount(result.deleted)}</strong>
            <span>成功删除</span>
          </div>
          <div>
            <strong>{formatCount(failed)}</strong>
            <span>未能删除</span>
          </div>
        </div>

        {failures.length > 0 && (
          <div className="fail-list">
            {failures.slice(0, 60).map((entry) => (
              <div className="fail-item" key={`${entry.id}-${entry.path}`}>
                <div className="fi-path" title={entry.path}>
                  {entry.path}
                </div>
                <div className="fi-err">{entry.error || '删除失败'}</div>
              </div>
            ))}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn primary-solid" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </Mask>
  );
}

/* ------------------------------------------------ 请求管理员权限 */

export function ElevateModal({ busy, error, onCancel, onConfirm }) {
  return (
    <Mask onClose={busy ? undefined : onCancel}>
      <div className="modal elevate-modal" role="dialog" aria-modal="true" aria-labelledby="elevateTitle">
        <div className="modal-badge">
          <Icon name="i-shield" />
        </div>
        <h3 id="elevateTitle">以管理员身份重新启动？</h3>
        <p className="modal-desc">
          当前是普通权限，只能清理用户级缓存。
          <strong className="elevate-strong">部分系统缓存需要管理员权限</strong>
          才能删除，例如 Windows 更新缓存、临时文件、旧版 Windows 备份。
        </p>

        <div className="elevate-steps">
          <div className="elevate-step">
            <span className="step-num">1</span>
            <span>点击「继续」后，系统会请求管理员权限</span>
          </div>
          <div className="elevate-step">
            <span className="step-num">2</span>
            <span>如果弹出 UAC 窗口，请点「是」；若你的系统设置为静默提权，不会弹窗，直接切过去</span>
          </div>
          <div className="elevate-step">
            <span className="step-num">3</span>
            <span>当前窗口会自动关闭，新的管理员窗口随后打开，需要重新扫描</span>
          </div>
        </div>

        {error ? <p className="elevate-error">{error}</p> : null}

        <p className="modal-note">只在你信任这个程序时才授予管理员权限。取消授权不会影响当前窗口。</p>

        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button type="button" className="btn primary-solid" onClick={onConfirm} disabled={busy}>
            {busy ? '正在切换…' : '继续'}
          </button>
        </div>
      </div>
    </Mask>
  );
}

/* ------------------------------------------------ 项目详情 */

export function DetailModal({ item, onClose, onCopy, onReveal }) {
  if (!item) return null;
  const owner = item.owner || {};
  const confidence = CONFIDENCE_LABEL[owner.confidence] || '低';

  const rows = [
    {
      key: '完整路径',
      node: (
        <div className="path-box">
          <code>{item.path}</code>
          <button type="button" className="copy-btn" onClick={() => onCopy(item.path)}>
            <Icon name="i-copy" />
            复制
          </button>
        </div>
      ),
    },
    {
      key: '大小',
      node: (
        <>
          {item.sizeTruncated ? '≥ ' : ''}
          {formatBytes(item.size)}
          {item.sizeTruncated && <span className="muted-note">（统计达到上限，实际可能更大）</span>}
        </>
      ),
    },
    { key: '文件数量', node: item.isDir ? `${formatCount(item.fileCount)} 个文件` : '单个文件' },
    {
      key: '来源程序',
      node: (
        <div className="owner-detail">
          <div className="exe-big">{owner.exe || owner.label || '未能定位 exe'}</div>
          {owner.exe && owner.label && <div>{owner.label}</div>}
          {owner.exePath && <div className="owner-path">{owner.exePath}</div>}
          <div className="owner-path">
            判断依据：{owner.basis || '未知'} · 置信度 {confidence}
          </div>
        </div>
      ),
    },
    {
      key: '智能判断',
      node: (
        <>
          <div className="detail-badges">
            <span className={`verdict-badge ${item.verdict}`}>
              <Icon name={item.verdict === 'safe' ? 'i-check' : item.verdict === 'risky' ? 'i-lock' : 'i-alert'} />
              {item.verdict === 'safe' ? '可安全清理' : item.verdict === 'risky' ? '不建议删除' : '需确认'}
            </span>
            {item.needsAdmin && (
              <span className="tag-admin">
                <Icon name="i-lock" />
                需管理员
              </span>
            )}
          </div>
          <div className="reason-full">{item.reason}</div>
        </>
      ),
    },
    {
      key: '类型 / 规则',
      node: (
        <>
          <span className="cat-pill" data-cat={item.category}>
            {item.categoryLabel}
          </span>
          <span className="muted-note inline">
            {item.ruleName}
            {item.foundBy === 'deep' ? ' · 深度扫描发现' : ''}
          </span>
        </>
      ),
    },
    { key: '最后修改', node: formatDateTime(item.modified) },
    { key: '权限要求', node: item.needsAdmin ? '需要管理员权限' : '普通权限即可' },
    { key: '扫描方式', node: item.foundBy === 'deep' ? '深度扫描' : '智能扫描' },
  ];

  return (
    <Mask onClose={onClose}>
      <div className="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="detailTitle">
        <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
          <Icon name="i-x" />
        </button>

        <div className="detail-head">
          <div className={`detail-fileicon ${item.isDir ? 'dir' : 'file'}`}>
            <Icon name={item.isDir ? 'i-folder' : 'i-file'} />
          </div>
          <div>
            <h3 id="detailTitle">{item.name}</h3>
            <p>
              {item.categoryLabel} · {item.isDir ? '文件夹' : '文件'} · {item.ruleName}
            </p>
          </div>
        </div>

        <div className="detail-actions">
          <button type="button" className="btn ghost" onClick={() => onReveal(item, 'select')}>
            <Icon name="i-folder-open" />
            在资源管理器中显示
          </button>
          <button type="button" className="btn ghost" onClick={() => onReveal(item, 'open')}>
            <Icon name="i-folder" />
            {item.isDir ? '打开这个文件夹' : '打开所在文件夹'}
          </button>
        </div>

        <div className="detail-body">
          {rows.map((row) => (
            <div className="detail-row" key={row.key}>
              <div className="detail-key">{row.key}</div>
              <div className="detail-val">{row.node}</div>
            </div>
          ))}
        </div>
      </div>
    </Mask>
  );
}
