import { Link } from 'react-router-dom';
import { FOOTER_COLUMNS, getLoginUrl, getRegisterUrl, SITE_META } from '../config/siteConfig.js';
import { BrandLogo } from './BrandLogo.js';

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-slate-200 bg-slate-950 text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-[260px_1fr]">
          <div className="space-y-4">
            <Link to="/" aria-label="FastConnect Home">
              <BrandLogo dark />
            </Link>
            <p className="text-sm leading-relaxed text-slate-400">
              Email infrastructure, transactional API, authenticated SMTP relay, domain authentication, and marketing automation on one unified architecture.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              <a
                href={getRegisterUrl()}
                className="font-medium text-blue-400 hover:text-blue-300"
              >
                Create workspace →
              </a>
              <a
                href={getLoginUrl()}
                className="font-medium text-slate-300 hover:text-white"
              >
                Sign in to App
              </a>
            </div>
            <div className="pt-2 text-xs text-slate-500">
              <div>Dashboard: <span className="font-mono text-slate-400">app.fastconnect.in</span></div>
              <div>REST API: <span className="font-mono text-slate-400">api.fastconnect.in</span></div>
              <div>SMTP Relay: <span className="font-mono text-slate-400">{SITE_META.smtpHost}</span></div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-5">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading}>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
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

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-slate-800 pt-8 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>© {year} FastConnect. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <a href={SITE_META.mailOrigin} className="hover:text-slate-300">
              Webmail
            </a>
            <Link to="/status" className="hover:text-slate-300">
              System Status
            </Link>
            <Link to="/company/contact" className="hover:text-slate-300">
              {SITE_META.contactEmail}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
