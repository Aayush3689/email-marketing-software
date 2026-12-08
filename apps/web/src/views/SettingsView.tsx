import {
  ChevronRight,
  CreditCard,
  Globe,
  Inbox,
  KeyRound,
  Settings as SettingsIcon,
  Webhook,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { AuthUser } from '../lib/api.js';

export interface SettingsViewProps {
  user: AuthUser | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return (parts[0] ?? 'FC').slice(0, 2).toUpperCase();
  return `${(parts[0] ?? '')[0] ?? ''}${(parts[parts.length - 1] ?? '')[0] ?? ''}`.toUpperCase();
}

interface SettingsRowItem {
  to: string;
  title: string;
  description: string;
  icon: typeof Globe;
}

const PROFILE_ROWS: SettingsRowItem[] = [
  {
    to: '/profile',
    title: 'Login Details',
    description: 'Update your display name, password, and account security',
    icon: SettingsIcon,
  },
];

const GENERAL_ROWS: SettingsRowItem[] = [
  {
    to: '/domains',
    title: 'Domain and DNS',
    description: 'Manage your custom domains, DNS setup, sending, and inbound hosting',
    icon: Globe,
  },
  {
    to: '/mailboxes',
    title: 'Mailboxes & Webmail',
    description: 'Configure hosted mailboxes, aliases, and IMAP/webmail access',
    icon: Inbox,
  },
  {
    to: '/billing',
    title: 'Account & Billing',
    description: 'View your plan, manage quotas, and monitor monthly usage',
    icon: CreditCard,
  },
];

const ADVANCED_ROWS: SettingsRowItem[] = [
  {
    to: '/credentials',
    title: 'Developer Center',
    description: 'Manage REST API keys, SMTP credentials, and integration snippets',
    icon: KeyRound,
  },
  {
    to: '/webhooks',
    title: 'Webhooks & Events',
    description: 'Configure signed webhook endpoints and inspect delivery events',
    icon: Webhook,
  },
];

function SettingsSection({
  heading,
  rows,
}: {
  heading: string;
  rows: SettingsRowItem[];
}) {
  const navigate = useNavigate();

  return (
    <section className="space-y-3">
      <h2 className="text-[17px] font-semibold text-[var(--color-text)]">{heading}</h2>
      <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
        {rows.map((row) => {
          const Icon = row.icon;
          return (
            <button
              key={row.to}
              type="button"
              onClick={() => navigate(row.to)}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--color-surface-muted)]/60 cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[var(--color-text)]">
                    {row.title}
                  </div>
                  <div className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">
                    {row.description}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" />
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function SettingsView({ user }: SettingsViewProps) {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">
          Settings
        </h1>
      </div>

      {user && (
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-soft)] text-xl font-bold text-[var(--color-brand)]">
            {getInitials(user.fullName)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-lg font-bold text-[var(--color-text)]">
              {user.fullName}
            </div>
            <div className="text-sm text-[var(--color-text-muted)]">
              {user.orgRole ? `${user.orgRole.toUpperCase()} • ` : ''}
              {user.email}
            </div>
          </div>
        </div>
      )}

      <SettingsSection heading="My Profile" rows={PROFILE_ROWS} />
      <SettingsSection heading="General Settings" rows={GENERAL_ROWS} />
      <SettingsSection heading="Advanced" rows={ADVANCED_ROWS} />
    </div>
  );
}
