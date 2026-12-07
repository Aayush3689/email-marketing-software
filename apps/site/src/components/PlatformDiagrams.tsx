import {
  CheckCircle2,
  Lock,
  Mail,
  Server,
  ShieldCheck,
  Sparkles,
  Tag,
  Webhook,
  Workflow,
} from 'lucide-react';
import { useState } from 'react';
import { CornerBrackets, Reveal } from './MotionPrimitives.js';

const HERO_STAGES = [
  {
    key: 'ingest',
    label: '01 Ingest',
    title: 'SHA-256 Key & Policy Check',
    code: 'HTTP 202 ACCEPTED',
    detail: 'Verified domain ownership + IP CIDR allowlist + suppression guard passed.',
    tone: 'emerald',
  },
  {
    key: 'outbox',
    label: '02 Outbox',
    title: 'Transactional Outbox & AMQP',
    code: 'mail.outbound.transactional',
    detail: 'Persisted atomically in PostgreSQL and routed cleanly on RabbitMQ.',
    tone: 'emerald',
  },
  {
    key: 'dkim',
    label: '03 Sign',
    title: 'Rust MTA Fail-Closed DKIM',
    code: 'RSA-2048 // KEK v2',
    detail: 'Signed in crates/dkim without fallback to unsigned mail.',
    tone: 'amber',
  },
  {
    key: 'mx',
    label: '04 Handoff',
    title: 'Remote MX SMTP Response',
    code: '250 2.0.0 OK',
    detail: 'Logged remote MX IP, negotiated TLS cipher & signed webhook event.',
    tone: 'emerald',
  },
] as const;

