import { Activity, BookOpen, CheckCircle2, LifeBuoy, Mail, RefreshCw, Shield, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SeoHead } from '../components/SeoHead.js';
import { getLoginUrl, getRegisterUrl, SITE_META } from '../config/siteConfig.js';

export function ResourcesHubPage({
  section,
}: {
  section: 'hub' | 'guides' | 'tutorials' | 'deliverability' | 'blog' | 'support';
}) {
  const headings = {
    hub: { title: 'Resources Hub', desc: 'Architecture guides, tutorials and troubleshooting references for FastConnect.' },
    guides: { title: 'Platform Guides', desc: 'How FastConnect structures transactional email, SMTP submission and marketing campaigns.' },
    tutorials: { title: 'Implementation Tutorials', desc: 'Hands-on setup tutorials for REST API v1, Nodemailer, webhooks and DNS.' },
    deliverability: { title: 'Deliverability Resources', desc: 'Configure SPF, fail-closed DKIM, DMARC alignment and bounce suppressions properly.' },
    blog: { title: 'Engineering & Product Notes', desc: 'Technical articles on email infrastructure, Rust MTA design and deliverability hygiene.' },
    support: { title: 'Support Center', desc: 'Self-service diagnostics, error code lookup and workspace assistance.' },
  }[section];

  return (
    <>
      <SeoHead
        title={headings.title}
        description={headings.desc}
        canonicalPath={
          section === 'hub'
            ? '/resources'
            : section === 'blog' || section === 'support'
              ? `/${section}`
              : `/resources/${section}`
        }
      />

      <section className="bg-obsidian-grid border-b border-white/10 py-14 text-white md:py-18">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <BookOpen className="h-3.5 w-3.5" /> Resources
          </div>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            {headings.title}
          </h1>
          <p className="mt-3 text-base text-slate-300">{headings.desc}</p>
        </div>
      </section>

      <section className="bg-paper-grid py-12">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-6">
        {section === 'deliverability' && (
          <div className="grid gap-5 md:grid-cols-2">
            {[
              {
                title: '1. Domain Ownership Verification',
                text: 'Publish _mailplat-verify.<yourdomain> TXT first. FastConnect blocks unverified domains across REST API calls, SMTP credentials and campaigns.',
              },
              {
                title: '2. SPF 10-Lookup Compliance',
                text: 'Keep total DNS lookup mechanisms at 10 or fewer under RFC 7208 and avoid multiple v=spf1 records on the same apex.',
              },
              {
                title: '3. 2048-bit Fail-Closed DKIM',
                text: 'Publish <selector>._domainkey.<yourdomain> TXT. FastConnect signs outbound MIME inside Rust crates/dkim without downgrading to unsigned mail.',
              },
              {
                title: '4. DMARC & Bounce Suppression',
                text: 'Start with p=none or p=quarantine, inspect RUA reports, and keep 5xx hard-bounce auto-suppression active.',
              },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-[#111816]/12 bg-white p-6">
                <h2 className="text-base font-bold text-[#111816]">{item.title}</h2>
                <p className="mt-2 text-sm text-[#4A5551]">{item.text}</p>
              </div>
            ))}
          </div>
        )}

        {section === 'support' && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-[#111816]/12 bg-white p-6 space-y-3">
              <div className="flex items-center gap-2 font-bold text-[#111816]">
                <LifeBuoy className="h-4 w-4 text-[#0D5C4B]" /> Workspace Troubleshooting
              </div>
              <p className="text-sm text-[#4A5551]">
                Use the live SMTP connection tester and Message Activity trace viewer inside{' '}
                <a href={getLoginUrl()} className="font-semibold text-[#0D5C4B] underline">
                  app.fastconnect.in
                </a>{' '}
                to diagnose 401, 403, or TLS handshake issues quickly.
              </p>
              <div className="flex flex-wrap gap-2 pt-2 text-xs">
                <Link to="/docs/api" className="rounded-md border border-[#111816]/15 px-3 py-1.5 font-medium text-[#111816] hover:bg-[#FAF8F4]">
                  API Troubleshooting
                </Link>
                <Link to="/status" className="rounded-md border border-[#111816]/15 px-3 py-1.5 font-medium text-[#111816] hover:bg-[#FAF8F4]">
                  Check System Status
                </Link>
              </div>
            </div>

            <div className="rounded-xl border border-[#111816]/12 bg-white p-6 space-y-3">
              <div className="flex items-center gap-2 font-bold text-[#111816]">
                <Mail className="h-4 w-4 text-[#0D5C4B]" /> Direct Support &amp; Abuse Contact
              </div>
              <p className="text-sm text-slate-600">
                Reach the FastConnect support team for account quota upgrades, dedicated IP allocation inquiries, or security/abuse notices.
              </p>
              <div className="font-mono text-xs text-slate-800">{SITE_META.contactEmail}</div>
            </div>
          </div>
        )}

        {section !== 'deliverability' && section !== 'support' && (
          <div className="grid gap-5 md:grid-cols-3">
            {[
              {
                title: 'Why FastConnect Uses Fail-Closed DKIM Signing in Rust',
                cat: 'Infrastructure',
                summary:
                  'How separating key storage (versioned AES-256-GCM KEK ring) from Rust mail-engine prevents accidental unsigned delivery.',
                to: '/products/deliverability',
              },
              {
                title: 'Single Normalized Audience vs Duplicated Subscriber Lists',
                cat: 'Email Marketing',
                summary:
                  'Storing each subscriber once across tags, custom fields, segments, sequences and automations eliminates inconsistent opt-out states.',
                to: '/products/email-marketing',
              },
              {
                title: 'Understanding SMTP 250 OK vs Inbox Placement',
                cat: 'Telemetry',
                summary:
                  'Why honest email observability clearly distinguishes MTA handoff, remote MX 250 OK acceptance, and recipient filtering.',
                to: '/products/analytics',
              },
            ].map((post) => (
              <Link
                key={post.title}
                to={post.to}
                className="rounded-xl border border-[#111816]/12 bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-[#0D5C4B]/40"
              >
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0D5C4B]">
                  {post.cat}
                </div>
                <h2 className="mt-2 text-base font-bold text-[#111816]">{post.title}</h2>
                <p className="mt-2 text-xs leading-relaxed text-[#4A5551]">{post.summary}</p>
              </Link>
            ))}
          </div>
        )}
        </div>
      </section>
    </>
  );
}

