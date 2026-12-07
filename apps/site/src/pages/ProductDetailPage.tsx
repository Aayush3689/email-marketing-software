import { ArrowLeft, ArrowRight, CheckCircle2, Info } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { CornerBrackets, Reveal, SectionEyebrow } from '../components/MotionPrimitives.js';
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

      <section className="bg-obsidian-grid border-b border-white/10 py-14 text-white md:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to platform overview
          </Link>

          <div className="mt-6 grid items-start gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <Reveal className="space-y-5">
              <SectionEyebrow code="PRODUCT" label={spec.eyebrow} dark />
              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                {spec.headline}
              </h1>
              <p className="text-base leading-relaxed text-slate-300">{spec.summary}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href={getRegisterUrl()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2DD4A0] px-5 py-2.5 text-sm font-bold text-[#06130F] transition-colors hover:bg-[#4EE5B6]"
                >
                  Get Started <ArrowRight className="h-4 w-4" />
                </a>
                <Link
                  to={spec.relatedDocsPath}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  {spec.relatedDocsLabel}
                </Link>
              </div>
            </Reveal>

            <Reveal delayMs={100} direction="right">
              <div className="relative rounded-2xl border border-white/15 bg-[#0D1412] p-5">
                <CornerBrackets dark />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Technical Specifications
                </h2>
                <dl className="mt-4 divide-y divide-white/10 text-xs">
                  {spec.technicalSpecs.map((item) => (
                    <div key={item.label} className="py-2.5">
                      <dt className="font-medium text-slate-400">{item.label}</dt>
                      <dd className="mt-0.5 font-mono text-slate-100 break-words">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      <section className="bg-paper-grid py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-5 md:grid-cols-2">
            {spec.capabilities.map((cap, idx) => (
              <Reveal key={cap.title} delayMs={(idx % 2) * 70}>
                <div className="h-full rounded-2xl border border-[#111816]/12 bg-white p-6 shadow-xs transition-all hover:border-[#0D5C4B]/35">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0D5C4B]" />
                    <h3 className="text-base font-bold text-[#111816]">{cap.title}</h3>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#4A5551]">{cap.detail}</p>
                </div>
              </Reveal>
            ))}
          </div>

          {spec.codeSnippet && (
            <Reveal delayMs={100}>
              <div className="relative mt-10 min-w-0 rounded-2xl border border-[#111816]/15 bg-[#090D0C] p-6 text-slate-100 shadow-xl">
                <CornerBrackets dark />
                <div className="font-mono text-xs font-semibold text-emerald-400">
                  {spec.codeTitle}
                </div>
                <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-slate-200">
                  <code>{spec.codeSnippet}</code>
                </pre>
              </div>
            </Reveal>
          )}

          {spec.notes && spec.notes.length > 0 && (
            <div className="mt-8 rounded-xl border border-[#0D5C4B]/20 bg-[#E4F3ED]/60 p-4 text-xs text-[#111816]">
              {spec.notes.map((n) => (
                <div key={n} className="flex items-start gap-2">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0D5C4B]" />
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
        </div>
      </section>
    </>
  );
}
