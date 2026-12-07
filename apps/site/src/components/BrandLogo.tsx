export function BrandLogo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width="30"
        height="30"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="36" height="36" rx="8" fill="#1D4ED8" />
        <path
          d="M8 12.5C8 11.1193 9.11929 10 10.5 10H25.5C26.8807 10 28 11.1193 28 12.5V23.5C28 24.8807 26.8807 26 25.5 26H10.5C9.11929 26 8 24.8807 8 23.5V12.5Z"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
        <path
          d="M9.5 12L18 18.75L26.5 12"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="27" cy="9" r="3" fill="#F59E0B" stroke="#1D4ED8" strokeWidth="1.5" />
      </svg>
      <span
        className={`text-base font-semibold tracking-tight ${
          dark ? 'text-white' : 'text-slate-900'
        }`}
      >
        FastConnect
      </span>
    </span>
  );
}
