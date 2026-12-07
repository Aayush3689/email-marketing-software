import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
  Code2,
  Copy,
  FileCode2,
  Mail,
  Megaphone,
  Server,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Reveal } from '../components/MotionPrimitives.js';
import {
  AudienceHubIllustration,
  DeliverabilityMailIllustration,
  HeroHighlightsColumn,
  StreamSplitIllustration,
} from '../components/PlatformDiagrams.js';
import { SeoHead } from '../components/SeoHead.js';
import { PRICING_TIERS } from '../config/pricing.js';
import { getRegisterUrl } from '../config/siteConfig.js';

const CODE_TABS = [
  { id: 'curl', label: 'cURL' },
  { id: 'node', label: 'Node.js' },
  { id: 'python', label: 'Python' },
  { id: 'smtp', label: 'SMTP (587)' },
] as const;

const CODE_SNIPPETS: Record<(typeof CODE_TABS)[number]['id'], string> = {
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
  python: `import requests

response = requests.post(
    "https://api.fastconnect.in/v1/emails",
    headers={
        "Authorization": "Bearer mk_live_your_api_key",
        "Content-Type": "application/json",
    },
    json={
        "from": "noreply@yourdomain.com",
        "to": ["recipient@example.net"],
        "subject": "Welcome to FastConnect",
        "html": "<h1>Welcome</h1><p>Sent via FastConnect REST API.</p>",
        "text": "Welcome - Sent via FastConnect REST API.",
        "idempotencyKey": "welcome-user-42",
    },
    timeout=10,
)
print(response.status_code, response.json())`,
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
};

const FEATURE_PILLS = [
  { title: 'Email API', to: '/products/email-api', icon: Code2, color: 'text-[#0E6B53]' },
  { title: 'SMTP Relay', to: '/products/smtp-relay', icon: Server, color: 'text-[#5E5CE6]' },
  { title: 'Transactional Email', to: '/products/transactional-email', icon: Mail, color: 'text-[#D85A4A]' },
  { title: 'Email Marketing', to: '/products/email-marketing', icon: Megaphone, color: 'text-[#B45309]' },
  { title: 'Email Templates', to: '/products/templates', icon: FileCode2, color: 'text-[#0E6B53]' },
  { title: 'Email Analytics', to: '/products/analytics', icon: BarChart3, color: 'text-[#5E5CE6]' },
  { title: 'Webhooks & Events', to: '/products/webhooks', icon: Webhook, color: 'text-[#D85A4A]' },
  { title: 'Domain Auth (DKIM/SPF)', to: '/products/domain-authentication', icon: ShieldCheck, color: 'text-[#0E6B53]' },
  { title: 'Delivery Activity Logs', to: '/products/analytics', icon: Activity, color: 'text-[#B45309]' },
] as const;

