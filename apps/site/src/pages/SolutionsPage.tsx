import { ArrowRight, Building2, Code2, Server, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Reveal, SectionEyebrow } from '../components/MotionPrimitives.js';
import { SeoHead } from '../components/SeoHead.js';
import { getRegisterUrl } from '../config/siteConfig.js';

const SOLUTIONS = [
  {
    title: 'SaaS Product & Engineering Teams',
    icon: Code2,
    summary:
      'Power authentication emails, notifications and billing receipts via /v1/emails or STARTTLS port 587 with least-privilege API keys.',
    points: [
      'Separate test (mk_test_*) and production (mk_live_*) API keys',
      'Per-key domain restrictions, IP allowlists and automatic sliding rate limits',
      'Idempotency keys to guarantee single delivery across retries',
      'Signed webhooks for bounced, delivered, deferred and complained events',
    ],
    ctaLabel: 'Read API Docs',
    ctaTo: '/docs/api',
  },
  {
    title: 'Multi-Domain Agencies & Operators',
    icon: Building2,
    summary:
      'Manage multiple client domains, DNS verification, 2048-bit DKIM keys, hosted webmail mailboxes and scoped credentials under organized workspaces.',
    points: [
      'Per-domain verification, SPF/DKIM/DMARC evaluation and DKIM selector rotation',
      'Custom return-path subdomains and tracking CNAME domains per domain',
      'Dedicated hosted Dovecot webmail mailboxes and aliases per verified domain',
      'Role-based workspace controls (owner, admin, developer, read_only_analyst)',
    ],
    ctaLabel: 'Explore Domain Authentication',
    ctaTo: '/products/domain-authentication',
  },
  {
    title: 'Newsletters, Creators & Lifecycle Marketers',
    icon: Users,
    summary:
      'Unify subscriber CRM, broadcasts, drip sequences and visual trigger automations without paying for duplicate contact copies.',
    points: [
      'Single normalized contact table synced centrally with tag IDs',
      'Full-width Broadcast Composer with offline draft recovery & conflict checks',
      'Boolean segment builder across subscriber profile fields & engagement score',
      'Embeddable signup forms & hosted landing pages with consent tracking',
    ],
    ctaLabel: 'Explore Email Marketing',
    ctaTo: '/products/email-marketing',
  },
  {
    title: 'DevOps & Infrastructure-Conscious Teams',
    icon: Server,
    summary:
      'Deploy and operate an observable email pipeline backed by PostgreSQL, Redis, RabbitMQ, Dovecot and our Rust SMTP engine (mail-engine).',
    points: [
      'Memory-safe Rust outbound & inbound MTA with fail-closed DKIM enforcement',
      'Prometheus metrics endpoint (/metrics) and live health/readiness probes',
      'Audit logging across API key creation, SMTP provisioning and DNS changes',
      'Live SMTP handshake & authentication verification tool in Developer Center',
    ],
    ctaLabel: 'Inspect Architecture & Status',
    ctaTo: '/status',
  },
] as const;

export function SolutionsPage() {
  return (
    <>
      <SeoHead
        title="Solutions"
        description="See how engineering teams, agencies, creators and DevOps operators run transactional APIs, SMTP relay, webmail and email marketing on FastConnect."
        canonicalPath="/solutions"
      />

      <section className="bg-obsidian-grid border-b border-white/10 py-16 text-white md:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal className="max-w-3xl space-y-4">
            <SectionEyebrow code="SOLUTIONS" label="Use Cases & Workloads" dark />
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              Built for teams shipping reliable email across apps and audiences.
            </h1>
            <p className="text-base leading-relaxed text-slate-300">
              Whether your primary workload is application-triggered REST emails, legacy framework SMTP relay, or structured lifecycle marketing, FastConnect unifies delivery and telemetry cleanly.
            </p>
          </Reveal>
        </div>
      </section>

      <section className="bg-paper-grid py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2">
            {SOLUTIONS.map((sol, idx) => {
              const Icon = sol.icon;
              return (
                <Reveal key={sol.title} delayMs={(idx % 2) * 80}>
                  <div className="flex h-full flex-col justify-between rounded-2xl border border-[#111816]/12 bg-white p-7 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#0D5C4B]/40 hover:shadow-md">
                    <div>
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#0D5C4B]/15 bg-[#E4F3ED] text-[#0D5C4B]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <h2 className="mt-5 text-xl font-bold text-[#111816]">{sol.title}</h2>
                      <p className="mt-2 text-sm leading-relaxed text-[#4A5551]">{sol.summary}</p>
                      <ul className="mt-5 space-y-2 text-xs text-[#4A5551]">
                        {sol.points.map((pt) => (
                          <li
                            key={pt}
                            className="rounded-lg border border-[#111816]/8 bg-[#FAF8F4] px-3 py-2"
                          >
                            {pt}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6 flex items-center justify-between border-t border-[#111816]/10 pt-4 text-xs">
                      <Link
                        to={sol.ctaTo}
                        className="inline-flex items-center gap-1 font-semibold text-[#0D5C4B] hover:text-[#094437]"
                      >
                        {sol.ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                      <a
                        href={getRegisterUrl()}
                        className="font-medium text-[#5C6662] hover:text-[#111816]"
                      >
                        Create workspace →
                      </a>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
}
