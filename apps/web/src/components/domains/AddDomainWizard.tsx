import type { DnsOnboardingProviderCapability, DnsRecordDescriptor, DnsRecordEvaluation } from '@mail/shared-types';
import { AppDialog, Badge, Button, Card, Input } from '@mail/ui';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, type DomainItem } from '../../lib/api.js';
import {
  DnsStateBadge,
  copyToClipboard,
  relativeDnsHost,
  truncateDnsValue,
} from './DomainStatusBadge.js';

type WizardStep = 1 | 2 | 3 | 4 | 5;
type ProviderId = 'cloudflare' | 'godaddy' | 'namecheap' | 'route53' | 'hostinger' | 'generic';

const PROVIDERS: Array<{ id: ProviderId; label: string; steps: string[] }> = [
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    steps: [
      'Open your Cloudflare dashboard and select your domain.',
      'Go to DNS → Records and click Add record.',
      'Select TXT as the record type and enter @ for Name.',
      'Paste the verification token into Content and keep Proxy off (DNS only).',
      'Set TTL to Auto and click Save.',
      'Return here and click Check Ownership.',
    ],
  },
  {
    id: 'godaddy',
    label: 'GoDaddy',
    steps: [
      'Log in to GoDaddy and open Domain Portfolio → DNS.',
      'Click Add New Record and select Type: TXT.',
      'Enter @ in the Name / Host field.',
      'Paste the verification token into Value.',
      'Leave TTL at the default (1/2 hour or 1 hour) and click Save.',
      'Return here and click Check Ownership.',
    ],
  },
  {
    id: 'namecheap',
    label: 'Namecheap',
    steps: [
      'Open Domain List → Manage → Advanced DNS.',
      'Click Add New Record and choose TXT Record.',
      'Set Host to @.',
      'Paste the verification token into Value and click the checkmark to save.',
      'Wait 2-5 minutes for DNS propagation.',
      'Return here and click Check Ownership.',
    ],
  },
  {
    id: 'route53',
    label: 'AWS Route 53',
    steps: [
      'Open Route 53 → Hosted Zones and pick your domain.',
      'Click Create record → Simple routing.',
      'Leave Record name blank (for the root domain @) and choose TXT.',
      'Paste the verification token enclosed in quotes into Value.',
      'Keep TTL at 300 and click Create records.',
      'Return here and click Check Ownership.',
    ],
  },
  {
    id: 'hostinger',
    label: 'Hostinger',
    steps: [
      'Open Domains → Manage → DNS / Nameservers.',
      'Scroll to Manage DNS records and pick Type: TXT.',
      'Set Name to @ and paste the verification token into TXT value.',
      'Leave TTL default and click Add Record.',
      'Wait a few minutes for propagation.',
      'Return here and click Check Ownership.',
    ],
  },
  {
    id: 'generic',
    label: 'Other DNS Provider',
    steps: [
      'Sign in to your domain registrar or DNS host.',
      'Locate DNS Zone Editor / Manage DNS Records.',
      'Create a new TXT record at the root host (@).',
      'Paste the verification token into the Value field.',
      'Save the record and allow a few minutes for propagation.',
      'Return here and click Check Ownership.',
    ],
  },
];

