export function BrandLogo({ dark = false }: { dark?: boolean }) {
  const badgeBg = dark ? '#10B981' : '#0D5C4B';
  const strokeColor = dark ? '#06130F' : '#FFFFFF';
  const dotFill = dark ? '#FBBF24' : '#2DD4A0';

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
        <rect width="36" height="36" rx="9" fill={badgeBg} />
        <path
          d="M8.5 13C8.5 11.6193 9.61929 10.5 11 10.5H25C26.3807 10.5 27.5 11.6193 27.5 13V23C27.5 24.3807 26.3807 25.5 25 25.5H11C9.61929 25.5 8.5 24.3807 8.5 23V13Z"
          stroke={strokeColor}
          strokeWidth="2"
        />
        <path
          d="M10 12.5L18 18.75L26 12.5"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="27" cy="9.5" r="3" fill={dotFill} stroke={badgeBg} strokeWidth="1.5" />
      </svg>
      <span
        className={`text-base font-bold tracking-tight ${
          dark ? 'text-white' : 'text-[#111816]'
        }`}
      >
        FastConnect
      </span>
    </span>
  );
}
