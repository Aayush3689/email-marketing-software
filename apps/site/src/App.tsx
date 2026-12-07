import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SiteLayout } from './components/SiteLayout.js';
import { getLoginUrl, getRegisterUrl } from './config/siteConfig.js';

const HomePage = lazy(() => import('./pages/HomePage.js').then((m) => ({ default: m.HomePage })));
const PricingPage = lazy(() =>
  import('./pages/PricingPage.js').then((m) => ({ default: m.PricingPage }))
);
const SolutionsPage = lazy(() =>
  import('./pages/SolutionsPage.js').then((m) => ({ default: m.SolutionsPage }))
);
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage.js').then((m) => ({ default: m.ProductDetailPage }))
);
const DocsPage = lazy(() => import('./pages/DocsPage.js').then((m) => ({ default: m.DocsPage })));
const ResourcesHubPage = lazy(() =>
  import('./pages/ResourcesAndContentPages.js').then((m) => ({ default: m.ResourcesHubPage }))
);
const SystemStatusPage = lazy(() =>
  import('./pages/ResourcesAndContentPages.js').then((m) => ({ default: m.SystemStatusPage }))
);
const CompanyPage = lazy(() =>
  import('./pages/ResourcesAndContentPages.js').then((m) => ({ default: m.CompanyPage }))
);
const LegalPage = lazy(() =>
  import('./pages/ResourcesAndContentPages.js').then((m) => ({ default: m.LegalPage }))
);

function PageLoader() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-24 text-center text-sm text-slate-500">
      Loading page...
    </div>
  );
}

function ExternalPortalRedirect({ to, label }: { to: string; label: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-24 text-center">
      <h1 className="text-xl font-semibold text-slate-900">Redirecting to {label}...</h1>
      <p className="mt-2 text-sm text-slate-600">
        Customer authentication lives on the application portal.
      </p>
      <a
        href={to}
        className="mt-4 inline-flex items-center justify-center rounded-lg bg-[#0d4d42] px-4 py-2 text-sm font-semibold text-white"
      >
        Continue to {label}
      </a>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <SiteLayout>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/solutions" element={<SolutionsPage />} />
            <Route path="/pricing" element={<PricingPage />} />

            <Route path="/products/:slug" element={<ProductDetailPage />} />

            <Route path="/developers" element={<DocsPage section="quickstart" />} />
            <Route path="/docs" element={<DocsPage section="api" />} />
            <Route path="/docs/api" element={<DocsPage section="api" />} />
            <Route path="/docs/smtp" element={<DocsPage section="smtp" />} />
            <Route path="/docs/quickstart" element={<DocsPage section="quickstart" />} />
            <Route path="/docs/integrations" element={<DocsPage section="integrations" />} />
            <Route path="/docs/api-reference" element={<DocsPage section="api-reference" />} />
            <Route path="/docs/webhooks" element={<DocsPage section="webhooks" />} />

            <Route path="/resources" element={<ResourcesHubPage section="hub" />} />
            <Route path="/resources/guides" element={<ResourcesHubPage section="guides" />} />
            <Route path="/resources/tutorials" element={<ResourcesHubPage section="tutorials" />} />
            <Route
              path="/resources/deliverability"
              element={<ResourcesHubPage section="deliverability" />}
            />
            <Route path="/blog" element={<ResourcesHubPage section="blog" />} />
            <Route path="/support" element={<ResourcesHubPage section="support" />} />
            <Route path="/status" element={<SystemStatusPage />} />

            <Route path="/company/about" element={<CompanyPage page="about" />} />
            <Route path="/company/contact" element={<CompanyPage page="contact" />} />

            <Route path="/legal/privacy" element={<LegalPage doc="privacy" />} />
            <Route path="/legal/terms" element={<LegalPage doc="terms" />} />
            <Route path="/legal/aup" element={<LegalPage doc="aup" />} />
            <Route path="/legal/dpa" element={<LegalPage doc="dpa" />} />

            <Route
              path="/login"
              element={
                <ExternalPortalRedirect to={getLoginUrl()} label="Customer Console Login" />
              }
            />
            <Route
              path="/register"
              element={
                <ExternalPortalRedirect
                  to={getRegisterUrl()}
                  label="Create FastConnect Workspace"
                />
              }
            />
            <Route
              path="/signup"
              element={
                <ExternalPortalRedirect
                  to={getRegisterUrl()}
                  label="Create FastConnect Workspace"
                />
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </SiteLayout>
    </BrowserRouter>
  );
}