export function HomePage() {
  const [devTab, setDevTab] = useState<(typeof CODE_TABS)[number]['id']>('curl');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(CODE_SNIPPETS[devTab]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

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

      {/* Section 1: Clean Light Split SaaS Hero (Postmark style) */}
      <section className="border-b border-[#E7E1D3] bg-[#F4EFE2]">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16 md:py-22 lg:px-8">
          <div className="grid items-center gap-8 sm:gap-12 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="space-y-5 sm:space-y-6">
              <h1 className="font-display text-[1.95rem] font-extrabold leading-[1.14] tracking-tight text-[#1E2220] sm:text-5xl lg:text-[3.35rem] lg:leading-[1.1]">
                The email delivery &amp; marketing platform built for clarity
              </h1>

              <p className="max-w-xl text-sm leading-relaxed text-[#3F4743] sm:text-lg">
                Send transactional emails via REST API or SMTP relay, authenticate domains with fail-closed 2048-bit DKIM, and run marketing campaigns from one unified workspace.
              </p>

              <div className="flex flex-col items-stretch gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5 sm:pt-2">
                <a
                  href={getRegisterUrl()}
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-[#0E6B53] px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#0A5340]"
                >
                  Start free in Sandbox
                </a>
                <Link
                  to="/docs/api"
                  className="inline-flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-[#1E2220] underline decoration-[#1E2220]/40 underline-offset-4 transition-colors hover:text-[#0E6B53] hover:decoration-[#0E6B53] sm:justify-start"
                >
                  API documentation →
                </Link>
              </div>
            </div>

            <HeroHighlightsColumn />
          </div>

          <div className="mt-10 border-t border-[#E4DEC9] pt-6 text-center sm:mt-14 sm:pt-8">
            <p className="text-xs font-medium text-[#5C6460]">
              Built on TypeScript, PostgreSQL, RabbitMQ, Dovecot webmail, and a memory-safe Rust MTA (<code className="font-mono text-[#1E2220]">mail-engine</code>).
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Centered Tabbed Code Card (Postmark "Start sending in minutes") */}
      <section className="bg-[#FAF8F4] py-12 sm:py-16 md:py-24">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <Reveal className="text-center">
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#1E2220] sm:text-4xl">
              Start sending in minutes
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-[#4A524D] sm:text-base">
              With HTTP endpoints and standard STARTTLS/TLS SMTP ports, FastConnect plugs cleanly into any backend stack.
            </p>
          </Reveal>

          <Reveal delayMs={90}>
            <div className="mt-8 sm:mt-10">
              {/* Clean white attached tab strip (scrollable on tiny viewports) */}
              <div className="flex flex-nowrap items-end gap-1 overflow-x-auto px-1 sm:flex-wrap sm:justify-center sm:px-2">
                {CODE_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDevTab(tab.id)}
                    className={`shrink-0 rounded-t-lg border border-b-0 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer sm:px-5 sm:py-2.5 sm:text-sm ${
                      devTab === tab.id
                        ? 'border-[#E5E0D5] bg-white text-[#0E6B53] shadow-[0_-2px_8px_rgba(0,0,0,0.03)]'
                        : 'border-transparent bg-transparent text-[#5C6460] hover:text-[#1E2220]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Clean elevated white card wrapping light paper code */}
              <div className="min-w-0 rounded-2xl border border-[#E5E0D5] bg-white p-3.5 shadow-[0_12px_36px_rgba(30,34,32,0.06)] sm:p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] pb-3 text-xs text-[#5C6460]">
                  <span className="truncate font-mono text-[11px] text-[#1E2220] sm:text-xs">
                    {devTab === 'smtp' ? 'mx1.fastconnect.in:587 (STARTTLS)' : 'POST https://api.fastconnect.in/v1/emails'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#E2DDD0] bg-[#FAF8F4] px-2.5 py-1 text-xs font-medium text-[#1E2220] hover:bg-[#F3EFE6] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#0E6B53]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <pre className="overflow-x-auto rounded-xl bg-[#FAF8F4] p-3 font-mono text-[11px] leading-relaxed text-[#22252A] sm:p-4 sm:text-xs">
                  <code>{CODE_SNIPPETS[devTab]}</code>
                </pre>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C6460]">
                  <span>Least-privilege scopes: emails:send • activity:read • webhooks:manage</span>
                  <Link
                    to="/docs/integrations"
                    className="font-semibold text-[#0E6B53] hover:underline"
                  >
                    View all 7 language guides →
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Warm Callout Banner (Postmark migration strip feel) */}
          <Reveal delayMs={130}>
            <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-xl bg-[#FBF0C4] px-6 py-5 sm:flex-row sm:items-center">
              <div>
                <div className="text-sm font-bold text-[#1E2220]">
                  New to FastConnect Developer Center?
                </div>
                <p className="text-xs text-[#4A4637]">
                  Verify your domain DNS records, issue scoped credentials, and run a live SMTP handshake test.
                </p>
              </div>
              <Link
                to="/docs/quickstart"
                className="inline-flex shrink-0 items-center gap-2 rounded-md bg-[#23272D] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#111518]"
              >
                Open Quickstart Guide
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Section 3: Postmark-Style Alternating Line-Art Feature Rows */}
      <section className="border-t border-[#EFEAE0] bg-[#FAF8F4] py-10 sm:py-14 md:py-16">
        <div className="mx-auto max-w-6xl space-y-12 px-4 sm:space-y-16 sm:px-6 md:space-y-20 lg:px-8">
          {/* Row 1: Coral Deliverability */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <Reveal direction="left">
              <DeliverabilityMailIllustration />
            </Reveal>
            <Reveal delayMs={80} className="space-y-4">
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#D85A4A] sm:text-[2rem] sm:leading-tight">
                Deliverability without the guesswork
              </h2>
              <p className="text-sm leading-relaxed text-[#4A524D] sm:text-base">
                FastConnect enforces domain ownership TXT verification, recursive SPF 10-lookup checks, fail-closed 2048-bit DKIM signing in Rust, DMARC inspection, and automatic hard-bounce suppression lists before mail leaves your organization.
              </p>
              <p className="text-xs leading-relaxed text-[#6B746F]">
                Note: Technical authentication builds trust with receiving MX servers; final folder placement is always decided by recipient providers.
              </p>
              <Link
                to="/products/deliverability"
                className="inline-flex items-center gap-1 text-sm font-semibold text-[#D85A4A] underline decoration-[#D85A4A]/40 underline-offset-4 hover:decoration-[#D85A4A]"
              >
                Learn more →
              </Link>
            </Reveal>
          </div>

          {/* Row 2: Periwinkle Queue Separation */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <Reveal delayMs={80} className="order-2 space-y-4 lg:order-1">
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#5E5CE6] sm:text-[2rem] sm:leading-tight">
                Transactional and promotional streams stay cleanly separated
              </h2>
              <p className="text-sm leading-relaxed text-[#4A524D] sm:text-base">
                Keep password resets, OTP logins, and billing receipts on priority queues (<code className="font-mono text-xs text-[#1E2220]">mail.outbound.transactional</code>), isolated from bulk broadcasts (<code className="font-mono text-xs text-[#1E2220]">mail.outbound.bulk</code>) with RFC 8058 one-click unsubscribes.
              </p>
              <p className="text-xs leading-relaxed text-[#6B746F]">
                Shared outbound MTA pools are default; dedicated IP pool isolation can be enabled on Scale or Enterprise configurations.
              </p>
              <Link
                to="/products/transactional-email"
                className="inline-flex items-center gap-1 text-sm font-semibold text-[#5E5CE6] underline decoration-[#5E5CE6]/40 underline-offset-4 hover:decoration-[#5E5CE6]"
              >
                Explore message streams →
              </Link>
            </Reveal>
            <Reveal direction="right" className="order-1 lg:order-2">
              <StreamSplitIllustration />
            </Reveal>
          </div>

          {/* Row 3: Emerald Unified Audience & Webmail */}
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <Reveal direction="left">
              <AudienceHubIllustration />
            </Reveal>
            <Reveal delayMs={80} className="space-y-4">
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#0E6B53] sm:text-[2rem] sm:leading-tight">
                One subscriber record across campaigns, sequences &amp; webmail
              </h2>
              <p className="text-sm leading-relaxed text-[#4A524D] sm:text-base">
                Instead of duplicating contacts across disconnected lists, FastConnect keeps one normalized audience synced centrally with tag IDs, dynamic segments, full-width autosaved broadcast drafting, visual automations, and hosted Dovecot reply mailboxes.
              </p>
              <Link
                to="/products/email-marketing"
                className="inline-flex items-center gap-1 text-sm font-semibold text-[#0E6B53] underline decoration-[#0E6B53]/40 underline-offset-4 hover:decoration-[#0E6B53]"
              >
                Explore Email Marketing →
              </Link>
            </Reveal>
          </div>
        </div>
      </section>

      {/* Section 4: Postmark-Style Clean Feature Pill Grid */}
      <section id="platform-products" className="bg-[#FAF8F4] py-16 md:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <Reveal className="text-center">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#1E2220]">
              Explore our features
            </h2>
            <p className="mt-2 text-sm text-[#4A524D]">
              Every capability inside FastConnect works seamlessly through one API and developer console.
            </p>
          </Reveal>

          <div className="mt-10 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURE_PILLS.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <Reveal key={feat.title} delayMs={(idx % 3) * 55}>
                  <Link
                    to={feat.to}
                    className="flex items-center gap-3 rounded-lg border border-[#E6E1D6] bg-white px-5 py-4 shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#0E6B53]/40 hover:shadow-md"
                  >
                    <Icon className={`h-4.5 w-4.5 shrink-0 ${feat.color}`} />
                    <span className="text-sm font-semibold text-[#1E2220]">{feat.title}</span>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Clean Transparent Pricing Preview */}
      <section className="border-t border-[#EFEAE0] bg-white py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <Reveal className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#1E2220]">
                Start in Sandbox free, scale as volume grows
              </h2>
              <p className="mt-2 text-sm text-[#4A524D]">
                Paid tier commercial activation is currently configured per workspace policy. View full quota details on the pricing page.
              </p>
            </div>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0E6B53] hover:underline"
            >
              Compare all plans →
            </Link>
          </Reveal>

          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {PRICING_TIERS.slice(0, 4).map((tier, idx) => (
              <Reveal key={tier.id} delayMs={idx * 60}>
                <div
                  className={`h-full rounded-xl border p-5 ${
                    tier.highlighted
                      ? 'border-[#0E6B53] bg-[#F2F9F6]'
                      : 'border-[#E6E1D6] bg-[#FAF8F4]'
                  }`}
                >
                  <div className="text-sm font-bold text-[#1E2220]">{tier.name}</div>
                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="text-2xl font-extrabold text-[#1E2220]">
                      {tier.referenceMonthlyUsd === 0 ? '$0' : `$${tier.referenceMonthlyUsd}`}
                    </span>
                    <span className="text-xs text-[#5C6460]">
                      {tier.referenceMonthlyUsd === 0 ? '/ sandbox' : '/mo reference'}
                    </span>
                  </div>
                  <div className="mt-2 text-xs font-semibold text-[#0E6B53]">
                    {tier.monthlyEmailVolume.toLocaleString()} emails / mo
                  </div>
                  <p className="mt-2 text-xs text-[#4A524D]">{tier.tagline}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Section 6: Soft Mint-Sky Pre-Footer CTA Band (Postmark style) */}
      <section className="bg-[#EAF4F0] py-16 md:py-20">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <Reveal>
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#1E2220] sm:text-4xl">
              Ready to get started?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#3F4743] sm:text-base">
              Create your FastConnect workspace with Sandbox quotas included and inspect real delivery traces from day one.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
              <a
                href={getRegisterUrl()}
                className="inline-flex items-center gap-2 rounded-md bg-[#0E6B53] px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#0A5340]"
              >
                Try FastConnect free
              </a>
              <Link
                to="/docs/api"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1E2220] underline decoration-[#1E2220]/35 underline-offset-4 hover:text-[#0E6B53]"
              >
                Read API documentation →
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
