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
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [location.pathname]);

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
    <div
      className={`absolute left-1/2 top-full z-50 mt-2 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-3 shadow-xl ${
        twoCols ? 'w-[540px] grid grid-cols-2 gap-1.5' : 'w-[340px] grid grid-cols-1 gap-1'
      }`}
    >
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="rounded-lg p-2.5 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <div className="text-sm font-medium text-slate-900">{item.label}</div>
          {item.description && (
            <div className="mt-0.5 text-xs leading-snug text-slate-500">
              {item.description}
            </div>
          )}
        </Link>
      ))}
    </div>
  );

  return (
    <header
      ref={navRef}
      className="sticky top-0 z-40 border-b border-slate-200/80 bg-[#fafaf9]/95 backdrop-blur supports-[backdrop-filter]:bg-[#fafaf9]/85"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          aria-label="FastConnect Home"
          className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <BrandLogo />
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
              className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
            >
              Product
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${openMenu === 'product' ? 'rotate-180' : ''}`}
              />
            </button>
            {openMenu === 'product' && renderDropdownPanel(PRODUCT_NAV_ITEMS, true)}
          </div>

          <Link
            to="/solutions"
            className="rounded-md px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950"
          >
            Solutions
          </Link>

          <Link
            to="/pricing"
            className="rounded-md px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950"
          >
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
              className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
            >
              Developers
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${openMenu === 'developers' ? 'rotate-180' : ''}`}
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
              className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 cursor-pointer"
            >
              Resources
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${openMenu === 'resources' ? 'rotate-180' : ''}`}
              />
            </button>
            {openMenu === 'resources' && renderDropdownPanel(RESOURCES_NAV_ITEMS, false)}
          </div>
        </nav>

        {/* Auth Actions */}
        <div className="hidden items-center gap-3 lg:flex">
          <a
            href={getLoginUrl()}
            className="rounded-md px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:text-slate-950"
          >
            Sign in
          </a>
          <a
            href={getRegisterUrl()}
            className="inline-flex items-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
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
          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 lg:hidden cursor-pointer"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-5 lg:hidden">
          <div className="space-y-5 max-h-[80vh] overflow-y-auto">
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Product
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {PRODUCT_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="rounded-md px-2.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
              <Link to="/solutions" className="rounded-md px-2.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
                Solutions
              </Link>
              <Link to="/pricing" className="rounded-md px-2.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
                Pricing
              </Link>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Developers
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {DEVELOPER_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="rounded-md px-2.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Resources
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {RESOURCES_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="rounded-md px-2.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-slate-200 pt-4 sm:flex-row">
              <a
                href={getLoginUrl()}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-center text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                Sign in
              </a>
              <a
                href={getRegisterUrl()}
                className="flex-1 rounded-lg bg-blue-700 px-4 py-2.5 text-center text-sm font-medium text-white hover:bg-blue-800"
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
