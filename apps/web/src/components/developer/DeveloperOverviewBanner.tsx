import type { DeveloperOverviewResponse } from '@mail/shared-types';
import { Badge, Card, Skeleton } from '@mail/ui';
import { Activity, AlertTriangle, CheckCircle2, KeyRound, Mail, Send, Server } from 'lucide-react';

export function DeveloperOverviewBanner({
  overview,
  isLoading,
  onSelectSection,
}: {
  overview: DeveloperOverviewResponse | undefined;
  isLoading: boolean;
  onSelectSection?: (tab: 'api-keys' | 'smtp' | 'quickstart' | 'activity') => void;
}) {
  if (isLoading && !overview) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-20 w-full" />
          ))}
        </div>
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  if (!overview) return null;

  const dailyPct =
    overview.quotas.dailyLimit > 0
      ? Math.min(100, Math.round((overview.quotas.dailyUsed / overview.quotas.dailyLimit) * 100))
      : 0;
  const monthlyPct =
    overview.quotas.monthlyLimit > 0
      ? Math.min(100, Math.round((overview.quotas.monthlyUsed / overview.quotas.monthlyLimit) * 100))
      : 0;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Card
          className="p-3.5 transition-colors hover:border-[var(--color-border-strong)] cursor-pointer"
          onClick={() => onSelectSection?.('api-keys')}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
            <span>Active API Keys</span>
            <KeyRound className="h-3.5 w-3.5 text-[var(--color-brand)]" />
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--color-text)]">
            {overview.activeApiKeys}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">REST credentials</div>
        </Card>

        <Card
          className="p-3.5 transition-colors hover:border-[var(--color-border-strong)] cursor-pointer"
          onClick={() => onSelectSection?.('smtp')}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
            <span>Active SMTP</span>
            <Server className="h-3.5 w-3.5 text-[var(--color-brand)]" />
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--color-text)]">
            {overview.activeSmtpCredentials}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">Relay credentials</div>
        </Card>

        <Card
          className="p-3.5 transition-colors hover:border-[var(--color-border-strong)] cursor-pointer"
          onClick={() => onSelectSection?.('activity')}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
            <span>Sent Today</span>
            <Send className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--color-text)]">
            {overview.today.submitted.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">UTC day submissions</div>
        </Card>

        <Card
          className="p-3.5 transition-colors hover:border-[var(--color-border-strong)] cursor-pointer"
          onClick={() => onSelectSection?.('activity')}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
            <span>Accepted Today</span>
            <Mail className="h-3.5 w-3.5 text-[var(--color-brand)]" />
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--color-text)]">
            {overview.today.acceptedByMta.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">Queued in MTA</div>
        </Card>

        <Card
          className="p-3.5 transition-colors hover:border-[var(--color-border-strong)] cursor-pointer"
          onClick={() => onSelectSection?.('activity')}
          title="Recipients whose remote MX accepted SMTP DATA (250 OK). Does not measure inbox vs spam placement."
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
            <span>Delivered Today</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" />
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--color-text)]">
            {overview.today.remoteAccepted.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">Remote MX 250 OK</div>
        </Card>

        <Card
          className="p-3.5 transition-colors hover:border-[var(--color-border-strong)] cursor-pointer"
          onClick={() => onSelectSection?.('activity')}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-muted)]">
            <span>Failed Today</span>
            <AlertTriangle className="h-3.5 w-3.5 text-[var(--color-danger)]" />
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[var(--color-text)]">
            {overview.today.failed.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
            {overview.today.deferred > 0 ? `${overview.today.deferred} deferred` : 'Bounced & rejected'}
          </div>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Activity className="h-3.5 w-3.5 text-[var(--color-brand)]" />
          <span className="font-medium text-[var(--color-text)]">Account Quotas &amp; Limits</span>
          <Badge tone={overview.quotas.sendingMode === 'live' ? 'success' : 'warning'}>
            {overview.quotas.sendingMode === 'live' ? 'Live Sending' : 'Sandbox Mode'}
          </Badge>
          {overview.quotas.orgStatus !== 'active' && (
            <Badge tone="danger">Status: {overview.quotas.orgStatus}</Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-5 text-[var(--color-text-muted)]">
          <div className="flex items-center gap-2">
            <span>
              Daily:{' '}
              <strong className="text-[var(--color-text)]">
                {overview.quotas.dailyUsed.toLocaleString()} / {overview.quotas.dailyLimit.toLocaleString()}
              </strong>
            </span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
              <div
                className="h-full rounded-full bg-[var(--color-brand)]"
                style={{ width: `${dailyPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span>
              Monthly:{' '}
              <strong className="text-[var(--color-text)]">
                {overview.quotas.monthlyUsed.toLocaleString()} / {overview.quotas.monthlyLimit.toLocaleString()}
              </strong>
            </span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
              <div
                className="h-full rounded-full bg-[var(--color-brand)]"
                style={{ width: `${monthlyPct}%` }}
              />
            </div>
          </div>

          <span>
            API Max:{' '}
            <strong className="text-[var(--color-text)]">
              {overview.quotas.maxApiRateLimitRpm.toLocaleString()} rpm
            </strong>
          </span>
          <span>
            SMTP Default:{' '}
            <strong className="text-[var(--color-text)]">
              {overview.quotas.defaultSmtpRateLimitPerMin}/min
            </strong>
          </span>
        </div>
      </Card>
    </div>
  );
}
