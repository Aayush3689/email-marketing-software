import { Link } from 'react-router-dom';
import { FOOTER_COLUMNS, getLoginUrl, getRegisterUrl, SITE_META } from '../config/siteConfig.js';
import { BrandLogo } from './BrandLogo.js';

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-[#E5DFD3] bg-[#F3EFE6] text-[#4A524D]">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-18">
        <div className="grid gap-10 lg:grid-cols-[260px_1fr]">
          <div className="space-y-4">
            <Link to="/" aria-label="FastConnect Home">
              <BrandLogo />
            </Link>
            <p className="text-sm leading-relaxed text-[#57605B]">
              Email infrastructure, transactional API, authenticated SMTP relay, domain authentication, and marketing automation on one reliable platform.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <a
                href={getRegisterUrl()}
                className="rounded-md bg-[#0E6B53] px-3.5 py-2 font-semibold text-white transition-colors hover:bg-[#0A5340]"
              >
                Create workspace
              </a>
              <a
                href={getLoginUrl()}
                className="font-semibold text-[#1E2220] transition-colors hover:text-[#0E6B53]"
              >
                Sign in to App →
              </a>
            </div>
            <div className="space-y-1 border-t border-[#E2DDD0] pt-4 text-xs text-[#57605B]">
              <div>
                App: <span className="font-mono text-[#1E2220]">app.fastconnect.in</span>
              </div>
              <div>
                API: <span className="font-mono text-[#1E2220]">api.fastconnect.in</span>
              </div>
              <div>
                SMTP: <span className="font-mono text-[#1E2220]">{SITE_META.smtpHost}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-5">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading}>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                  {col.heading}
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {col.links.map((item) => (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className="text-[#4A524D] transition-colors hover:text-[#1E2220]"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-[#E2DDD0] pt-8 text-xs text-[#57605B] sm:flex-row sm:items-center">
          <p>© {year} FastConnect. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-6">
            <a href={SITE_META.mailOrigin} className="transition-colors hover:text-[#1E2220]">
              Webmail
            </a>
            <Link
              to="/status"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-[#1E2220]"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
              System Status
            </Link>
            <Link to="/company/contact" className="transition-colors hover:text-[#1E2220]">
              {SITE_META.contactEmail}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