export function HeroConsoleVisual() {
  const [activeStage, setActiveStage] = useState<number>(3);
  const current = HERO_STAGES[activeStage] ?? HERO_STAGES[3];

  return (
    <div className="relative min-w-0 lg:py-4">
      {/* Soft emerald ambient aura behind frame */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-4 rounded-3xl bg-gradient-to-tr from-emerald-500/15 via-transparent to-amber-500/10 blur-2xl"
      />

      {/* Main obsidian architectural console frame */}
      <div
        className="relative min-w-0 rounded-2xl border border-white/15 bg-[#0D1412]/95 p-4 text-slate-100 shadow-2xl backdrop-blur sm:p-6"
        role="region"
        aria-label="Interactive FastConnect delivery trace showcase"
      >
        <CornerBrackets dark />

        {/* Window bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#2DD4A0]" />
            <span className="font-mono text-slate-200">fastconnect.in // pipeline_trace</span>
          </div>
          <span className="rounded border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
            TLS 1.3 + FAIL-CLOSED DKIM
          </span>
        </div>

        {/* Interactive pipeline step selector */}
        <div className="mt-3.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {HERO_STAGES.map((st, idx) => (
            <button
              key={st.key}
              type="button"
              onClick={() => setActiveStage(idx)}
              className={`rounded-md border px-2.5 py-1.5 text-left font-mono text-[10px] transition-all cursor-pointer ${
                activeStage === idx
                  ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-200 shadow-xs'
                  : 'border-white/10 bg-white/3 text-slate-400 hover:border-white/25 hover:text-slate-200'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {/* Two-panel technical viewport */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-white/10 bg-[#080C0B] p-3.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
              <span className="font-semibold text-emerald-300">POST /v1/emails</span>
              <span className="text-amber-300">202 ACCEPTED</span>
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

          <div className="flex min-w-0 flex-col justify-between rounded-xl border border-white/10 bg-[#080C0B] p-3.5">
            <div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-mono text-slate-400">Active Stage Inspector</span>
                <span className="font-mono text-emerald-400">{current.code}</span>
              </div>
              <div className="mt-2 text-sm font-semibold text-white">{current.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{current.detail}</p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 font-mono text-[10px] text-slate-400">
              <span>W3C traceparent</span>
              <span className="text-emerald-300">98a4f2c1...7b02</span>
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#080C0B] px-3.5 py-2.5 font-mono text-[11px] text-slate-300">
          <span className="flex items-center gap-1.5">
            <Server className="h-3.5 w-3.5 text-emerald-400" />
            Relay: <span className="text-white">mx1.fastconnect.in:587</span>
          </span>
          <span className="flex items-center gap-1.5">
            <Webhook className="h-3.5 w-3.5 text-amber-400" />
            Webhook: <span className="text-amber-200">X-MailForge-Signature</span>
          </span>
        </div>
      </div>

      {/* Floating layered status cards inspired by Kit */}
      <div className="pointer-events-none mt-3 flex flex-wrap justify-between gap-2 lg:mt-0">
        <div className="animate-float-gentle rounded-xl border border-white/15 bg-[#12201C] px-3.5 py-2 text-xs text-white shadow-xl lg:absolute lg:-bottom-4 lg:-left-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono text-[11px] font-medium text-emerald-200">
              Remote MX: 250 2.0.0 OK
            </span>
          </div>
        </div>
        <div className="animate-float-delayed rounded-xl border border-amber-400/30 bg-[#1B1912] px-3.5 py-2 text-xs text-white shadow-xl lg:absolute lg:-top-3 lg:-right-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            <span className="font-mono text-[11px] font-medium text-amber-200">
              DKIM rsa-sha256 Signed
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DeliveryArchitectureDiagram() {
  const stages = [
    {
      step: '01',
      title: 'Ingress (REST API or SMTP)',
      detail:
        'Authenticated Bearer keys (mk_live_* / mk_test_*) or STARTTLS 587 / Implicit TLS 465 with Argon2id.',
      icon: Mail,
    },
    {
      step: '02',
      title: 'Policy & Quota Guard',
      detail:
        'Enforces verified domain ownership, sender pattern match, suppression filtering & daily/monthly limits.',
      icon: Lock,
    },
    {
      step: '03',
      title: 'Rust MTA & Fail-Closed DKIM',
      detail:
        'Durable RabbitMQ outbox dispatch + versioned KEK ring signs MIME with 2048-bit RSA DKIM before remote delivery.',
      icon: ShieldCheck,
    },
    {
      step: '04',
      title: 'Observability & Webhooks',
      detail:
        'Records SMTP codes (250 OK / 4xx / 5xx), auto-suppresses hard bounces, and pushes HMAC-signed webhooks.',
      icon: Webhook,
    },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {stages.map((s, idx) => {
        const Icon = s.icon;
        return (
          <Reveal key={s.step} delayMs={idx * 70}>
            <div className="group relative h-full overflow-hidden rounded-xl border border-[#111816]/12 bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:border-[#0D5C4B]/45 hover:shadow-lg">
              {/* Architectural giant background step number */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-3 right-3 select-none font-mono text-6xl font-extrabold text-[#111816]/[0.04] transition-colors group-hover:text-[#0D5C4B]/[0.08]"
              >
                {s.step}
              </span>
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#0D5C4B]/15 bg-[#E4F3ED] text-[#0D5C4B] transition-colors group-hover:bg-[#0D5C4B] group-hover:text-white">
                  <Icon className="h-4 w-4" />
                </div>
                <span className="font-mono text-xs font-semibold text-[#5C6662]">
                  STAGE {s.step}
                </span>
              </div>
              <h3 className="mt-5 text-base font-bold text-[#111816]">{s.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#4A5551]">{s.detail}</p>
            </div>
          </Reveal>
        );
      })}
    </div>
  );
}

export function MarketingWorkspacePreview() {
  return (
    <div className="relative">
      {/* Dark textured forest matte container inspired by Kit showcases */}
      <div
        className="bg-forest-matte relative overflow-hidden rounded-3xl border border-white/10 p-5 shadow-2xl sm:p-7"
        role="img"
        aria-label="FastConnect Marketing & Audience workspace preview illustrating single normalized subscribers, centralized tags, broadcasts, and automations"
      >
        <div
          aria-hidden="true"
          className="bg-dot-matrix pointer-events-none absolute inset-0 opacity-25"
        />

        {/* Primary inner application window */}
        <div className="relative rounded-2xl border border-white/15 bg-white p-4 text-[#111816] shadow-xl sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3">
            <div>
              <div className="text-xs font-bold text-[#111816]">Audience &amp; Campaign CRM</div>
              <div className="text-[11px] text-[#5C6662]">
                Single normalized contact row • Zero duplicate subscribers
              </div>
            </div>
            <span className="rounded-full bg-[#E4F3ED] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0D5C4B]">
              SYNCED TAG IDs
            </span>
          </div>

          <div className="mt-4 space-y-2.5 text-xs">
            {[
              {
                email: 'maya.patel@northstar.dev',
                tags: ['product-updates', 'trial-active'],
                state: 'Confirmed',
              },
              {
                email: 'liam.chen@acmelabs.io',
                tags: ['changelog', 'vip-customer'],
                state: 'Confirmed',
              },
            ].map((row) => (
              <div
                key={row.email}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200/80 bg-[#FAF8F4] px-3 py-2.5"
              >
                <div>
                  <div className="font-mono text-[11px] font-semibold text-[#111816]">
                    {row.email}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {row.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#4A5551] border border-stone-200"
                      >
                        <Tag className="h-2.5 w-2.5 text-[#0D5C4B]" />
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  {row.state}
                </span>
              </div>
            ))}
          </div>

          {/* Embedded feature cells */}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 text-xs">
            <div className="rounded-lg border border-stone-200 bg-[#F7F4EC] p-3">
              <div className="font-semibold text-[#111816]">Broadcast Composer</div>
              <p className="mt-0.5 text-[11px] text-[#5C6662]">
                Debounced autosave, conflict locks &amp; isolated test sends.
              </p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-[#F7F4EC] p-3">
              <div className="font-semibold text-[#111816]">Webmail Reply Routing</div>
              <p className="mt-0.5 text-[11px] text-[#5C6662]">
                Subscriber replies flow straight into hosted Dovecot mailboxes.
              </p>
            </div>
          </div>
        </div>

        {/* Layered floating automation card inspired by Kit Subscriber Signals */}
        <div className="relative mt-4 grid gap-3 sm:grid-cols-2">
          <div className="animate-float-gentle rounded-xl border border-emerald-400/30 bg-[#0D1A16]/95 p-3.5 text-white shadow-xl backdrop-blur">
            <div className="flex items-center gap-2 font-mono text-[10px] text-emerald-300">
              <Workflow className="h-3.5 w-3.5" /> AUTOMATION TRIGGER
            </div>
            <div className="mt-1.5 text-xs font-semibold">
              Form signup → Tag added → Drip Step 1
            </div>
          </div>
          <div className="animate-float-delayed rounded-xl border border-amber-400/30 bg-[#1B1710]/95 p-3.5 text-white shadow-xl backdrop-blur">
            <div className="flex items-center gap-2 font-mono text-[10px] text-amber-300">
              <Sparkles className="h-3.5 w-3.5" /> HYGIENE &amp; COMPLIANCE
            </div>
            <div className="mt-1.5 text-xs font-semibold">
              RFC 8058 One-Click Unsubscribe Active
            </div>
          </div>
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
      status: 'ENFORCED',
      behavior: 'Required before transactional API, SMTP relay, or broadcast dispatch.',
    },
    {
      name: 'SPF Evaluation',
      record: 'v=spf1 ip4:... -all',
      status: 'RFC 7208',
      behavior:
        'Recursive lookup diagnostics flagging >10 lookup RFC 7208 limits and duplicate records.',
    },
    {
      name: 'Fail-Closed 2048-bit DKIM',
      record: 'mp1._domainkey.yourdomain.com',
      status: 'KEK RING',
      behavior:
        'Encrypted in PG via versioned AES-256-GCM KEK ring; Rust MTA refuses unsigned fallback.',
    },
    {
      name: 'DMARC & Custom Return-Path',
      record: '_dmarc.yourdomain.com',
      status: 'ALIGNED',
      behavior:
        'Supports none/quarantine/reject monitoring plus aligned VERP bounce subdomains.',
    },
  ];

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#111816]/12 bg-[#0D1412] p-5 text-white shadow-xl sm:p-6">
      <CornerBrackets dark />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
        <span className="font-mono text-xs font-semibold text-white">
          DNS Authentication &amp; Alignment Controls
        </span>
        <span className="rounded bg-emerald-400/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
          FAIL-CLOSED POLICY
        </span>
      </div>
      <div className="space-y-3">
        {checks.map((c) => (
          <div
            key={c.name}
            className="rounded-xl border border-white/10 bg-[#080C0B] p-3.5 text-xs transition-colors hover:border-emerald-400/35"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-white">{c.name}</span>
              <span className="rounded border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                {c.status}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-amber-300">{c.record}</div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{c.behavior}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
