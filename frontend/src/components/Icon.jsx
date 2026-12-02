const SYMBOLS = {
  'i-scan': (
    <>
      <path
        d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </>
  ),
  'i-spark': (
    <>
      <path d="M12 3l1.6 4.6L18 9l-4.4 1.4L12 15l-1.6-4.6L6 9l4.4-1.4L12 3Z" fill="currentColor" />
      <path
        d="M18.5 14l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z"
        fill="currentColor"
        opacity=".7"
      />
      <path
        d="M5 15l.7 2 2 .7-2 .7L5 20.4l-.7-2-2-.7 2-.7L5 15Z"
        fill="currentColor"
        opacity=".5"
      />
    </>
  ),
  'i-shield': (
    <>
      <path
        d="M12 3l7 2.8v5.4c0 4.4-2.9 7.6-7 9.8-4.1-2.2-7-5.4-7-9.8V5.8L12 3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M8.8 12.1l2.1 2.1 4.3-4.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  'i-trash': (
    <path
      d="M4 7h16M10 4h4M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12M10 11v6M14 11v6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  'i-search': (
    <>
      <circle cx="11" cy="11" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M15.8 15.8L20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  'i-alert': (
    <>
      <path
        d="M12 4.5L21 20H3L12 4.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 10v4.2M12 17.2v.1" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </>
  ),
  'i-check': (
    <>
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M8.3 12.2l2.5 2.5 4.9-5.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  'i-x': <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  'i-copy': (
    <>
      <rect x="9" y="9" width="10" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M15 9V6.5A1.5 1.5 0 0 0 13.5 5H6.8A1.8 1.8 0 0 0 5 6.8v8.7A1.5 1.5 0 0 0 6.5 17H9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
    </>
  ),
  'i-folder': (
    <>
      <path
        d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4.2l2 2.3H19a1.5 1.5 0 0 1 1.5 1.5v7.7A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z"
        fill="currentColor"
        opacity=".14"
      />
      <path
        d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4.2l2 2.3H19a1.5 1.5 0 0 1 1.5 1.5v7.7A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </>
  ),
  'i-file': (
    <>
      <path d="M6 3.8h7.2L18.5 9v11.2H6V3.8Z" fill="currentColor" opacity=".12" />
      <path d="M6 3.8h7.2L18.5 9v11.2H6V3.8Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M13 4v5.2h5.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </>
  ),
  'i-lock': (
    <>
      <rect x="5.5" y="10" width="13" height="9.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8.5 10V7.8a3.5 3.5 0 0 1 7 0V10" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </>
  ),
  'i-folder-open': (
    <>
      <path
        d="M3.5 8.2A1.5 1.5 0 0 1 5 6.7h3.9l1.9 2.1h5.9a1.4 1.4 0 0 1 1.4 1.6l-.9 6.1a1.6 1.6 0 0 1-1.6 1.4H6.2a1.6 1.6 0 0 1-1.6-1.4L3.5 8.2Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M3.9 10.4h16" fill="none" stroke="currentColor" strokeWidth="1.4" opacity=".55" />
    </>
  ),
  'i-info': (
    <>
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 11v5.4M12 7.9v.1" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </>
  ),
  'i-plus': (
    <path
      d="M12 5.5v13M5.5 12h13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  ),
  'i-minus': (
    <path d="M5.5 12h13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  ),
  'i-leaf': (
    <>
      <path
        d="M19 4.5c-7 .5-12 4.5-13 10-.4 2.5.9 4.7 3.2 5.4 3.3 1 6.9-.7 8.6-3.8 1.6-3 .8-6.2-1.3-7.8 1.5-.9 2.4-2.2 2.5-3.8Z"
        fill="currentColor"
        opacity=".16"
      />
      <path
        d="M19 4.5c-7 .5-12 4.5-13 10-.4 2.5.9 4.7 3.2 5.4 3.3 1 6.9-.7 8.6-3.8 1.6-3 .8-6.2-1.3-7.8 1.5-.9 2.4-2.2 2.5-3.8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M6 20c2.7-5.4 6.2-8.8 10.8-10.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
};

export default function Icon({ name, className = 'icon' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      {SYMBOLS[name] || null}
    </svg>
  );
}

export function BrandMark() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="9" fill="#1c1c1f" />
      <path
        d="M10 14h12.5a3 3 0 1 0-2.9-3.8M10 20h16a3 3 0 1 1-2.9 3.8M10 26h7.5"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
