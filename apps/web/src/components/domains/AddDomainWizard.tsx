import type { DnsRecordDescriptor, DnsRecordEvaluation, DomainHealthStatus } from '@mail/shared-types';
import { isValidNormalizedDomain, normalizeDomainName } from '@mail/validation';
import { AppDialog, Badge, Button, Input } from '@mail/ui';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Globe,
  Info,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api, type DomainItem } from '../../lib/api.js';
import { DnsStateBadge, copyToClipboard, relativeDnsHost } from './DomainStatusBadge.js';

type IntendedUsage = 'outbound' | 'inbound' | 'both';
type ProviderKey = 'generic' | 'cloudflare' | 'route53' | 'godaddy' | 'namecheap';

const PROVIDER_GUIDANCE: Record<ProviderKey, { label: string; hostRule: string; tip: string }> = {
  generic: {
    label: 'Any DNS Provider',
    hostRule: 'Check whether your provider expects only the subdomain label (e.g. _mailplat-verify) or the full hostname (_mailplat-verify.example.com).',
    tip: 'If your DNS panel already shows your domain name after the Host/Name input box, enter only the short host label so you do not create a doubled domain.',
  },
  cloudflare: {
    label: 'Cloudflare',
    hostRule: 'Enter only the short Name/Host (Cloudflare automatically appends your domain). Use "@" for the root domain.',
    tip: 'For CNAME or TXT records used for email authentication, keep Proxy status set to "DNS only" (grey cloud).',
  },
  route53: {
    label: 'AWS Route 53',
    hostRule: 'Route 53 appends the hosted zone domain automatically. Enter only the subdomain prefix (or leave Record name blank for apex).',
    tip: 'Do not wrap TXT values in extra quotes if your existing records are auto-quoted; Route 53 splits long DKIM TXT strings (>255 chars) automatically if entered on separate quoted lines.',
  },
  godaddy: {
    label: 'GoDaddy',
    hostRule: 'Enter only the short Host name (e.g. _mailplat-verify, mp1._domainkey, _dmarc) and "@" for the root domain.',
    tip: 'GoDaddy automatically appends your domain. Entering "mp1._domainkey.example.com" will wrongly create "mp1._domainkey.example.com.example.com".',
  },
  namecheap: {
    label: 'Namecheap',
    hostRule: 'Enter only the Host prefix (e.g. _mailplat-verify, mp1._domainkey) and "@" for root TXT/MX records.',
    tip: 'For MX records in Namecheap Advanced DNS, change Mail Settings to "Custom MX" first.',
  },
};

