import type { ApiKeySummary, SenderIdentityItem } from '@mail/shared-types';
import { Badge, Button, Card, Input } from '@mail/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Send,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api, type DomainItem } from '../../lib/api.js';
import {
  buildApiSendSnippet,
  type ApiSnippetLanguage,
} from './developerHelpers.js';

const LANG_OPTIONS: ReadonlyArray<{ id: ApiSnippetLanguage; label: string }> = [
  { id: 'curl', label: 'cURL' },
  { id: 'node', label: 'Node.js' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'php', label: 'PHP' },
  { id: 'go', label: 'Go' },
  { id: 'java', label: 'Java' },
];

interface DocTopic {
  id: string;
  title: string;
  summary: string;
  details: string[];
  codeTitle?: string;
  code?: string;
}

function buildReferenceTopics(apiBaseUrl: string): DocTopic[] {
  const base = apiBaseUrl.replace(/\/+$/, '');
  return [
    {
      id: 'authentication',
      title: 'Authentication',
      summary: 'Authenticate every REST API request using a Bearer API key.',
      details: [
        'Pass Authorization: Bearer <mk_live_... | mk_test_...> over HTTPS.',
        'Production keys carry the mk_live_ prefix; test keys carry mk_test_. Only a SHA-256 hash is stored server-side.',
        'Keys may be restricted by scope (e.g. emails:send, activity:read, analytics:read, domains:read, webhooks:manage, campaigns:send), allowed sending domains, IPv4 CIDR allowlist, and expiration date.',
      ],
      codeTitle: 'Authentication Header',
      code: `Authorization: Bearer mk_live_your_secret_here`,
    },
    {
      id: 'first-email',
      title: 'Sending Your First Email',
      summary: 'Submit transactional messages via POST /v1/emails after verifying at least one sending domain.',
      details: [
        'Your organization must own and verify the domain matching the From header domain.',
        'The domain must have sendingEnabled=true and must not be suspended.',
        'If your API key specifies allowedDomains, the sender domain must also be listed on that key.',
      ],
    },
    {
      id: 'request-format',
      title: 'Request Format',
      summary: 'Canonical JSON payload accepted by POST /v1/emails.',
      details: [
        'from (required): Verified sender address (e.g. "noreply@yourdomain.com").',
        'to (required, 1-50 recipients), cc (optional, max 50), bcc (optional, max 50).',
        'domainId / senderIdentityId (optional): Explicitly pin the sending domain or authorized Sender Identity.',
        'subject (required, <= 998 chars, no CR/LF), html and/or text (at least one required, max 2 MB each).',
        'attachments (optional, max 10 items, <= 10 MiB decoded total), headers (optional custom headers), idempotencyKey (optional, 8-128 chars).',
      ],
      codeTitle: `POST ${base}/v1/emails Request Schema`,
      code: `{
  "from": "noreply@yourdomain.com",
  "to": ["recipient@example.net"],
  "replyTo": "support@yourdomain.com",
  "subject": "Welcome to Acme",
  "html": "<h1>Welcome</h1><p>Your account is ready.</p>",
  "text": "Welcome - Your account is ready.",
  "idempotencyKey": "welcome-user-42"
}`,
    },
    {
      id: 'response-format',
      title: 'Response Format',
      summary: 'Accepted requests return HTTP 202 Accepted synchronously with tracking IDs.',
      details: [
        'HTTP status 202 indicates FastConnect validated the key, verified domain readiness, filtered suppressions, wrote the RFC 5322 MIME payload, and committed the outbox job.',
        'x-trace-id header and JSON traceId match W3C traceparent propagated into delivery telemetry.',
      ],
      codeTitle: '202 Accepted Response',
      code: `{
  "id": "0193a8f4-21bc-7c90-a110-4b02f1b30219",
  "status": "queued",
  "recipientCount": 1,
  "deduplicated": false,
  "traceId": "9f2a4b6d8e1c3f5a7b9d0e2f4a6c8e01"
}`,
    },
    {
      id: 'error-codes',
      title: 'Error Codes',
      summary: 'Structured error envelope { error: { code, message, details?, requestId } }.',
      details: [
        '401 UNAUTHORIZED / INVALID_API_KEY / API_KEY_EXPIRED: Missing, malformed, revoked, or expired key.',
        '403 INSUFFICIENT_SCOPE: Key does not include the required permission scope.',
        '403 IP_NOT_ALLOWED / DOMAIN_NOT_ALLOWED_FOR_KEY / DOMAIN_UNVERIFIED / SENDER_IDENTITY_INACTIVE: Policy or domain readiness check failed.',
        '422 ALL_RECIPIENTS_SUPPRESSED: Every recipient was on the organization suppression list.',
        '429 RATE_LIMIT_EXCEEDED / DAILY_QUOTA_EXCEEDED / MONTHLY_QUOTA_EXCEEDED: Per-key RPM or organization quota exceeded.',
      ],
    },
    {
      id: 'idempotency',
      title: 'Idempotency',
      summary: 'Prevent duplicate deliveries across network retries.',
      details: [
        'Include idempotencyKey (8-128 characters) in POST /v1/emails.',
        'PostgreSQL enforces a partial unique index on (organization_id, idempotency_key).',
        'Replayed requests with the same key return HTTP 202 with deduplicated: true and the original messageId.',
      ],
    },
    {
      id: 'rate-limits',
      title: 'Rate Limits & Quotas',
      summary: 'Per-credential sliding-window throttling and organization daily/monthly caps.',
      details: [
        'Every API key request returns X-RateLimit-Limit, X-RateLimit-Remaining, and X-RateLimit-Reset (Unix epoch seconds).',
        'Default API key rate is 600 req/min (configurable 10-60,000 req/min); SMTP default is 300 msg/min (1-10,000/min).',
        'Daily and monthly organization send quotas are enforced atomically in PostgreSQL and the Rust MTA.',
      ],
    },
    {
      id: 'attachments',
      title: 'Attachments',
      summary: 'Send up to 10 base64-encoded MIME attachments per email.',
      details: [
        'Provide attachments: [{ filename, contentType, contentBase64, contentId? }].',
        'Maximum 10 attachments and 10 MiB total decoded payload (16 MiB Express JSON body cap).',
        'FastConnect builds RFC 5322 multipart/mixed + multipart/alternative MIME automatically with CRLF header sanitization.',
      ],
    },
    {
      id: 'html-and-text',
      title: 'HTML & Plain-Text Email',
      summary: 'Include both html and text parts for maximum client compatibility and deliverability.',
      details: [
        'Supplying both html and text builds a standards-compliant multipart/alternative MIME entity.',
        'Protected transport headers (From, To, Cc, Bcc, Subject, Date, Message-ID, MIME-Version, Content-Type, DKIM-Signature, Authentication-Results, Received, Return-Path) are ignored from custom headers to protect authentication integrity.',
      ],
    },
    {
      id: 'sender-verification',
      title: 'Sender Verification',
      summary: 'Enforce organization-owned domains and authorized Sender Identities.',
      details: [
        'Every transactional or SMTP sender domain must be verified under Domains & DNS.',
        'Optionally pass senderIdentityId from Marketing & Audience -> Sender Identities to bind display name, From, Reply-To, and return-path validation centrally.',
      ],
    },
    {
      id: 'domain-requirements',
      title: 'Domain Requirements',
      summary: 'Fail-closed DKIM signing, SPF alignment, and DMARC verification.',
      details: [
        'Before live delivery, publish Ownership TXT, SPF TXT, 2048-bit DKIM TXT, and DMARC TXT records.',
        'FastConnect mail-engine refuses to downgrade to unsigned email if a domain lacks an active DKIM key under dk_policy=required.',
      ],
    },
    {
      id: 'message-tracking',
      title: 'Message Tracking & Lifecycle',
      summary: 'Understand exact delivery state transitions and SMTP honesty semantics.',
      details: [
        'States: queued -> accepted_mta -> processing -> remote_accepted (250 OK) | deferred (4xx) | bounced (5xx) | rejected.',
        'Important: "Remote Server Accepted (250 OK)" confirms the destination MX server accepted DATA over SMTP; inbox vs. spam folder placement depends on recipient provider filtering and cannot be inferred solely from SMTP 250 OK.',
      ],
    },
    {
      id: 'webhooks',
      title: 'Webhooks',
      summary: 'Receive real-time HMAC-SHA256 signed event notifications.',
      details: [
        'Verify the X-MailForge-Signature header formatted as t=<unix_seconds>,v1=<hex_hmac>.',
        'Compute HMAC-SHA256 using your whsec_... signing secret over `${t}.${rawRequestBody}`.',
        'Production webhooks enforce HTTPS and pin resolved public DNS IPs to prevent SSRF/rebinding.',
      ],
      codeTitle: 'Node.js Signature Verification',
      code: `import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyFastConnectSignature(secret, header, rawBody) {
  const parts = Object.fromEntries(header.split(',').map((s) => s.split('=')));
  const expected = createHmac('sha256', secret).update(\`\${parts.t}.\${rawBody}\`).digest('hex');
  return timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
}`,
    },
    {
      id: 'troubleshooting',
      title: 'Troubleshooting',
      summary: 'Fast resolution steps for common API and SMTP integration issues.',
      details: [
        '403 DOMAIN_UNVERIFIED: Check Domains & DNS and confirm TXT verification has passed.',
        '403 DOMAIN_NOT_ALLOWED_FOR_KEY / SENDER_PATTERN_MISMATCH: Update the credential allowed domains/sender patterns or pick an authorized From address.',
        'SMTP Timeout / TLS Error: Use port 587 with STARTTLS (secure: false, requireTLS: true) or port 465 with Implicit TLS (secure: true); ensure outbound ports 587/465 are allowed by your host firewall.',
      ],
    },
  ];
}

