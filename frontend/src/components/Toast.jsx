import { useEffect } from 'react';

export default function Toast({ toast, onDone }) {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(onDone, 2800);
    return () => clearTimeout(timer);
  }, [toast, onDone]);

  return (
    <div className={`toast ${toast ? 'show' : ''} ${toast?.error ? 'error' : ''}`} role="status">
      {toast?.message || ''}
    </div>
  );
}