export function AddDomainWizard({
  open,
  onOpenChange,
  onCompleted,
  onContinueToSenderIdentities,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: (domainId: string) => void;
  onContinueToSenderIdentities?: (domain: DomainItem) => void;
}) {
  const [step, setStep] = useState<WizardStep>(1);
  const [domainName, setDomainName] = useState('');
  const [usageMode, setUsageMode] = useState<'sending_only' | 'sending_and_hosting'>('sending_only');
  const [setupMethod, setSetupMethod] = useState<'manual' | 'automatic'>('manual');
  const [provider, setProvider] = useState<ProviderId>('cloudflare');

  const [createdDomain, setCreatedDomain] = useState<DomainItem | null>(null);
  const [dnsRecords, setDnsRecords] = useState<DnsRecordDescriptor[]>([]);
  const [onboardingProviders, setOnboardingProviders] = useState<DnsOnboardingProviderCapability[]>([]);
  const [diagnostics, setDiagnostics] = useState<DnsRecordEvaluation[]>([]);
  const [verified, setVerified] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function resetWizard() {
    setStep(1);
    setDomainName('');
    setUsageMode('sending_only');
    setSetupMethod('manual');
    setCreatedDomain(null);
    setDnsRecords([]);
    setOnboardingProviders([]);
    setDiagnostics([]);
    setVerified(false);
  }

  function handleClose(nextOpen: boolean) {
    if (!nextOpen) {
      resetWizard();
    }
    onOpenChange(nextOpen);
  }

  async function handleCopy(id: string, label: string, value: string) {
    await copyToClipboard(label, value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  }

  async function handleCreateDomain(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = domainName.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!cleaned || !cleaned.includes('.')) {
      toast.error('Please enter a valid domain name such as yourbrand.com');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createDomain({
        domainName: cleaned,
        sendingEnabled: true,
        hostingEnabled: usageMode === 'sending_and_hosting',
      });
      setCreatedDomain(res.domain);
      setDnsRecords(res.dnsRecords ?? []);
      setOnboardingProviders(res.onboardingProviders ?? []);
      setStep(2);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to register domain');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyRecords(advanceIfComplete: boolean) {
    if (!createdDomain) return;
    setVerifying(true);
    try {
      const res = await api.verifyDomain(createdDomain.id, true);
      setCreatedDomain(res.domain);
      if (res.dnsRecords) setDnsRecords(res.dnsRecords);
      if (res.diagnostics) setDiagnostics(res.diagnostics.records);
      setVerified(Boolean(res.verified));
      if (res.verified && advanceIfComplete) {
        setStep(5);
      } else if (res.message) {
        toast.info(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification check failed');
    } finally {
      setVerifying(false);
    }
  }

  const requiredDnsRecords = dnsRecords.filter(
    (r) =>
      r.managedBy !== 'platform' &&
      (r.requirementTier ?? 'required') === 'required' &&
      r.section !== 'ownership',
  );

  const ownershipRecord = dnsRecords.find((r) => r.section === 'ownership');
  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0]!;
  const domainLabel = createdDomain?.domainName ?? domainName.trim().toLowerCase();

  return (
    <AppDialog
      open={open}
      onOpenChange={handleClose}
      title={createdDomain ? `Set up ${domainLabel}` : 'Add Sending Domain'}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-6">
        {/* Progress Indicator */}
        <ol className="grid grid-cols-5 gap-2 text-xs">
          {[
            { num: 1, label: 'Domain' },
            { num: 2, label: 'Ownership' },
            { num: 3, label: 'DNS Setup' },
            { num: 4, label: 'Verify' },
            { num: 5, label: 'Ready' },
          ].map((item) => {
            const done = step > item.num || (item.num === 5 && verified && step === 5);
            const active = step === item.num;
            return (
              <li
                key={item.num}
                className={`flex items-center gap-2 rounded-md border px-2.5 py-2 ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)] font-medium text-[var(--color-text)]'
                    : done
                      ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                      : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                }`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px]">
                  {done ? <Check className="h-3 w-3" /> : item.num}
                </span>
                <span className="truncate">{item.label}</span>
              </li>
            );
          })}
        </ol>

        {/* STEP 1: Domain & Setup Mode */}
        {step === 1 && (
          <form onSubmit={handleCreateDomain} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">
                Sending domain name
              </label>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Enter the domain you want subscribers to see in your From email addresses (e.g. yourbrand.com).
              </p>
              <Input
                className="mt-2"
                placeholder="yourbrand.com"
                value={domainName}
                onChange={(e) => setDomainName(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">
                How will you use this domain?
              </label>
              <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setUsageMode('sending_only')}
                  className={`rounded-lg border p-3 text-left transition ${
                    usageMode === 'sending_only'
                      ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)]'
                      : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
                  }`}
                >
                  <div className="text-sm font-medium text-[var(--color-text)]">
                    Send marketing &amp; transactional mail
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Recommended if your inbound inbox stays with Google Workspace, Microsoft 365, or GoDaddy.
                    Requires only Ownership, SPF &amp; DKIM.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setUsageMode('sending_and_hosting')}
                  className={`rounded-lg border p-3 text-left transition ${
                    usageMode === 'sending_and_hosting'
                      ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)]'
                      : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
                  }`}
                >
                  <div className="text-sm font-medium text-[var(--color-text)]">
                    Send &amp; receive hosted mailboxes
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Also routes incoming mail for FastConnect webmail mailboxes by adding our MX record.
                  </p>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)]">
                DNS connection method
              </label>
              <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setSetupMethod('manual')}
                  className={`rounded-lg border p-3 text-left transition ${
                    setupMethod === 'manual'
                      ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)]'
                      : 'border-[var(--color-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--color-text)]">Manual DNS Setup</span>
                    <Badge tone="success">Available</Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Copy exact DNS records and follow step-by-step instructions for your registrar.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSetupMethod('automatic')}
                  className="rounded-lg border border-[var(--color-border)] p-3 text-left opacity-75"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--color-text)]">Automatic Provider Setup</span>
                    <Badge tone="neutral">Coming soon</Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    Direct API/OAuth DNS publishing (Cloudflare, GoDaddy, Namecheap, Route 53) is in roadmap.
                  </p>
                </button>
              </div>
              {setupMethod === 'automatic' ? (
                <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                  Automatic DNS publishing is not yet connected for OAuth providers — continuing will generate
                  manual records you can paste in 2 minutes.
                </p>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--color-border)] pt-4">
              <Button type="button" variant="ghost" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Creating...' : 'Next'}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </form>
        )}

        {/* STEP 2: Verify Ownership */}
        {step === 2 && createdDomain && (
          <div className="space-y-5">
            <div>
              <h4 className="text-sm font-semibold text-[var(--color-text)]">
                Verify you own {domainLabel}
              </h4>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Add this single TXT record to your DNS host. Choose your DNS provider below for exact steps.
              </p>
            </div>

            <Card className="p-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[80px_130px_minmax(0,1fr)_auto] items-center text-xs">
                <div>
                  <span className="block text-[11px] text-[var(--color-text-muted)]">Type</span>
                  <span className="font-mono font-semibold text-[var(--color-text)]">TXT</span>
                </div>
                <div>
                  <span className="block text-[11px] text-[var(--color-text-muted)]">Host / Name</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[var(--color-text)]">
                      {ownershipRecord ? relativeDnsHost(ownershipRecord.host, domainLabel) : '@'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          'own-host',
                          'Host',
                          ownershipRecord ? relativeDnsHost(ownershipRecord.host, domainLabel) : '@',
                        )
                      }
                      className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                      aria-label="Copy host"
                    >
                      {copiedId === 'own-host' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                <div className="min-w-0">
                  <span className="block text-[11px] text-[var(--color-text-muted)]">Value</span>
                  <code className="block truncate font-mono text-[var(--color-text)]">
                    {createdDomain.verificationToken}
                  </code>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => handleCopy('own-val', 'Verification TXT value', createdDomain.verificationToken)}
                >
                  {copiedId === 'own-val' ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
                  Copy value
                </Button>
              </div>
            </Card>

            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {PROVIDERS.map((p) => {
                  const providerStatus = onboardingProviders.find((op) => op.id === p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProvider(p.id)}
                      title={providerStatus?.description}
                      className={`rounded-md border px-2.5 py-1 text-xs transition ${
                        provider === p.id
                          ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)] font-medium text-[var(--color-text)]'
                          : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <Card className="p-4">
                <div className="text-xs font-medium text-[var(--color-text)]">
                  How to add this in {activeProvider.label}
                </div>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-[var(--color-text-muted)]">
                  {activeProvider.steps.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ol>
              </Card>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--color-border)] pt-4">
              <Button type="button" variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleVerifyRecords(false)}
                  disabled={verifying}
                >
                  <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
                  Check Ownership
                </Button>
                <Button type="button" onClick={() => setStep(3)}>
                  Continue to DNS Setup
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Required DNS Setup */}
        {step === 3 && createdDomain && (
          <div className="space-y-5">
            <div>
              <h4 className="text-sm font-semibold text-[var(--color-text)]">
                Required DNS records for {domainLabel}
              </h4>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Add only these required records in {activeProvider.label}. Platform-managed records and optional extras
                are hidden here so you can finish setup quickly.
              </p>
            </div>

            <div className="space-y-2.5">
              {requiredDnsRecords.map((rec) => {
                const hostShort = rec.relativeHost || relativeDnsHost(rec.host, domainLabel);
                return (
                  <Card key={rec.id} className="p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="neutral">{rec.type}</Badge>
                          <span className="text-xs font-semibold text-[var(--color-text)]">
                            Host: <code className="font-mono">{hostShort}</code>
                          </span>
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            {rec.purpose}
                          </span>
                        </div>
                        <div className="rounded border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--color-text)] break-all">
                          {truncateDnsValue(rec.value, 96)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleCopy(`${rec.id}-h`, 'Host', hostShort)}
                        >
                          {copiedId === `${rec.id}-h` ? (
                            <Check className="mr-1 h-3.5 w-3.5" />
                          ) : (
                            <Copy className="mr-1 h-3.5 w-3.5" />
                          )}
                          Host
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => handleCopy(`${rec.id}-v`, `${rec.type} value`, rec.value)}
                        >
                          {copiedId === `${rec.id}-v` ? (
                            <Check className="mr-1 h-3.5 w-3.5" />
                          ) : (
                            <Copy className="mr-1 h-3.5 w-3.5" />
                          )}
                          Copy value
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--color-border)] pt-4">
              <Button type="button" variant="ghost" onClick={() => setStep(2)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Button>
              <Button type="button" onClick={() => setStep(4)}>
                I&apos;ve added these records
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: Verify */}
        {step === 4 && createdDomain && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-semibold text-[var(--color-text)]">
                  Verify DNS propagation for {domainLabel}
                </h4>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Click Verify DNS Records below. Propagation usually finishes in 2-15 minutes.
                </p>
              </div>
              <Button type="button" onClick={() => void handleVerifyRecords(true)} disabled={verifying}>
                <RefreshCw className={`mr-1.5 h-4 w-4 ${verifying ? 'animate-spin' : ''}`} />
                {verifying ? 'Checking DNS...' : 'Verify DNS Records'}
              </Button>
            </div>

            <div className="space-y-2">
              {dnsRecords
                .filter((r) => r.managedBy !== 'platform' && (r.requirementTier ?? 'required') === 'required')
                .map((rec) => {
                  const diag = diagnostics.find((d) => d.id === rec.id);
                  return (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-medium text-[var(--color-text)]">
                          <span className="font-mono">{rec.type}</span>
                          <span className="font-mono text-[var(--color-text-muted)]">
                            {rec.relativeHost || relativeDnsHost(rec.host, domainLabel)}
                          </span>
                        </div>
                        {diag?.error ? (
                          <p className="mt-0.5 text-[var(--color-text-muted)]">{diag.error}</p>
                        ) : diag?.recommendedAction ? (
                          <p className="mt-0.5 text-[var(--color-text-muted)]">{diag.recommendedAction}</p>
                        ) : null}
                      </div>
                      <DnsStateBadge state={diag?.status ?? 'unchecked'} checking={verifying} />
                    </div>
                  );
                })}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--color-border)] pt-4">
              <Button type="button" variant="ghost" onClick={() => setStep(3)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  onCompleted(createdDomain.id);
                  handleClose(false);
                }}
              >
                Continue in Domain Workspace
              </Button>
            </div>
          </div>
        )}

        {/* STEP 5: Ready */}
        {step === 5 && createdDomain && (
          <div className="space-y-6 py-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h4 className="text-lg font-semibold text-[var(--color-text)]">
                Your sending domain is ready.
              </h4>
              <p className="mx-auto mt-1 max-w-md text-xs text-[var(--color-text-muted)]">
                <span className="font-medium text-[var(--color-text)]">{domainLabel}</span> is verified and ready
                for authenticated sending. Create an authorized From address in Sender Identities to start sending
                broadcasts.
              </p>
            </div>

            <div className="mx-auto grid max-w-lg grid-cols-3 gap-2 text-xs">
              <div className="rounded-md border border-[var(--color-border)] p-2.5">
                <Globe className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <div className="mt-1 font-medium text-[var(--color-text)]">Ownership</div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Verified</div>
              </div>
              <div className="rounded-md border border-[var(--color-border)] p-2.5">
                <ShieldCheck className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <div className="mt-1 font-medium text-[var(--color-text)]">SPF &amp; DKIM</div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Aligned</div>
              </div>
              <div className="rounded-md border border-[var(--color-border)] p-2.5">
                <Sparkles className="mx-auto h-4 w-4 text-[var(--color-text-muted)]" />
                <div className="mt-1 font-medium text-[var(--color-text)]">DMARC</div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Monitored</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 border-t border-[var(--color-border)] pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  onCompleted(createdDomain.id);
                  handleClose(false);
                }}
              >
                Open Domain Workspace
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const dom = createdDomain;
                  onCompleted(dom.id);
                  handleClose(false);
                  onContinueToSenderIdentities?.(dom);
                }}
              >
                Continue to Sender Identities
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </AppDialog>
  );
}
