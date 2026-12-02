import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

const EDGE = 8;

export default function ContextMenu({ menu, isSelected, onClose, onAction }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });

  // 用 offsetWidth/offsetHeight 测量：不受入场动画的 transform 影响，
  // 也不会因为面板尺寸变化而拿到过期数值。
  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    let left = menu.x;
    let top = menu.y;

    // 右边放不下就贴右边缘
    if (left + width + EDGE > viewportW) left = viewportW - width - EDGE;
    // 下边放不下就整体上移，保证整块都可见
    if (top + height + EDGE > viewportH) top = viewportH - height - EDGE;

    setPos({
      left: Math.max(EDGE, Math.round(left)),
      top: Math.max(EDGE, Math.round(top)),
    });
  }, [menu.x, menu.y]);

  useLayoutEffect(() => {
    place();
  }, [place]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (ref.current && ref.current.contains(event.target)) return;
      onClose();
    };
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    // 视口变化时重新定位，而不是直接关掉菜单
    const onResize = () => place();

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('contextmenu', onPointerDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('contextmenu', onPointerDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, place]);

  const item = menu.item;
  const risky = item.verdict === 'risky';

  const groups = [
    [
      { key: 'select', icon: 'i-folder-open', label: '在资源管理器中显示' },
      { key: 'open', icon: 'i-folder', label: item.isDir ? '打开这个文件夹' : '打开所在文件夹' },
    ],
    [
      { key: 'copy', icon: 'i-copy', label: '复制完整路径' },
      { key: 'detail', icon: 'i-info', label: '查看详情' },
    ],
    [{ key: 'exclude', icon: 'i-shield', label: '加入排除规则' }],
  ];

  if (!risky) {
    groups.push([
      {
        key: 'toggle',
        icon: isSelected ? 'i-minus' : 'i-plus',
        label: isSelected ? '从清理列表移除' : '加入清理列表',
      },
    ]);
  }

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="context-menu-head" title={item.path}>
        <Icon name={item.isDir ? 'i-folder' : 'i-file'} />
        <span>{item.name}</span>
      </div>

      {groups.map((group, index) => (
        <div className="context-menu-group" key={index}>
          {group.map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => onAction(action.key, item)}
            >
              <Icon name={action.icon} />
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
