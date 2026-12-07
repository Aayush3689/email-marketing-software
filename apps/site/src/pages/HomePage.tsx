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
import {
  DeliverabilityShieldDiagram,
  DeliveryArchitectureDiagram,
  HeroConsoleVisual,
  MarketingWorkspacePreview,
} from '../components/PlatformDiagrams.js';
import { SeoHead } from '../components/SeoHead.js';
import { PRICING_TIERS } from '../config/pricing.js';
import { getRegisterUrl } from '../config/siteConfig.js';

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

      {/* Section 2: Hero */}
      <section className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-2 lg:px-8">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800">
              <span>REST API</span>
              <span aria-hidden="true">•</span>
              <span>SMTP Relay (587 / 465)</span>
              <span aria-hidden="true">•</span>
              <span>Marketing &amp; Webmail</span>
            </div>

            <h1 className="text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl lg:leading-[1.1]">
              Email infrastructure built for speed, scale and deliverability.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Send transactional emails, power marketing campaigns and manage your entire email infrastructure from one platform. Built with a TypeScript control plane and a Rust MTA engineered for fail-closed DKIM signing and transparent delivery telemetry.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href={getRegisterUrl()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-800"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#platform-products"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
              >
                Explore the Platform
              </a>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-2 text-xs text-slate-500 sm:grid-cols-3">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>Sandbox tier on signup</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>2048-bit DKIM fail-closed</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>Real SMTP attempt traces</span>
              </div>
            </div>
          </div>

          <HeroConsoleVisual />
        </div>
      </section>

      {/* Section 3: Trust / Platform Overview */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
        <div className="max-w-2xl space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
            Platform Architecture
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Every layer from API ingestion to remote MX handoff, under your control.
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
            FastConnect avoids opaque black-box queues. Every request is authenticated, checked against verified domain ownership and suppression policies, queued durably via transactional outbox, signed cleanly in Rust, and logged with full SMTP diagnostics.
          </p>
        </div>

        <div className="mt-10">
          <DeliveryArchitectureDiagram />
        </div>
      </section>

      {/* Section 4: Explore Our Products */}
      <section id="platform-products" className="border-y border-slate-200/80 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                Explore Our Products
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Infrastructure primitives and marketing workflows designed to work together.
              </h2>
            </div>
            <Link
              to="/solutions"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800"
            >
              View use cases &amp; solutions
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCTS_GRID.map((prod) => {
              const Icon = prod.icon;
              return (
                <Link
                  key={prod.title}
                  to={prod.to}
                  className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-[#fafaf9] p-6 transition-all hover:border-blue-300 hover:bg-white hover:shadow-sm"
                >
                  <div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-blue-700 transition-colors group-hover:border-blue-200 group-hover:bg-blue-50">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900 group-hover:text-blue-700">
                      {prod.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {prod.description}
                    </p>
                  </div>
                  <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
                    Explore {prod.title}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Developer Experience */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Developer Experience
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              From domain verification to first queued email in minutes.
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
              FastConnect’s Developer Integration Center gives engineering teams least-privilege API keys, live STARTTLS/TLS SMTP connection testing, copy-ready SDK snippets, and chronological delivery traces.
            </p>

            <ol className="space-y-3 text-sm text-slate-700">
              {[
                {
                  step: '1. Create an API key or SMTP credential',
                  detail: 'Scope permissions (emails:send, activity:read), allowed sending domains, IP CIDR allowlists, and rate limits.',
                },
                {
                  step: '2. Integrate the REST API or SMTP Relay',
                  detail: 'Call POST /v1/emails with Bearer auth or connect via STARTTLS (port 587) / Implicit TLS (port 465).',
                },
                {
                  step: '3. Send your first test email',
                  detail: 'Verify end-to-end authentication, attachments and idempotency directly from the Quickstart Wizard.',
                },
                {
                  step: '4. Monitor live delivery activity',
                  detail: 'Inspect remote MX responses, SMTP enhanced codes and signed webhook deliveries.',
                },
              ].map((item) => (
                <li
                  key={item.step}
                  className="rounded-lg border border-slate-200 bg-white p-3.5"
                >
                  <div className="font-semibold text-slate-900">{item.step}</div>
                  <div className="mt-0.5 text-xs text-slate-600">{item.detail}</div>
                </li>
              ))}
            </ol>

            <div className="flex flex-wrap gap-3">
              <Link
                to="/docs/api"
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
              >
                Explore API Documentation
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/docs/smtp"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                SMTP Setup Guides
              </Link>
            </div>
          </div>

          <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-950 p-5 text-slate-100 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Terminal className="h-4 w-4 text-blue-400" />
                <span className="font-mono">FastConnect v1 Integration</span>
              </div>
              <div className="flex gap-1 rounded-md border border-slate-800 bg-slate-900 p-0.5 text-xs">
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
                    className={`rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                      devTab === key
                        ? 'bg-blue-700 text-white'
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

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-[11px] text-slate-400">
              <span>Supported scopes: emails:send • campaigns:send • activity:read • webhooks:manage</span>
              <Link to="/docs/integrations" className="font-medium text-blue-400 hover:text-blue-300">
                7 languages supported →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 6: Transactional vs Marketing Separation */}
      <section className="border-y border-slate-200/80 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
          <div className="max-w-3xl space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Traffic Architecture
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Clear separation between transactional and marketing workloads.
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
              Password resets, receipts and security alerts have different urgency and unsubscribe rules than promotional newsletters. FastConnect routes them cleanly at the queue, credential and sender-identity level—while stating our infrastructure model transparently.
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-[#fafaf9] p-6">
              <div className="inline-flex items-center gap-2 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">
                <KeyRound className="h-3.5 w-3.5" /> Transactional Path
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                Priority queue &amp; scoped REST/SMTP credentials
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-600">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <span>Dispatched on <code className="font-mono text-xs">mail.outbound.transactional</code> routing key via API or port 587/465 SMTP.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <span>Idempotency keys prevent duplicate sends across retries without subscriber list bloat.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <span>Credential attribution tracks message events by specific <code className="font-mono text-xs">api_key_id</code> or <code className="font-mono text-xs">smtp_credential_id</code>.</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#fafaf9] p-6">
              <div className="inline-flex items-center gap-2 rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                <Megaphone className="h-3.5 w-3.5" /> Marketing Campaigns Path
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                Bulk queue, unsubscribe enforcement &amp; shared vs dedicated IP pools
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-slate-600">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>Dispatched on <code className="font-mono text-xs">mail.outbound.bulk</code> with RFC 8058 one-click unsubscribe and suppression enforcement.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>Test broadcast emails route via transactional isolation with no campaign metrics pollution.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Standard organizations use shared outbound MTA pools (mail-engine); dedicated IP pool isolation is available when assigned via Scale or Enterprise configurations.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Deliverability */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <DeliverabilityShieldDiagram />
          <div className="space-y-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Deliverability &amp; Domain Reputation
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Enforce cryptographic authentication and clean list hygiene by default.
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
              Mailbox providers evaluate your domain alignment, authentication signatures, and complaint/bounce discipline. FastConnect verifies DNS setup, refuses unsigned sending under strict DKIM policy, and suppresses hard bounces automatically.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 text-xs text-slate-700">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="font-semibold text-slate-900">Fail-Closed 2048-bit DKIM</div>
                <p className="mt-1 text-slate-600">
                  Private keys encrypted per organization with versioned KEK ring and multi-selector rotation.
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="font-semibold text-slate-900">Automatic Bounce Suppression</div>
                <p className="mt-1 text-slate-600">
                  Hard bounces and unsubscribes populate organization suppression lists checked prior to dispatch.
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Transparency note: Technical authentication improves trust with receiving servers, though final folder placement is decided by each recipient provider and no platform can guarantee inbox placement.
            </p>
            <Link
              to="/products/deliverability"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800"
            >
              Learn how FastConnect handles deliverability
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Section 8: Email Marketing */}
      <section className="border-y border-slate-200/80 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div className="space-y-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                Email Marketing Platform
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Creator-grade audience management without contact duplication.
              </h2>
              <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
                Unlike legacy tools that trap subscribers across disconnected lists, FastConnect stores every contact once in a normalized relational audience linked dynamically to tags, custom fields, segments, broadcasts, drip sequences and automations.
              </p>
              <div className="grid grid-cols-2 gap-2.5 text-xs text-slate-700">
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
                  <div key={feature} className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                    <span>{feature}</span>
                  </div>
                ))}
              </div>
              <Link
                to="/products/email-marketing"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800"
              >
                Explore Email Marketing capabilities
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <MarketingWorkspacePreview />
          </div>
        </div>
      </section>

      {/* Section 9: Analytics and Monitoring */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-10">
          <div className="grid items-center gap-8 lg:grid-cols-2">
            <div className="space-y-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                Analytics &amp; Observability
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Real delivery telemetry backed directly by PostgreSQL events.
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Monitor every stage of an email’s lifecycle—from initial submission and MTA queue acceptance to remote MX 250 OK responses, temporary 4xx deferrals, 5xx hard bounces, and recipient engagement events.
              </p>
              <p className="rounded-lg border border-blue-100 bg-blue-50/70 p-3 text-xs leading-relaxed text-slate-700">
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
                  className="rounded-xl border border-slate-200 bg-[#fafaf9] p-3.5"
                >
                  <div className="font-semibold text-slate-900">{m.label}</div>
                  <div className="mt-1 text-[11px] text-slate-600">{m.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 10: Pricing Preview */}
      <section className="border-y border-slate-200/80 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                Transparent Scaling
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Start in Sandbox at zero cost, scale capacity as volume grows.
              </h2>
              <p className="text-sm text-slate-600">
                Paid tier commercial activation is currently configured per workspace policy. Inspect exact quotas and capabilities on our pricing page.
              </p>
            </div>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              View Pricing
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {PRICING_TIERS.slice(0, 4).map((tier) => (
              <div
                key={tier.id}
                className={`rounded-xl border p-5 ${
                  tier.highlighted
                    ? 'border-blue-600 bg-blue-50/30'
                    : 'border-slate-200 bg-[#fafaf9]'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900">{tier.name}</div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-slate-950">
                    {tier.referenceMonthlyUsd === 0 ? '$0' : `$${tier.referenceMonthlyUsd}`}
                  </span>
                  <span className="text-xs text-slate-500">
                    {tier.referenceMonthlyUsd === 0 ? '/ sandbox' : '/mo reference'}
                  </span>
                </div>
                <div className="mt-2 text-xs font-medium text-blue-800">
                  {tier.monthlyEmailVolume.toLocaleString()} emails / mo
                </div>
                <p className="mt-2 text-xs text-slate-600">{tier.tagline}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 11: Final CTA */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-slate-950 px-6 py-12 text-center text-white sm:px-12 sm:py-16">
          <Globe className="mx-auto h-8 w-8 text-blue-400" />
          <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
            Ready to build with FastConnect?
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Start sending with developer-friendly email infrastructure and powerful marketing tools on one unified platform.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={getRegisterUrl()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
            >
              Get Started
              <ArrowRight className="h-4 w-4" />
            </a>
            <Link
              to="/docs/api"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-6 py-3 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-800"
            >
              Explore Documentation
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
