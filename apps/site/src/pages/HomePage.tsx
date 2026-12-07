import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  FileCode2,
  Globe,
  KeyRound,
  Mail,
  Megaphone,
  Server,
  ShieldCheck,
  Terminal,
  Webhook,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CornerBrackets, Reveal, SectionEyebrow } from '../components/MotionPrimitives.js';
import {
  DeliverabilityShieldDiagram,
  DeliveryArchitectureDiagram,
  HeroConsoleVisual,
  MarketingWorkspacePreview,
} from '../components/PlatformDiagrams.js';
import { SeoHead } from '../components/SeoHead.js';
import { PRICING_TIERS } from '../config/pricing.js';
import { getRegisterUrl } from '../config/siteConfig.js';

const MARQUEE_ITEMS = [
  'REST API // POST /v1/emails',
  'SMTP RELAY // STARTTLS 587 & TLS 465',
  '2048-BIT RSA DKIM // FAIL-CLOSED',
  'ARGON2ID SMTP CREDENTIALS',
  'HMAC-SHA256 WEBHOOKS',
  'W3C TRACEPARENT ATTRIBUTION',
  'NORMALIZED SUBSCRIBER CRM',
  'RFC 8058 ONE-CLICK UNSUBSCRIBE',
  'RUST MAIL ENGINE // UNSAFE FORBIDDEN',
] as const;

const PRODUCTS_GRID = [
  {
    title: 'Email API',
    to: '/products/email-api',
    description:
      'REST HTTP submission at /v1/emails with attachments, idempotency keys, SHA-256 scoped keys and IP allowlists.',
    icon: Code2,
  },
  {
    title: 'SMTP Relay',
    to: '/products/smtp-relay',
    description:
      'Submit email over port 587 (STARTTLS) or port 465 (Implicit TLS) with Argon2id auth and live connection testing.',
    icon: Server,
  },
  {
    title: 'Transactional Email',
    to: '/products/transactional-email',
    description:
      'Priority queue routing (mail.outbound.transactional), sender identity binding and per-message W3C trace IDs.',
    icon: Mail,
  },
  {
    title: 'Email Marketing',
    to: '/products/email-marketing',
    description:
      'Normalized subscriber CRM, centralized tag sync, dynamic segments, broadcasts, sequences, automations and forms.',
    icon: Megaphone,
  },
  {
    title: 'Email Templates',
    to: '/products/templates',
    description:
      'Versioned HTML and visual block templates with personalization tokens and fallback syntax.',
    icon: FileCode2,
  },
  {
    title: 'Email Analytics',
    to: '/products/analytics',
    description:
      'Track queued, MTA-accepted, remote MX 250 OK, deferred, bounced, opened and clicked events with CSV export.',
    icon: BarChart3,
  },
  {
    title: 'Webhooks & Events',
    to: '/products/webhooks',
    description:
      'Receive HMAC-SHA256 signed event notifications (X-MailForge-Signature) with SSRF protection and test triggers.',
    icon: Webhook,
  },
  {
    title: 'Domain Authentication',
    to: '/products/domain-authentication',
    description:
      'TXT ownership verification, SPF alignment checks, fail-closed 2048-bit DKIM signing and DMARC inspection.',
    icon: ShieldCheck,
  },
  {
    title: 'Email Activity & Tracking',
    to: '/products/analytics',
    description:
      'Searchable recipient logs, chronological event timelines and SMTP delivery attempt diagnostics.',
    icon: Activity,
  },
] as const;

const QUICKSTART_SNIPPETS = {
  curl: `curl -X POST "https://api.fastconnect.in/v1/emails" \\
  -H "Authorization: Bearer mk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "noreply@yourdomain.com",
    "to": ["recipient@example.net"],
    "subject": "Welcome to FastConnect",
    "html": "<h1>Welcome</h1><p>Sent via FastConnect REST API.</p>",
    "text": "Welcome - Sent via FastConnect REST API.",
    "idempotencyKey": "welcome-user-42"
  }'`,
  node: `const res = await fetch("https://api.fastconnect.in/v1/emails", {
  method: "POST",
  headers: {
    "Authorization": "Bearer mk_live_your_api_key",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    from: "noreply@yourdomain.com",
    to: ["recipient@example.net"],
    subject: "Welcome to FastConnect",
    html: "<h1>Welcome</h1><p>Sent via FastConnect REST API.</p>",
    text: "Welcome - Sent via FastConnect REST API.",
    idempotencyKey: "welcome-user-42",
  }),
});

// Returns 202 Accepted: { id, status: "queued", recipientCount, deduplicated, traceId }
const accepted = await res.json();`,
  smtp: `import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: "mx1.fastconnect.in",
  port: 587,
  secure: false,
  requireTLS: true,
  auth: {
    user: "smtp_your_username",
    pass: "your_smtp_password",
  },
});`,
} as const;

