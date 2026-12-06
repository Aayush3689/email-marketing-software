import type {
  CredentialEnvironment,
  SmtpConnectionConfigInfo,
  SmtpCredentialSummary,
  SmtpTestConnectionResult,
} from '@mail/shared-types';
import { AppDialog, Badge, Button, Card, EmptyState, Input } from '@mail/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Plus,
  RotateCw,
  Server,
  ShieldAlert,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { RevealSecretDialog } from '../RevealSecretDialog.js';
import { api, type DomainItem } from '../../lib/api.js';
import {
  buildSmtpClientSnippet,
  formatShortRelativeTime,
  getCredentialLifecycleStatus,
  type SmtpGuideLanguage,
} from './developerHelpers.js';

const DEFAULT_SMTP_CONFIG: SmtpConnectionConfigInfo = {
  host: 'mx1.fastconnect.in',
  starttlsPort: 587,
  implicitTlsPort: 465,
  authRequired: true,
  authMethods: ['PLAIN', 'LOGIN'],
  tlsRequired: true,
  starttlsSupported: true,
  implicitTlsSupported: true,
  notes: [
    'STARTTLS upgrades plaintext submission on port 587 before advertising AUTH PLAIN / LOGIN.',
    'Implicit TLS negotiates encryption immediately on connect on port 465.',
    'Your MAIL FROM sender address must match both the credential sender pattern and a verified sending domain.',
  ],
};

function computeExpiryIso(preset: string): string | null {
  const now = Date.now();
  switch (preset) {
    case '30d':
      return new Date(now + 30 * 86_400_000).toISOString();
    case '90d':
      return new Date(now + 90 * 86_400_000).toISOString();
    case '365d':
      return new Date(now + 365 * 86_400_000).toISOString();
    default:
      return null;
  }
}

