import Icon from './Icon.jsx';
import { SORT_OPTIONS, VERDICT_TABS } from '../constants.js';
import { formatCount } from '../format.js';

export default function Toolbar({
  counts,
  verdict,
  onVerdict,
  category,
  categories,
  onCategory,
  sort,
  onSort,
  search,
  onSearch,
}) {
  return (
    <div className="toolbar card">
      <div className="verdict-tabs" role="tablist">
        {VERDICT_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={verdict === tab.key}
            className={`tab-btn ${verdict === tab.key ? 'active' : ''}`}
            onClick={() => onVerdict(tab.key)}
          >
            {tab.label}
            <span className="tab-count">{formatCount(counts[tab.key] || 0)}</span>
          </button>
        ))}
      </div>

      <div className="toolbar-filters">
        <label className="select-wrap">
          <select className="select" aria-label="按类型筛选" value={category} onChange={(e) => onCategory(e.target.value)}>
            <option value="all">全部类型</option>
            {categories.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}（{entry.count}）
              </option>
            ))}
          </select>
        </label>

        <label className="select-wrap">
          <select className="select" aria-label="排序方式" value={sort} onChange={(e) => onSort(e.target.value)}>
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="search-box">
          <Icon name="i-search" />
          <input
            type="text"
            placeholder="搜索路径、程序或原因"
            autoComplete="off"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}
