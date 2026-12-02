import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';

function Mask({ onClose, children }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-mask"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      {children}
    </div>
  );
}

export default function ExclusionsModal({ rules, busy, onClose, onAdd, onRemove }) {
  const [path, setPath] = useState('');
  const [note, setNote] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    const value = path.trim();
    if (!value) return;
    const ok = await onAdd(value, note.trim());
    if (ok) {
      setPath('');
      setNote('');
    }
  };

  return (
    <Mask onClose={busy ? undefined : onClose}>
      <div className="modal exclusion-modal" role="dialog" aria-modal="true" aria-labelledby="exclusionTitle">
        <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
          <Icon name="i-x" />
        </button>

        <div className="modal-badge">
          <Icon name="i-shield" />
        </div>
        <h3 id="exclusionTitle">排除规则</h3>
        <p className="modal-desc">
          加进来的路径（包含其下所有子目录）不会被扫描，也不会出现在清理列表里。适合保护你自己放东西的目录。
        </p>

        <form className="exclusion-form" onSubmit={submit}>
          <input
            className="exclusion-input"
            type="text"
            placeholder="例如 C:\Users\wuxun\Desktop\我的资料"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            disabled={busy}
          />
          <input
            className="exclusion-input small"
            type="text"
            placeholder="备注（可选）"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
            maxLength={40}
          />
          <button type="submit" className="btn primary-solid" disabled={busy || !path.trim()}>
            <Icon name="i-plus" />
            添加
          </button>
        </form>

        <div className="exclusion-list">
          {rules.length === 0 ? (
            <div className="exclusion-empty">还没有排除规则</div>
          ) : (
            rules.map((rule) => (
              <div className="exclusion-item" key={rule.path}>
                <div className="exclusion-info">
                  <div className="exclusion-path" title={rule.path}>
                    {rule.path}
                  </div>
                  {rule.note && <div className="exclusion-note">{rule.note}</div>}
                </div>
                <button
                  type="button"
                  className="mini-btn"
                  disabled={busy}
                  onClick={() => onRemove(rule.path)}
                  title="移除这条规则"
                >
                  <Icon name="i-x" />
                  移除
                </button>
              </div>
            ))
          )}
        </div>

        <p className="modal-note">排除规则只影响扫描结果，不会删除或移动任何文件。</p>

        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </Mask>
  );
}