export function SystemStatusPage() {
  const [probe, setProbe] = useState<{
    checkedAt: string;
    healthOk: boolean | null;
    readyOk: boolean | null;
    detail: string;
  }>({ checkedAt: 'Checking...', healthOk: null, readyOk: null, detail: '' });

  const runProbe = async () => {
    try {
      const [hRes, rRes] = await Promise.all([
        fetch('/healthz', { cache: 'no-store' }),
        fetch('/readyz', { cache: 'no-store' }),
      ]);
      const hType = hRes.headers.get('content-type') || '';
      const rType = rRes.headers.get('content-type') || '';
      setProbe({
        checkedAt: new Date().toISOString(),
        healthOk: hRes.ok && hType.includes('application/json'),
        readyOk: rRes.ok && rType.includes('application/json'),
        detail: `HTTP /healthz=${hRes.status}, /readyz=${rRes.status}`,
      });
    } catch (err) {
      setProbe({
        checkedAt: new Date().toISOString(),
        healthOk: false,
        readyOk: false,
        detail: err instanceof Error ? err.message : 'Unable to reach /healthz',
      });
    }
  };

  useEffect(() => {
    void runProbe();
  }, []);

  return (
    <>
      <SeoHead
        title="System Status"
        description="Live operational connectivity check against FastConnect /healthz and /readyz endpoints."
        canonicalPath="/status"
      />
      <section className="bg-obsidian-grid border-b border-white/10 py-14 text-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <Activity className="h-3.5 w-3.5" /> Live System Probe
            </div>
            <h1 className="mt-2 text-3xl font-extrabold text-white">System Status</h1>
          </div>
          <button
            type="button"
            onClick={() => void runProbe()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Re-check Now
          </button>
        </div>
      </section>

      <section className="bg-paper-grid py-12">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[#111816]/12 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#111816]">REST API Liveness (/healthz)</span>
              {probe.healthOk ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> Operational
                </span>
              ) : probe.healthOk === false ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                  <XCircle className="h-4 w-4" /> Unreachable / Degraded
                </span>
              ) : (
                <span className="text-xs text-[#5C6662]">Checking...</span>
              )}
            </div>
            <p className="mt-2 text-xs text-[#4A5551]">Checks Express v1 API HTTP availability.</p>
          </div>

          <div className="rounded-xl border border-[#111816]/12 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#111816]">Database &amp; Core Readiness (/readyz)</span>
              {probe.readyOk ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> Ready
                </span>
              ) : probe.readyOk === false ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                  <XCircle className="h-4 w-4" /> Degraded
                </span>
              ) : (
                <span className="text-xs text-[#5C6662]">Checking...</span>
              )}
            </div>
            <p className="mt-2 text-xs text-[#4A5551]">Verifies live PostgreSQL dependency health.</p>
          </div>
        </div>

        <div className="rounded-xl border border-[#111816]/12 bg-white p-4 text-xs text-[#4A5551]">
          <div>Last checked: <span className="font-mono text-[#111816]">{probe.checkedAt}</span></div>
          {probe.detail && <div className="mt-1 font-mono text-[#111816]">{probe.detail}</div>}
          <p className="mt-2 text-[11px] text-[#5C6662]">
            Note: This page runs a direct browser health check against live backend probes rather than publishing fabricated historical SLA percentages.
          </p>
        </div>
        </div>
      </section>
    </>
  );
}

