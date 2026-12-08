import { Button, ErrorBoundary } from '@mail/ui';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  CreditCard,
  Globe,
  Inbox,
  KeyRound,
  LayoutTemplate,
  LogOut,
  MailCheck,
  Megaphone,
  Menu,
  Moon,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sun,
  User as UserIcon,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Toaster } from 'sonner';
import { type AuthUser, api, clearStoredTokens, getStoredToken } from './lib/api.js';
import {
  resolveAuthModeFromPath,
  resolvePathForAuthMode,
  resolvePostAuthRedirectPath,
} from './lib/authRoute.js';
import { AuthScreen } from './views/AuthScreen.js';
import { WorkspaceLayoutContext } from './lib/workspaceLayout.js';
import { CampaignsView } from './views/CampaignsView.js';
import { CredentialsView } from './views/CredentialsView.js';
import { DomainsView } from './views/DomainsView.js';
import { MailboxesView } from './views/MailboxesView.js';
import { OverviewView } from './views/OverviewView.js';
import { ProfileView } from './views/ProfileView.js';
import { SettingsView } from './views/SettingsView.js';
import { WebhooksBillingView } from './views/WebhooksBillingView.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: BarChart3, end: true, keywords: 'overview stats analytics' },
  { to: '/subscribers', label: 'Subscribers', icon: Users, end: false, keywords: 'audience contacts tags segments custom fields import export suppressions' },
  { to: '/broadcasts', label: 'Broadcasts', icon: Megaphone, end: false, keywords: 'campaigns emails templates sender identities analytics' },
] as const;

const QUICK_JUMP_ITEMS = [
  ...NAV_ITEMS,
  { to: '/settings', label: 'Settings', icon: SettingsIcon, end: false, keywords: 'general settings preferences' },
  { to: '/domains', label: 'Domain and DNS', icon: Globe, end: false, keywords: 'dkim spf dmarc dns domains' },
  { to: '/mailboxes', label: 'Mailboxes', icon: Inbox, end: false, keywords: 'imap webmail inbox' },
  { to: '/credentials', label: 'Developer Center', icon: KeyRound, end: false, keywords: 'api keys smtp' },
  { to: '/webhooks', label: 'Webhooks & Events', icon: Webhook, end: false, keywords: 'logs events callbacks' },
  { to: '/billing', label: 'Billing & Quotas', icon: CreditCard, end: false, keywords: 'plan upgrade usage' },
  { to: '/profile', label: 'Profile & Account', icon: UserIcon, end: false, keywords: 'user password settings security' },
] as const;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return (parts[0] ?? 'FC').slice(0, 2).toUpperCase();
  return `${(parts[0] ?? '')[0] ?? ''}${(parts[parts.length - 1] ?? '')[0] ?? ''}`.toUpperCase();
}

function DashboardShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [dark, setDark] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [manualUser, setManualUser] = useState<AuthUser | null>(null);
  const hasToken = Boolean(getStoredToken());

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const meQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => api.me(),
    enabled: hasToken && !manualUser,
    retry: false,
  });

  const activeUser = manualUser ?? meQuery.data?.user ?? null;
  const initialAuthMode = resolveAuthModeFromPath(location.pathname);

  const filteredJumpItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return QUICK_JUMP_ITEMS;
    return QUICK_JUMP_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const handleAuthenticated = (user: AuthUser) => {
    setManualUser(user);
    const redirectTarget = resolvePostAuthRedirectPath(location.pathname);
    if (redirectTarget) {
      navigate(redirectTarget, { replace: true });
    }
  };

  const handleUserUpdated = (user: AuthUser) => {
    setManualUser(user);
    queryClient.setQueryData(['auth-me'], { user });
  };

  if (!hasToken && !activeUser) {
    return (
      <AuthScreen
        initialMode={initialAuthMode}
        onModeChange={(next) => navigate(resolvePathForAuthMode(next), { replace: true })}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (hasToken && !activeUser && meQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg)] text-sm text-[var(--color-text-muted)]">
        Loading workspace...
      </div>
    );
  }

  if (hasToken && meQuery.isError && !manualUser) {
    clearStoredTokens();
    return (
      <AuthScreen
        initialMode={initialAuthMode}
        onModeChange={(next) => navigate(resolvePathForAuthMode(next), { replace: true })}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const handleLogout = () => {
    void api.logout().catch(() => undefined);
    clearStoredTokens();
    setManualUser(null);
    queryClient.clear();
  };

  return (
    <WorkspaceLayoutContext.Provider value={{ fullScreen, setFullScreen }}>
    <div className="flex min-h-screen flex-col md:flex-row bg-[var(--color-bg)] text-[var(--color-text)]">
      {/* Mobile Header */}
      {!fullScreen && (
      <header className="flex h-16 items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 md:hidden">
        <div className="flex items-center gap-2.5 text-[var(--color-text)]">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-brand)] text-white shadow-xs">
            <MailCheck className="h-4 w-4" />
          </div>
          <span className="fc-brand-title">FastConnect</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setMobileNavOpen((v) => !v)}
          aria-label="Toggle navigation"
        >
          {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
      </header>
      )}

      {/* Sidebar */}
      {!fullScreen && (
      <aside
        className={`${
          mobileNavOpen ? 'flex' : 'hidden'
        } relative z-20 w-full ${
          sidebarCollapsed ? 'md:w-[72px]' : 'md:w-[248px]'
        } md:sticky md:top-0 md:h-screen md:overflow-y-auto shrink-0 flex-col justify-between border-b md:border-b-0 border-[var(--color-border)] bg-[var(--color-bg)] px-3 pb-4 pt-3 md:pt-2.5 transition-[width] duration-200 md:flex`}
      >
        <div className="space-y-3.5">
          {/* Top Brand + Collapse Row — aligned with Main Sheet Header */}
          <div
            className={`hidden h-16 items-center border-b border-[var(--color-border)] md:flex ${
              sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'
            }`}
          >
            {!sidebarCollapsed && (
              <NavLink
                to="/"
                className="flex items-center gap-2.5 text-[var(--color-text)]"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-brand)] text-white shadow-xs">
                  <MailCheck className="h-4 w-4" />
                </div>
                <span className="fc-brand-title">FastConnect</span>
              </NavLink>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Search Trigger (Ctrl + K) */}
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(true);
              }}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-2 text-[13px] text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-strong)] hover:text-[var(--color-text)] cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Search...</span>
              </span>
              <span className="flex items-center gap-1 shrink-0">
                <kbd className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-text-muted)]">
                  Ctrl
                </kbd>
                <kbd className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-text-muted)]">
                  K
                </kbd>
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(true);
              }}
              aria-label="Search FastConnect"
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)] cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>
          )}

          {/* Primary Navigation */}
          <nav className="space-y-1 pt-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={sidebarCollapsed ? item.label : undefined}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                    } rounded-lg py-2 text-[14px] leading-5 transition-colors ${
                      isActive
                        ? 'bg-[var(--color-surface-muted)] font-semibold text-[var(--color-text)]'
                        : 'font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]/60 hover:text-[var(--color-text)]'
                    }`
                  }
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom Pinned Utilities & Profile Card */}
        <div className="space-y-2 pt-4">
          <NavLink
            to="/settings"
            title={sidebarCollapsed ? 'Settings' : undefined}
            onClick={() => setMobileNavOpen(false)}
            className={({ isActive }) =>
              `flex items-center ${
                sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5'
              } rounded-lg py-2 text-[14px] leading-5 transition-colors ${
                isActive ||
                ['/domains', '/mailboxes', '/credentials', '/webhooks', '/billing'].some((prefix) =>
                  location.pathname.startsWith(prefix)
                )
                  ? 'bg-[var(--color-surface-muted)] font-semibold text-[var(--color-text)]'
                  : 'font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]/60 hover:text-[var(--color-text)]'
              }`
            }
          >
            <SettingsIcon className="h-[17px] w-[17px] shrink-0" />
            {!sidebarCollapsed && <span>Settings</span>}
          </NavLink>

          {!sidebarCollapsed && (
            <div className="flex items-center justify-between gap-1 px-0.5">
              <button
                type="button"
                onClick={() => setDark((d) => !d)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
              >
                {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                {dark ? 'Light' : 'Dark'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          )}

          {!sidebarCollapsed && (
            <NavLink
              to="/billing"
              onClick={() => setMobileNavOpen(false)}
              className="flex w-full items-center justify-center rounded-lg bg-[var(--color-brand)] px-3 py-2 text-[13.5px] font-medium text-white transition-opacity hover:opacity-90"
            >
              Upgrade plan
            </NavLink>
          )}

          {activeUser && (
            <NavLink
              to="/profile"
              title={sidebarCollapsed ? `${activeUser.fullName} — Profile` : undefined}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) =>
                `flex items-center ${
                  sidebarCollapsed ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
                } rounded-xl border transition-colors ${
                  isActive
                    ? 'border-[var(--color-brand)] bg-[var(--color-surface-muted)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)]'
                }`
              }
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-soft)] text-xs font-semibold text-[var(--color-brand)]">
                  {getInitials(activeUser.fullName)}
                </div>
                {!sidebarCollapsed && (
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-medium text-[var(--color-text)]">
                      {activeUser.fullName}
                    </div>
                    <div className="truncate text-xs text-[var(--color-text-muted)]">
                      {activeUser.email}
                    </div>
                  </div>
                )}
              </div>
              {!sidebarCollapsed && (
                <MoreVertical className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" />
              )}
            </NavLink>
          )}
        </div>
      </aside>
      )}

      {/* Main Content */}
      <main
        className={
          fullScreen
            ? 'flex min-w-0 flex-1 flex-col bg-[var(--color-surface)]'
            : 'flex min-w-0 flex-1 flex-col md:pt-2.5 md:pr-2.5 md:pb-2.5'
        }
      >
        <div
          className={
            fullScreen
              ? 'flex flex-1 flex-col bg-[var(--color-surface)]'
              : 'flex flex-1 flex-col overflow-hidden bg-[var(--color-surface)] md:rounded-2xl md:border md:border-[var(--color-border)]'
          }
        >
          {!fullScreen && (
            <header className="flex min-h-[63px] flex-wrap items-center justify-between gap-4 border-b border-[var(--color-border)] px-5 py-3 sm:px-7 lg:px-8">
              <h1 className="fc-page-title text-[var(--color-text)]">
                {(() => {
                  const p = location.pathname;
                  if (p === '/') return activeUser ? `Welcome back, ${activeUser.fullName}` : 'Dashboard';
                  if (p.startsWith('/subscribers')) return 'Subscribers';
                  if (p.startsWith('/broadcasts')) return 'Broadcasts';
                  if (p.startsWith('/mailboxes')) return 'Mailboxes';
                  if (p.startsWith('/credentials')) return 'Developer Center';
                  if (p.startsWith('/webhooks')) return 'Webhooks & Events';
                  if (p.startsWith('/billing')) return 'Billing & Quotas';
                  if (p.startsWith('/settings')) return 'Settings';
                  if (p.startsWith('/domains')) return 'Domain & DNS';
                  if (p.startsWith('/profile')) return 'Profile & Account';
                  return 'FastConnect';
                })()}
              </h1>

              {location.pathname.startsWith('/subscribers') && (
                <div className="flex items-center gap-2.5">
                  <Button onClick={() => window.dispatchEvent(new CustomEvent('fc:add-subscriber'))}>
                    <Plus className="h-4 w-4" /> Add Subscriber
                  </Button>
                </div>
              )}

              {location.pathname.startsWith('/broadcasts') && (
                <div className="flex items-center gap-2.5">
                  <Button
                    variant="secondary"
                    onClick={() => window.dispatchEvent(new CustomEvent('fc:open-templates'))}
                  >
                    <LayoutTemplate className="h-4 w-4" /> Templates
                  </Button>
                  <Button onClick={() => window.dispatchEvent(new CustomEvent('fc:new-broadcast'))}>
                    <Plus className="h-4 w-4" /> New broadcast
                  </Button>
                </div>
              )}
            </header>
          )}

          <div className={fullScreen ? 'flex-1' : 'flex-1 px-5 py-5 sm:px-7 lg:px-8 lg:py-6'}>
            <div className={fullScreen ? 'h-full' : 'mx-auto w-full max-w-[1480px]'}>
              <Routes>
                <Route path="/" element={<OverviewView />} />
                <Route path="/domains" element={<DomainsView />} />
                <Route path="/mailboxes" element={<MailboxesView />} />
                <Route path="/credentials" element={<CredentialsView />} />
                <Route path="/subscribers" element={<CampaignsView mode="subscribers" />} />
                <Route path="/broadcasts" element={<CampaignsView mode="broadcasts" />} />
                <Route path="/campaigns" element={<Navigate to="/broadcasts" replace />} />
                <Route path="/webhooks" element={<WebhooksBillingView mode="webhooks" />} />
                <Route path="/billing" element={<WebhooksBillingView mode="billing" />} />
                <Route path="/settings" element={<SettingsView user={activeUser} />} />
                <Route
                  path="/profile"
                  element={
                    activeUser ? (
                      <ProfileView
                        user={activeUser}
                        onUserUpdated={handleUserUpdated}
                        onLogout={handleLogout}
                        dark={dark}
                        onToggleDark={() => setDark((d) => !d)}
                      />
                    ) : (
                      <Navigate to="/" replace />
                    )
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
        </div>
      </main>

      {/* Quick Jump Command Palette (Ctrl + K) */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-20 backdrop-blur-[1px]"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--color-border)] px-4 py-3">
              <Search className="h-4 w-4 text-[var(--color-text-muted)]" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Jump to any FastConnect section..."
                className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[11px] text-[var(--color-text-muted)] cursor-pointer"
              >
                Esc
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filteredJumpItems.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm text-[var(--color-text-muted)]">
                  No matching pages found.
                </div>
              ) : (
                filteredJumpItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => {
                        navigate(item.to);
                        setSearchOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-muted)] cursor-pointer"
                    >
                      <Icon className="h-4 w-4 text-[var(--color-text-muted)]" />
                      <span>{item.label}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
    </WorkspaceLayoutContext.Provider>
  );
}

export function App() {
  return (
    <ErrorBoundary appName="web">
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <DashboardShell />
          <Toaster position="bottom-right" richColors />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