export function QuickstartDocsSection({
  apiBaseUrl,
  domains,
  senderIdentities,
  apiKeys,
  preselectedApiKeySecret,
  preselectedApiKeyId,
  onInspectMessageTrace,
}: {
  apiBaseUrl: string;
  domains: DomainItem[];
  senderIdentities: SenderIdentityItem[];
  apiKeys: ApiKeySummary[];
  preselectedApiKeySecret?: string | null | undefined;
  preselectedApiKeyId?: string | null | undefined;
  onInspectMessageTrace: (messageId: string) => void;
}) {
  const queryClient = useQueryClient();
  const verifiedDomains = domains.filter(
    (d) => Boolean(d.ownershipVerifiedAt) && d.sendingEnabled && !d.isSuspended
  );

  const [selectedDomainId, setSelectedDomainId] = useState('');
  const [selectedFromEmail, setSelectedFromEmail] = useState('');
  const [selectedSenderIdentityId, setSelectedSenderIdentityId] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [subject, setSubject] = useState('Welcome to FastConnect');
  const [lang, setLang] = useState<ApiSnippetLanguage>('curl');
  const [copiedCode, setCopiedCode] = useState(false);

  const [lastSendResult, setLastSendResult] = useState<{
    id: string;
    status: string;
    recipientCount: number;
    deduplicated: boolean;
    traceId: string;
  } | null>(null);

  const docs = buildReferenceTopics(apiBaseUrl);
  const [activeDocId, setActiveDocId] = useState(docs[0]!.id);

  useEffect(() => {
    if (preselectedApiKeySecret) {
      setApiKeyInput(preselectedApiKeySecret);
    }
  }, [preselectedApiKeySecret]);

  useEffect(() => {
    if (!selectedDomainId && verifiedDomains[0]) {
      setSelectedDomainId(verifiedDomains[0].id);
    }
  }, [verifiedDomains, selectedDomainId]);

  const currentDomain = verifiedDomains.find((d) => d.id === selectedDomainId) ?? verifiedDomains[0] ?? null;
  const domainIdentities = currentDomain
    ? senderIdentities.filter(
        (s) => s.domainId === currentDomain.id && s.status === 'active'
      )
    : [];

  useEffect(() => {
    if (domainIdentities[0]) {
      setSelectedSenderIdentityId(domainIdentities[0].id);
      setSelectedFromEmail(domainIdentities[0].fromEmail);
    } else if (currentDomain) {
      setSelectedSenderIdentityId(null);
      setSelectedFromEmail(
        `${currentDomain.defaultSenderLocalPart || 'noreply'}@${currentDomain.domainName}`
      );
    } else {
      setSelectedSenderIdentityId(null);
      setSelectedFromEmail('noreply@yourdomain.com');
    }
  }, [currentDomain?.id, senderIdentities.length]);

  const sendTest = useMutation({
    mutationFn: () =>
      api.sendTransactionalWithApiKey(apiKeyInput, {
        from: selectedFromEmail.trim(),
        to: [recipientEmail.trim()],
        subject: subject.trim() || 'FastConnect API Test',
        html: `<h1>Hello from FastConnect</h1><p>This transactional test email was sent via <code>POST /v1/emails</code> from <strong>${selectedFromEmail.trim()}</strong>.</p>`,
        text: `Hello from FastConnect - sent via POST /v1/emails from ${selectedFromEmail.trim()}.`,
        ...(currentDomain?.id ? { domainId: currentDomain.id } : {}),
        ...(selectedSenderIdentityId ? { senderIdentityId: selectedSenderIdentityId } : {}),
      }),
    onSuccess: async (res) => {
      setLastSendResult(res);
      toast.success(`Email queued cleanly (ID: ${res.id.slice(0, 8)}...)`);
      await queryClient.invalidateQueries({ queryKey: ['developer-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['developer-activity'] });
      await queryClient.invalidateQueries({ queryKey: ['developer-usage'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Test send failed'),
  });

  const codeSnippet = buildApiSendSnippet(lang, {
    apiBaseUrl,
    apiKey: apiKeyInput.trim() || 'YOUR_FASTCONNECT_API_KEY',
    from: selectedFromEmail.trim() || 'noreply@yourdomain.com',
    to: recipientEmail.trim() || 'user@example.net',
    subject: subject.trim() || 'Welcome to FastConnect',
    html: '<h1>Welcome to FastConnect</h1>',
    text: 'Welcome to FastConnect',
    ...(currentDomain?.id ? { domainId: currentDomain.id } : {}),
  });

  const copySnippet = async () => {
    await navigator.clipboard.writeText(codeSnippet);
    setCopiedCode(true);
    toast.success('Copied integration code');
    setTimeout(() => setCopiedCode(false), 1600);
  };

  const activeDoc = docs.find((d) => d.id === activeDocId) ?? docs[0]!;
  const matchedKeyMeta = preselectedApiKeyId
    ? apiKeys.find((k) => k.id === preselectedApiKeyId)
    : undefined;

  return (
    <div className="space-y-5">
      {/* Domain & Sender Readiness Checklist */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text)]">
              Domain &amp; Sender Readiness Checklist
            </h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Live readiness evaluated from your organization&apos;s verified domains and authorized sender identities.
            </p>
          </div>
          <Link to="/domains" className="text-xs font-medium text-[var(--color-brand)] hover:underline">
            Manage Domains &amp; DNS →
          </Link>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-4 text-xs">
          <div className="flex items-center gap-2 rounded-md border border-[var(--color-border)] p-2.5">
            {domains.length > 0 ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--color-warning)]" />
            )}
            <div>
              <div className="font-medium text-[var(--color-text)]">Domain Added</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">{domains.length} registered</div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-[var(--color-border)] p-2.5">
            {verifiedDomains.length > 0 ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--color-warning)]" />
            )}
            <div>
              <div className="font-medium text-[var(--color-text)]">Verified &amp; Sending On</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">{verifiedDomains.length} ready</div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-[var(--color-border)] p-2.5">
            {currentDomain?.spfStatus === 'pass' && currentDomain?.dkimStatus === 'pass' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--color-warning)]" />
            )}
            <div>
              <div className="font-medium text-[var(--color-text)]">SPF &amp; DKIM</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                {currentDomain
                  ? `SPF: ${currentDomain.spfStatus ?? 'unknown'} • DKIM: ${currentDomain.dkimStatus ?? 'unknown'}`
                  : 'No domain selected'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-[var(--color-border)] p-2.5">
            {apiKeys.some((k) => !k.revokedAt) ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--color-warning)]" />
            )}
            <div>
              <div className="font-medium text-[var(--color-text)]">Active API Key</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                {apiKeys.filter((k) => !k.revokedAt).length} active
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Interactive 7-Step Quickstart Wizard */}
      <Card className="p-4 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text)]">
            Interactive API Quickstart Wizard
          </h3>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Configure your domain, sender address, and API key, copy the live snippet, send a real test email, and inspect its message trace.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">
              1. Verified Domain
            </label>
            <select
              value={currentDomain?.id ?? ''}
              onChange={(e) => setSelectedDomainId(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
            >
              {verifiedDomains.length === 0 ? (
                <option value="">No verified domains yet</option>
              ) : (
                verifiedDomains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.domainName}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">
              2. Authorized Sender
            </label>
            {domainIdentities.length > 0 ? (
              <select
                value={selectedSenderIdentityId ?? ''}
                onChange={(e) => {
                  const chosen = domainIdentities.find((s) => s.id === e.target.value);
                  setSelectedSenderIdentityId(chosen?.id ?? null);
                  if (chosen) setSelectedFromEmail(chosen.fromEmail);
                }}
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
              >
                {domainIdentities.map((id) => (
                  <option key={id.id} value={id.id}>
                    {id.fromEmail}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                value={selectedFromEmail}
                onChange={(e) => setSelectedFromEmail(e.target.value)}
                placeholder="noreply@yourdomain.com"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">
              3. API Key Secret
            </label>
            <Input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste mk_live_... or mk_test_..."
            />
            {matchedKeyMeta && preselectedApiKeySecret === apiKeyInput && (
              <div className="mt-1 flex items-center gap-1 text-[10px] text-[var(--color-success)]">
                <KeyRound className="h-3 w-3" /> Loaded key &quot;{matchedKeyMeta.name}&quot; in memory
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">
              4. Test Recipient &amp; Subject
            </label>
            <div className="flex gap-1.5">
              <Input
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="you@example.net"
              />
            </div>
          </div>
        </div>

        {/* Language tabs & live snippet */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2">
            <div className="flex flex-wrap gap-1">
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLang(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    lang === opt.id
                      ? 'bg-[var(--color-brand-soft)] text-[var(--color-text)] border border-[var(--color-brand)]/40'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void copySnippet()}>
                {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCode ? 'Copied' : '5. Copy Snippet'}
              </Button>
              <Button
                size="sm"
                disabled={
                  sendTest.isPending ||
                  !apiKeyInput.trim() ||
                  !recipientEmail.trim() ||
                  verifiedDomains.length === 0
                }
                onClick={() => sendTest.mutate()}
              >
                <Send className="h-3.5 w-3.5" />
                {sendTest.isPending ? 'Sending...' : '6. Send Test Email'}
              </Button>
            </div>
          </div>

          <pre className="overflow-x-auto rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3.5 font-mono text-xs leading-relaxed text-[var(--color-text)]">
            <code>{codeSnippet}</code>
          </pre>
        </div>

        {lastSendResult && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                7. Test Email Queued — HTTP 202 Accepted
              </div>
              <div className="font-mono text-[11px] text-[var(--color-text)]">
                messageId={lastSendResult.id} • status={lastSendResult.status} • traceId={lastSendResult.traceId}
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onInspectMessageTrace(lastSendResult.id)}
            >
              View Message Activity &amp; Trace →
            </Button>
          </div>
        )}
      </Card>

      {/* Complete Actionable Documentation Reference (14 Sections) */}
      <Card className="p-4">
        <div className="mb-3 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-[var(--color-brand)]" />
          <h3 className="text-sm font-semibold text-[var(--color-text)]">
            API &amp; Deliverability Reference Documentation
          </h3>
        </div>

        <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
          <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col lg:border-r lg:border-[var(--color-border)] lg:pr-3">
            {docs.map((topic) => (
              <button
                key={topic.id}
                type="button"
                onClick={() => setActiveDocId(topic.id)}
                className={`shrink-0 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                  activeDoc.id === topic.id
                    ? 'bg-[var(--color-surface-muted)] font-semibold text-[var(--color-text)]'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]/60 hover:text-[var(--color-text)]'
                }`}
              >
                {topic.title}
              </button>
            ))}
          </nav>

          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[var(--color-text)]">{activeDoc.title}</h4>
              <Badge>FastConnect v1 Contract</Badge>
            </div>
            <p className="text-[var(--color-text-muted)]">{activeDoc.summary}</p>
            <ul className="space-y-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3 text-[var(--color-text)]">
              {activeDoc.details.map((line) => (
                <li key={line}>• {line}</li>
              ))}
            </ul>
            {activeDoc.code && (
              <div>
                {activeDoc.codeTitle && (
                  <div className="mb-1 text-[11px] font-medium text-[var(--color-text-muted)]">
                    {activeDoc.codeTitle}
                  </div>
                )}
                <pre className="overflow-x-auto rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 font-mono text-xs text-[var(--color-text)]">
                  <code>{activeDoc.code}</code>
                </pre>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
