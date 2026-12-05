import type { DnsProviderCategory } from '@mail/shared-types';

const PROVIDER_BRANDS: Record<string, { abbr: string; bg: string; fg: string }> = {
  cloudflare: { abbr: 'CF', bg: 'bg-orange-500/15 border-orange-500/30', fg: 'text-orange-600 dark:text-orange-400' },
  route53: { abbr: 'R53', bg: 'bg-amber-500/15 border-amber-500/30', fg: 'text-amber-700 dark:text-amber-300' },
  godaddy: { abbr: 'GD', bg: 'bg-emerald-500/15 border-emerald-500/30', fg: 'text-emerald-700 dark:text-emerald-300' },
  spaceship: { abbr: 'SS', bg: 'bg-indigo-500/15 border-indigo-500/30', fg: 'text-indigo-600 dark:text-indigo-300' },
  namecheap: { abbr: 'NC', bg: 'bg-red-500/15 border-red-500/30', fg: 'text-red-600 dark:text-red-400' },
  porkbun: { abbr: 'PB', bg: 'bg-rose-500/15 border-rose-500/30', fg: 'text-rose-600 dark:text-rose-400' },
  google_cloud_dns: { abbr: 'GCP', bg: 'bg-blue-500/15 border-blue-500/30', fg: 'text-blue-600 dark:text-blue-400' },
  azure_dns: { abbr: 'AZ', bg: 'bg-sky-500/15 border-sky-500/30', fg: 'text-sky-600 dark:text-sky-400' },
  digitalocean: { abbr: 'DO', bg: 'bg-blue-500/15 border-blue-500/30', fg: 'text-blue-600 dark:text-blue-400' },
  hetzner: { abbr: 'HZ', bg: 'bg-red-500/15 border-red-500/30', fg: 'text-red-600 dark:text-red-400' },
  vercel: { abbr: 'VC', bg: 'bg-[var(--color-surface-muted)] border-[var(--color-border-strong)]', fg: 'text-[var(--color-text)]' },
  netlify: { abbr: 'NF', bg: 'bg-teal-500/15 border-teal-500/30', fg: 'text-teal-600 dark:text-teal-300' },
};

export function DnsProviderLogo({
  providerId,
  displayName,
}: {
  providerId: string;
  displayName: string;
  category?: DnsProviderCategory;
}) {
  const brand = PROVIDER_BRANDS[providerId.toLowerCase()];
  const abbr =
    brand?.abbr ??
    displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] ?? '')
      .join('')
      .toUpperCase();

  return (
    <div
      aria-hidden="true"
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-bold tracking-tight ${
        brand
          ? `${brand.bg} ${brand.fg}`
          : 'border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[var(--color-text)]'
      }`}
    >
      {abbr}
    </div>
  );
}
