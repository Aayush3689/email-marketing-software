import { ChevronDown, Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  DEVELOPER_NAV_ITEMS,
  getLoginUrl,
  getRegisterUrl,
  type NavLinkItem,
  PRODUCT_NAV_ITEMS,
  RESOURCES_NAV_ITEMS,
} from '../config/siteConfig.js';
import { BrandLogo } from './BrandLogo.js';

type DropdownKey = 'product' | 'developers' | 'resources' | null;

export function SiteHeader() {
  const location = useLocation();
  const [openMenu, setOpenMenu] = useState<DropdownKey>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const darkHeader = !scrolled;

  const renderDropdownPanel = (items: readonly NavLinkItem[], twoCols = true) => (
    <div
      className={`absolute left-1/2 top-full z-50 mt-2 -translate-x-1/2 rounded-xl border p-3 shadow-2xl transition-all ${
        darkHeader
          ? 'border-white/15 bg-[#0D1412] text-white'
          : 'border-[#111816]/12 bg-white text-[#111816]'
      } ${twoCols ? 'w-[540px] grid grid-cols-2 gap-1.5' : 'w-[340px] grid grid-cols-1 gap-1'}`}
    >
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className={`rounded-lg p-2.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4A0] ${
            darkHeader ? 'hover:bg-white/6' : 'hover:bg-[#F7F4EC]'
          }`}
        >
          <div className={`text-sm font-semibold ${darkHeader ? 'text-white' : 'text-[#111816]'}`}>
            {item.label}
          </div>
          {item.description && (
            <div
              className={`mt-0.5 text-xs leading-snug ${
                darkHeader ? 'text-slate-400' : 'text-[#5C6662]'
              }`}
            >
              {item.description}
            </div>
          )}
        </Link>
      ))}
    </div>
  );

  const navLinkClass = `rounded-md px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
    darkHeader
      ? 'text-slate-300 hover:bg-white/8 hover:text-white'
      : 'text-[#3F4A45] hover:bg-[#111816]/6 hover:text-[#111816]'
  }`;

  return (
    <header
      ref={navRef}
      className={`sticky top-0 z-40 border-b backdrop-blur-md transition-colors duration-300 ${
        darkHeader
          ? 'border-white/10 bg-[#090D0C]/90 text-white'
          : 'border-[#111816]/10 bg-[#F7F4EC]/95 text-[#111816] shadow-xs'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          aria-label="FastConnect Home"
          className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4A0]"
        >
          <BrandLogo dark={darkHeader} />
        </Link>

        {/* Desktop Primary Navigation */}
        <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
          <div
            className="relative"
            onMouseEnter={() => setOpenMenu('product')}
            onMouseLeave={() => setOpenMenu(null)}
          >
            <button
              type="button"
              aria-expanded={openMenu === 'product'}
              onClick={() => setOpenMenu((m) => (m === 'product' ? null : 'product'))}
              className={`inline-flex items-center gap-1 ${navLinkClass}`}
            >
              Product
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  openMenu === 'product' ? 'rotate-180' : ''
                }`}
              />
            </button>
            {openMenu === 'product' && renderDropdownPanel(PRODUCT_NAV_ITEMS, true)}
          </div>

          <Link to="/solutions" className={navLinkClass}>
            Solutions
          </Link>

          <Link to="/pricing" className={navLinkClass}>
            Pricing
          </Link>

          <div
            className="relative"
            onMouseEnter={() => setOpenMenu('developers')}
            onMouseLeave={() => setOpenMenu(null)}
          >
            <button
              type="button"
              aria-expanded={openMenu === 'developers'}
              onClick={() => setOpenMenu((m) => (m === 'developers' ? null : 'developers'))}
              className={`inline-flex items-center gap-1 ${navLinkClass}`}
            >
              Developers
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  openMenu === 'developers' ? 'rotate-180' : ''
                }`}
              />
            </button>
            {openMenu === 'developers' && renderDropdownPanel(DEVELOPER_NAV_ITEMS, false)}
          </div>

          <div
            className="relative"
            onMouseEnter={() => setOpenMenu('resources')}
            onMouseLeave={() => setOpenMenu(null)}
          >
            <button
              type="button"
              aria-expanded={openMenu === 'resources'}
              onClick={() => setOpenMenu((m) => (m === 'resources' ? null : 'resources'))}
              className={`inline-flex items-center gap-1 ${navLinkClass}`}
            >
              Resources
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  openMenu === 'resources' ? 'rotate-180' : ''
                }`}
              />
            </button>
            {openMenu === 'resources' && renderDropdownPanel(RESOURCES_NAV_ITEMS, false)}
          </div>
        </nav>

        {/* Auth Actions */}
        <div className="hidden items-center gap-3 lg:flex">
          <a
            href={getLoginUrl()}
            className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              darkHeader
                ? 'text-slate-300 hover:text-white'
                : 'text-[#3F4A45] hover:text-[#111816]'
            }`}
          >
            Sign in
          </a>
          <a
            href={getRegisterUrl()}
            className={`inline-flex items-center rounded-lg px-4 py-2 text-sm font-semibold shadow-xs transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4A0] ${
              darkHeader
                ? 'bg-[#2DD4A0] text-[#06130F] hover:bg-[#49E3B3]'
                : 'bg-[#0D5C4B] text-white hover:bg-[#094437]'
            }`}
          >
            Get Started
          </a>
        </div>

        {/* Mobile Drawer Trigger */}
        <button
          type="button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((v) => !v)}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border lg:hidden cursor-pointer ${
            darkHeader
              ? 'border-white/15 bg-white/5 text-white'
              : 'border-[#111816]/15 bg-white text-[#111816]'
          }`}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div
          className={`border-t px-4 py-5 lg:hidden ${
            darkHeader
              ? 'border-white/10 bg-[#0D1412] text-white'
              : 'border-[#111816]/10 bg-[#F7F4EC] text-[#111816]'
          }`}
        >
          <div className="space-y-5 max-h-[80vh] overflow-y-auto">
            <div>
              <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                Product
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {PRODUCT_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`rounded-md px-2.5 py-2 text-sm font-medium ${
                      darkHeader ? 'text-slate-200 hover:bg-white/5' : 'text-[#111816] hover:bg-white'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div
              className={`grid grid-cols-2 gap-2 border-t pt-4 ${
                darkHeader ? 'border-white/10' : 'border-[#111816]/10'
              }`}
            >
              <Link
                to="/solutions"
                className={`rounded-md px-2.5 py-2 text-sm font-medium ${
                  darkHeader ? 'text-slate-200 hover:bg-white/5' : 'text-[#111816] hover:bg-white'
                }`}
              >
                Solutions
              </Link>
              <Link
                to="/pricing"
                className={`rounded-md px-2.5 py-2 text-sm font-medium ${
                  darkHeader ? 'text-slate-200 hover:bg-white/5' : 'text-[#111816] hover:bg-white'
                }`}
              >
                Pricing
              </Link>
            </div>

            <div
              className={`border-t pt-4 ${
                darkHeader ? 'border-white/10' : 'border-[#111816]/10'
              }`}
            >
              <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                Developers
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {DEVELOPER_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`rounded-md px-2.5 py-2 text-sm font-medium ${
                      darkHeader ? 'text-slate-200 hover:bg-white/5' : 'text-[#111816] hover:bg-white'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div
              className={`border-t pt-4 ${
                darkHeader ? 'border-white/10' : 'border-[#111816]/10'
              }`}
            >
              <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                Resources
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {RESOURCES_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`rounded-md px-2.5 py-2 text-sm font-medium ${
                      darkHeader ? 'text-slate-200 hover:bg-white/5' : 'text-[#111816] hover:bg-white'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div
              className={`flex flex-col gap-2 border-t pt-4 sm:flex-row ${
                darkHeader ? 'border-white/10' : 'border-[#111816]/10'
              }`}
            >
              <a
                href={getLoginUrl()}
                className={`flex-1 rounded-lg border px-4 py-2.5 text-center text-sm font-medium ${
                  darkHeader
                    ? 'border-white/15 text-white hover:bg-white/5'
                    : 'border-[#111816]/15 text-[#111816] hover:bg-white'
                }`}
              >
                Sign in
              </a>
              <a
                href={getRegisterUrl()}
                className={`flex-1 rounded-lg px-4 py-2.5 text-center text-sm font-semibold ${
                  darkHeader
                    ? 'bg-[#2DD4A0] text-[#06130F] hover:bg-[#49E3B3]'
                    : 'bg-[#0D5C4B] text-white hover:bg-[#094437]'
                }`}
              >
                Get Started
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
