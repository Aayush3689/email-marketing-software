import { ArrowLeft, ArrowRight, CheckCircle2, Info } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Reveal } from '../components/MotionPrimitives.js';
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

      <section className="border-b border-[#E7E1D3] bg-[#F4EFE2] py-10 sm:py-14 md:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C6460] transition-colors hover:text-[#1E2220]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to platform overview
          </Link>

          <div className="mt-6 grid items-start gap-8 sm:gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="min-w-0 space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                {spec.eyebrow}
              </div>
              <h1 className="font-display text-[1.9rem] font-extrabold leading-[1.14] tracking-tight text-[#1E2220] sm:text-5xl">
                {spec.headline}
              </h1>
              <p className="text-base leading-relaxed text-[#3F4743]">{spec.summary}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href={getRegisterUrl()}
                  className="inline-flex items-center gap-2 rounded-md bg-[#0E6B53] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0A5340]"
                >
                  Get Started <ArrowRight className="h-4 w-4" />
                </a>
                <Link
                  to={spec.relatedDocsPath}
                  className="inline-flex items-center gap-2 rounded-md border border-[#DCD6C8] bg-white px-5 py-2.5 text-sm font-semibold text-[#1E2220] transition-colors hover:bg-[#FAF8F4]"
                >
                  {spec.relatedDocsLabel}
                </Link>
              </div>
            </div>

            <div className="min-w-0">
              <div className="min-w-0 rounded-2xl border border-[#E5E0D5] bg-white p-5 shadow-xs">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#5C6460]">
                  Technical Specifications
                </h2>
                <dl className="mt-4 divide-y divide-[#EFEAE0] text-xs">
                  {spec.technicalSpecs.map((item) => (
                    <div key={item.label} className="min-w-0 py-2.5">
                      <dt className="font-medium text-[#5C6460]">{item.label}</dt>
                      <dd className="mt-0.5 font-mono text-[#1E2220] break-all sm:break-words">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#FAF8F4] py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-5 md:grid-cols-2">
            {spec.capabilities.map((cap, idx) => (
              <Reveal key={cap.title} delayMs={(idx % 2) * 65}>
                <div className="h-full rounded-2xl border border-[#E5E0D5] bg-white p-6 shadow-xs transition-all hover:border-[#0E6B53]/35">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0E6B53]" />
                    <h3 className="text-base font-bold text-[#1E2220]">{cap.title}</h3>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#4A524D]">{cap.detail}</p>
                </div>
              </Reveal>
            ))}
          </div>

          {spec.codeSnippet && (
            <Reveal delayMs={80}>
              <div className="mt-10 min-w-0 rounded-2xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
                <div className="text-xs font-bold text-[#0E6B53]">{spec.codeTitle}</div>
                <pre className="mt-3 overflow-x-auto rounded-xl bg-[#FAF8F4] p-4 font-mono text-xs leading-relaxed text-[#22252A]">
                  <code>{spec.codeSnippet}</code>
                </pre>
              </div>
            </Reveal>
          )}

          {spec.notes && spec.notes.length > 0 && (
            <div className="mt-8 rounded-xl border border-[#0E6B53]/20 bg-[#E4F3ED]/60 p-4 text-xs text-[#1E2220]">
              {spec.notes.map((n) => (
                <div key={n} className="flex items-start gap-2">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0E6B53]" />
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
