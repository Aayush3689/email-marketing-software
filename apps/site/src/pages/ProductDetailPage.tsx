import { ArrowLeft, ArrowRight, CheckCircle2, Info } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  DeliverabilityShieldDiagram,
  DeliveryArchitectureDiagram,
  MarketingWorkspacePreview,
} from '../components/PlatformDiagrams.js';
import { SeoHead } from '../components/SeoHead.js';
import { getRegisterUrl } from '../config/siteConfig.js';
import { PRODUCT_CATALOG } from '../data/productsCatalog.js';

export function ProductDetailPage({ forcedSlug }: { forcedSlug?: string | undefined }) {
  const params = useParams<{ slug?: string }>();
  const slug = forcedSlug ?? params.slug ?? 'email-api';
  const spec = PRODUCT_CATALOG[slug] ?? PRODUCT_CATALOG['email-api']!;

  return (
    <>
      <SeoHead
        title={spec.title}
        description={spec.seoDescription}
        canonicalPath={`/products/${spec.slug}`}
      />

      <section className="border-b border-slate-200 bg-white py-14 md:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to platform overview
          </Link>

          <div className="mt-6 grid items-start gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                {spec.eyebrow}
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-5xl">
                {spec.headline}
              </h1>
              <p className="text-base leading-relaxed text-slate-600">{spec.summary}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href={getRegisterUrl()}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Get Started <ArrowRight className="h-4 w-4" />
                </a>
                <Link
                  to={spec.relatedDocsPath}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {spec.relatedDocsLabel}
                </Link>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#fafaf9] p-5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Technical Specifications
              </h2>
              <dl className="mt-4 divide-y divide-slate-200/80 text-xs">
                {spec.technicalSpecs.map((item) => (
                  <div key={item.label} className="py-2.5">
                    <dt className="font-medium text-slate-500">{item.label}</dt>
                    <dd className="mt-0.5 font-mono text-slate-900 break-words">{item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-5 md:grid-cols-2">
          {spec.capabilities.map((cap) => (
            <div
              key={cap.title}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-700" />
                <h3 className="text-base font-semibold text-slate-900">{cap.title}</h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{cap.detail}</p>
            </div>
          ))}
        </div>

        {spec.codeSnippet && (
          <div className="mt-10 min-w-0 rounded-2xl border border-slate-200 bg-slate-950 p-6 text-slate-100">
            <div className="text-xs font-semibold text-blue-300">{spec.codeTitle}</div>
            <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-slate-200">
              <code>{spec.codeSnippet}</code>
            </pre>
          </div>
        )}

        {spec.notes && spec.notes.length > 0 && (
          <div className="mt-8 rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-slate-700">
            {spec.notes.map((n) => (
              <div key={n} className="flex items-start gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <span>{n}</span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-12">
          {spec.slug === 'email-marketing' ? (
            <MarketingWorkspacePreview />
          ) : spec.slug === 'deliverability' || spec.slug === 'domain-authentication' ? (
            <DeliverabilityShieldDiagram />
          ) : (
            <DeliveryArchitectureDiagram />
          )}
        </div>
      </section>
    </>
  );
}