export function AddDomainWizard({
  open,
  onOpenChange,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: (domainId: string) => Promise<void> | void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [rawDomain, setRawDomain] = useState('');
  const [usage, setUsage] = useState<IntendedUsage>('both');
  const [provider, setProvider] = useState<ProviderKey>('generic');

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [domain, setDomain] = useState<DomainItem | null>(null);
  const [dnsRecords, setDnsRecords] = useState<DnsRecordDescriptor[]>([]);
  const [evaluations, setEvaluations] = useState<DnsRecordEvaluation[]>([]);
  const [healthStatus, setHealthStatus] = useState<DomainHealthStatus>('pending_verification');

  const [verifyingOwnership, setVerifyingOwnership] = useState(false);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [verifyingRecordId, setVerifyingRecordId] = useState<string | null>(null);

  const normalized = useMemo(() => normalizeDomainName(rawDomain), [rawDomain]);
  const domainValid = useMemo(() => isValidNormalizedDomain(normalized), [normalized]);

  const resetWizard = () => {
    setStep(1);
    setRawDomain('');
    setUsage('both');
    setCreateError(null);
    setDomain(null);
    setDnsRecords([]);
    setEvaluations([]);
    setHealthStatus('pending_verification');
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (domain) {
        void onCompleted(domain.id);
      }
      resetWizard();
    }
    onOpenChange(nextOpen);
  };

  const handleCreateDomain = async () => {
    if (!domainValid) {
      setCreateError('Enter a valid domain name such as example.com or mail.example.com.');
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      const res = await api.createDomain({
        domainName: normalized,
        sendingEnabled: usage === 'outbound' || usage === 'both',
        hostingEnabled: usage === 'inbound' || usage === 'both',
      });
      setDomain(res.domain);
      setDnsRecords(res.dnsRecords ?? []);
      setStep(2);
      toast.success(`Registered ${res.domain.domainName}. Next, verify ownership.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to register domain');
    } finally {
      setCreating(false);
    }
  };

  const handleCheckOwnership = async () => {
    if (!domain) return;
    setVerifyingOwnership(true);
    try {
      const res = await api.verifyDomain(domain.id, true);
      setDomain(res.domain);
      if (res.diagnostics) {
        setEvaluations(res.diagnostics.records);
        setHealthStatus(res.diagnostics.healthStatus);
      }
      if (res.dnsRecords) setDnsRecords(res.dnsRecords);
      if (res.verified) {
        toast.success('Ownership verified! Continue to DNS Authentication setup.');
      } else {
        toast.warning(res.message ?? 'Verification TXT record not detected yet.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification check failed');
    } finally {
      setVerifyingOwnership(false);
    }
  };

  const handleVerifySingleRecord = async (recordId: string) => {
    if (!domain) return;
    setVerifyingRecordId(recordId);
    try {
      const res = await api.verifyDomainRecord(domain.id, recordId, true);
      setDomain(res.domain);
      setEvaluations(res.diagnostics.records);
      if (res.record.status === 'pass') {
        toast.success(`${res.record.type} ${res.record.host} verified`);
      } else {
        toast.warning(res.record.remediation || `${res.record.type} ${res.record.host} is ${res.record.status}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Record verification failed');
    } finally {
      setVerifyingRecordId(null);
    }
  };

  const handleVerifyAll = async () => {
    if (!domain) return;
    setVerifyingAll(true);
    try {
      const res = await api.verifyDomain(domain.id, true);
      setDomain(res.domain);
      if (res.diagnostics) {
        setEvaluations(res.diagnostics.records);
        setHealthStatus(res.diagnostics.healthStatus);
      }
      toast.success('Completed live DNS verification for all records');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'DNS verification failed');
    } finally {
      setVerifyingAll(false);
    }
  };

  const ownershipEval = evaluations.find((r) => r.id === 'ownership');
  const ownershipRecord = dnsRecords.find((r) => r.id === 'ownership');

  const evalById = new Map(evaluations.map((e) => [e.id, e]));
  const outboundRecords = dnsRecords.filter((r) => r.section === 'outbound');
  const inboundRecords = dnsRecords.filter((r) => r.section === 'inbound' && (usage === 'inbound' || usage === 'both'));

  const spfEval = evalById.get('spf');
  const dkimEval = evaluations.find((e) => e.category === 'dkim');
  const dmarcEval = evalById.get('dmarc');
  const mxEval = evalById.get('mx');
  const ptrEval = evalById.get('ptr');

  const outboundAuthReady =
    Boolean(domain?.ownershipVerifiedAt) && spfEval?.status === 'pass' && dkimEval?.status === 'pass';
  const inboundReady = Boolean(domain?.ownershipVerifiedAt) && mxEval?.status === 'pass';

  return (
    <AppDialog
      open={open}
      onOpenChange={handleClose}
      title="Domain Onboarding Wizard"
    >
      <div className="space-y-4 text-xs">
        {/* Stepper Header */}
        <div className="grid grid-cols-5 gap-1.5 border-b border-[var(--color-border)] pb-3">
          {[
            { num: 1, label: 'Domain' },
            { num: 2, label: 'Ownership' },
            { num: 3, label: 'DNS Setup' },
            { num: 4, label: 'Verify' },
            { num: 5, label: 'Activate' },
          ].map((s) => (
            <div
              key={s.num}
              className={`rounded-md px-2 py-1.5 text-center font-medium transition-colors ${
                step === s.num
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                  : step > s.num
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]'
              }`}
            >
              {s.num}. {s.label}
            </div>
          ))}
        </div>

        {/* Step 1: Enter Domain */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="font-medium text-[var(--color-text)]">Domain or Subdomain Name</label>
              <Input
                autoFocus
                placeholder="example.com or mail.example.com"
                value={rawDomain}
                onChange={(e) => {
                  setRawDomain(e.target.value);
                  setCreateError(null);
                }}
              />
              {rawDomain.trim() && (
                <div className="flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
                  <Globe className="h-3.5 w-3.5" />
                  <span>
                    Normalized domain:{' '}
                    <code className="font-mono text-[var(--color-text)]">{normalized || '—'}</code>
                  </span>
                  {domainValid ? (
                    <Badge tone="success">Valid</Badge>
                  ) : (
                    <Badge tone="danger">Invalid format</Badge>
                  )}
                </div>
              )}
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Supports root domains, subdomains (recommended for transactional mail), trailing dots, and internationalized domains (IDN).
              </p>
            </div>

            <div className="space-y-2">
              <label className="font-medium text-[var(--color-text)]">Intended Usage</label>
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  {
                    id: 'outbound' as const,
                    title: 'Outbound Sending',
                    desc: 'API, SMTP relay & marketing campaigns (SPF, DKIM, DMARC).',
                  },
                  {
                    id: 'inbound' as const,
                    title: 'Inbound Hosting',
                    desc: 'Receive mail into hosted mailboxes (MX & inbound routing).',
                  },
                  {
                    id: 'both' as const,
                    title: 'Both',
                    desc: 'Full sending authentication plus hosted inbound mailboxes.',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setUsage(opt.id)}
                    className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                      usage === opt.id
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)]'
                    }`}
                  >
                    <div className="font-semibold text-[var(--color-text)]">{opt.title}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {createError && (
              <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-red-700 dark:text-red-300">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{createError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={creating || !domainValid} onClick={() => void handleCreateDomain()}>
                {creating ? 'Registering...' : 'Continue to Verification'}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: Ownership Verification */}
        {step === 2 && domain && (
          <div className="space-y-4">
            <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--color-text)]">
                  Publish Ownership Verification TXT Record
                </span>
                <DnsStateBadge state={domain.ownershipVerifiedAt ? 'pass' : ownershipEval?.status ?? 'unchecked'} />
              </div>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Add this TXT record at your DNS provider to prove you control <span className="font-mono">{domain.domainName}</span>.
              </p>

              <div className="grid gap-2 rounded border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">Type: </span>
                    <Badge>TXT</Badge>
                    <span className="ml-2 text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">TTL: </span>
                    <span className="font-mono">300 / Auto</span>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void copyToClipboard(
                        'complete record',
                        `TXT ${ownershipRecord?.host ?? `_mailplat-verify.${domain.domainName}`} "${domain.verificationToken}"`
                      )
                    }
                  >
                    <Copy className="h-3 w-3" /> Copy Complete Record
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">
                      Host / Name (short label: <code className="font-mono">_mailplat-verify</code>)
                    </div>
                    <div className="font-mono text-[11px] text-[var(--color-text)] break-all">
                      {ownershipRecord?.host ?? `_mailplat-verify.${domain.domainName}`}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void copyToClipboard(
                        'hostname',
                        provider === 'generic'
                          ? ownershipRecord?.host ?? `_mailplat-verify.${domain.domainName}`
                          : '_mailplat-verify'
                      )
                    }
                  >
                    <Copy className="h-3 w-3" /> Copy Host
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-muted)]">Value</div>
                    <div className="font-mono text-[11px] text-[var(--color-text)] break-all">
                      {domain.verificationToken}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void copyToClipboard('verification token', domain.verificationToken)}
                  >
                    <Copy className="h-3 w-3" /> Copy Value
                  </Button>
                </div>
              </div>
            </div>

            {/* DNS Provider Guidance */}
            <div className="rounded-md border border-[var(--color-border)] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--color-text)]">DNS Provider Instructions</span>
                <select
                  aria-label="DNS provider"
                  className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as ProviderKey)}
                >
                  {Object.entries(PROVIDER_GUIDANCE).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-[var(--color-text-muted)]">{PROVIDER_GUIDANCE[provider].hostRule}</p>
              <div className="flex items-start gap-2 rounded bg-[var(--color-surface-muted)] p-2 text-[11px] text-[var(--color-text-muted)]">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[var(--color-brand)]" />
                <span>{PROVIDER_GUIDANCE[provider].tip}</span>
              </div>
            </div>

            {ownershipEval?.remediation && !domain.ownershipVerifiedAt && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                {ownershipEval.remediation}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => void handleCheckOwnership()} disabled={verifyingOwnership}>
                <RefreshCw className={`h-3.5 w-3.5 ${verifyingOwnership ? 'animate-spin' : ''}`} />
                {verifyingOwnership ? 'Checking DNS...' : 'Recheck Ownership'}
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" onClick={() => setStep(3)}>
                  Configure DNS First
                </Button>
                <Button type="button" onClick={() => setStep(3)}>
                  Next: DNS Records
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: DNS Authentication Setup */}
        {step === 3 && domain && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Avoid doubled hostnames:</strong> Many DNS providers (Cloudflare, GoDaddy, Namecheap, Route 53) automatically append{' '}
                <code className="font-mono">.{domain.domainName}</code>. Use the <strong>Short Host</strong> label (e.g.{' '}
                <code className="font-mono">mp1._domainkey</code>) so you do not accidentally create{' '}
                <code className="font-mono">mp1._domainkey.{domain.domainName}.{domain.domainName}</code>.
              </span>
            </div>

            {(usage === 'outbound' || usage === 'both') && (
              <div className="space-y-2">
                <div className="font-semibold text-[var(--color-text)]">Outbound Authentication (SPF, DKIM, DMARC)</div>
                {outboundRecords.map((rec) => (
                  <div key={rec.id} className="rounded-md border border-[var(--color-border)] p-2.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge>{rec.type}</Badge>
                        <span className="font-medium text-[var(--color-text)]">{rec.purpose}</span>
                        <Badge tone={rec.required ? 'warning' : 'neutral'}>{rec.required ? 'Required' : 'Recommended'}</Badge>
                      </div>
                      <span className="text-[11px] text-[var(--color-text-muted)]">TTL: Auto / {rec.ttl}</span>
                    </div>
                    <div className="grid gap-1 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          <span className="text-[var(--color-text-muted)]">Short Host: </span>
                          <code className="font-mono text-[var(--color-text)]">{rec.relativeHost}</code>
                          <span className="text-[var(--color-text-muted)]"> (Full: {rec.host})</span>
                        </span>
                        <Button size="sm" variant="ghost" onClick={() => void copyToClipboard('short host', rec.relativeHost)}>
                          <Copy className="h-3 w-3" /> Host
                        </Button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[var(--color-text)] break-all">{rec.value}</span>
                        <Button size="sm" variant="ghost" onClick={() => void copyToClipboard(`${rec.type} value`, rec.value)}>
                          <Copy className="h-3 w-3" /> Value
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {inboundRecords.length > 0 && (
              <div className="space-y-2">
                <div className="font-semibold text-[var(--color-text)]">Inbound Email Hosting (MX)</div>
                {inboundRecords.map((rec) => (
                  <div key={rec.id} className="rounded-md border border-[var(--color-border)] p-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Badge>{rec.type}</Badge>
                        <span className="font-medium text-[var(--color-text)]">{rec.purpose}</span>
                        {rec.priority !== undefined && <Badge tone="neutral">Priority {rec.priority}</Badge>}
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => void copyToClipboard('MX target', rec.value)}>
                        <Copy className="h-3 w-3" /> Copy
                      </Button>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--color-text)]">
                      Host: {relativeDnsHost(rec.host, domain.domainName)} → {rec.value}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-2.5 text-[11px] text-[var(--color-text-muted)]">
              <strong>Sending IP PTR / Reverse DNS:</strong> PTR is configured with your cloud/IP provider (e.g. AWS Elastic IP rDNS), not inside your domain DNS zone.
            </div>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="secondary" onClick={() => setStep(2)}>
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </Button>
              <Button type="button" onClick={() => setStep(4)}>
                Next: Verify DNS
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 4: Verify DNS */}
        {step === 4 && domain && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[var(--color-text)]">Live Per-Record Verification</div>
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  Verify records independently or run all checks together.
                </div>
              </div>
              <Button size="sm" onClick={() => void handleVerifyAll()} disabled={verifyingAll}>
                <RefreshCw className={`h-3.5 w-3.5 ${verifyingAll ? 'animate-spin' : ''}`} />
                {verifyingAll ? 'Verifying All...' : 'Verify All'}
              </Button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {(evaluations.length > 0
                ? evaluations.filter((e) => e.required || e.category === 'dmarc' || e.category === 'ptr')
                : dnsRecords.map((r) => ({
                    id: r.id,
                    category: r.section,
                    type: r.type,
                    host: r.host,
                    expected: r.value,
                    detected: [],
                    status: 'unchecked' as const,
                    required: r.required,
                    propagationStatus: 'unchecked' as const,
                    resolver: 'not checked yet',
                    error: null,
                    remediation: '',
                    checkedAt: null,
                  }))
              ).map((rec) => (
                <div key={rec.id} className="rounded-md border border-[var(--color-border)] p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge>{rec.type}</Badge>
                      <span className="font-mono text-[11px] truncate text-[var(--color-text)]">{rec.host}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <DnsStateBadge state={rec.status} />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={verifyingRecordId === rec.id || verifyingAll}
                        onClick={() => void handleVerifySingleRecord(rec.id)}
                      >
                        {verifyingRecordId === rec.id ? 'Checking...' : 'Verify'}
                      </Button>
                    </div>
                  </div>
                  {rec.remediation && rec.status !== 'pass' && (
                    <div className="text-[11px] text-amber-800 dark:text-amber-300">{rec.remediation}</div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="secondary" onClick={() => setStep(3)}>
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </Button>
              <Button type="button" onClick={() => setStep(5)}>
                Next: Activation Summary
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 5: Activation */}
        {step === 5 && domain && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[var(--color-border)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold text-sm text-[var(--color-text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--color-brand)]" />
                  {domain.domainName} Readiness Summary
                </div>
                <Badge tone={healthStatus === 'verified' ? 'success' : 'warning'}>{healthStatus}</Badge>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded border border-[var(--color-border)] p-2.5 flex items-center justify-between">
                  <span>Ownership Verified</span>
                  <Badge tone={domain.ownershipVerifiedAt ? 'success' : 'danger'}>
                    {domain.ownershipVerifiedAt ? 'Verified' : 'Blocked (Pending)'}
                  </Badge>
                </div>
                <div className="rounded border border-[var(--color-border)] p-2.5 flex items-center justify-between">
                  <span>Outbound Sending</span>
                  <Badge tone={outboundAuthReady ? 'success' : 'danger'}>
                    {outboundAuthReady ? 'Ready' : 'Blocked until SPF & DKIM pass'}
                  </Badge>
                </div>
                <div className="rounded border border-[var(--color-border)] p-2.5 flex items-center justify-between">
                  <span>Inbound Hosting</span>
                  <Badge tone={usage === 'outbound' ? 'neutral' : inboundReady ? 'success' : 'warning'}>
                    {usage === 'outbound' ? 'Not requested' : inboundReady ? 'Ready' : 'MX pending'}
                  </Badge>
                </div>
                <div className="rounded border border-[var(--color-border)] p-2.5 flex items-center justify-between">
                  <span>DMARC &amp; PTR Advisory</span>
                  <Badge tone={dmarcEval?.status === 'pass' && ptrEval?.status === 'pass' ? 'success' : 'warning'}>
                    {dmarcEval?.status === 'pass' ? 'Enforced' : 'Monitoring / Advisory'}
                  </Badge>
                </div>
              </div>

              {!outboundAuthReady && (
                <div className="flex items-start gap-2 rounded bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Outbound sending stays blocked in the API and campaign engine until ownership verification and mandatory DNS authentication checks pass. You can finish DNS setup anytime from the domain workspace.
                  </span>
                </div>
              )}

              {outboundAuthReady && (
                <div className="flex items-center gap-2 rounded bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Your domain is verified and authenticated for production email sending!</span>
                </div>
              )}
            </div>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="secondary" onClick={() => setStep(4)}>
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Verify
              </Button>
              <Button type="button" onClick={() => handleClose(false)}>
                Open Domain Workspace
              </Button>
            </div>
          </div>
        )}
      </div>
    </AppDialog>
  );
}
