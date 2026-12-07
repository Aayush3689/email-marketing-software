import { Link } from 'react-router-dom';
import { FOOTER_COLUMNS, getLoginUrl, getRegisterUrl, SITE_META } from '../config/siteConfig.js';
import { BrandLogo } from './BrandLogo.js';

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="relative overflow-hidden border-t border-white/10 bg-[#090D0C] text-slate-300">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent"
      />
      <div
        aria-hidden="true"
        className="bg-dot-matrix pointer-events-none absolute right-0 top-0 h-64 w-96 opacity-25"
      />

      <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="grid gap-12 lg:grid-cols-[280px_1fr]">
          <div className="space-y-5">
            <Link to="/" aria-label="FastConnect Home">
              <BrandLogo dark />
            </Link>
            <p className="text-sm leading-relaxed text-slate-400">
              Email infrastructure, transactional API, authenticated SMTP relay, domain authentication, and marketing automation on one unified architecture.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <a
                href={getRegisterUrl()}
                className="inline-flex items-center rounded-md bg-[#2DD4A0] px-3.5 py-1.5 font-semibold text-[#06130F] transition-colors hover:bg-[#49E3B3]"
              >
                Create workspace
              </a>
              <a
                href={getLoginUrl()}
                className="font-medium text-slate-300 transition-colors hover:text-white"
              >
                Sign in to App →
              </a>
            </div>
            <div className="space-y-1 border-t border-white/10 pt-4 font-mono text-[11px] text-slate-400">
              <div>Console: <span className="text-emerald-300">app.fastconnect.in</span></div>
              <div>REST API: <span className="text-emerald-300">api.fastconnect.in</span></div>
              <div>SMTP Relay: <span className="text-emerald-300">{SITE_META.smtpHost}</span></div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-5">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading}>
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-400">
                  {col.heading}
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {col.links.map((item) => (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className="text-slate-400 transition-colors hover:text-white"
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

        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-8 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>© {year} FastConnect. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-6">
            <a href={SITE_META.mailOrigin} className="transition-colors hover:text-slate-200">
              Webmail
            </a>
            <Link to="/status" className="transition-colors hover:text-slate-200">
              System Status
            </Link>
            <Link to="/company/contact" className="transition-colors hover:text-slate-200">
              {SITE_META.contactEmail}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
