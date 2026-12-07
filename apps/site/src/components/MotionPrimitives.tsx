import { type ReactNode, useEffect, useRef, useState } from 'react';

interface RevealProps {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  direction?: 'up' | 'left' | 'right' | 'none';
}

export function Reveal({
  children,
  className = '',
  delayMs = 0,
  direction = 'up',
}: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-direction={direction}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`reveal-base ${visible ? 'is-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

export function CornerBrackets({ dark = true }: { dark?: boolean }) {
  const tone = dark ? 'border-emerald-400/45' : 'border-[#0D5C4B]/35';
  return (
    <>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-0 top-0 h-3 w-3 border-l border-t ${tone}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-0 top-0 h-3 w-3 border-r border-t ${tone}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-0 left-0 h-3 w-3 border-b border-l ${tone}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-0 right-0 h-3 w-3 border-b border-r ${tone}`}
      />
    </>
  );
}

export function SectionEyebrow({
  code,
  label,
  dark = false,
}: {
  code?: string;
  label: string;
  dark?: boolean;
}) {
  return (
    <div
      className={`inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] ${
        dark ? 'text-emerald-400' : 'text-[#0D5C4B]'
      }`}
    >
      {code && (
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] ${
            dark
              ? 'border border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
              : 'border border-[#0D5C4B]/20 bg-[#E4F3ED] text-[#0D5C4B]'
          }`}
        >
          {code}
        </span>
      )}
      <span>{label}</span>
    </div>
  );
}
