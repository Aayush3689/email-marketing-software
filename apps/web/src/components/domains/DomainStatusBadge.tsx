import type { DnsCheckState, DomainHealthStatus } from '@mail/shared-types';
import { Badge } from '@mail/ui';
import { toast } from 'sonner';

const HEALTH_META: Record<DomainHealthStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  verified: { label: 'Healthy', tone: 'success' },
  pending_verification: { label: 'Pending ownership', tone: 'neutral' },
  dns_misconfigured: { label: 'DNS error', tone: 'danger' },
  auth_incomplete: { label: 'Auth incomplete', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
  disabled: { label: 'Disabled', tone: 'neutral' },
};

const CHECK_META: Record<DnsCheckState, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  pass: { label: 'Passed', tone: 'success' },
  warn: { label: 'Warning', tone: 'warning' },
  fail: { label: 'Failed', tone: 'danger' },
  unchecked: { label: 'Not checked', tone: 'neutral' },
};

const DOT_COLOR: Record<DnsCheckState, string> = {
  pass: 'bg-emerald-500',
  warn: 'bg-amber-500',
  fail: 'bg-red-500',
  unchecked: 'bg-zinc-400 dark:bg-zinc-500',
};

export function DomainHealthBadge({ status }: { status?: DomainHealthStatus | undefined }) {
  const meta = HEALTH_META[status ?? 'pending_verification'];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function DnsStateBadge({
  state,
  prefix,
}: {
  state?: DnsCheckState | undefined;
  prefix?: string | undefined;
}) {
  const meta = CHECK_META[state ?? 'unchecked'];
  return <Badge tone={meta.tone}>{prefix ? `${prefix}: ${meta.label}` : meta.label}</Badge>;
}

export function CompactDnsDot({
  label,
  state,
}: {
  label: string;
  state?: DnsCheckState | undefined;
}) {
  const resolved = state ?? 'unchecked';
  return (
    <span
      className="inline-flex items-center gap-1 text-[11px] text-[var(--color-text-muted)]"
      title={`${label}: ${CHECK_META[resolved].label}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_COLOR[resolved]}`} />
      <span>{label}</span>
    </span>
  );
}

export function formatShortTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Never';
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function relativeDnsHost(fqdn: string, domainName: string): string {
  const lowFqdn = fqdn.toLowerCase();
  const lowDom = domainName.toLowerCase();
  if (lowFqdn === lowDom) return '@';
  const suffix = `.${lowDom}`;
  if (lowFqdn.endsWith(suffix)) return lowFqdn.slice(0, -suffix.length);
  return fqdn;
}

export async function copyToClipboard(label: string, value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`Copied ${label}`);
  } catch {
    toast.error('Clipboard permission denied');
  }
}
