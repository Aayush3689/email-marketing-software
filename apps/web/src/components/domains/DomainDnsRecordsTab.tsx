import type { DnsRecordEvaluation, DkimKeySummary } from '@mail/shared-types';
import { Badge, Button, Input } from '@mail/ui';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  HelpCircle,
  Info,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { DomainDetailResponse, DomainUpdatePatch } from '../../lib/api.js';
import { AutoDnsSyncPanel } from './AutoDnsSyncPanel.js';
import {
  DnsStateBadge,
  copyToClipboard,
  formatShortTimestamp,
  relativeDnsHost,
  truncateDnsValue,
} from './DomainStatusBadge.js';

type ProviderKey = 'short' | 'cloudflare' | 'spaceship' | 'godaddy' | 'namecheap' | 'route53' | 'full';

const PROVIDER_GUIDANCE: Record<
  ProviderKey,
  { label: string; shortHosts: boolean; hostHint: string; extraTip: string }
> = {
  short: {
    label: 'Short Host (@ / prefix)',
    shortHosts: true,
    hostHint: 'Use short host labels (e.g. "mp1._domainkey" and "@" for root) when your provider appends your domain automatically.',
    extraTip: 'Never add quotes manually unless your provider requires quoting multi-string TXT values.',
  },
  cloudflare: {
    label: 'Cloudflare',
    shortHosts: true,
    hostHint: 'Enter only the prefix in Name (Cloudflare appends your domain automatically). Use "@" for root TXT/MX records.',
    extraTip: 'Set Proxy status to DNS only (grey cloud) on any tracking CNAME or mail-related records.',
  },
  spaceship: {
    label: 'Spaceship',
    shortHosts: true,
    hostHint: 'In Spaceship Advanced DNS -> Host Records, enter ONLY the short Host prefix (e.g. "_mailplat-verify", "mp1._domainkey") or "@" for root SPF/MX — do NOT include your domain name.',
    extraTip: 'Do not wrap TXT values in extra quotation marks when pasting into Spaceship.',
  },
  godaddy: {
    label: 'GoDaddy',
    shortHosts: true,
    hostHint: 'Enter only the subdomain label in Host (e.g. "mp1._domainkey") and "@" for the root domain.',
    extraTip: 'GoDaddy appends the domain name automatically — entering the full hostname creates a doubled domain.',
  },
  namecheap: {
    label: 'Namecheap',
    shortHosts: true,
    hostHint: 'Enter only the Host prefix (e.g. "_mailplat-verify", "mp1._domainkey") and "@" for apex records.',
    extraTip: 'For inbound MX records, switch Mail Settings to Custom MX in Advanced DNS first.',
  },
  route53: {
    label: 'AWS Route 53',
    shortHosts: true,
    hostHint: 'Enter only the subdomain prefix in Record name, or leave Record name blank for the apex domain.',
    extraTip: 'If pasting long DKIM keys (>255 chars), Route 53 supports multiple quoted segments on separate lines.',
  },
  full: {
    label: 'Full Hostname (FQDN)',
    shortHosts: false,
    hostHint: 'Use the complete hostname shown below if your provider does not append your domain automatically.',
    extraTip: 'Only include a trailing dot if your DNS zone editor explicitly requires FQDNs ending with a dot.',
  },
};

function purposeLabel(rec: DnsRecordEvaluation): string {
  switch (rec.category) {
    case 'ownership':
      return 'Domain Ownership Verification';
    case 'spf':
      return 'SPF Authorization';
    case 'dkim':
      return 'DKIM Cryptographic Signing';
    case 'dmarc':
      return 'DMARC Policy';
    case 'mx':
      return 'Inbound MX Routing';
    case 'return_path':
      return 'Custom Return-Path MX';
    case 'cname':
      return 'Tracking Domain CNAME';
    case 'mta_sts':
      return 'MTA-STS Policy (Optional)';
    case 'tls_rpt':
      return 'TLS Reporting (Optional)';
    case 'bimi':
      return 'BIMI Brand Indicator (Optional)';
    default:
      return rec.purpose ?? rec.type;
  }
}

