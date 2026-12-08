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
  const closeTimerRef = useRef<number | null>(null);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleMenuEnter = (key: Exclude<DropdownKey, null>) => {
    cancelCloseTimer();
    setOpenMenu(key);
  };

  const handleMenuLeave = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, 140);
  };

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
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

  const renderDropdownPanel = (items: readonly NavLinkItem[], twoCols = true) => (
    <div className="absolute left-1/2 top-full z-50 -translate-x-1/2 pt-2">
      <div
        className={`rounded-xl border border-[#E5E0D5] bg-white p-3 text-[#22252A] shadow-xl ${
          twoCols ? 'w-[540px] grid grid-cols-2 gap-1.5' : 'w-[340px] grid grid-cols-1 gap-1'
        }`}
      >
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="rounded-lg p-2.5 transition-colors hover:bg-[#FAF8F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B53]"
          >
            <div className="text-sm font-semibold text-[#1E2220]">{item.label}</div>
            {item.description && (
              <div className="mt-0.5 text-xs leading-snug text-[#5C6460]">
                {item.description}
              </div>
            )}
          </Link>
        ))}
      </div>
    </div>
  );

  const navLinkClass =
    'rounded-md px-3 py-2 text-sm font-medium text-[#2E3431] transition-colors hover:bg-[#EFECE3] hover:text-[#111513] cursor-pointer';

  return (
    <div className="sticky top-0 z-40">
      {/* Clean top announcement bar (Postmark style) */}
      <div className="bg-[#23272D] px-3 py-1.5 text-center text-[11px] text-slate-200 sm:px-4 sm:py-2 sm:text-xs">
        <span className="hidden sm:inline">
          Transactional API, SMTP Relay, &amp; Email Marketing — unified in one platform.
        </span>
        <span className="sm:hidden">API, SMTP &amp; Marketing in one platform.</span>{' '}
        <Link
          to="/docs/quickstart"
          className="ml-1.5 inline-flex items-center rounded border border-white/25 px-2 py-0.5 font-medium text-white transition-colors hover:bg-white/10"
        >
          Quickstart
        </Link>
      </div>

      <header
        ref={navRef}
        className={`border-b transition-colors duration-200 ${
          scrolled
            ? 'border-[#E5E0D5] bg-white shadow-xs md:bg-white/95 md:backdrop-blur-md'
            : 'border-[#E7E2D8] bg-[#FAF8F4] md:bg-[#FAF8F4]/95 md:backdrop-blur-md'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:h-16 sm:px-6 lg:px-8">
          <Link
            to="/"
            aria-label="FastConnect Home"
            className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B53]"
          >
            <BrandLogo />
          </Link>

          {/* Desktop Primary Navigation */}
          <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
            <div
              className="relative"
              onMouseEnter={() => handleMenuEnter('product')}
              onMouseLeave={handleMenuLeave}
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
              onMouseEnter={() => handleMenuEnter('developers')}
              onMouseLeave={handleMenuLeave}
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
              onMouseEnter={() => handleMenuEnter('resources')}
              onMouseLeave={handleMenuLeave}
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
          <div className="hidden items-center gap-2.5 lg:flex">
            <a
              href={getLoginUrl()}
              className="rounded-md border border-[#DCD6C8] bg-white px-3.5 py-2 text-sm font-medium text-[#22252A] transition-colors hover:bg-[#F3EFE6]"
            >
              Sign in
            </a>
            <a
              href={getRegisterUrl()}
              className="inline-flex items-center rounded-md bg-[#0E6B53] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#0A5340] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B53] focus-visible:ring-offset-2"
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
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#DCD6C8] bg-white text-[#22252A] lg:hidden cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileOpen && (
          <div className="border-t border-[#E5E0D5] bg-white px-4 py-5 text-[#22252A] lg:hidden">
            <div className="max-h-[75vh] space-y-5 overflow-y-auto">
              <div>
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                  Product
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {PRODUCT_NAV_ITEMS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="rounded-md px-2.5 py-2 text-sm font-medium text-[#22252A] hover:bg-[#FAF8F4]"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-[#EFEAE0] pt-4">
                <Link
                  to="/solutions"
                  className="rounded-md px-2.5 py-2 text-sm font-medium text-[#22252A] hover:bg-[#FAF8F4]"
                >
                  Solutions
                </Link>
                <Link
                  to="/pricing"
                  className="rounded-md px-2.5 py-2 text-sm font-medium text-[#22252A] hover:bg-[#FAF8F4]"
                >
                  Pricing
                </Link>
              </div>

              <div className="border-t border-[#EFEAE0] pt-4">
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                  Developers
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {DEVELOPER_NAV_ITEMS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="rounded-md px-2.5 py-2 text-sm font-medium text-[#22252A] hover:bg-[#FAF8F4]"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#EFEAE0] pt-4">
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
                  Resources
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {RESOURCES_NAV_ITEMS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="rounded-md px-2.5 py-2 text-sm font-medium text-[#22252A] hover:bg-[#FAF8F4]"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-[#EFEAE0] pt-4 sm:flex-row">
                <a
                  href={getLoginUrl()}
                  className="flex-1 rounded-md border border-[#DCD6C8] bg-white px-4 py-2.5 text-center text-sm font-medium text-[#22252A] hover:bg-[#FAF8F4]"
                >
                  Sign in
                </a>
                <a
                  href={getRegisterUrl()}
                  className="flex-1 rounded-md bg-[#0E6B53] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#0A5340]"
                >
                  Get Started
                </a>
              </div>
            </div>
          </div>
        )}
      </header>
    </div>
  );
}
