import { CheckCircle2, Lock, Mail, Server, ShieldCheck, Webhook } from 'lucide-react';

export function HeroConsoleVisual() {
  return (
    <div
      className="min-w-0 rounded-2xl border border-slate-200 bg-slate-950 p-4 text-slate-100 shadow-2xl sm:p-6"
      role="img"
      aria-label="FastConnect email delivery architecture showing REST API submission, Rust MTA DKIM signing, and SMTP 250 OK delivery activity"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          <span className="font-mono text-slate-200">fastconnect.in • v1 Pipeline</span>
        </div>
        <span className="rounded bg-blue-500/15 px-2 py-0.5 font-mono text-[11px] text-blue-300">
          TLS 1.3 + 2048-bit DKIM
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/90 p-3.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-mono font-medium text-blue-300">POST /v1/emails</span>
            <span>HTTP 202</span>
          </div>
          <pre className="mt-2.5 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-300">
{`{
  "from": "auth@acme.com",
  "to": ["alex@example.net"],
  "subject": "Verify login",
  "idempotencyKey": "otp-908"
}`}
          </pre>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/90 p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Pipeline Stage Trace</div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5">
              <span className="flex items-center gap-1.5 text-slate-200">
                <Lock className="h-3.5 w-3.5 text-blue-400" /> SHA-256 Key &amp; Domain Check
              </span>
              <span className="font-mono text-[11px] text-emerald-400">PASS</span>
            </div>
            <div className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5">
              <span className="flex items-center gap-1.5 text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-400" /> Rust MTA DKIM-Signature
              </span>
              <span className="font-mono text-[11px] text-emerald-400">RSA-2048</span>
            </div>
            <div className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5">
              <span className="flex items-center gap-1.5 text-slate-200">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Remote MX Handoff
              </span>
              <span className="font-mono text-[11px] text-emerald-400">250 2.0.0</span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 text-[11px] text-slate-300">
        <span className="flex items-center gap-1.5">
          <Server className="h-3.5 w-3.5 text-blue-400" />
          SMTP Relay: <code className="font-mono text-white">mx1.fastconnect.in:587</code>
        </span>
        <span className="flex items-center gap-1.5">
          <Webhook className="h-3.5 w-3.5 text-amber-400" />
          Signed Event: <code className="font-mono text-slate-200">X-MailForge-Signature</code>
        </span>
      </div>
    </div>
  );
}

export function DeliveryArchitectureDiagram() {
  const stages = [
    {
      step: '01',
      title: 'Ingress (REST API or SMTP)',
      detail: 'Authenticated Bearer keys (mk_live_* / mk_test_*) or STARTTLS 587 / Implicit TLS 465 with Argon2id.',
      icon: Mail,
    },
    {
      step: '02',
      title: 'Policy & Quota Guard',
      detail: 'Enforces verified domain ownership, sender pattern match, suppression filtering & daily/monthly limits.',
      icon: Lock,
    },
    {
      step: '03',
      title: 'Rust MTA & Fail-Closed DKIM',
      detail: 'Durable RabbitMQ outbox dispatch + versioned KEK ring signs MIME with 2048-bit RSA DKIM before remote delivery.',
      icon: ShieldCheck,
    },
    {
      step: '04',
      title: 'Observability & Webhooks',
      detail: 'Records SMTP codes (250 OK / 4xx / 5xx), auto-suppresses hard bounces, and pushes HMAC-signed webhooks.',
      icon: Webhook,
    },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {stages.map((s) => {
        const Icon = s.icon;
        return (
          <div
            key={s.step}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <Icon className="h-4 w-4" />
              </div>
              <span className="font-mono text-xs font-semibold text-slate-400">{s.step}</span>
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900">{s.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{s.detail}</p>
          </div>
        );
      })}
    </div>
  );
}

export function MarketingWorkspacePreview() {
  return (
    <div
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      role="img"
      aria-label="FastConnect Marketing & Audience workspace preview illustrating single audience subscribers, dynamic segments, broadcasts, and automations"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <div className="text-xs font-semibold text-slate-900">Marketing &amp; Audience Hub</div>
          <div className="text-[11px] text-slate-500">Single normalized contact store • Zero duplicate contacts</div>
        </div>
        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
          Synced Tags &amp; Segments
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="font-semibold text-slate-900">Normalized Audience &amp; Tags</div>
          <p className="mt-1 text-[11px] text-slate-600">
            Store each subscriber once with custom fields, consent provenance, suppressions, and centrally managed tag IDs.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="font-semibold text-slate-900">Broadcast Composer &amp; Autosave</div>
          <p className="mt-1 text-[11px] text-slate-600">
            Full-width editor with debounced autosave, optimistic concurrency locks, block templates, and isolated test sends.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="font-semibold text-slate-900">Sequences &amp; Automations</div>
          <p className="mt-1 text-[11px] text-slate-600">
            Multi-step timed drip sequences, tag/form triggers, condition branching, and authorized sender identity checks.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="font-semibold text-slate-900">Forms &amp; Hosted Reply Routing</div>
          <p className="mt-1 text-[11px] text-slate-600">
            Embeddable signup forms &amp; landing pages connected cleanly with FastConnect Webmail reply mailboxes.
          </p>
        </div>
      </div>
    </div>
  );
}

export function DeliverabilityShieldDiagram() {
  const checks = [
    {
      name: 'Domain Ownership TXT',
      record: '_mailplat-verify.yourdomain.com',
      behavior: 'Required before transactional API, SMTP relay, or broadcast dispatch.',
    },
    {
      name: 'SPF Evaluation',
      record: 'v=spf1 ip4:... -all',
      behavior: 'Recursive lookup diagnostics flagging >10 lookup RFC 7208 limits and duplicate records.',
    },
    {
      name: 'Fail-Closed 2048-bit DKIM',
      record: 'mp1._domainkey.yourdomain.com',
      behavior: 'Encrypted in PG via versioned AES-256-GCM KEK ring; Rust MTA refuses unsigned fallback.',
    },
    {
      name: 'DMARC & Custom Return-Path',
      record: '_dmarc.yourdomain.com',
      behavior: 'Supports none/quarantine/reject monitoring plus aligned VERP bounce subdomains.',
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
        <span className="text-xs font-semibold text-slate-900">
          DNS Authentication &amp; Alignment Controls
        </span>
        <span className="font-mono text-[11px] text-emerald-700">Fail-Closed Signing</span>
      </div>
      <div className="space-y-2.5">
        {checks.map((c) => (
          <div
            key={c.name}
            className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">{c.name}</span>
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-blue-700 border border-slate-200">
                {c.record}
              </code>
            </div>
            <p className="mt-1 text-[11px] text-slate-600">{c.behavior}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
