import { Badge, Button, Card } from '@mail/ui';
import { RefreshCw, Server, ShieldAlert, Terminal } from 'lucide-react';
import type { DomainDetailResponse } from '../../lib/api.js';
import { DnsStateBadge, formatShortTimestamp, relativeDnsHost, truncateDnsValue } from './DomainStatusBadge.js';

function formatManagedBy(managedBy: string | undefined): string {
  switch (managedBy) {
    case 'platform':
      return 'Platform-managed';
    case 'customer':
      return 'Customer DNS';
    default:
      return 'Customer DNS';
  }
}

function formatTier(tier: string | undefined): string {
  switch (tier) {
    case 'mandatory':
      return 'Mandatory';
    case 'recommended':
      return 'Recommended';
    case 'optional':
      return 'Optional';
    case 'infrastructure':
      return 'Infrastructure';
    default:
      return 'Standard';
  }
}

export function DomainDiagnosticsTab({
  detail,
  onAudit,
  auditing,
}: {
  detail: DomainDetailResponse;
  onAudit: () => void;
  auditing: boolean;
}) {
  const { domain, diagnostics, infra } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-[var(--color-text)]">
            Advanced DNS &amp; Resolver Diagnostics
          </h3>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Authoritative lookup results, platform mail server parameters, and unedited observed DNS responses for{' '}
            <span className="font-medium text-[var(--color-text)]">{domain.domainName}</span>.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {diagnostics.checkedAt ? (
            <span className="text-xs text-[var(--color-text-muted)]">
              Last checked {formatShortTimestamp(diagnostics.checkedAt)}
            </span>
          ) : null}
          <Button variant="secondary" size="sm" onClick={onAudit} disabled={auditing}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${auditing ? 'animate-spin' : ''}`} />
            {auditing ? 'Running audit...' : 'Run live audit'}
          </Button>
        </div>
      </div>

      {/* Infrastructure & Platform-Managed Context */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
            <Server className="h-4 w-4 text-[var(--color-text-muted)]" />
            FastConnect Sending Infrastructure
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
            <div>
              <dt className="text-[var(--color-text-muted)]">SMTP HELO Hostname</dt>
              <dd className="mt-0.5 font-mono text-[var(--color-text)]">{infra.heloDomain}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Outbound IPv4</dt>
              <dd className="mt-0.5 font-mono text-[var(--color-text)]">
                {infra.publicIp ?? 'Not configured'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">MTA Node</dt>
              <dd className="mt-0.5 font-mono text-[var(--color-text)]">
                {infra.mtaNodeId ?? 'default-mta'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Loaded DKIM Selectors</dt>
              <dd className="mt-0.5 font-mono text-[var(--color-text)]">
                {infra.mtaLoadedSelectors.length > 0 ? infra.mtaLoadedSelectors.join(', ') : 'None loaded'}
              </dd>
            </div>
          </dl>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
              <ShieldAlert className="h-4 w-4 text-[var(--color-text-muted)]" />
              Reverse DNS (PTR) — Platform Managed
            </div>
            <DnsStateBadge state={domain.ptrStatus} />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-muted)]">
            Reverse DNS maps FastConnect&apos;s relay IP ({infra.publicIp ?? 'server IP'}) back to{' '}
            <span className="font-mono text-[var(--color-text)]">{infra.heloDomain}</span>. This record lives on
            your cloud hosting provider&apos;s IP block rather than your domain&apos;s registrar DNS panel, so it
            never blocks domain ownership or authentication checks.
          </p>
        </Card>
      </div>

      {/* Live DNS Inspection Table */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
            <Terminal className="h-4 w-4 text-[var(--color-text-muted)]" />
            Live DNS Record Evaluation
          </div>
          <span className="text-xs text-[var(--color-text-muted)]">
            {diagnostics.records.length} check{diagnostics.records.length === 1 ? '' : 's'}
          </span>
        </div>

        {diagnostics.records.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-[var(--color-text-muted)]">
            No live diagnostics recorded yet. Click <span className="font-medium text-[var(--color-text)]">Run live audit</span> to query authoritative DNS records.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Host</th>
                  <th className="px-4 py-2.5">Scope</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Observed Value / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {diagnostics.records.map((rec) => (
                  <tr key={rec.id} className="align-top hover:bg-[var(--color-surface-muted)]/40">
                    <td className="px-4 py-3 font-mono font-medium text-[var(--color-text)]">
                      {rec.type}
                    </td>
                    <td className="px-4 py-3 font-mono text-[var(--color-text)]">
                      {relativeDnsHost(rec.host, domain.domainName)}
                      <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                        {rec.host}
                        {rec.resolver ? ` · resolver ${rec.resolver}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={rec.managedBy === 'platform' ? 'brand' : 'neutral'}>
                        {formatManagedBy(rec.managedBy)}
                      </Badge>
                      <div className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                        {formatTier(rec.requirementTier)}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <DnsStateBadge state={rec.status} />
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      {rec.detected.length > 0 ? (
                        <div className="space-y-1">
                          {rec.detected.map((val, idx) => (
                            <div
                              key={`${rec.id}-obs-${idx}`}
                              className="rounded border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-2 py-1 font-mono text-[11px] text-[var(--color-text)] break-all"
                            >
                              {truncateDnsValue(val, 140)}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[var(--color-text-muted)] italic">No DNS answer returned</div>
                      )}
                      {rec.error ? <p className="text-[var(--color-text-muted)]">{rec.error}</p> : null}
                      {rec.recommendedAction || rec.remediation ? (
                        <p className="font-medium text-[var(--color-text)]">
                          Recommendation: {rec.recommendedAction ?? rec.remediation}
                        </p>
                      ) : null}
                      {rec.mergeSuggestion ? (
                        <div className="mt-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
                          <div className="text-[11px] font-medium text-[var(--color-text-muted)]">
                            Suggested merged SPF value:
                          </div>
                          <code className="mt-0.5 block font-mono text-[11px] text-[var(--color-text)] break-all">
                            {rec.mergeSuggestion}
                          </code>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
