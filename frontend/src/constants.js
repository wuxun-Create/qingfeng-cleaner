export const VERDICTS = {
  safe: { label: '可安全清理', short: '安全', icon: 'i-check' },
  review: { label: '需确认', short: '需确认', icon: 'i-alert' },
  risky: { label: '不建议删除', short: '勿删', icon: 'i-lock' },
};

export const VERDICT_TABS = [
  { key: 'all', label: '全部' },
  { key: 'safe', label: '可安全清理' },
  { key: 'review', label: '需确认' },
  { key: 'risky', label: '不建议删除' },
];

export const CONFIDENCE_LABEL = { high: '高', medium: '中', low: '低' };

export const SORT_OPTIONS = [
  { value: 'smart', label: '智能优先级' },
  { value: 'size', label: '大小从大到小' },
  { value: 'name', label: '名称 A → Z' },
];

// 表格一次最多渲染多少行，避免上万条时卡顿
export const MAX_RENDERED_ROWS = 1500;