export function CompanyPage({ page }: { page: 'about' | 'contact' }) {
  return (
    <>
      <SeoHead
        title={page === 'about' ? 'About FastConnect' : 'Contact Us'}
        description={
          page === 'about'
            ? 'About FastConnect: commercial email infrastructure uniting REST API, Rust MTA SMTP relay, Dovecot webmail and audience marketing.'
            : 'Contact FastConnect for enterprise onboarding, dedicated IPs, commercial billing plans or abuse inquiries.'
        }
        canonicalPath={`/company/${page}`}
      />
      <section className="bg-obsidian-grid border-b border-white/10 py-14 text-white">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <h1 className="text-3xl font-extrabold text-white sm:text-4xl">
            {page === 'about' ? 'About FastConnect' : 'Contact FastConnect'}
          </h1>
        </div>
      </section>
      <section className="bg-paper-grid py-12">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-6">
        {page === 'about' ? (
          <div className="space-y-4 rounded-2xl border border-[#111816]/12 bg-white p-8 text-sm leading-relaxed text-[#4A5551]">
            <p>
              FastConnect is built as a unified TypeScript, React, PostgreSQL, RabbitMQ, Dovecot and Rust email infrastructure platform. Our goal is to give engineering and growth teams clear control over transactional email, SMTP relay, DNS authentication and subscriber communications without fragmented vendors or opaque delivery telemetry.
            </p>
            <p>
              Our core MTA (mail-engine) is written in Rust with unsafe_code = "forbid", enforcing fail-closed 2048-bit DKIM signing, authenticated port 587/465 submission and auditable delivery attempt records.
            </p>
            <div className="pt-2">
              <a
                href={getRegisterUrl()}
                className="inline-flex rounded-lg bg-[#0D5C4B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#094437]"
              >
                Create Your Workspace
              </a>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-xl border border-[#111816]/12 bg-white p-6 space-y-2">
              <h2 className="text-base font-bold text-[#111816]">Sales, Quotas &amp; Dedicated IPs</h2>
              <p className="text-sm text-[#4A5551]">
                Discuss Enterprise volume pricing, Business / Scale plan activation, dedicated IP pools and DPA execution.
              </p>
              <div className="pt-2 font-mono text-xs text-[#0D5C4B]">{SITE_META.contactEmail}</div>
            </div>
            <div className="rounded-xl border border-[#111816]/12 bg-white p-6 space-y-2">
              <h2 className="text-base font-bold text-[#111816]">Technical Support &amp; Compliance</h2>
              <p className="text-sm text-[#4A5551]">
                Include your workspace organization ID and any relevant message trace IDs (x-trace-id) for faster assistance.
              </p>
              <div className="pt-2 font-mono text-xs text-[#0D5C4B]">{SITE_META.legalEmail}</div>
            </div>
          </div>
        )}
        </div>
      </section>
    </>
  );
}

const LEGAL_DOCS = {
  privacy: {
    title: 'Privacy Policy',
    body: [
      'FastConnect collects account identity details (name, work email, organization metadata) and hashed authentication tokens required to provide email sending, webmail and analytics functionality.',
      'API keys are stored strictly as SHA-256 hashes and SMTP passwords via Argon2id. Message delivery logs record sender, recipient, timestamps and SMTP status codes strictly partitioned by tenant organization.',
      'Contact legal@fastconnect.in regarding data access or deletion requests.',
    ],
  },
  terms: {
    title: 'Terms of Service',
    body: [
      'Use of FastConnect email infrastructure requires verified domain ownership and compliance with applicable anti-spam regulations including CAN-SPAM, GDPR and RFC 8058 unsubscribe standards.',
      'Organizations operating under Sandbox mode are subject to enforced daily and monthly quota limits until upgraded under commercial agreement.',
      'No warranty or guarantee of recipient inbox folder placement is made; delivery outcomes reflect remote mail server acceptance.',
    ],
  },
  aup: {
    title: 'Acceptable Use Policy',
    body: [
      'FastConnect prohibits unsolicited bulk email, purchased or scraped mailing lists, phishing, malware distribution, spoofing of unowned domains and evasion of unsubscribe or suppression lists.',
      'Violations resulting in elevated complaint or bounce rates may trigger automated sending suspension to protect shared infrastructure reputation.',
    ],
  },
  dpa: {
    title: 'Data Processing Agreement (Framework)',
    body: [
      'When processing personal email subscriber records on behalf of customer organizations, FastConnect acts as a technical data processor maintaining tenant-isolated storage in PostgreSQL and encrypted DKIM key storage.',
      'Executed customer-specific Data Processing Agreement addenda are provided upon Enterprise or commercial workspace onboarding via legal@fastconnect.in.',
    ],
  },
} as const;

export function LegalPage({ doc }: { doc: keyof typeof LEGAL_DOCS }) {
  const content = LEGAL_DOCS[doc];
  return (
    <>
      <SeoHead
        title={content.title}
        description={`FastConnect ${content.title} governing platform use, security and data handling.`}
        canonicalPath={`/legal/${doc}`}
      />
      <section className="bg-obsidian-grid border-b border-white/10 py-14 text-white">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-2">
          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <Shield className="h-3.5 w-3.5" /> Legal &amp; Compliance
          </div>
          <h1 className="text-3xl font-extrabold text-white">{content.title}</h1>
        </div>
      </section>
      <section className="bg-paper-grid py-12">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="space-y-4 rounded-2xl border border-[#111816]/12 bg-white p-8 text-sm leading-relaxed text-[#4A5551]">
            {content.body.map((para) => (
              <p key={para}>{para}</p>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