function isCustomerSetupRecord(rec: DnsRecordEvaluation, domain: DomainDetailResponse['domain']): boolean {
  // Never show infrastructure/platform-managed records (sending IP A, root A/AAAA, PTR) in customer DNS setup
  if (rec.configuredFor === 'infrastructure' || rec.category === 'a' || rec.category === 'aaaa' || rec.category === 'ptr') {
    return false;
  }
  if (rec.category === 'mx' && !domain.hostingEnabled) {
    return false;
  }
  if ((rec.category === 'spf' || rec.category === 'dkim' || rec.category === 'dmarc' || rec.category === 'return_path') && !domain.sendingEnabled) {
    return false;
  }
  if (rec.category === 'dmarc' && !domain.ownershipVerifiedAt && rec.status === 'unchecked') {
    return true;
  }
  if (rec.category === 'cname' && !domain.customTrackingDomain) return false;
  if (rec.category === 'mta_sts' && domain.mtaStsMode === 'none') return false;
  if (rec.category === 'tls_rpt' && !domain.tlsRptRua) return false;
  if (rec.category === 'bimi' && !domain.bimiLogoUrl) return false;
  return true;
}

export function DomainDnsRecordsTab({
  detail,
  onVerify,
  onVerifyRecord,
  verifying,
  verifyingRecordId,
  autoDnsEnabled = false,
}: {
  detail: DomainDetailResponse;
  onVerify: () => void;
  onVerifyRecord: (recordId: string) => void;
  verifying: boolean;
  verifyingRecordId: string | null;
  autoDnsEnabled?: boolean | undefined;
}) {
  const { domain, diagnostics } = detail;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [provider, setProvider] = useState<ProviderKey>('cloudflare');
  const [showGuide, setShowGuide] = useState(false);

  const visibleRecords = useMemo(
    () => diagnostics.records.filter((r) => isCustomerSetupRecord(r, domain)),
    [diagnostics.records, domain]
  );

  // While ownership is pending, show Ownership first cleanly; after verified, move it to a subtle reference at bottom
  const requiredRecords = useMemo(
    () =>
      visibleRecords.filter(
        (r) =>
          (r.requirementTier === 'mandatory' || r.requirementTier === 'recommended' || r.required) &&
          !(r.category === 'ownership' && Boolean(domain.ownershipVerifiedAt))
      ),
    [visibleRecords, domain.ownershipVerifiedAt]
  );

  const optionalAndVerifiedOwnershipRecords = useMemo(
    () =>
      visibleRecords.filter(
        (r) =>
          (r.category === 'ownership' && Boolean(domain.ownershipVerifiedAt)) ||
          (r.requirementTier === 'optional' && !r.required)
      ),
    [visibleRecords, domain.ownershipVerifiedAt]
  );

  const providerMeta = PROVIDER_GUIDANCE[provider];

  const renderRecordTable = (rows: DnsRecordEvaluation[], title: string, subtitle?: string) => {
    if (rows.length === 0) return null;
    return (
      <div className="space-y-2.5">
        <div>
          <h5 className="text-xs font-semibold text-[var(--color-text)]">{title}</h5>
          {subtitle && <p className="text-[11px] text-[var(--color-text-muted)]">{subtitle}</p>}
        </div>

        <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
              <tr>
                <th className="px-3 py-2.5">Record</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Host / Name</th>
                <th className="px-3 py-2.5">Value</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {rows.map((rec) => {
                const isOpen = expandedId === rec.id;
                const shortHost = relativeDnsHost(rec.host, domain.domainName);
                const displayHost = providerMeta.shortHosts ? shortHost : rec.host;
                const displayValue = rec.mergeSuggestion ?? rec.expected;
                const valueTruncated = truncateDnsValue(displayValue, 42);
                const isCheckingThis = verifyingRecordId === rec.id;

                return (
                  <>
                    <tr key={rec.id} className="align-middle hover:bg-[var(--color-surface-muted)]/30">
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : rec.id)}
                          className="flex items-center gap-1.5 text-left font-medium text-[var(--color-text)] cursor-pointer hover:text-[var(--color-brand)]"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
                          )}
                          <span>{purposeLabel(rec)}</span>
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <Badge>{rec.type}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono text-[11px] text-[var(--color-text)]">{displayHost}</code>
                          <button
                            type="button"
                            onClick={() => void copyToClipboard('host', displayHost)}
                            title={`Copy Host (${displayHost})`}
                            className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-3 max-w-xs">
                        <div className="flex items-center gap-1.5">
                          <code
                            className="font-mono text-[11px] text-[var(--color-text)] truncate"
                            title={displayValue}
                          >
                            {valueTruncated}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(rec.mergeSuggestion ? 'merged SPF value' : 'value', displayValue)
                            }
                            title="Copy Value"
                            className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer shrink-0"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <DnsStateBadge state={rec.status} checking={isCheckingThis} />
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setExpandedId(isOpen ? null : rec.id)}
                          >
                            {isOpen ? 'Hide' : 'Details'}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={isCheckingThis || verifying}
                            onClick={() => onVerifyRecord(rec.id)}
                          >
                            {isCheckingThis ? 'Checking...' : 'Verify'}
                          </Button>
                        </div>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr key={`${rec.id}-details`} className="bg-[var(--color-surface-muted)]/40">
                        <td colSpan={6} className="px-4 py-3.5 space-y-3 text-xs">
                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                                What it does &amp; why FastConnect needs it
                              </div>
                              <p className="text-[var(--color-text)]">
                                {rec.whyNeeded || rec.purpose || 'Authenticates your domain with inbox providers.'}
                              </p>
                              <div className="text-[11px] text-[var(--color-text-muted)]">
                                Short Host: <code className="font-mono text-[var(--color-text)]">{shortHost}</code>
                                <span className="mx-1.5">•</span>
                                Full Host: <code className="font-mono text-[var(--color-text)]">{rec.host}</code>
                                <span className="mx-1.5">•</span>
                                TTL: Auto / {rec.ttl ?? 3600}s
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                                {rec.mergeSuggestion ? 'Recommended Merged Value (preserves existing senders)' : 'Exact Record Value'}
                              </div>
                              <div className="flex items-start justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                                <code className="font-mono text-[11px] text-[var(--color-text)] break-all">
                                  {displayValue}
                                </code>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="shrink-0"
                                  onClick={() => void copyToClipboard('value', displayValue)}
                                >
                                  <Copy className="h-3 w-3" /> Copy
                                </Button>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1 border-t border-[var(--color-border)] pt-2.5">
                            <div className="text-[11px] font-medium text-[var(--color-text-muted)]">
                              Detected in Live DNS ({rec.resolver}, checked {formatShortTimestamp(rec.checkedAt)}):
                            </div>
                            {rec.detected.length === 0 ? (
                              <div className="text-[11px] italic text-[var(--color-text-muted)]">
                                No matching record published in DNS yet.
                              </div>
                            ) : (
                              <ul className="space-y-1">
                                {rec.detected.map((d, i) => (
                                  <li
                                    key={i}
                                    className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--color-text)] break-all"
                                  >
                                    {d}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {rec.category === 'dmarc' && rec.existingRecordDetected && rec.status === 'warn' && (
                            <div className="flex items-start gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 p-2.5 text-[11px] text-blue-900 dark:text-blue-200">
                              <Info className="h-4 w-4 shrink-0 mt-0.5" />
                              <div>
                                <strong>Existing DMARC policy found ({rec.existingPolicySummary ?? 'active'}):</strong>{' '}
                                Do not create a second DMARC record. Keep or update your single{' '}
                                <code className="font-mono">_dmarc.{domain.domainName}</code> TXT entry if you choose to tighten enforcement later.
                              </div>
                            </div>
                          )}

                          {rec.remediation && rec.status !== 'pass' && !(rec.category === 'dmarc' && rec.status === 'warn') && (
                            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                              <span>{rec.remediation}</span>
                            </div>
                          )}

                          {rec.error && (
                            <div className="text-[11px] text-red-700 dark:text-red-300">
                              DNS Resolver Error: {rec.error}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {autoDnsEnabled ? <AutoDnsSyncPanel domain={detail.domain} onDnsUpdated={onVerify} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-[var(--color-text)]">Required DNS Setup</h4>
          <p className="text-xs text-[var(--color-text-muted)]">
            Showing only the DNS records required for your active configuration ({domain.sendingEnabled && domain.hostingEnabled ? 'Sending & Hosting' : domain.sendingEnabled ? 'Outbound Sending' : domain.hostingEnabled ? 'Inbound Hosting' : 'Disabled'}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="DNS provider formatting"
            value={provider}
            onChange={(e) => setProvider(e.target.value as ProviderKey)}
            className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
          >
            {Object.entries(PROVIDER_GUIDANCE).map(([k, v]) => (
              <option key={k} value={k}>
                Host Format: {v.label}
              </option>
            ))}
          </select>

          <Button size="sm" variant="ghost" onClick={() => setShowGuide((v) => !v)}>
            <HelpCircle className="h-3.5 w-3.5" />
            {showGuide ? 'Hide Guide' : 'DNS Guide'}
          </Button>

          <Button size="sm" disabled={verifying} onClick={onVerify}>
            <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Checking DNS...' : 'Verify DNS Records'}
          </Button>
        </div>
      </div>

      {showGuide && (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/50 p-4 space-y-2 text-xs">
          <div className="font-semibold text-[var(--color-text)]">
            Provider Instructions ({providerMeta.label})
          </div>
          <p className="text-[var(--color-text)]">{providerMeta.hostHint}</p>
          <p className="text-[11px] text-[var(--color-text-muted)]">{providerMeta.extraTip}</p>
        </div>
      )}

      {renderRecordTable(
        requiredRecords,
        'Required & Recommended Records',
        'Add or update these records at your DNS provider, then click Verify.'
      )}

      {renderRecordTable(
        optionalAndVerifiedOwnershipRecords,
        'Verified Ownership & Enabled Optional Records',
        'Reference records and optional features you enabled.'
      )}
    </div>
  );
}

export function DomainAuthenticationTab({
  detail,
  onRotateDkim,
  rotatingDkim,
  onRevokeDkim,
  onUpdateSettings,
  updatingSettings,
}: {
  detail: DomainDetailResponse;
  onRotateDkim: (selector?: string, algorithm?: 'rsa2048' | 'ed25519') => void;
  rotatingDkim: boolean;
  onRevokeDkim: (keyId: string) => void;
  onUpdateSettings: (patch: DomainUpdatePatch) => void;
  updatingSettings: boolean;
}) {
  const { domain, diagnostics, dkimKeys } = detail;
  const [customSelector, setCustomSelector] = useState('');
  const [dmarcPolicy, setDmarcPolicy] = useState<'none' | 'quarantine' | 'reject'>(domain.dmarcPolicy);
  const [dmarcRua, setDmarcRua] = useState(domain.dmarcRua ?? `mailto:dmarc@${domain.domainName}`);
  const [dmarcRuf, setDmarcRuf] = useState(domain.dmarcRuf ?? '');
  const [dmarcPct, setDmarcPct] = useState(String(domain.dmarcPct ?? 100));
  const [dmarcAspf, setDmarcAspf] = useState<'r' | 's'>(domain.dmarcAspf ?? 'r');
  const [dmarcAdkim, setDmarcAdkim] = useState<'r' | 's'>(domain.dmarcAdkim ?? 'r');

  useEffect(() => {
    setDmarcPolicy(domain.dmarcPolicy);
    setDmarcRua(domain.dmarcRua ?? `mailto:dmarc@${domain.domainName}`);
    setDmarcRuf(domain.dmarcRuf ?? '');
    setDmarcPct(String(domain.dmarcPct ?? 100));
    setDmarcAspf(domain.dmarcAspf ?? 'r');
    setDmarcAdkim(domain.dmarcAdkim ?? 'r');
  }, [domain]);

  const spfRec = diagnostics.records.find((r) => r.id === 'spf');
  const dmarcRec = diagnostics.records.find((r) => r.id === 'dmarc');
  const authReadyForStrictDmarc = domain.spfStatus === 'pass' && domain.dkimStatus === 'pass';

  return (
    <div className="space-y-5">
      {/* SPF Summary Card */}
      <div className="rounded-lg border border-[var(--color-border)] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-xs font-semibold text-[var(--color-text)]">SPF Sender Authorization</h5>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              Host: <code className="font-mono">{spfRec?.host ?? domain.domainName}</code>
            </p>
          </div>
          <DnsStateBadge state={domain.spfStatus} />
        </div>
        {spfRec?.detected.length ? (
          <div className="rounded border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-2.5 py-2 font-mono text-[11px] text-[var(--color-text)] break-all">
            Detected: {spfRec.detected[0]}
          </div>
        ) : (
          <div className="text-[11px] text-[var(--color-text-muted)]">No SPF TXT record detected yet.</div>
        )}
        {spfRec?.mergeSuggestion && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
            <span className="font-mono break-all">Suggested merged SPF: {spfRec.mergeSuggestion}</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void copyToClipboard('merged SPF', spfRec.mergeSuggestion!)}
            >
              <Copy className="h-3 w-3" /> Copy Merged SPF
            </Button>
          </div>
        )}
      </div>

      {/* DKIM Key Management */}
      <div className="rounded-lg border border-[var(--color-border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text)]">
              <KeyRound className="h-3.5 w-3.5" /> DKIM Signing Keys &amp; Selector Rotation
            </h5>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              Active selector in Rust MTA: <span className="font-mono">{domain.activeDkimSelector ?? 'mp1'}</span>. Existing keys are never regenerated during verification.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input
              placeholder="Optional selector (e.g. mp2)"
              value={customSelector}
              onChange={(e) => setCustomSelector(e.target.value)}
              className="h-8 w-44 text-xs"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={rotatingDkim}
              onClick={() => {
                onRotateDkim(customSelector.trim() || undefined, 'rsa2048');
                setCustomSelector('');
              }}
            >
              Rotate DKIM Key
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          {dkimKeys.map((k: DkimKeySummary) => (
            <div
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/50 px-3 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono font-semibold text-[var(--color-text)]">{k.selector}</span>
                  <Badge tone={k.status === 'active' ? 'success' : k.status === 'retiring' ? 'warning' : 'neutral'}>
                    {k.status}
                  </Badge>
                  <Badge>{k.algorithm.toUpperCase()}</Badge>
                  <Badge tone={k.dnsVerified ? 'success' : 'warning'}>
                    {k.dnsVerified ? 'DNS Matched' : 'DNS Needs Attention'}
                  </Badge>
                  {k.status === 'active' && (
                    <Badge tone={k.mtaLoaded ? 'brand' : 'neutral'}>
                      {k.mtaLoaded ? 'MTA Loaded' : 'MTA Sync Pending'}
                    </Badge>
                  )}
                </div>
                <div className="font-mono text-[11px] text-[var(--color-text-muted)] truncate">
                  {k.dnsRecordName} → {truncateDnsValue(k.publicKeyDnsTxt, 56)}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void copyToClipboard('DKIM TXT value', k.publicKeyDnsTxt)}
                >
                  <Copy className="h-3 w-3" /> Copy Key
                </Button>
                {k.status === 'retiring' && (
                  <Button variant="ghost" size="sm" onClick={() => onRevokeDkim(k.id)}>
                    Revoke
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* DMARC Policy Builder & Existing Inspection */}
      <div className="rounded-lg border border-[var(--color-border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-xs font-semibold text-[var(--color-text)]">DMARC Policy &amp; Alignment</h5>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              A monitoring policy (<code className="font-mono">p=none</code>) is valid while validating SPF/DKIM alignment.
            </p>
          </div>
          {dmarcRec && <DnsStateBadge state={dmarcRec.status} />}
        </div>

        {dmarcRec?.existingRecordDetected && (
          <div className="flex items-start gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/50 p-2.5 text-[11px] text-[var(--color-text)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <div>
              <strong>Published DMARC record detected:</strong>{' '}
              <code className="font-mono break-all">{dmarcRec.detected[0]}</code>
              <div className="text-[var(--color-text-muted)] mt-0.5">
                Do not add a second DMARC TXT record. Edit your existing <code className="font-mono">_dmarc.{domain.domainName}</code> record if you change policy settings below.
              </div>
            </div>
          </div>
        )}

        {(dmarcPolicy === 'quarantine' || dmarcPolicy === 'reject') && !authReadyForStrictDmarc && (
          <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              SPF or DKIM is not passing yet. Enforcing <span className="font-mono">p={dmarcPolicy}</span> before SPF and DKIM pass can cause receiving providers to block legitimate mail.
            </span>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <label className="space-y-1">
            <span className="text-[var(--color-text-muted)]">Policy (p=)</span>
            <select
              value={dmarcPolicy}
              onChange={(e) => setDmarcPolicy(e.target.value as 'none' | 'quarantine' | 'reject')}
              className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
            >
              <option value="none">none (Monitoring only)</option>
              <option value="quarantine">quarantine (Spam folder)</option>
              <option value="reject">reject (Strict block)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--color-text-muted)]">Percentage (pct=)</span>
            <Input type="number" min={0} max={100} value={dmarcPct} onChange={(e) => setDmarcPct(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--color-text-muted)]">SPF / DKIM Alignment</span>
            <div className="flex gap-2">
              <select
                value={dmarcAspf}
                onChange={(e) => setDmarcAspf(e.target.value as 'r' | 's')}
                className="h-9 flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
              >
                <option value="r">aspf=r</option>
                <option value="s">aspf=s</option>
              </select>
              <select
                value={dmarcAdkim}
                onChange={(e) => setDmarcAdkim(e.target.value as 'r' | 's')}
                className="h-9 flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
              >
                <option value="r">adkim=r</option>
                <option value="s">adkim=s</option>
              </select>
            </div>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <label className="space-y-1">
            <span className="text-[var(--color-text-muted)]">Aggregate Reports (rua=)</span>
            <Input value={dmarcRua} onChange={(e) => setDmarcRua(e.target.value)} placeholder={`mailto:dmarc@${domain.domainName}`} />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--color-text-muted)]">Forensic Reports (ruf=, optional)</span>
            <Input value={dmarcRuf} onChange={(e) => setDmarcRuf(e.target.value)} placeholder={`mailto:forensic@${domain.domainName}`} />
          </label>
        </div>

        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={updatingSettings}
            onClick={() =>
              onUpdateSettings({
                dmarcPolicy,
                dmarcPct: Math.max(0, Math.min(100, Number(dmarcPct) || 100)),
                dmarcAspf,
                dmarcAdkim,
                dmarcRua: dmarcRua.trim() || null,
                dmarcRuf: dmarcRuf.trim() || null,
              })
            }
          >
            Save DMARC Settings
          </Button>
        </div>
      </div>
    </div>
  );
}
