import { AlertCircle, ArrowRight, Building2, Check, ChevronDown, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Reveal } from '../components/MotionPrimitives.js';
import { SeoHead } from '../components/SeoHead.js';
import {
  type BillingInterval,
  formatTierPriceDisplay,
  PRICING_COMPARISON_ROWS,
  PRICING_POLICY_NOTICE,
  PRICING_TIERS,
} from '../config/pricing.js';
import { getRegisterUrl } from '../config/siteConfig.js';

const CORE_PLANS = PRICING_TIERS.slice(0, 4);
const ENTERPRISE_PLAN = PRICING_TIERS[4]!;

const INCLUDED_IN_EVERY_PLAN = [
  'REST API (POST /v1/emails) & attachments',
  'Authenticated STARTTLS (587) & Implicit TLS (465)',
  'Fail-closed 2048-bit RSA DKIM signing in Rust',
  'Automated hard-bounce & complaint suppressions',
  'Normalized subscriber CRM, tags & segments',
  'Real SMTP 250 OK traces & signed webhooks',
] as const;

const PRICING_FAQS = [
  {
    q: 'How does the free Sandbox tier work when I sign up?',
    a: 'Every new workspace automatically provisions on Sandbox limits (500 emails/day and 10,000 emails/month) so you can verify domains, generate scoped API keys and SMTP credentials, and trace live deliveries with no credit card required.',
  },
  {
    q: 'Are paid tier rates finalized and self-serve with Stripe?',
    a: 'Self-service Stripe billing is currently disabled in production. Displayed Starter, Growth, Business / Scale, and Enterprise monthly numbers mirror backend reference plans and require commercial approval to activate higher sending quotas.',
  },
  {
    q: 'Are dedicated IP pools included automatically on every plan?',
    a: 'No. Standard organizations send over shared FastConnect outbound MTA pools (mail-engine). Dedicated IP pool isolation is available when provisioned under Business / Scale or Enterprise agreements.',
  },
  {
    q: 'Do you charge multiple times if a contact is in several campaigns or tags?',
    a: 'No. Contacts are stored once in a single normalized audience table linked cleanly to tags, dynamic segments, broadcasts, sequences, and automations.',
  },
] as const;

