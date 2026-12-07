import { AlertCircle, ArrowRight, Check } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SeoHead } from '../components/SeoHead.js';
import {
  type BillingInterval,
  formatTierPriceDisplay,
  PRICING_COMPARISON_ROWS,
  PRICING_POLICY_NOTICE,
  PRICING_TIERS,
} from '../config/pricing.js';
import { getRegisterUrl } from '../config/siteConfig.js';

export function PricingPage() {
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [selectedVolumeId, setSelectedVolumeId] = useState<string>('growth');
  const selectedTier = PRICING_TIERS.find((t) => t.id === selectedVolumeId) ?? PRICING_TIERS[2];

  return (
    <>
      <SeoHead
        title="Pricing & Quotas"
        description="Transparent SaaS pricing dimensions for FastConnect: monthly email volumes, verified sending domains, hosted mailboxes, API & SMTP access, and commercial activation terms."
        canonicalPath="/pricing"
      />

      <section className="border-b border-slate-200 bg-white py-16 md:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Pricing &amp; Plans
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-5xl">
              Predictable email infrastructure pricing as your sending grows.
            </h1>
            <p className="text-base leading-relaxed text-slate-600">
              Every plan includes our core REST API, SMTP Relay (ports 587 &amp; 465), 2048-bit DKIM signing, suppression management, normalized subscriber CRM, and delivery event tracing.
            </p>
          </div>

          <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3 text-xs leading-relaxed text-amber-950">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <strong>{PRICING_POLICY_NOTICE.headline}:</strong> {PRICING_POLICY_NOTICE.body}
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setInterval('monthly')}
                  className={`rounded-md px-3.5 py-1.5 transition-colors cursor-pointer ${
                    interval === 'monthly'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly Reference
                </button>
                <button
                  type="button"
                  onClick={() => setInterval('annual')}
                  className={`rounded-md px-3.5 py-1.5 transition-colors cursor-pointer ${
                    interval === 'annual'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Annual Presentation
                </button>
              </div>
              {interval === 'annual' && (
                <span className="text-xs text-slate-500">{PRICING_POLICY_NOTICE.annualNote}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1 font-medium text-slate-600">Monthly volume target:</span>
              {PRICING_TIERS.map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setSelectedVolumeId(tier.id)}
                  className={`rounded-md border px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    selectedVolumeId === tier.id
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tier.monthlyEmailVolume >= 1_000_000
                    ? `${(tier.monthlyEmailVolume / 1_000_000).toFixed(tier.monthlyEmailVolume % 1_000_000 === 0 ? 0 : 1)}M${tier.id === 'enterprise' ? '+' : ''}`
                    : `${Math.round(tier.monthlyEmailVolume / 1_000)}k`}
                </button>
              ))}
            </div>
          </div>

          {selectedTier && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
              <span>
                Recommended tier for{' '}
                <strong className="text-slate-950">
                  {selectedTier.monthlyEmailVolume.toLocaleString()} emails/mo
                </strong>
                :{' '}
                <strong className="text-blue-800">{selectedTier.name}</strong> ({selectedTier.maxDomains.toLocaleString()}{' '}
                verified domains, {selectedTier.maxMailboxes.toLocaleString()} hosted mailboxes){' '}
              </span>
              <span className="font-medium text-slate-900">
                {formatTierPriceDisplay(selectedTier, interval).main} · {selectedTier.pricingStatusLabel}
              </span>
            </div>
          )}

          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-5">
            {PRICING_TIERS.map((tier) => {
              const price = formatTierPriceDisplay(tier, interval);
              const isSelected = selectedVolumeId === tier.id;
              return (
                <div
                  key={tier.id}
                  className={`flex flex-col justify-between rounded-2xl border p-6 transition-shadow ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/30 shadow-md ring-1 ring-blue-600/20'
                      : tier.highlighted
                        ? 'border-blue-300 bg-blue-50/15 shadow-xs'
                        : 'border-slate-200 bg-[#fafaf9]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-slate-900">{tier.name}</h2>
                      {tier.badge && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                          {tier.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 min-h-[42px] text-xs leading-relaxed text-slate-600">
                      {tier.tagline}
                    </p>

                    <div className="mt-5 border-t border-slate-200/80 pt-5">
                      <div className="text-3xl font-bold text-slate-950">{price.main}</div>
                      <div className="mt-1 text-[11px] leading-snug text-slate-500">{price.sub}</div>
                    </div>

                    <div className="mt-4 space-y-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                      <div className="font-semibold text-slate-900">
                        {tier.monthlyEmailVolume.toLocaleString()} emails / mo
                      </div>
                      {tier.dailyQuota && (
                        <div className="text-[11px] text-slate-600">
                          {tier.dailyQuota.toLocaleString()} / day sandbox limit
                        </div>
                      )}
                      <div className="text-[11px] text-slate-600">
                        {tier.maxDomains.toLocaleString()} domains • {tier.maxMailboxes.toLocaleString()} mailboxes
                      </div>
                      <div className="text-[11px] text-slate-500">{tier.subscriberLimitNote}</div>
                    </div>

                    <ul className="mt-5 space-y-2 text-xs text-slate-700">
                      {tier.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 space-y-2 pt-4">
                    {tier.ctaType === 'contact' ? (
                      <Link
                        to="/company/contact"
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                      >
                        {tier.ctaLabel}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <a
                        href={getRegisterUrl(tier.id)}
                        className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors ${
                          tier.highlighted
                            ? 'bg-blue-700 text-white hover:bg-blue-800'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        {tier.ctaLabel}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <div className="text-center text-[10px] text-slate-500">
                      {tier.pricingStatusLabel}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Feature Matrix */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <h2 className="text-xl font-bold text-slate-950">Plan Capability Comparison</h2>
        <p className="mt-1 text-sm text-slate-600">
          Quota limits reflect actual backend billing and organization schema structures configured in FastConnect.
        </p>

        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                <th className="py-3.5 px-4 font-semibold">Dimension</th>
                <th className="py-3.5 px-4 font-semibold">Sandbox / Trial</th>
                <th className="py-3.5 px-4 font-semibold">Starter</th>
                <th className="py-3.5 px-4 font-semibold">Growth</th>
                <th className="py-3.5 px-4 font-semibold">Business / Scale</th>
                <th className="py-3.5 px-4 font-semibold">Enterprise</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {PRICING_COMPARISON_ROWS.map((row) => (
                <tr key={row.capability}>
                  <td className="py-3 px-4 font-medium text-slate-900">{row.capability}</td>
                  <td className="py-3 px-4">{row.trial}</td>
                  <td className="py-3 px-4">{row.starter}</td>
                  <td className="py-3 px-4 font-medium text-blue-900">{row.growth}</td>
                  <td className="py-3 px-4">{row.scale}</td>
                  <td className="py-3 px-4">{row.enterprise}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
