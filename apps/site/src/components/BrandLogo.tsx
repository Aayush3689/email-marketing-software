export function BrandLogo() {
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
        <rect width="36" height="36" rx="8" fill="#0E6B53" />
        <path
          d="M8.5 13C8.5 11.6193 9.61929 10.5 11 10.5H25C26.3807 10.5 27.5 11.6193 27.5 13V23C27.5 24.3807 26.3807 25.5 25 25.5H11C9.61929 25.5 8.5 24.3807 8.5 23V13Z"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
        <path
          d="M10 12.5L18 18.75L26 12.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="27" cy="9.5" r="3" fill="#FFD93D" stroke="#0E6B53" strokeWidth="1.5" />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-[#1E2220]">
        FastConnect
      </span>
    </span>
  );
}