export function PricingPage() {
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [selectedTierId, setSelectedTierId] = useState<string>('growth');

  const selectedIndex = Math.max(
    0,
    PRICING_TIERS.findIndex((t) => t.id === selectedTierId)
  );
  const selectedTier = PRICING_TIERS[selectedIndex] ?? PRICING_TIERS[2]!;
  const selectedPrice = formatTierPriceDisplay(selectedTier, interval);

  return (
    <>
      <SeoHead
        title="Pricing & Quotas"
        description="Transparent SaaS pricing dimensions for FastConnect: monthly email volumes, verified sending domains, hosted mailboxes, API & SMTP access, and commercial activation terms."
        canonicalPath="/pricing"
      />

      {/* Section 1: Clean Light Hero + Interactive Postmark-style Volume Estimator */}
      <section className="border-b border-[#E7E1D3] bg-[#F4EFE2] py-12 sm:py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="font-display text-[1.95rem] font-extrabold leading-[1.14] tracking-tight text-[#1E2220] sm:text-5xl">
              Transparent pricing built around real sending volume
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-[#3F4743] sm:text-base">
              Start on free Sandbox quotas at signup. Scale domains, hosted mailboxes, and monthly throughput cleanly as your organization grows.
            </p>

            {/* Clean Billing Interval Toggle */}
            <div className="mt-7 inline-flex flex-wrap items-center justify-center gap-1 rounded-lg border border-[#DCD6C8] bg-white p-1 text-xs font-semibold shadow-xs">
              <button
                type="button"
                onClick={() => setInterval('monthly')}
                className={`rounded-md px-4 py-2 transition-colors cursor-pointer ${
                  interval === 'monthly'
                    ? 'bg-[#0E6B53] text-white'
                    : 'text-[#4A524D] hover:text-[#1E2220]'
                }`}
              >
                Monthly Reference
              </button>
              <button
                type="button"
                onClick={() => setInterval('annual')}
                className={`rounded-md px-4 py-2 transition-colors cursor-pointer ${
                  interval === 'annual'
                    ? 'bg-[#0E6B53] text-white'
                    : 'text-[#4A524D] hover:text-[#1E2220]'
                }`}
              >
                Annual Presentation
              </button>
            </div>
            {interval === 'annual' && (
              <p className="mt-2.5 text-xs text-[#5C6460]">{PRICING_POLICY_NOTICE.annualNote}</p>
            )}
          </div>

          {/* Interactive Postmark-style Estimator + Spotlight Card */}
          <div className="mt-10 rounded-2xl border border-[#E2DDD0] bg-white p-5 shadow-[0_10px_30px_rgba(30,34,32,0.06)] sm:p-8">
            <div className="grid items-center gap-8 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="volume-range-slider"
                    className="text-sm font-bold text-[#1E2220]"
                  >
                    Estimate your monthly email volume
                  </label>
                  <span className="rounded-md bg-[#E4F3ED] px-2.5 py-1 font-mono text-xs font-semibold text-[#0E6B53]">
                    {selectedTier.monthlyEmailVolume.toLocaleString()}
                    {selectedTier.id === 'enterprise' ? '+' : ''} emails / mo
                  </span>
                </div>

                {/* Accessible Range Slider for Touch & Desktop */}
                <input
                  id="volume-range-slider"
                  type="range"
                  min={0}
                  max={PRICING_TIERS.length - 1}
                  step={1}
                  value={selectedIndex}
                  onChange={(e) => {
                    const next = PRICING_TIERS[Number(e.target.value)];
                    if (next) setSelectedTierId(next.id);
                  }}
                  className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-[#E7E2D8] accent-[#0E6B53]"
                />

                {/* Clickable Milestone Pills (touch-friendly on 320px+) */}
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                  {PRICING_TIERS.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setSelectedTierId(tier.id)}
                      className={`rounded-md border px-2 py-2 text-center text-[11px] font-semibold transition-colors cursor-pointer ${
                        selectedTierId === tier.id
                          ? 'border-[#0E6B53] bg-[#0E6B53] text-white'
                          : 'border-[#E5E0D5] bg-[#FAF8F4] text-[#4A524D] hover:border-[#0E6B53]/40'
                      }`}
                    >
                      <div className="font-mono">
                        {tier.monthlyEmailVolume >= 1_000_000
                          ? `${(tier.monthlyEmailVolume / 1_000_000).toFixed(
                              tier.monthlyEmailVolume % 1_000_000 === 0 ? 0 : 1
                            )}M${tier.id === 'enterprise' ? '+' : ''}`
                          : `${Math.round(tier.monthlyEmailVolume / 1_000)}k`}
                      </div>
                      <div className="truncate text-[10px] opacity-85">{tier.name.split(' ')[0]}</div>
                    </button>
                  ))}
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-amber-700/15 bg-[#FBF0C4]/65 p-3.5 text-xs leading-relaxed text-[#3D351E]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
                  <div>
                    <strong>{PRICING_POLICY_NOTICE.headline}:</strong> {PRICING_POLICY_NOTICE.body}
                  </div>
                </div>
              </div>

              {/* Spotlight Recommended Plan Summary Box */}
              <div className="rounded-xl border border-[#0E6B53]/25 bg-[#F2F9F6] p-5 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                    Recommended Plan
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#1E2220] border border-[#E5E0D5]">
                    {selectedTier.pricingStatusLabel}
                  </span>
                </div>

                <div className="mt-3 space-y-1">
                  <h2 className="font-display text-2xl font-extrabold text-[#1E2220]">
                    {selectedTier.name}
                  </h2>
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    <span className="text-3xl font-extrabold text-[#1E2220]">
                      {selectedPrice.main}
                    </span>
                    <span className="text-xs text-[#4A524D]">{selectedPrice.sub}</span>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-white p-2.5 border border-[#E5E0D5]">
                    <div className="text-[11px] text-[#5C6460]">Verified Domains</div>
                    <div className="font-bold text-[#1E2220]">
                      Up to {selectedTier.maxDomains.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white p-2.5 border border-[#E5E0D5]">
                    <div className="text-[11px] text-[#5C6460]">Hosted Mailboxes</div>
                    <div className="font-bold text-[#1E2220]">
                      Up to {selectedTier.maxMailboxes.toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="mt-5">
                  {selectedTier.ctaType === 'contact' ? (
                    <Link
                      to="/company/contact"
                      className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0E6B53] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0A5340]"
                    >
                      {selectedTier.ctaLabel} <ArrowRight className="h-4 w-4" />
                    </Link>
                  ) : (
                    <a
                      href={getRegisterUrl(selectedTier.id)}
                      className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0E6B53] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0A5340]"
                    >
                      {selectedTier.ctaLabel} <ArrowRight className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Spacious 4-Column Core Plans + Full-Width Enterprise Strip */}
      <section className="border-b border-[#EFEAE0] bg-[#FAF8F4] py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            {CORE_PLANS.map((tier) => {
              const price = formatTierPriceDisplay(tier, interval);
              const isSelected = selectedTierId === tier.id;
              return (
                <div
                  key={tier.id}
                  className={`flex flex-col justify-between rounded-2xl border p-6 transition-all ${
                    isSelected
                      ? 'border-[#0E6B53] bg-white shadow-md ring-1 ring-[#0E6B53]/25'
                      : 'border-[#E5E0D5] bg-white hover:border-[#0E6B53]/40'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-[#1E2220]">{tier.name}</h3>
                      {tier.badge && (
                        <span className="rounded-full bg-[#E4F3ED] px-2.5 py-0.5 text-[10px] font-bold text-[#0E6B53]">
                          {tier.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 min-h-[40px] text-xs leading-relaxed text-[#4A524D]">
                      {tier.tagline}
                    </p>

                    <div className="mt-5 border-t border-[#EFEAE0] pt-4">
                      <div className="text-3xl font-extrabold text-[#1E2220]">{price.main}</div>
                      <div className="mt-1 text-[11px] text-[#5C6460]">{price.sub}</div>
                    </div>

                    <div className="mt-4 space-y-1 rounded-xl bg-[#FAF8F4] p-3 text-xs">
                      <div className="font-bold text-[#1E2220]">
                        {tier.monthlyEmailVolume.toLocaleString()} emails / mo
                      </div>
                      {tier.dailyQuota && (
                        <div className="text-[11px] text-[#4A524D]">
                          {tier.dailyQuota.toLocaleString()} / day sandbox cap
                        </div>
                      )}
                      <div className="text-[11px] text-[#4A524D]">
                        {tier.maxDomains.toLocaleString()} domains •{' '}
                        {tier.maxMailboxes.toLocaleString()} mailboxes
                      </div>
                    </div>

                    <ul className="mt-5 space-y-2 text-xs text-[#4A524D]">
                      {tier.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0E6B53]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 pt-4">
                    <a
                      href={getRegisterUrl(tier.id)}
                      className={`flex w-full items-center justify-center gap-1.5 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors ${
                        isSelected || tier.highlighted
                          ? 'bg-[#0E6B53] text-white hover:bg-[#0A5340]'
                          : 'bg-[#23272D] text-white hover:bg-[#111518]'
                      }`}
                    >
                      {tier.ctaLabel}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Dedicated Horizontal Enterprise Strip */}
          <Reveal className="mt-6">
            <div className="flex flex-col justify-between gap-6 rounded-2xl border border-[#DCD6C8] bg-[#F4EFE2] p-6 sm:p-8 md:flex-row md:items-center">
              <div className="max-w-2xl space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                  <Building2 className="h-3.5 w-3.5" /> High-Volume &amp; Dedicated Workloads
                </div>
                <h3 className="font-display text-2xl font-extrabold text-[#1E2220]">
                  {ENTERPRISE_PLAN.name} — {ENTERPRISE_PLAN.monthlyEmailVolume.toLocaleString()}+ emails / mo
                </h3>
                <p className="text-sm text-[#3F4743]">{ENTERPRISE_PLAN.tagline}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 pt-1 text-xs text-[#4A524D]">
                  {ENTERPRISE_PLAN.features.map((f) => (
                    <span key={f} className="inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-[#0E6B53]" /> {f}
                    </span>
                  ))}
                </div>
              </div>
              <div className="shrink-0">
                <Link
                  to="/company/contact"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#23272D] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#111518] md:w-auto"
                >
                  {ENTERPRISE_PLAN.ctaLabel} <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Section 3: Included in Every Plan Strip */}
      <section className="border-b border-[#EFEAE0] bg-white py-12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
            <ShieldCheck className="h-4 w-4" /> Included in every plan
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {INCLUDED_IN_EVERY_PLAN.map((item) => (
              <div
                key={item}
                className="flex items-center gap-2.5 rounded-lg border border-[#EFEAE0] bg-[#FAF8F4] px-4 py-3 text-xs font-medium text-[#1E2220]"
              >
                <Check className="h-4 w-4 shrink-0 text-[#0E6B53]" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4: Responsive Comparison (Cards on Mobile, Table on Desktop) */}
      <section className="border-b border-[#EFEAE0] bg-[#FAF8F4] py-14 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h2 className="font-display text-2xl font-extrabold text-[#1E2220]">
            Plan Capability Comparison
          </h2>
          <p className="mt-1 text-sm text-[#4A524D]">
            Quota limits reflect actual backend billing and organization schema structures configured in FastConnect.
          </p>

          {/* Small Mobile Stacked Comparison Cards (< md) */}
          <div className="mt-6 space-y-3 md:hidden">
            {PRICING_COMPARISON_ROWS.map((row) => (
              <div
                key={row.capability}
                className="rounded-xl border border-[#E5E0D5] bg-white p-4 text-xs"
              >
                <div className="font-bold text-[#1E2220]">{row.capability}</div>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[#EFEAE0] pt-2.5">
                  <div>
                    <dt className="text-[11px] text-[#5C6460]">Sandbox</dt>
                    <dd className="font-medium text-[#1E2220]">{row.trial}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#5C6460]">Starter</dt>
                    <dd className="font-medium text-[#1E2220]">{row.starter}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#0E6B53]">Growth</dt>
                    <dd className="font-semibold text-[#0E6B53]">{row.growth}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#5C6460]">Scale</dt>
                    <dd className="font-medium text-[#1E2220]">{row.scale}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[11px] text-[#5C6460]">Enterprise</dt>
                    <dd className="font-medium text-[#1E2220]">{row.enterprise}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>

          {/* Desktop Comparison Table (md+) */}
          <div className="mt-6 hidden overflow-x-auto rounded-2xl border border-[#E5E0D5] bg-white shadow-xs md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E0D5] bg-[#FAF8F4] text-[#4A524D]">
                  <th className="py-3.5 px-4 font-semibold">Dimension</th>
                  <th className="py-3.5 px-4 font-semibold">Sandbox / Trial</th>
                  <th className="py-3.5 px-4 font-semibold">Starter</th>
                  <th className="py-3.5 px-4 font-semibold text-[#0E6B53]">Growth</th>
                  <th className="py-3.5 px-4 font-semibold">Business / Scale</th>
                  <th className="py-3.5 px-4 font-semibold">Enterprise</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0] text-[#4A524D]">
                {PRICING_COMPARISON_ROWS.map((row) => (
                  <tr key={row.capability} className="hover:bg-[#FAF8F4]/70">
                    <td className="py-3 px-4 font-semibold text-[#1E2220]">{row.capability}</td>
                    <td className="py-3 px-4">{row.trial}</td>
                    <td className="py-3 px-4">{row.starter}</td>
                    <td className="py-3 px-4 font-semibold text-[#0E6B53]">{row.growth}</td>
                    <td className="py-3 px-4">{row.scale}</td>
                    <td className="py-3 px-4">{row.enterprise}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 5: Pricing FAQs */}
      <section className="bg-white py-14 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <h2 className="font-display text-2xl font-extrabold text-[#1E2220]">
            Frequently asked pricing questions
          </h2>
          <div className="mt-6 divide-y divide-[#EFEAE0] rounded-2xl border border-[#E5E0D5] bg-[#FAF8F4]">
            {PRICING_FAQS.map((faq) => (
              <details key={faq.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-[#1E2220]">
                  <span>{faq.q}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-[#5C6460] transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-xs leading-relaxed text-[#4A524D] sm:text-sm">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