export function HomePage() {
  const [devTab, setDevTab] = useState<keyof typeof QUICKSTART_SNIPPETS>('curl');

  const orgJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'FastConnect',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    url: 'https://fastconnect.in',
    description:
      'Commercial SaaS email infrastructure, transactional REST API, authenticated SMTP relay, and email marketing platform.',
  };

  return (
    <>
      <SeoHead
        title="FastConnect — Email infrastructure built for speed, scale and deliverability"
        description="Send transactional emails via REST API or SMTP relay, authenticate domains with SPF/DKIM/DMARC, manage marketing campaigns, and trace delivery activity in one platform."
        canonicalPath="/"
        structuredData={orgJsonLd}
      />

      {/* Section 1: Obsidian Atmospheric Hero */}
      <section className="bg-obsidian-grid relative overflow-hidden border-b border-white/10 text-white">
        <div
          aria-hidden="true"
          className="bg-grain-overlay pointer-events-none absolute inset-0 opacity-[0.04]"
        />
        <div
          aria-hidden="true"
          className="bg-dot-matrix pointer-events-none absolute right-0 top-0 h-full w-1/2 opacity-25"
        />

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:px-8 lg:py-28">
          <Reveal className="space-y-7">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-1.5 font-mono text-[11px] font-medium text-emerald-300">
              <span>REST API</span>
              <span className="text-emerald-500" aria-hidden="true">•</span>
              <span>SMTP RELAY (587 / 465)</span>
              <span className="text-emerald-500" aria-hidden="true">•</span>
              <span>MARKETING &amp; WEBMAIL</span>
            </div>

            <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.06]">
              Email infrastructure engineered for speed, clarity, and{' '}
              <span className="font-serif text-[1.08em] font-normal italic text-emerald-300">
                deliverability.
              </span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Send transactional emails, power lifecycle campaigns, and govern domain authentication from one unified stack. Built on a TypeScript control plane and a Rust MTA engineered for fail-closed DKIM signing and honest SMTP telemetry.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <a
                href={getRegisterUrl()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2DD4A0] px-6 py-3.5 text-sm font-bold text-[#06130F] shadow-[0_0_24px_rgba(45,212,160,0.28)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#4EE5B6]"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#platform-products"
                className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white backdrop-blur transition-colors hover:border-white/35 hover:bg-white/10"
              >
                Explore the Platform
              </a>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-t border-white/10 pt-5 text-xs text-slate-300 sm:grid-cols-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Sandbox quota on signup</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>2048-bit DKIM fail-closed</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Real SMTP attempt logs</span>
              </div>
            </div>
          </Reveal>

          <Reveal delayMs={140} direction="right">
            <HeroConsoleVisual />
          </Reveal>
        </div>
      </section>

      {/* Section 2: Continuous Protocol & Capability Marquee */}
      <div className="marquee-wrapper overflow-hidden border-b border-[#111816]/10 bg-[#0D1412] py-3.5 text-xs">
        <div className="animate-marquee items-center gap-8 font-mono text-[11px] tracking-wider text-slate-300">
          {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, idx) => (
            <span key={`${item}-${idx}`} className="inline-flex shrink-0 items-center gap-3">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span>{item}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Section 3: Warm Paper Architectural Pipeline */}
      <section className="bg-paper-grid border-b border-[#111816]/10">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-24 lg:px-8">
          <Reveal className="max-w-2xl space-y-3">
            <SectionEyebrow code="ARCH // 01" label="Platform Architecture" />
            <h2 className="text-3xl font-extrabold tracking-tight text-[#111816] sm:text-4xl">
              Every layer from API ingestion to remote MX handoff,{' '}
              <span className="font-serif italic font-normal text-[#0D5C4B]">transparent.</span>
            </h2>
            <p className="text-sm leading-relaxed text-[#4A5551] sm:text-base">
              FastConnect avoids opaque black-box queues. Every request is authenticated, checked against verified domain ownership and suppression policies, persisted via transactional outbox, signed cleanly in Rust, and logged with exact SMTP diagnostics.
            </p>
          </Reveal>

          <div className="mt-12">
            <DeliveryArchitectureDiagram />
          </div>
        </div>
      </section>

      {/* Section 4: Crisp Alabaster Surface — Explore Our Products */}
      <section id="platform-products" className="border-b border-[#111816]/10 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-24 lg:px-8">
          <Reveal className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl space-y-3">
              <SectionEyebrow code="SUITE // 02" label="Explore Our Products" />
              <h2 className="text-3xl font-extrabold tracking-tight text-[#111816] sm:text-4xl">
                Infrastructure primitives and marketing workflows built together.
              </h2>
            </div>
            <Link
              to="/solutions"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D5C4B] transition-colors hover:text-[#094437]"
            >
              View use cases &amp; solutions
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCTS_GRID.map((prod, idx) => {
              const Icon = prod.icon;
              return (
                <Reveal key={prod.title} delayMs={(idx % 3) * 70}>
                  <Link
                    to={prod.to}
                    className="group flex h-full flex-col justify-between rounded-2xl border border-[#111816]/10 bg-[#FAF8F4] p-6 transition-all duration-300 hover:-translate-y-1 hover:border-[#0D5C4B]/40 hover:bg-white hover:shadow-lg"
                  >
                    <div>
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#0D5C4B]/15 bg-white text-[#0D5C4B] transition-colors group-hover:bg-[#0D5C4B] group-hover:text-white">
                        <Icon className="h-5 w-5" />
                      </div>
                      <h3 className="mt-5 text-base font-bold text-[#111816] transition-colors group-hover:text-[#0D5C4B]">
                        {prod.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#4A5551]">
                        {prod.description}
                      </p>
                    </div>
                    <div className="mt-5 inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#0D5C4B]">
                      <span>Explore {prod.title}</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                    </div>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Warm Paper Developer Experience */}
      <section className="bg-paper-grid border-b border-[#111816]/10">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <Reveal className="space-y-6">
              <SectionEyebrow code="DEV // 03" label="Developer Experience" />
              <h2 className="text-3xl font-extrabold tracking-tight text-[#111816] sm:text-4xl">
                From domain verification to first queued email in minutes.
              </h2>
              <p className="text-sm leading-relaxed text-[#4A5551] sm:text-base">
                FastConnect’s Developer Integration Center gives engineering teams least-privilege API keys, live STARTTLS/TLS SMTP connection testing, copy-ready SDK snippets, and chronological delivery traces.
              </p>

              <ol className="space-y-3 text-sm text-[#111816]">
                {[
                  {
                    step: '1. Create an API key or SMTP credential',
                    detail:
                      'Scope permissions (emails:send, activity:read), allowed sending domains, IP CIDR allowlists, and rate limits.',
                  },
                  {
                    step: '2. Integrate the REST API or SMTP Relay',
                    detail:
                      'Call POST /v1/emails with Bearer auth or connect via STARTTLS (port 587) / Implicit TLS (port 465).',
                  },
                  {
                    step: '3. Send your first test email',
                    detail:
                      'Verify end-to-end authentication, attachments and idempotency directly from the Quickstart Wizard.',
                  },
                  {
                    step: '4. Monitor live delivery activity',
                    detail:
                      'Inspect remote MX responses, SMTP enhanced codes and signed webhook deliveries.',
                  },
                ].map((item) => (
                  <li
                    key={item.step}
                    className="rounded-xl border border-[#111816]/10 bg-white/90 p-4 shadow-xs transition-colors hover:border-[#0D5C4B]/35"
                  >
                    <div className="font-bold text-[#111816]">{item.step}</div>
                    <div className="mt-1 text-xs leading-relaxed text-[#4A5551]">{item.detail}</div>
                  </li>
                ))}
              </ol>

              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  to="/docs/api"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0D5C4B] px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#094437]"
                >
                  Explore API Documentation
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/docs/smtp"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#111816]/15 bg-white px-5 py-2.5 text-sm font-semibold text-[#111816] transition-colors hover:bg-[#FAF8F4]"
                >
                  SMTP Setup Guides
                </Link>
              </div>
            </Reveal>

            <Reveal delayMs={120} direction="right" className="min-w-0">
              <div className="relative min-w-0 rounded-2xl border border-[#111816]/15 bg-[#090D0C] p-5 text-slate-100 shadow-2xl">
                <CornerBrackets dark />
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Terminal className="h-4 w-4 text-emerald-400" />
                    <span className="font-mono">FastConnect v1 Integration</span>
                  </div>
                  <div className="flex gap-1 rounded-lg border border-white/10 bg-white/5 p-0.5 text-xs">
                    {(
                      [
                        ['curl', 'cURL'],
                        ['node', 'Node.js'],
                        ['smtp', 'SMTP (587)'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDevTab(key)}
                        className={`rounded-md px-2.5 py-1 font-medium transition-all cursor-pointer ${
                          devTab === key
                            ? 'bg-[#2DD4A0] text-[#06130F] font-semibold'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <pre className="mt-4 overflow-x-auto font-mono text-xs leading-relaxed text-slate-200">
                  <code>{QUICKSTART_SNIPPETS[devTab]}</code>
                </pre>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 font-mono text-[11px] text-slate-400">
                  <span>Scopes: emails:send • campaigns:send • activity:read</span>
                  <Link
                    to="/docs/integrations"
                    className="font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    7 languages supported →
                  </Link>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Section 6: Crisp Alabaster — Traffic Architecture Separation */}
      <section className="border-b border-[#111816]/10 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-22 lg:px-8">
          <Reveal className="max-w-3xl space-y-3">
            <SectionEyebrow code="QUEUE // 04" label="Traffic Architecture" />
            <h2 className="text-3xl font-extrabold tracking-tight text-[#111816] sm:text-4xl">
              Clear separation between transactional and marketing workloads.
            </h2>
            <p className="text-sm leading-relaxed text-[#4A5551] sm:text-base">
              Password resets, receipts and security alerts have different urgency and unsubscribe rules than promotional newsletters. FastConnect routes them cleanly at the queue, credential and sender-identity level—while stating our infrastructure model transparently.
            </p>
          </Reveal>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <Reveal delayMs={40}>
              <div className="h-full rounded-2xl border border-[#0D5C4B]/20 bg-[#F7F4EC] p-7 transition-all hover:border-[#0D5C4B]/45 hover:shadow-md">
                <div className="inline-flex items-center gap-2 rounded-md border border-[#0D5C4B]/20 bg-[#E4F3ED] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0D5C4B]">
                  <KeyRound className="h-3.5 w-3.5" /> TRANSACTIONAL PATH
                </div>
                <h3 className="mt-4 text-lg font-bold text-[#111816]">
                  Priority queue &amp; scoped REST/SMTP credentials
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-[#4A5551]">
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0D5C4B]" />
                    <span>
                      Dispatched on <code className="font-mono text-xs text-[#111816]">mail.outbound.transactional</code> routing key via API or port 587/465 SMTP.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0D5C4B]" />
                    <span>
                      Idempotency keys prevent duplicate sends across retries without subscriber list bloat.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0D5C4B]" />
                    <span>
                      Credential attribution tracks message events by specific <code className="font-mono text-xs text-[#111816]">api_key_id</code> or <code className="font-mono text-xs text-[#111816]">smtp_credential_id</code>.
                    </span>
                  </li>
                </ul>
              </div>
            </Reveal>

            <Reveal delayMs={120}>
              <div className="h-full rounded-2xl border border-amber-700/20 bg-[#FAF6EE] p-7 transition-all hover:border-amber-700/45 hover:shadow-md">
                <div className="inline-flex items-center gap-2 rounded-md border border-amber-700/20 bg-amber-100/70 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-900">
                  <Megaphone className="h-3.5 w-3.5" /> MARKETING CAMPAIGNS PATH
                </div>
                <h3 className="mt-4 text-lg font-bold text-[#111816]">
                  Bulk queue, unsubscribe enforcement &amp; shared vs dedicated IP pools
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-[#4A5551]">
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Dispatched on <code className="font-mono text-xs text-[#111816]">mail.outbound.bulk</code> with RFC 8058 one-click unsubscribe and suppression enforcement.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Test broadcast emails route via transactional isolation with no campaign metrics pollution.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Standard organizations use shared outbound MTA pools (mail-engine); dedicated IP pool isolation is available when assigned via Scale or Enterprise configurations.
                    </span>
                  </li>
                </ul>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Section 7: Warm Paper — Deliverability & Domain Reputation */}
      <section className="bg-paper-grid border-b border-[#111816]/10">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <Reveal direction="left">
              <DeliverabilityShieldDiagram />
            </Reveal>
            <Reveal delayMs={100} className="space-y-5">
              <SectionEyebrow code="TRUST // 05" label="Deliverability & Reputation" />
              <h2 className="text-3xl font-extrabold tracking-tight text-[#111816] sm:text-4xl">
                Cryptographic authentication and clean list hygiene by default.
              </h2>
              <p className="text-sm leading-relaxed text-[#4A5551] sm:text-base">
                Mailbox providers evaluate your domain alignment, authentication signatures, and complaint/bounce discipline. FastConnect verifies DNS setup, refuses unsigned sending under strict DKIM policy, and suppresses hard bounces automatically.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 text-xs text-[#4A5551]">
                <div className="rounded-xl border border-[#111816]/10 bg-white p-4">
                  <div className="font-bold text-[#111816]">Fail-Closed 2048-bit DKIM</div>
                  <p className="mt-1">
                    Private keys encrypted per organization with versioned KEK ring and multi-selector rotation.
                  </p>
                </div>
                <div className="rounded-xl border border-[#111816]/10 bg-white p-4">
                  <div className="font-bold text-[#111816]">Automatic Bounce Suppression</div>
                  <p className="mt-1">
                    Hard bounces and unsubscribes populate organization suppression lists checked prior to dispatch.
                  </p>
                </div>
              </div>
              <p className="rounded-lg border border-[#111816]/10 bg-white/80 p-3 text-xs text-[#5C6662]">
                Transparency note: Technical authentication improves trust with receiving servers, though final folder placement is decided by each recipient provider and no platform can guarantee inbox placement.
              </p>
              <Link
                to="/products/deliverability"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D5C4B] hover:text-[#094437]"
              >
                Learn how FastConnect handles deliverability
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Section 8: Crisp Alabaster — Kit-Inspired Marketing Workspace Showcase */}
      <section className="border-b border-[#111816]/10 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-[0.95fr_1.05fr]">
            <Reveal className="space-y-5">
              <SectionEyebrow code="AUDIENCE // 06" label="Email Marketing Platform" />
              <h2 className="text-3xl font-extrabold tracking-tight text-[#111816] sm:text-4xl">
                Creator-grade audience control without contact duplication.
              </h2>
              <p className="text-sm leading-relaxed text-[#4A5551] sm:text-base">
                Unlike legacy tools that trap subscribers across disconnected lists, FastConnect stores every contact once in a normalized relational audience linked dynamically to tags, custom fields, segments, broadcasts, drip sequences and automations.
              </p>
              <div className="grid grid-cols-2 gap-2.5 text-xs text-[#111816]">
                {[
                  'Normalized Subscribers CRM',
                  'Centralized Tag Sync Engine',
                  'Boolean Dynamic Segments',
                  'Autosaved Broadcast Composer',
                  'Multi-step Drip Sequences',
                  'Trigger & Branch Automations',
                  'Signup Forms & Landing Pages',
                  'Campaign Analytics & Replies',
                ].map((feature) => (
                  <div
                    key={feature}
                    className="flex items-center gap-2 rounded-lg border border-[#111816]/8 bg-[#FAF8F4] px-3 py-2"
                  >
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#0D5C4B]" />
                    <span className="font-medium">{feature}</span>
                  </div>
                ))}
              </div>
              <Link
                to="/products/email-marketing"
                className="inline-flex items-center gap-1.5 pt-1 text-sm font-semibold text-[#0D5C4B] hover:text-[#094437]"
              >
                Explore Email Marketing capabilities
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Reveal>

            <Reveal delayMs={120} direction="right">
              <MarketingWorkspacePreview />
            </Reveal>
          </div>
        </div>
      </section>

      {/* Section 9: Warm Paper — Analytics & Monitoring */}
      <section className="bg-paper-grid border-b border-[#111816]/10">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-22 lg:px-8">
          <Reveal>
            <div className="rounded-2xl border border-[#111816]/12 bg-white p-6 shadow-sm sm:p-10">
              <div className="grid items-center gap-10 lg:grid-cols-2">
                <div className="space-y-4">
                  <SectionEyebrow code="METRICS // 07" label="Analytics & Observability" />
                  <h2 className="text-3xl font-extrabold tracking-tight text-[#111816]">
                    Real delivery telemetry backed directly by PostgreSQL events.
                  </h2>
                  <p className="text-sm leading-relaxed text-[#4A5551]">
                    Monitor every stage of an email’s lifecycle—from initial submission and MTA queue acceptance to remote MX 250 OK responses, temporary 4xx deferrals, 5xx hard bounces, and recipient engagement events.
                  </p>
                  <p className="rounded-xl border border-[#0D5C4B]/20 bg-[#E4F3ED]/60 p-3.5 text-xs leading-relaxed text-[#111816]">
                    <strong>Honest delivery semantics:</strong> FastConnect distinguishes <em>Accepted by MTA</em> (queued locally) from <em>Remote Server Accepted (250 OK)</em> (handoff confirmed by the destination MX host). Remote SMTP acceptance never falsely claims primary inbox folder placement.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                  {[
                    { label: 'Submitted Messages', desc: 'REST API, SMTP 587/465 & campaigns' },
                    { label: 'Accepted by MTA', desc: 'Signed & queued in Rust pipeline' },
                    { label: 'Remote Accepted', desc: 'Confirmed 250 OK by recipient MX' },
                    { label: 'Deferred & Retries', desc: 'Next retry window & 4xx SMTP reason' },
                    { label: 'Bounces & Rejects', desc: '5xx diagnostics & auto-suppressions' },
                    { label: 'Opens, Clicks & Exports', desc: 'Tracking tokens & CSV event streams' },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="rounded-xl border border-[#111816]/10 bg-[#FAF8F4] p-4 transition-colors hover:border-[#0D5C4B]/35"
                    >
                      <div className="font-bold text-[#111816]">{m.label}</div>
                      <div className="mt-1 text-[11px] text-[#5C6662]">{m.desc}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Section 10: Crisp Alabaster — Pricing Preview */}
      <section className="border-b border-[#111816]/10 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-18 sm:px-6 md:py-22 lg:px-8">
          <Reveal className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl space-y-2">
              <SectionEyebrow code="PLANS // 08" label="Transparent Scaling" />
              <h2 className="text-3xl font-extrabold tracking-tight text-[#111816]">
                Start in Sandbox at zero cost, scale capacity as volume grows.
              </h2>
              <p className="text-sm text-[#4A5551]">
                Paid tier commercial activation is currently configured per workspace policy. Inspect exact quotas and capabilities on our pricing page.
              </p>
            </div>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-lg border border-[#111816]/15 bg-[#FAF8F4] px-4 py-2.5 text-sm font-semibold text-[#111816] transition-colors hover:bg-[#EFEAE0]"
            >
              View Pricing
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>

          <div className="mt-9 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {PRICING_TIERS.slice(0, 4).map((tier, idx) => (
              <Reveal key={tier.id} delayMs={idx * 65}>
                <div
                  className={`h-full rounded-2xl border p-6 transition-all hover:-translate-y-0.5 ${
                    tier.highlighted
                      ? 'border-[#0D5C4B] bg-[#E4F3ED]/45 shadow-sm'
                      : 'border-[#111816]/12 bg-[#FAF8F4]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#111816]">{tier.name}</span>
                    {tier.badge && (
                      <span className="rounded-full bg-[#0D5C4B] px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                        {tier.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-[#111816]">
                      {tier.referenceMonthlyUsd === 0 ? '$0' : `$${tier.referenceMonthlyUsd}`}
                    </span>
                    <span className="text-xs text-[#5C6662]">
                      {tier.referenceMonthlyUsd === 0 ? '/ sandbox' : '/mo reference'}
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-xs font-semibold text-[#0D5C4B]">
                    {tier.monthlyEmailVolume.toLocaleString()} emails / mo
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#4A5551]">{tier.tagline}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Section 11: Dark Obsidian Closing CTA */}
      <section className="bg-[#F7F4EC] py-16 md:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="bg-obsidian-grid relative overflow-hidden rounded-3xl border border-white/15 px-6 py-14 text-center text-white shadow-2xl sm:px-12 sm:py-20">
              <CornerBrackets dark />
              <div
                aria-hidden="true"
                className="bg-dot-matrix pointer-events-none absolute inset-0 opacity-20"
              />
              <div className="relative">
                <Globe className="mx-auto h-9 w-9 text-emerald-400" />
                <h2 className="mt-5 text-3xl font-extrabold tracking-tight sm:text-5xl">
                  Ready to ship email with{' '}
                  <span className="font-serif font-normal italic text-emerald-300">confidence?</span>
                </h2>
                <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
                  Start sending in minutes with scoped API keys, STARTTLS/TLS SMTP relay, fail-closed DKIM, and unified audience automation.
                </p>
                <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
                  <a
                    href={getRegisterUrl()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#2DD4A0] px-7 py-3.5 text-sm font-bold text-[#06130F] shadow-[0_0_24px_rgba(45,212,160,0.28)] transition-all hover:-translate-y-0.5 hover:bg-[#4EE5B6]"
                  >
                    Get Started
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <Link
                    to="/docs/api"
                    className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-7 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                  >
                    Explore Documentation
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