export function SmtpRelayPanel({
  credentials,
  connectionInfo,
  domains,
  isLoading,
}: {
  credentials: SmtpCredentialSummary[];
  connectionInfo: SmtpConnectionConfigInfo | undefined;
  domains: DomainItem[];
  isLoading: boolean;
}) {
  const queryClient = useQueryClient();
  const cfg = connectionInfo ?? DEFAULT_SMTP_CONFIG;
  const verifiedDomains = domains.filter(
    (d) => Boolean(d.ownershipVerifiedAt) && d.sendingEnabled && !d.isSuspended
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [selectedDomainId, setSelectedDomainId] = useState('');
  const [senderMode, setSenderMode] = useState<'domain_wildcard' | 'specific'>('domain_wildcard');
  const [specificLocalPart, setSpecificLocalPart] = useState('noreply');
  const [environment, setEnvironment] = useState<CredentialEnvironment>('production');
  const [maxRatePerMin, setMaxRatePerMin] = useState(300);
  const [expiryPreset, setExpiryPreset] = useState<'never' | '30d' | '90d' | '365d'>('never');

  // Revealed secret password held strictly in component memory for copy / immediate test
  const [revealed, setRevealed] = useState<{
    password: string;
    cred: SmtpCredentialSummary;
  } | null>(null);
  const [ephemeralPasswords, setEphemeralPasswords] = useState<Record<string, string>>({});

  // Setup Guides state
  const [guideLang, setGuideLang] = useState<SmtpGuideLanguage>('nodemailer');
  const [guideEncryption, setGuideEncryption] = useState<'starttls' | 'tls'>('starttls');
  const [guideCredId, setGuideCredId] = useState('');

  // Test Connection modal state
  const [testTarget, setTestTarget] = useState<SmtpCredentialSummary | null>(null);
  const [testEncryption, setTestEncryption] = useState<'starttls' | 'tls'>('starttls');
  const [testPassword, setTestPassword] = useState('');
  const [testFromEmail, setTestFromEmail] = useState('');
  const [testSendRealEmail, setTestSendRealEmail] = useState(false);
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [testResult, setTestResult] = useState<SmtpTestConnectionResult | null>(null);

  // Confirm dialogs
  const [confirmAction, setConfirmAction] = useState<{
    type: 'rotate' | 'revoke' | 'delete';
    cred: SmtpCredentialSummary;
  } | null>(null);

  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedDomainId && verifiedDomains[0]?.id) {
      setSelectedDomainId(verifiedDomains[0].id);
    }
  }, [verifiedDomains, selectedDomainId]);

  useEffect(() => {
    const active = credentials.filter((c) => getCredentialLifecycleStatus(c) === 'active');
    if ((!guideCredId || !active.some((c) => c.id === guideCredId)) && active[0]) {
      setGuideCredId(active[0].id);
    }
  }, [credentials, guideCredId]);

  const copyText = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedField(label);
    toast.success(`Copied ${label}`);
    setTimeout(() => setCopiedField(null), 1600);
  };

  const invalidateSmtpData = async () => {
    await queryClient.invalidateQueries({ queryKey: ['smtp-credentials'] });
    await queryClient.invalidateQueries({ queryKey: ['developer-overview'] });
    await queryClient.invalidateQueries({ queryKey: ['developer-usage'] });
  };

  const selectedDomain = verifiedDomains.find((d) => d.id === selectedDomainId) ?? null;
  const computedPatterns = selectedDomain
    ? [
        senderMode === 'domain_wildcard'
          ? `*@${selectedDomain.domainName}`
          : `${(specificLocalPart || 'noreply').trim().toLowerCase()}@${selectedDomain.domainName}`,
      ]
    : [];

  const createCred = useMutation({
    mutationFn: () => {
      if (!selectedDomain) {
        throw new Error('Select a verified sending domain first');
      }
      const expiresAt = computeExpiryIso(expiryPreset);
      return api.createSmtpCredential({
        name: name.trim() || `${selectedDomain.domainName} SMTP`,
        domainId: selectedDomain.id,
        environment,
        allowedSenderPatterns: computedPatterns,
        maxRatePerMin,
        ...(expiresAt ? { expiresAt } : {}),
      });
    },
    onSuccess: async (res) => {
      setCreateOpen(false);
      setName('');
      setRevealed({ password: res.secretPassword, cred: res.credential });
      setEphemeralPasswords((prev) => ({
        ...prev,
        [res.credential.id]: res.secretPassword,
      }));
      setGuideCredId(res.credential.id);
      toast.success('SMTP credential created');
      await invalidateSmtpData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to create SMTP credential'),
  });

  const rotateCred = useMutation({
    mutationFn: (id: string) => api.rotateSmtpCredential(id),
    onSuccess: async (res) => {
      setConfirmAction(null);
      setRevealed({ password: res.secretPassword, cred: res.credential });
      setEphemeralPasswords((prev) => ({
        ...prev,
        [res.credential.id]: res.secretPassword,
      }));
      toast.success('SMTP password rotated');
      await invalidateSmtpData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to rotate SMTP credential'),
  });

  const revokeCred = useMutation({
    mutationFn: async ({ id, permanent }: { id: string; permanent: boolean }) => {
      await api.revokeSmtpCredential(id, permanent);
    },
    onSuccess: async (_res, vars) => {
      setConfirmAction(null);
      toast.success(vars.permanent ? 'SMTP credential deleted' : 'SMTP credential revoked');
      await invalidateSmtpData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update SMTP credential'),
  });

  const runTest = useMutation({
    mutationFn: () => {
      if (!testTarget) throw new Error('Select an SMTP credential to test');
      return api.testSmtpConnection(testTarget.id, {
        encryption: testEncryption,
        password: testPassword,
        ...(testFromEmail.trim() ? { fromEmail: testFromEmail.trim() } : {}),
        ...(testSendRealEmail && testRecipientEmail.trim()
          ? { testRecipientEmail: testRecipientEmail.trim(), sendTestEmail: true }
          : { sendTestEmail: false }),
      });
    },
    onSuccess: async (res) => {
      setTestResult(res.result);
      if (res.result.ok) {
        toast.success(
          res.result.deliveryQueued
            ? 'SMTP auth verified & test email queued'
            : 'SMTP handshake & authentication verified'
        );
      } else {
        toast.error(res.result.errorMessage ?? 'SMTP connection test failed');
      }
      await invalidateSmtpData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'SMTP connection test failed'),
  });

  const openTestModalFor = (cred: SmtpCredentialSummary, knownPassword?: string) => {
    setTestTarget(cred);
    setTestResult(null);
    setTestEncryption('starttls');
    setTestPassword(knownPassword ?? ephemeralPasswords[cred.id] ?? '');
    const firstPat = cred.allowedSenderPatterns[0] ?? '';
    const defaultFrom = firstPat.startsWith('*@')
      ? `noreply@${firstPat.slice(2)}`
      : firstPat || (cred.domainName ? `noreply@${cred.domainName}` : '');
    setTestFromEmail(defaultFrom);
    setTestSendRealEmail(false);
    setTestRecipientEmail('');
  };

  const guideCred = credentials.find((c) => c.id === guideCredId) ?? credentials[0] ?? null;
  const guideFirstPattern = guideCred?.allowedSenderPatterns[0] ?? '';
  const guideFromEmail = guideFirstPattern.startsWith('*@')
    ? `noreply@${guideFirstPattern.slice(2)}`
    : guideFirstPattern ||
      (verifiedDomains[0] ? `noreply@${verifiedDomains[0].domainName}` : 'noreply@yourdomain.com');

  const guideSnippet = buildSmtpClientSnippet(guideLang, cfg, {
    username: guideCred?.username ?? 'YOUR_SMTP_USERNAME',
    password: guideCred ? ephemeralPasswords[guideCred.id] : undefined,
    encryption: guideEncryption,
    fromEmail: guideFromEmail,
    toEmail: 'recipient@example.net',
  });

  return (
    <div className="space-y-4">
      <RevealSecretDialog
        secret={revealed?.password ?? null}
        title="SMTP Password Created — Copy It Now"
        description="This password is hashed with Argon2id and will not be shown again. Store it in your secrets manager or test the connection now."
        onClose={() => setRevealed(null)}
        secondaryAction={
          revealed ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const { cred, password } = revealed;
                setRevealed(null);
                openTestModalFor(cred, password);
              }}
            >
              <FlaskConical className="h-3.5 w-3.5" /> Test Connection Now
            </Button>
          ) : undefined
        }
      />

      {/* SMTP Server Connection Details */}
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text)]">
              SMTP Submission Endpoint Details
            </h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              FastConnect terminates TLS directly on the Rust MTA (<code className="font-mono">mail-engine</code>) and signs every accepted message with your domain&apos;s DKIM key.
            </p>
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Create SMTP Credential
          </Button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 p-3">
            <div className="text-[11px] text-[var(--color-text-muted)]">SMTP Host</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <code className="font-mono text-xs font-medium text-[var(--color-text)] truncate">
                {cfg.host}
              </code>
              <button
                type="button"
                onClick={() => void copyText('SMTP host', cfg.host)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                title="Copy host"
              >
                {copiedField === 'SMTP host' ? <Check className="h-3.5 w-3.5 text-[var(--color-success)]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 p-3">
            <div className="text-[11px] text-[var(--color-text-muted)]">Port (Recommended)</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <code className="font-mono text-xs font-medium text-[var(--color-text)]">
                  {cfg.starttlsPort}
                </code>
                <Badge tone="success">STARTTLS</Badge>
              </div>
              <button
                type="button"
                onClick={() => void copyText('STARTTLS port', String(cfg.starttlsPort))}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                title="Copy STARTTLS port"
              >
                {copiedField === 'STARTTLS port' ? <Check className="h-3.5 w-3.5 text-[var(--color-success)]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 p-3">
            <div className="text-[11px] text-[var(--color-text-muted)]">Implicit TLS Port</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <code className="font-mono text-xs font-medium text-[var(--color-text)]">
                  {cfg.implicitTlsPort}
                </code>
                <Badge tone="brand">SMTPS / SSL</Badge>
              </div>
              <button
                type="button"
                onClick={() => void copyText('TLS port', String(cfg.implicitTlsPort))}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                title="Copy Implicit TLS port"
              >
                {copiedField === 'TLS port' ? <Check className="h-3.5 w-3.5 text-[var(--color-success)]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 p-3">
            <div className="text-[11px] text-[var(--color-text-muted)]">Authentication &amp; TLS</div>
            <div className="mt-1 text-xs font-medium text-[var(--color-text)]">
              {cfg.authRequired ? cfg.authMethods.join(' / ') : 'Optional'} • TLS Required
            </div>
          </div>
        </div>

        <ul className="mt-3 space-y-1 text-[11px] text-[var(--color-text-muted)]">
          {cfg.notes.map((n) => (
            <li key={n}>• {n}</li>
          ))}
        </ul>
      </Card>

      {/* SMTP Credentials Table */}
      <Card className="p-4">
        <h3 className="text-sm font-semibold text-[var(--color-text)]">SMTP Credentials</h3>
        <div className="mt-3">
          {isLoading ? (
            <div className="py-10 text-center text-xs text-[var(--color-text-muted)]">
              Loading SMTP credentials...
            </div>
          ) : credentials.length === 0 ? (
            <EmptyState
              icon={<Server className="h-5 w-5" />}
              title="No SMTP credentials yet"
              description="Create domain-scoped SMTP credentials with Argon2id secrets to integrate existing frameworks, CMS tools, or backend services."
              action={
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Create SMTP Credential
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
                    <th className="py-2.5 pr-3">Name &amp; Domain</th>
                    <th className="py-2.5 px-3">Username</th>
                    <th className="py-2.5 px-3">Allowed Senders</th>
                    <th className="py-2.5 px-3">Environment</th>
                    <th className="py-2.5 px-3">Rate / Auth</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Last Used</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {credentials.map((cred) => {
                    const status = getCredentialLifecycleStatus(cred);
                    return (
                      <tr key={cred.id} className="hover:bg-[var(--color-surface-muted)]/50">
                        <td className="py-3 pr-3">
                          <div className="font-medium text-[var(--color-text)]">
                            {cred.name || cred.username}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {cred.domainName ?? 'Domain pattern scoped'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--color-text)]">
                            <span>{cred.username}</span>
                            <button
                              type="button"
                              onClick={() => void copyText('SMTP username', cred.username)}
                              className="text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text-muted)]">
                          {cred.allowedSenderPatterns.join(', ')}
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={cred.environment === 'test' ? 'warning' : 'brand'}>
                            {cred.environment === 'test' ? 'Test' : 'Production'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-[var(--color-text-muted)]">
                          <div>{cred.maxRatePerMin} msg/min</div>
                          {cred.failedAuthCount > 0 && (
                            <div className="text-[11px] text-[var(--color-danger)]">
                              {cred.failedAuthCount} failed auth{cred.failedAuthCount === 1 ? '' : 's'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            tone={
                              status === 'active'
                                ? 'success'
                                : status === 'expired'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {status === 'active'
                              ? 'Active'
                              : status === 'expired'
                                ? 'Expired'
                                : 'Revoked'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-[var(--color-text-muted)]">
                          {formatShortRelativeTime(cred.lastUsedAt)}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {status === 'active' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openTestModalFor(cred)}
                              >
                                <FlaskConical className="h-3.5 w-3.5" /> Test
                              </Button>
                            )}
                            {status !== 'revoked' && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Rotate SMTP password"
                                  onClick={() => setConfirmAction({ type: 'rotate', cred })}
                                >
                                  <RotateCw className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Revoke SMTP credential"
                                  onClick={() => setConfirmAction({ type: 'revoke', cred })}
                                >
                                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--color-danger)]" />
                                </Button>
                              </>
                            )}
                            {status === 'revoked' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Delete revoked SMTP credential"
                                onClick={() => setConfirmAction({ type: 'delete', cred })}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-[var(--color-danger)]" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {/* SMTP Setup Guides */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text)]">
              SMTP Client Configuration Guides
            </h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Copy working configurations using FastConnect&apos;s verified SMTP host and encryption settings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {credentials.length > 0 && (
              <select
                value={guideCred?.id ?? ''}
                onChange={(e) => setGuideCredId(e.target.value)}
                className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
              >
                {credentials.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.username} ({c.name || c.allowedSenderPatterns[0]})
                  </option>
                ))}
              </select>
            )}
            <div className="inline-flex rounded-md border border-[var(--color-border)] p-0.5">
              {(['starttls', 'tls'] as const).map((enc) => (
                <button
                  key={enc}
                  type="button"
                  onClick={() => setGuideEncryption(enc)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    guideEncryption === enc
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  {enc === 'starttls' ? `STARTTLS (${cfg.starttlsPort})` : `Implicit TLS (${cfg.implicitTlsPort})`}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2">
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['nodemailer', 'Node.js Nodemailer'],
                ['python', 'Python smtplib'],
                ['php', 'PHP PHPMailer'],
                ['java', 'Java Jakarta Mail'],
                ['laravel', 'Laravel Mail'],
                ['generic', 'Generic Client'],
              ] as const
            ).map(([langId, label]) => (
              <button
                key={langId}
                type="button"
                onClick={() => setGuideLang(langId)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  guideLang === langId
                    ? 'bg-[var(--color-brand-soft)] text-[var(--color-text)] border border-[var(--color-brand)]/40'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copyText('SMTP config snippet', guideSnippet)}
          >
            <Copy className="h-3.5 w-3.5" /> Copy Config
          </Button>
        </div>

        <pre className="overflow-x-auto rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3.5 font-mono text-xs leading-relaxed text-[var(--color-text)]">
          <code>{guideSnippet}</code>
        </pre>
      </Card>

      {/* SMTP Credential Creation Wizard */}
      <AppDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create Domain-Scoped SMTP Credential"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4 text-xs">
          {verifiedDomains.length === 0 ? (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
              You must verify at least one sending-enabled domain under <strong>Domains &amp; DNS</strong> before issuing SMTP credentials. Unverified or global <code className="font-mono">*</code> credentials are rejected server-side.
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Credential Name
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Production App SMTP"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Authorized Sending Domain
                  </label>
                  <select
                    value={selectedDomainId}
                    onChange={(e) => setSelectedDomainId(e.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                  >
                    {verifiedDomains.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.domainName} (Verified)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[var(--color-text)]">
                  Allowed Sender Pattern
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setSenderMode('domain_wildcard')}
                    className={`rounded-md border p-2.5 text-left cursor-pointer ${
                      senderMode === 'domain_wildcard'
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  >
                    <div className="font-medium text-[var(--color-text)]">
                      Domain Wildcard (<code className="font-mono">*@{selectedDomain?.domainName}</code>)
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                      Permits any local-part on <span className="font-mono">{selectedDomain?.domainName}</span>, while rejecting all other domains.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSenderMode('specific')}
                    className={`rounded-md border p-2.5 text-left cursor-pointer ${
                      senderMode === 'specific'
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  >
                    <div className="font-medium text-[var(--color-text)]">Specific Sender Address</div>
                    <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                      Restricts SMTP submission strictly to one mailbox/identity address.
                    </p>
                  </button>
                </div>

                {senderMode === 'specific' && selectedDomain && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <Input
                      value={specificLocalPart}
                      onChange={(e) => setSpecificLocalPart(e.target.value)}
                      placeholder="noreply"
                      className="max-w-[180px]"
                    />
                    <span className="font-mono text-xs text-[var(--color-text-muted)]">
                      @{selectedDomain.domainName}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Environment
                  </label>
                  <select
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value as CredentialEnvironment)}
                    className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                  >
                    <option value="production">Production</option>
                    <option value="test">Test</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Rate Limit (msg/min)
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    value={maxRatePerMin}
                    onChange={(e) => setMaxRatePerMin(Number(e.target.value) || 300)}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Expiration
                  </label>
                  <select
                    value={expiryPreset}
                    onChange={(e) => setExpiryPreset(e.target.value as typeof expiryPreset)}
                    className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                  >
                    <option value="never">No expiration</option>
                    <option value="30d">30 days</option>
                    <option value="90d">90 days</option>
                    <option value="365d">1 year</option>
                  </select>
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-3">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            {verifiedDomains.length > 0 && (
              <Button
                size="sm"
                disabled={createCred.isPending || computedPatterns.length === 0}
                onClick={() => createCred.mutate()}
              >
                {createCred.isPending ? 'Provisioning...' : 'Generate SMTP Credential'}
              </Button>
            )}
          </div>
        </div>
      </AppDialog>

      {/* Live Test SMTP Connection Modal */}
      <AppDialog
        open={testTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTestTarget(null);
            setTestResult(null);
          }
        }}
        title={`Test Live SMTP Connection (${testTarget?.username ?? ''})`}
        maxWidthClass="max-w-2xl"
      >
        {testTarget && (
          <div className="space-y-4 max-h-[78vh] overflow-y-auto pr-1 text-xs">
            <p className="text-[var(--color-text-muted)]">
              Connects from the FastConnect API to <code className="font-mono">{cfg.host}</code> over real TCP + TLS/STARTTLS, executes <code className="font-mono">AUTH PLAIN</code>, checks sender policy (<code className="font-mono">{testTarget.allowedSenderPatterns.join(', ')}</code>), and optionally queues a test email. Secrets are redacted from logs.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-[var(--color-text)]">
                  Encryption Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTestEncryption('starttls')}
                    className={`rounded-md border px-3 py-2 text-left cursor-pointer ${
                      testEncryption === 'starttls'
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  >
                    <div className="font-medium text-[var(--color-text)]">STARTTLS</div>
                    <div className="text-[11px] text-[var(--color-text-muted)]">
                      Port {cfg.starttlsPort}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTestEncryption('tls')}
                    className={`rounded-md border px-3 py-2 text-left cursor-pointer ${
                      testEncryption === 'tls'
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)]'
                    }`}
                  >
                    <div className="font-medium text-[var(--color-text)]">Implicit TLS</div>
                    <div className="text-[11px] text-[var(--color-text-muted)]">
                      Port {cfg.implicitTlsPort}
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--color-text)]">
                  SMTP Password
                </label>
                <Input
                  type="password"
                  value={testPassword}
                  onChange={(e) => setTestPassword(e.target.value)}
                  placeholder="Paste SMTP secret password"
                />
                {!ephemeralPasswords[testTarget.id] && (
                  <p className="mt-1 text-[10px] text-[var(--color-text-muted)]">
                    Passwords are hashed with Argon2id on creation. Paste the secret saved when created/rotated.
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-md border border-[var(--color-border)] p-3 space-y-2.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Sender Address (MAIL FROM)
                  </label>
                  <Input
                    value={testFromEmail}
                    onChange={(e) => setTestFromEmail(e.target.value)}
                    placeholder="noreply@yourdomain.com"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testSendRealEmail}
                      onChange={(e) => setTestSendRealEmail(e.target.checked)}
                      className="accent-[var(--color-brand)]"
                    />
                    <span>Also queue a live SMTP test email (RCPT + DATA)</span>
                  </label>
                </div>
              </div>

              {testSendRealEmail && (
                <div>
                  <label className="mb-1 block font-medium text-[var(--color-text)]">
                    Test Recipient Email
                  </label>
                  <Input
                    value={testRecipientEmail}
                    onChange={(e) => setTestRecipientEmail(e.target.value)}
                    placeholder="developer@example.net"
                  />
                </div>
              )}
            </div>

            {testResult && (
              <div className="space-y-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {testResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" />
                    ) : (
                      <XCircle className="h-4 w-4 text-[var(--color-danger)]" />
                    )}
                    <span className="font-semibold text-[var(--color-text)]">
                      {testResult.ok ? 'Connection & Authentication Passed' : 'Connection Test Failed'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                    <span>{testResult.durationMs}ms</span>
                    {testResult.tlsProtocol && (
                      <Badge tone="brand">
                        {testResult.tlsProtocol} ({testResult.tlsCipher})
                      </Badge>
                    )}
                  </div>
                </div>

                {testResult.errorMessage && (
                  <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-red-700 dark:text-red-300">
                    {testResult.errorMessage}
                  </div>
                )}

                <div className="space-y-1.5">
                  {testResult.steps.map((st) => (
                    <div
                      key={st.step}
                      className="flex items-start justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5"
                    >
                      <div>
                        <div className="font-medium text-[var(--color-text)]">{st.label}</div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">{st.detail}</div>
                      </div>
                      <Badge
                        tone={
                          st.status === 'passed'
                            ? 'success'
                            : st.status === 'failed'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {st.status}
                      </Badge>
                    </div>
                  ))}
                </div>

                <details className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                  <summary className="flex items-center gap-1.5 font-medium text-[var(--color-text)] cursor-pointer">
                    <Terminal className="h-3.5 w-3.5" /> Redacted SMTP Transcript
                  </summary>
                  <pre className="mt-2 max-h-40 overflow-auto font-mono text-[11px] text-[var(--color-text-muted)]">
                    {testResult.transcript.join('\n')}
                  </pre>
                </details>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-3">
              <Button variant="secondary" size="sm" onClick={() => setTestTarget(null)}>
                Close
              </Button>
              <Button
                size="sm"
                disabled={
                  runTest.isPending ||
                  testPassword.length === 0 ||
                  (testSendRealEmail && !testRecipientEmail.trim())
                }
                onClick={() => runTest.mutate()}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                {runTest.isPending ? 'Testing SMTP...' : 'Run Live Connection Test'}
              </Button>
            </div>
          </div>
        )}
      </AppDialog>

      {/* Confirm Rotate / Revoke / Delete */}
      <AppDialog
        open={confirmAction !== null}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={
          confirmAction?.type === 'rotate'
            ? 'Rotate SMTP Password?'
            : confirmAction?.type === 'delete'
              ? 'Delete SMTP Credential?'
              : 'Revoke SMTP Credential?'
        }
      >
        {confirmAction && (
          <div className="space-y-4 text-xs">
            <p className="text-[var(--color-text-muted)]">
              {confirmAction.type === 'rotate' &&
                `Rotating "${confirmAction.cred.username}" generates a new Argon2id password and invalidates the current password immediately.`}
              {confirmAction.type === 'revoke' &&
                `Revoking "${confirmAction.cred.username}" immediately stops all SMTP AUTH sessions for this credential.`}
              {confirmAction.type === 'delete' &&
                `Deleting revoked SMTP credential "${confirmAction.cred.username}" removes its record permanently.`}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                variant={confirmAction.type === 'rotate' ? 'primary' : 'danger'}
                size="sm"
                disabled={rotateCred.isPending || revokeCred.isPending}
                onClick={() => {
                  if (confirmAction.type === 'rotate') {
                    rotateCred.mutate(confirmAction.cred.id);
                  } else if (confirmAction.type === 'revoke') {
                    revokeCred.mutate({ id: confirmAction.cred.id, permanent: false });
                  } else {
                    revokeCred.mutate({ id: confirmAction.cred.id, permanent: true });
                  }
                }}
              >
                {confirmAction.type === 'rotate'
                  ? 'Confirm Rotate'
                  : confirmAction.type === 'revoke'
                    ? 'Revoke Credential'
                    : 'Delete Permanently'}
              </Button>
            </div>
          </div>
        )}
      </AppDialog>
    </div>
  );
}
