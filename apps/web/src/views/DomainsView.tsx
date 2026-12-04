import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppSwitch, AppTabs, Badge, Button, Card, EmptyState, Input, Skeleton } from '@mail/ui';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Globe,
  Info,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AddDomainWizard } from '../components/domains/AddDomainWizard.js';
import { DomainActionsMenu } from '../components/domains/DomainActionsMenu.js';
import {
  DomainDeliverabilityTab,
  DomainSendingConfigTab,
} from '../components/domains/DomainDeliverabilitySendingTab.js';
import { DomainDiagnosticsTab } from '../components/domains/DomainDiagnosticsTab.js';
import { DomainDnsRecordsTab } from '../components/domains/DomainDnsRecordsTab.js';
import {
  DomainHistoryTab,
  DomainHostingTab,
  DomainSecurityTab,
} from '../components/domains/DomainHostingSecurityHistoryTabs.js';
import {
  CompactDnsDot,
  DnsStateBadge,
  DomainHealthBadge,
  formatShortTimestamp,
} from '../components/domains/DomainStatusBadge.js';
import { ApiError, type DomainItem, type DomainUpdatePatch, api } from '../lib/api.js';

export function DomainsView() {
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [verifiedFilter, setVerifiedFilter] = useState<'all' | 'verified' | 'pending'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'sending' | 'hosting'>('all');
  const [healthFilter, setHealthFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'name' | 'health'>('recent');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [wizardOpen, setWizardOpen] = useState(false);

  const [verifyingRecordId, setVerifyingRecordId] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<{ domainId: string; jobId: string; status: string } | null>(null);
  const [deleteDeps, setDeleteDeps] = useState<{
    mailboxCount?: number;
    activeCampaignCount?: number;
    recentMessagesCount?: number;
    smtpCredentials?: number;
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['domains', { search, verifiedFilter, roleFilter, healthFilter, sortBy }],
    queryFn: () =>
      api.listDomains({
        search: search.trim() || undefined,
        verified: verifiedFilter === 'all' ? undefined : verifiedFilter,
        role: roleFilter === 'all' ? undefined : roleFilter,
        health: healthFilter === 'all' ? undefined : healthFilter,
        sort: sortBy,
      }),
  });

  const domains = listQuery.data?.domains ?? [];
  const summary = {
    total: listQuery.data?.summary?.total ?? domains.length,
    verified: listQuery.data?.summary?.verified ?? domains.filter((d) => Boolean(d.ownershipVerifiedAt)).length,
    authHealthy:
      listQuery.data?.summary?.authHealthy ?? domains.filter((d) => d.healthStatus === 'verified').length,
    authIncomplete:
      listQuery.data?.summary?.authIncomplete ?? domains.filter((d) => d.healthStatus === 'auth_incomplete').length,
    dnsIssues:
      listQuery.data?.summary?.dnsIssues ??
      domains.filter((d) => d.healthStatus === 'dns_misconfigured' || d.healthStatus === 'auth_incomplete').length,
    sendingEnabled:
      listQuery.data?.summary?.sendingEnabled ?? domains.filter((d) => d.sendingEnabled && !d.isSuspended).length,
  };

  useEffect(() => {
    if (domains.length === 0) {
      if (selectedId) setSelectedId(null);
      setMobileDetailOpen(false);
      return;
    }
    if (!selectedId || !domains.some((d) => d.id === selectedId)) {
      setSelectedId(domains[0]!.id);
    }
  }, [domains, selectedId]);

  const detailQuery = useQuery({
    queryKey: ['domain', selectedId],
    queryFn: () => api.getDomain(selectedId!),
    enabled: Boolean(selectedId),
  });

  useEffect(() => {
    if (!activeJob) return;
    if (activeJob.status === 'completed' || activeJob.status === 'failed' || activeJob.status === 'cancelled') return;

    const timer = setInterval(async () => {
      try {
        const res = await api.getDomainDiagnosticJob(activeJob.domainId, activeJob.jobId);
        const nextStatus = res.job.status;
        if (nextStatus === 'completed') {
          setActiveJob(null);
          toast.success('Background DNS diagnostic completed');
          await qc.invalidateQueries({ queryKey: ['domains'] });
          await qc.invalidateQueries({ queryKey: ['domain', activeJob.domainId] });
        } else if (nextStatus === 'failed' || nextStatus === 'cancelled') {
          setActiveJob(null);
          toast.error(res.job.errorMessage ?? `Background DNS check ${nextStatus}`);
        } else {
          setActiveJob((prev) => (prev ? { ...prev, status: nextStatus } : null));
        }
      } catch {
        setActiveJob(null);
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeJob, qc]);

  const verifyMutation = useMutation({
    mutationFn: (id: string) => api.verifyDomain(id, true),
    onSuccess: async (data, id) => {
      if (data.verified) {
        toast.success(data.message ?? 'Domain ownership verified via live DNS');
      } else {
        toast.warning(data.message ?? 'Verification TXT record did not match live DNS yet');
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['domain', id] }),
      ]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Verification check failed'),
  });

  const verifyRecordMutation = useMutation({
    mutationFn: ({ id, recordId }: { id: string; recordId: string }) => {
      setVerifyingRecordId(recordId);
      return api.verifyDomainRecord(id, recordId, true);
    },
    onSuccess: async (data, vars) => {
      if (data.record.status === 'pass') {
        toast.success(`${data.record.type} ${data.record.host} verified`);
      } else {
        toast.warning(data.record.remediation || `${data.record.type} ${data.record.host} is ${data.record.status}`);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['domain', vars.id] }),
      ]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Record check failed'),
    onSettled: () => setVerifyingRecordId(null),
  });

  const diagSyncMutation = useMutation({
    mutationFn: (id: string) => api.runDomainDiagnostics(id, false, { checkType: 'reverify', bypassCache: true }),
    onSuccess: async (_data, id) => {
      toast.success('Full DNS diagnostics updated');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['domain', id] }),
      ]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'DNS diagnostics failed'),
  });

  const diagAsyncMutation = useMutation({
    mutationFn: (id: string) => api.runDomainDiagnostics(id, true, { checkType: 'diagnostics' }),
    onSuccess: (data, id) => {
      if (data.job) {
        setActiveJob({ domainId: id, jobId: data.job.id, status: data.job.status });
        toast.info(data.deduplicated ? 'DNS check is already running' : 'Queued background DNS check');
      }
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to enqueue background check'),
  });

  const regenTokenMutation = useMutation({
    mutationFn: (id: string) => api.regenerateDomainToken(id),
    onSuccess: async (_data, id) => {
      toast.success('Generated new ownership verification token');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['domain', id] }),
      ]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to regenerate token'),
  });

  const rotateDkimMutation = useMutation({
    mutationFn: ({
      id,
      selector,
      algorithm,
    }: {
      id: string;
      selector?: string | undefined;
      algorithm?: 'rsa2048' | 'ed25519' | undefined;
    }) => api.rotateDomainDkim(id, { selector, algorithm }),
    onSuccess: async (data, vars) => {
      toast.success(
        `DKIM key rotated to selector "${data.key.selector}"${data.mtaSynced ? ' and synced to Rust MTA' : ''}`
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['domain', vars.id] }),
      ]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'DKIM rotation failed'),
  });

  const revokeDkimMutation = useMutation({
    mutationFn: ({ id, keyId }: { id: string; keyId: string }) => api.revokeDomainDkim(id, keyId),
    onSuccess: async (_data, vars) => {
      toast.success('DKIM selector revoked');
      await qc.invalidateQueries({ queryKey: ['domain', vars.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to revoke DKIM key'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: DomainUpdatePatch }) => api.updateDomain(id, patch),
    onSuccess: async (_data, vars) => {
      toast.success('Domain configuration saved');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['domains'] }),
        qc.invalidateQueries({ queryKey: ['domain', vars.id] }),
      ]);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update settings'),
  });

  const deleteMutation = useMutation({
    mutationFn: ({
      id,
      confirmDomainName,
      confirmCleanup,
    }: {
      id: string;
      confirmDomainName: string;
      confirmCleanup: boolean;
    }) => api.deleteDomain(id, { confirmDomainName, confirmCleanup }),
  });

  const handleDeleteDomain = async (
    id: string,
    confirmDomainName: string,
    confirmCleanup: boolean
  ): Promise<boolean> => {
    try {
      await deleteMutation.mutateAsync({ id, confirmDomainName, confirmCleanup });
      setDeleteDeps(null);
      setSelectedId(null);
      setMobileDetailOpen(false);
      toast.success(`Domain ${confirmDomainName} deleted`);
      await qc.invalidateQueries({ queryKey: ['domains'] });
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DOMAIN_HAS_DEPENDENCIES') {
        const deps = (err.extra?.dependencies as typeof deleteDeps) ?? null;
        setDeleteDeps(deps);
        toast.warning('Domain has dependent resources. Review cleanup warning to proceed.');
        return false;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to delete domain');
      return false;
    }
  };

  const detail = detailQuery.data;
  const activeJobForSelected = activeJob && activeJob.domainId === selectedId ? activeJob.status : null;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--color-text)]">Domains &amp; DNS</h2>
          <p className="text-xs text-[var(--color-text-muted)]">
            Manage domain ownership, SPF/DKIM/DMARC authentication, inbound MX routing, and sending readiness.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void listQuery.refetch();
              if (selectedId) void detailQuery.refetch();
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${listQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button onClick={() => setWizardOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Domain
          </Button>
        </div>
      </div>

      {/* Compact Summary Stats Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Total Domains', value: summary.total, tone: 'text-[var(--color-text)]' },
          { label: 'Ownership Verified', value: summary.verified, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Auth Healthy', value: summary.authHealthy, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Auth Incomplete', value: summary.authIncomplete, tone: 'text-amber-600 dark:text-amber-400' },
          { label: 'Sending Enabled', value: summary.sendingEnabled, tone: 'text-[var(--color-text)]' },
          {
            label: 'DNS Errors',
            value: summary.dnsIssues,
            tone: summary.dnsIssues > 0 ? 'text-red-600 dark:text-red-400' : 'text-[var(--color-text)]',
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="flex items-center justify-between rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
          >
            <span className="text-[11px] text-[var(--color-text-muted)]">{stat.label}</span>
            <span className={`text-sm font-semibold tabular-nums ${stat.tone}`}>{stat.value}</span>
          </div>
        ))}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
          <Input
            className="pl-8"
            placeholder="Search domains..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter by verification status"
          className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs"
          value={verifiedFilter}
          onChange={(e) => setVerifiedFilter(e.target.value as 'all' | 'verified' | 'pending')}
        >
          <option value="all">All Ownership</option>
          <option value="verified">Ownership Verified</option>
          <option value="pending">Pending Ownership</option>
        </select>

        <select
          aria-label="Filter by domain role"
          className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | 'sending' | 'hosting')}
        >
          <option value="all">All Roles</option>
          <option value="sending">Sending Enabled</option>
          <option value="hosting">Inbound Hosting</option>
        </select>

        <select
          aria-label="Filter by health status"
          className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs"
          value={healthFilter}
          onChange={(e) => setHealthFilter(e.target.value)}
        >
          <option value="all">All Health States</option>
          <option value="verified">Healthy</option>
          <option value="pending_verification">Pending Ownership</option>
          <option value="auth_incomplete">Auth Incomplete</option>
          <option value="dns_misconfigured">DNS Error</option>
          <option value="suspended">Suspended</option>
          <option value="disabled">Disabled</option>
        </select>

        <select
          aria-label="Sort domains"
          className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'recent' | 'name' | 'health')}
        >
          <option value="recent">Sort: Recent</option>
          <option value="name">Sort: Name</option>
          <option value="health">Sort: Health</option>
        </select>
      </div>

      {/* Main Split Workspace */}
      {listQuery.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <div className="space-y-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      ) : listQuery.isError ? (
        <Card className="p-6">
          <div className="flex items-center justify-between gap-3 text-xs text-red-600 dark:text-red-400">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Failed to load domains: {listQuery.error instanceof Error ? listQuery.error.message : 'Unknown error'}</span>
            </div>
            <Button size="sm" variant="secondary" onClick={() => listQuery.refetch()}>
              Retry
            </Button>
          </div>
        </Card>
      ) : domains.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Globe className="h-5 w-5" />}
            title={search || verifiedFilter !== 'all' || roleFilter !== 'all' || healthFilter !== 'all' ? 'No matching domains' : 'No domains yet'}
            description={
              search || verifiedFilter !== 'all' || roleFilter !== 'all' || healthFilter !== 'all'
                ? 'Try clearing your search query or filters.'
                : 'Add your first domain using our guided DNS setup wizard to verify ownership, sign outbound messages with DKIM, and configure inbound hosting.'
            }
            action={
              !(search || verifiedFilter !== 'all' || roleFilter !== 'all' || healthFilter !== 'all') ? (
                <Button onClick={() => setWizardOpen(true)}>Add Domain</Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch('');
                    setVerifiedFilter('all');
                    setRoleFilter('all');
                    setHealthFilter('all');
                  }}
                >
                  Reset Filters
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)] items-start">
          {/* Left Column: Compact Domain List (hidden on mobile when viewing detail) */}
          <div className={`space-y-2 ${mobileDetailOpen ? 'hidden lg:block' : 'block'}`}>
            {domains.map((dom: DomainItem) => {
              const selected = dom.id === selectedId;
              return (
                <button
                  key={dom.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(dom.id);
                    setMobileDetailOpen(true);
                  }}
                  className={`w-full rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]/50 ring-1 ring-[var(--color-brand)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-[var(--color-text)]">
                      {dom.domainName}
                    </span>
                    <DomainHealthBadge status={dom.healthStatus} />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <CompactDnsDot label="Own" state={dom.ownershipVerifiedAt ? 'pass' : 'fail'} />
                    <CompactDnsDot label="SPF" state={dom.spfStatus} />
                    <CompactDnsDot label="DKIM" state={dom.dkimStatus} />
                    <CompactDnsDot label="DMARC" state={dom.dmarcStatus} />
                    {dom.hostingEnabled && <CompactDnsDot label="MX" state={dom.mxStatus} />}
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-[var(--color-text-muted)]">
                    <span>
                      {dom.sendingEnabled ? 'Sending On' : 'Sending Off'} • {dom.hostingEnabled ? 'Hosting On' : 'Hosting Off'}
                    </span>
                    <div className="flex items-center gap-2">
                      {(dom.warningsCount ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="h-3 w-3" />
                          {dom.warningsCount}
                        </span>
                      )}
                      <span>{formatShortTimestamp(dom.lastDnsCheckedAt)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column: Full Remaining Width Domain Detail Workspace */}
          <Card className={`p-5 min-w-0 ${mobileDetailOpen ? 'block' : 'hidden lg:block'}`}>
            {mobileDetailOpen && (
              <div className="mb-3 lg:hidden">
                <Button size="sm" variant="ghost" onClick={() => setMobileDetailOpen(false)}>
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to domains
                </Button>
              </div>
            )}

            {detailQuery.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-10 w-2/3" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-64 w-full" />
              </div>
            ) : detailQuery.isError ? (
              <div className="flex items-center justify-between gap-3 py-8 text-xs text-red-600 dark:text-red-400">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Failed to load domain details:{' '}
                    {detailQuery.error instanceof Error ? detailQuery.error.message : 'Unknown error'}
                  </span>
                </div>
                <Button size="sm" variant="secondary" onClick={() => detailQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : detail ? (
              <div className="space-y-4">
                {/* Domain Details Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-mono text-base font-semibold text-[var(--color-text)] truncate">
                        {detail.domain.domainName}
                      </h3>
                      <DomainHealthBadge status={detail.domain.healthStatus} />
                      {detail.domain.activeDkimSelector && (
                        <Badge tone="brand">DKIM: {detail.domain.activeDkimSelector}</Badge>
                      )}
                      <Badge tone="neutral">DMARC: p={detail.domain.dmarcPolicy}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-text-muted)]">
                      <span>Ownership: {detail.domain.ownershipVerifiedAt ? formatShortTimestamp(detail.domain.ownershipVerifiedAt) : 'Pending'}</span>
                      <span>•</span>
                      <span>Last DNS check: {formatShortTimestamp(detail.domain.lastDnsCheckedAt)}</span>
                      <span>•</span>
                      <span>Auth passed: {formatShortTimestamp(detail.domain.lastAuthPassedAt)}</span>
                    </div>
                  </div>

                  <DomainActionsMenu
                    domain={detail.domain}
                    verifying={verifyMutation.isPending}
                    runningDiagnostics={diagSyncMutation.isPending}
                    regeneratingToken={regenTokenMutation.isPending}
                    rotatingDkim={rotateDkimMutation.isPending}
                    deleting={deleteMutation.isPending}
                    deleteDependencies={deleteDeps}
                    onVerify={() => verifyMutation.mutate(detail.domain.id)}
                    onRunDiagnostics={() => diagSyncMutation.mutate(detail.domain.id)}
                    onRegenerateToken={() => regenTokenMutation.mutate(detail.domain.id)}
                    onRotateDkim={(selector, algorithm) =>
                      rotateDkimMutation.mutate({ id: detail.domain.id, selector, algorithm })
                    }
                    onUpdateSettings={(patch) => updateMutation.mutate({ id: detail.domain.id, patch })}
                    onDeleteDomain={(confirmDomainName, confirmCleanup) =>
                      handleDeleteDomain(detail.domain.id, confirmDomainName, confirmCleanup)
                    }
                    onClearDeleteDependencies={() => setDeleteDeps(null)}
                  />
                </div>

                {/* Suspended alert */}
                {detail.domain.isSuspended && (
                  <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Domain Suspended:</span>{' '}
                      {detail.domain.suspensionReason ?? 'Outbound sending and relay are suspended by compliance policy.'}
                    </div>
                  </div>
                )}

                {/* Top Critical Banner (max 2 items on header to avoid visual clutter) */}
                {detail.notifications.length > 0 && (
                  <div className="space-y-1.5">
                    {detail.notifications.slice(0, 2).map((note) => (
                      <div
                        key={note.id}
                        className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
                          note.severity === 'error'
                            ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                            : note.severity === 'warning'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                              : 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {note.severity === 'error' ? (
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        ) : note.severity === 'warning' ? (
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        ) : (
                          <Info className="h-4 w-4 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold">{note.title}: </span>
                          <span>{note.message}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 8-Tab Workspace */}
                <AppTabs.Root value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                  <AppTabs.List className="flex flex-wrap gap-1 border-b border-[var(--color-border)] pb-2">
                    {[
                      { id: 'overview', label: 'Overview' },
                      { id: 'dns', label: 'DNS Records' },
                      { id: 'diagnostics', label: 'Authentication' },
                      { id: 'deliverability', label: 'Deliverability' },
                      { id: 'sending', label: 'Sending' },
                      { id: 'hosting', label: 'Inbound Hosting' },
                      { id: 'security', label: 'Security' },
                      { id: 'history', label: 'History & Audit' },
                    ].map((tab) => (
                      <AppTabs.Tab
                        key={tab.id}
                        value={tab.id}
                        className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] data-[selected]:bg-[var(--color-accent)] data-[selected]:text-[var(--color-accent-fg)] cursor-pointer"
                      >
                        {tab.label}
                      </AppTabs.Tab>
                    ))}
                  </AppTabs.List>

                  {/* Tab 1: Overview (Concise health & recommended actions only) */}
                  <AppTabs.Panel value="overview" className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                      <div className="rounded-md border border-[var(--color-border)] p-3 space-y-1">
                        <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                          <ShieldCheck className="h-3.5 w-3.5" /> Ownership Status
                        </div>
                        <div className="font-semibold text-[var(--color-text)]">
                          {detail.domain.ownershipVerifiedAt
                            ? `Verified (${formatShortTimestamp(detail.domain.ownershipVerifiedAt)})`
                            : 'Pending DNS TXT verification'}
                        </div>
                      </div>

                      <div className="rounded-md border border-[var(--color-border)] p-3 space-y-1">
                        <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                          <Mail className="h-3.5 w-3.5" /> Outbound Sending
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--color-text)]">
                            {detail.domain.sendingEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                          <AppSwitch
                            checked={detail.domain.sendingEnabled}
                            onCheckedChange={(checked) =>
                              updateMutation.mutate({ id: detail.domain.id, patch: { sendingEnabled: checked } })
                            }
                          />
                        </div>
                      </div>

                      <div className="rounded-md border border-[var(--color-border)] p-3 space-y-1">
                        <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
                          <Server className="h-3.5 w-3.5" /> Inbound Hosting
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--color-text)]">
                            {detail.domain.hostingEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                          <AppSwitch
                            checked={detail.domain.hostingEnabled}
                            onCheckedChange={(checked) =>
                              updateMutation.mutate({ id: detail.domain.id, patch: { hostingEnabled: checked } })
                            }
                          />
                        </div>
                      </div>
                    </div>

                    {/* Consolidated Health Report */}
                    <div className="rounded-md border border-[var(--color-border)] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-[var(--color-text)]">
                            Domain Authentication &amp; Infrastructure Health
                          </h4>
                          <p className="text-[11px] text-[var(--color-text-muted)]">
                            Independent verification posture as of{' '}
                            {formatShortTimestamp(detail.diagnostics.checkedAt ?? detail.domain.lastDnsCheckedAt)}.
                          </p>
                        </div>
                        <DomainHealthBadge status={detail.domain.healthStatus} />
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                        {[
                          { label: 'Ownership TXT', state: detail.domain.ownershipVerifiedAt ? 'pass' : 'fail' },
                          { label: 'SPF Authorization', state: detail.domain.spfStatus },
                          { label: 'DKIM Signing Key', state: detail.domain.dkimStatus },
                          { label: 'DMARC Policy', state: detail.domain.dmarcStatus },
                          { label: 'Inbound MX', state: detail.domain.mxStatus },
                          { label: 'Sending IP rDNS / PTR', state: detail.domain.ptrStatus },
                        ].map((row) => (
                          <div
                            key={row.label}
                            className="flex items-center justify-between rounded border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-2.5 py-2"
                          >
                            <span className="text-[var(--color-text)]">{row.label}</span>
                            <DnsStateBadge state={row.state as DomainItem['spfStatus']} />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Recommended Actions */}
                    <div className="rounded-md border border-[var(--color-border)] p-4 space-y-2">
                      <h4 className="text-xs font-semibold text-[var(--color-text)]">Recommended Actions</h4>
                      {detail.notifications.length === 0 ? (
                        <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          All verified DNS and authentication checks are healthy. No immediate action required.
                        </div>
                      ) : (
                        <ul className="space-y-2 text-xs text-[var(--color-text-muted)]">
                          {detail.notifications.map((n) => (
                            <li key={n.id} className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-2">
                                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[var(--color-brand)] shrink-0" />
                                <div>
                                  <span className="font-medium text-[var(--color-text)]">{n.title}:</span>{' '}
                                  {n.recommendedAction ?? n.message}
                                </div>
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setActiveTab(n.targetTab)}
                              >
                                Fix
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </AppTabs.Panel>

                  {/* Tab 2: DNS Records */}
                  <AppTabs.Panel value="dns">
                    <DomainDnsRecordsTab
                      detail={detail}
                      onVerify={() => verifyMutation.mutate(detail.domain.id)}
                      onVerifyRecord={(recordId) =>
                        verifyRecordMutation.mutate({ id: detail.domain.id, recordId })
                      }
                      verifying={verifyMutation.isPending}
                      verifyingRecordId={verifyingRecordId}
                      onRotateDkim={(selector, algorithm) =>
                        rotateDkimMutation.mutate({ id: detail.domain.id, selector, algorithm })
                      }
                      rotatingDkim={rotateDkimMutation.isPending}
                      onRevokeDkim={(keyId) => revokeDkimMutation.mutate({ id: detail.domain.id, keyId })}
                      onUpdateSettings={(patch) => updateMutation.mutate({ id: detail.domain.id, patch })}
                      updatingSettings={updateMutation.isPending}
                    />
                  </AppTabs.Panel>

                  {/* Tab 3: Authentication Diagnostics */}
                  <AppTabs.Panel value="diagnostics">
                    <DomainDiagnosticsTab
                      detail={detail}
                      onRunDiagnostics={(asyncMode) =>
                        asyncMode
                          ? diagAsyncMutation.mutate(detail.domain.id)
                          : diagSyncMutation.mutate(detail.domain.id)
                      }
                      runningSync={diagSyncMutation.isPending}
                      runningAsync={diagAsyncMutation.isPending}
                      activeJobStatus={activeJobForSelected}
                    />
                  </AppTabs.Panel>

                  {/* Tab 4: Deliverability */}
                  <AppTabs.Panel value="deliverability">
                    <DomainDeliverabilityTab detail={detail} />
                  </AppTabs.Panel>

                  {/* Tab 5: Sending */}
                  <AppTabs.Panel value="sending">
                    <DomainSendingConfigTab
                      detail={detail}
                      onUpdateSettings={(patch) => updateMutation.mutate({ id: detail.domain.id, patch })}
                      updating={updateMutation.isPending}
                    />
                  </AppTabs.Panel>

                  {/* Tab 6: Inbound Hosting */}
                  <AppTabs.Panel value="hosting">
                    <DomainHostingTab
                      detail={detail}
                      onUpdateSettings={(patch) => updateMutation.mutate({ id: detail.domain.id, patch })}
                    />
                  </AppTabs.Panel>

                  {/* Tab 7: Security */}
                  <AppTabs.Panel value="security">
                    <DomainSecurityTab
                      detail={detail}
                      onUpdateSettings={(patch) => updateMutation.mutate({ id: detail.domain.id, patch })}
                      updating={updateMutation.isPending}
                    />
                  </AppTabs.Panel>

                  {/* Tab 8: History & Audit */}
                  <AppTabs.Panel value="history">
                    <DomainHistoryTab detail={detail} />
                  </AppTabs.Panel>
                </AppTabs.Root>
              </div>
            ) : null}
          </Card>
        </div>
      )}

      <AddDomainWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onCompleted={async (domainId) => {
          await qc.invalidateQueries({ queryKey: ['domains'] });
          setSelectedId(domainId);
          setMobileDetailOpen(true);
          setActiveTab('dns');
        }}
      />
    </div>
  );
}
