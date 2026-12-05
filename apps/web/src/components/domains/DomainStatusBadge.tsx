import type { DnsCheckState, DomainHealthStatus } from '@mail/shared-types';
import { Badge } from '@mail/ui';
import { toast } from 'sonner';
import type { DomainItem } from '../../lib/api.js';

const HEALTH_META: Record<
  DomainHealthStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand' }
> = {
  verified: { label: 'Verified', tone: 'success' },
  pending_verification: { label: 'Pending verification', tone: 'neutral' },
  dns_misconfigured: { label: 'Action required', tone: 'danger' },
  auth_incomplete: { label: 'Setup incomplete', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
  disabled: { label: 'Disabled', tone: 'neutral' },
};

const CHECK_META: Record<
  DnsCheckState,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'brand' }
> = {
  pass: { label: 'Verified', tone: 'success' },
  warn: { label: 'Needs attention', tone: 'warning' },
  fail: { label: 'Failed', tone: 'danger' },
  unchecked: { label: 'Waiting for DNS', tone: 'neutral' },
};

export function DomainHealthBadge({ status }: { status?: DomainHealthStatus | undefined }) {
  const meta = HEALTH_META[status ?? 'pending_verification'];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function DnsStateBadge({
  state,
  checking = false,
  prefix,
}: {
  state?: DnsCheckState | undefined;
  checking?: boolean;
  prefix?: string | undefined;
}) {
  if (checking) {
    return <Badge tone="brand">{prefix ? `${prefix}: Checking...` : 'Checking...'}</Badge>;
  }
  const meta = CHECK_META[state ?? 'unchecked'];
  return <Badge tone={meta.tone}>{prefix ? `${prefix}: ${meta.label}` : meta.label}</Badge>;
}

export function getDomainUsageLabel(dom: DomainItem): string {
  if (dom.isSuspended) return 'Suspended';
  if (dom.sendingEnabled && dom.hostingEnabled) {
    return dom.ownershipVerifiedAt ? 'Verified Sending & Hosting' : 'Sending & Hosting Setup';
  }
  if (dom.sendingEnabled) {
    return dom.ownershipVerifiedAt ? 'Verified Sending Domain' : 'Sending Domain Setup';
  }
  if (dom.hostingEnabled) {
    return dom.ownershipVerifiedAt ? 'Inbound Hosting Domain' : 'Hosting Domain Setup';
  }
  return 'Inactive';
}

export function getConciseIssueSummary(dom: DomainItem): string {
  if (dom.isSuspended) {
    return dom.suspensionReason || 'Suspended by platform policy';
  }
  if (!dom.ownershipVerifiedAt) {
    return 'Ownership TXT verification pending';
  }
  if (!dom.sendingEnabled && !dom.hostingEnabled) {
    return 'Both sending and inbound hosting are disabled';
  }

  const issues = dom.warningsCount ?? 0;
  if (dom.healthStatus === 'verified') {
    return 'All required checks verified';
  }
  if (issues > 0) {
    return issues === 1 ? '1 record needs attention' : `${issues} records need attention`;
  }
  if (dom.healthStatus === 'auth_incomplete') {
    return 'DNS setup incomplete — verify required records';
  }
  if (dom.healthStatus === 'dns_misconfigured') {
    return 'Authentication records need attention';
  }
  return 'Check DNS setup';
}

export function formatShortTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not checked yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Not checked yet';
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function truncateDnsValue(value: string, maxLen = 48): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 3)}...`;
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
