import { AppDialog, Badge, Button, Card, EmptyState, Input } from '@mail/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Globe,
  History,
  Inbox,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AddDomainWizard } from '../components/domains/AddDomainWizard.js';
import { DnsProviderConnectionsDialog } from '../components/domains/DnsProviderConnectionsDialog.js';
import {
  DomainDeliverabilityTab,
  DomainSendingConfigTab,
} from '../components/domains/DomainDeliverabilitySendingTab.js';
import { DomainDiagnosticsTab } from '../components/domains/DomainDiagnosticsTab.js';
import {
  DomainAuthenticationTab,
  DomainDnsRecordsTab,
} from '../components/domains/DomainDnsRecordsTab.js';
import {
  DomainHistoryTab,
  DomainHostingTab,
  DomainSecurityTab,
} from '../components/domains/DomainHostingSecurityHistoryTabs.js';
import {
  DnsStateBadge,
  DomainHealthBadge,
  formatShortTimestamp,
  getConciseIssueSummary,
  getDomainUsageLabel,
} from '../components/domains/DomainStatusBadge.js';
import { api, type DomainItem, type DomainUpdatePatch } from '../lib/api.js';

type WorkspaceTab =
  | 'overview'
  | 'dns'
  | 'authentication'
  | 'diagnostics'
  | 'sending'
  | 'hosting'
  | 'history';

const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof Globe }> = [
  { id: 'overview', label: 'Overview', icon: Globe },
  { id: 'dns', label: 'DNS Setup', icon: ShieldCheck },
  { id: 'authentication', label: 'Authentication', icon: KeyRound },
  { id: 'diagnostics', label: 'Advanced Diagnostics', icon: Activity },
  { id: 'sending', label: 'Sending', icon: Send },
  { id: 'hosting', label: 'Inbound Hosting', icon: Inbox },
  { id: 'history', label: 'History', icon: History },
];

type NotificationTargetTab =
  | 'overview'
  | 'dns'
  | 'deliverability'
  | 'sending'
  | 'hosting'
  | 'security'
  | 'diagnostics'
  | 'authentication'
  | 'history'
  | undefined;

function mapNotificationTab(target: NotificationTargetTab): WorkspaceTab {
  switch (target) {
    case 'dns':
      return 'dns';
    case 'authentication':
      return 'authentication';
    case 'diagnostics':
    case 'security':
      return 'diagnostics';
    case 'sending':
      return 'sending';
    case 'hosting':
      return 'hosting';
    case 'history':
      return 'history';
    case 'deliverability':
    case 'overview':
    default:
      return 'overview';
  }
}

export function DomainsView() {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [selectedDomainId, setSelectedDomainId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [search, setSearch] = useState('');
  const [healthFilter, setHealthFilter] = useState<string>('all');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [providersDialogOpen, setProvidersDialogOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthState = params.get('dns_oauth');
    if (!oauthState) return;
    const provider = params.get('provider');
    const domainIdParam = params.get('domainId');
    const msg = params.get('message');
    if (oauthState === 'connected') {
      toast.success(`${provider ? provider.toUpperCase() : 'DNS Provider'} authorized and connected.`);
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
      if (domainIdParam) {
        setSelectedDomainId(domainIdParam);
        setActiveTab('dns');
      } else {
        setProvidersDialogOpen(true);
      }
    } else if (oauthState === 'cancelled') {
      toast.info(msg || 'Provider authorization was cancelled.');
    } else if (oauthState === 'error') {
      toast.error(msg || 'Provider authorization failed.');
    }
    params.delete('dns_oauth');
    params.delete('provider');
    params.delete('connectionId');
    params.delete('domainId');
    params.delete('code');
    params.delete('message');
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState({}, '', cleanUrl);
  }, [qc]);

  const [verifyingRecordId, setVerifyingRecordId] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [confirmDomainName, setConfirmDomainName] = useState('');
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  const featuresQuery = useQuery({
    queryKey: ['platform-features'],
    queryFn: api.getFeatures,
  });
  const autoDnsEnabled = Boolean(featuresQuery.data?.autoDnsSetupEnabled);

  const listQuery = useQuery({
    queryKey: ['domains', search.trim(), healthFilter],
    queryFn: () =>
      api.listDomains({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(healthFilter !== 'all' ? { health: healthFilter } : {}),
        sort: 'domainName',
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['domain', selectedDomainId],
    queryFn: () => api.getDomain(selectedDomainId!),
    enabled: Boolean(selectedDomainId),
  });

  const domains = useMemo(() => listQuery.data?.domains ?? [], [listQuery.data]);
  const summary = listQuery.data?.summary;
  const detail = detailQuery.data;

  function invalidateDomainQueries(domainId?: string | null) {
    void qc.invalidateQueries({ queryKey: ['domains'] });
    if (domainId) {
      void qc.invalidateQueries({ queryKey: ['domain', domainId] });
    }
  }

  function navigateToSenderIdentities() {
    try {
      sessionStorage.setItem('fastconnect_marketing_initial_tab', 'sender-identities');
    } catch {
      // ignore storage errors
    }
    navigate('/campaigns');
  }

  const verifyAllMutation = useMutation({
    mutationFn: (domainId: string) => api.verifyDomain(domainId, true),
    onSuccess: (res, domainId) => {
      invalidateDomainQueries(domainId);
      const sendingIssues =
        res.domain.sendingEnabled && (res.domain.spfStatus !== 'pass' || res.domain.dkimStatus !== 'pass');
      const hostingIssues = res.domain.hostingEnabled && res.domain.mxStatus !== 'pass';

      if (res.verified && !sendingIssues && !hostingIssues) {
        toast.success(`${res.domain.domainName} DNS verification passed.`);
      } else if (res.verified) {
        toast.warning(
          'Ownership verified, but some required DNS records (SPF/DKIM/MX) still failed. Expand the highlighted rows below to inspect.'
        );
      } else {
        toast.error(res.message ?? 'DNS verification failed. Review highlighted records.');
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to verify domain DNS');
    },
  });

  const verifyRecordMutation = useMutation({
    mutationFn: ({ domainId, recordId }: { domainId: string; recordId: string }) =>
      api.verifyDomainRecord(domainId, recordId, true),
    onMutate: ({ recordId }) => {
      setVerifyingRecordId(recordId);
    },
    onSuccess: (res, { domainId }) => {
      invalidateDomainQueries(domainId);
      if (res.record.status === 'pass') {
        toast.success(`${res.record.type} record (${res.record.host}) verified.`);
      } else if (res.record.status === 'warn') {
        toast.warning(res.record.remediation || `${res.record.type} record returned a warning.`);
      } else {
        toast.error(
          res.record.remediation ||
            res.record.error ||
            `${res.record.type} record (${res.record.host}) verification failed.`
        );
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Record check failed');
    },
    onSettled: () => {
      setVerifyingRecordId(null);
    },
  });

  const auditMutation = useMutation({
    mutationFn: (domainId: string) =>
      api.runDomainDiagnostics(domainId, false, { checkType: 'diagnostics', bypassCache: true }),
    onSuccess: (_res, domainId) => {
      invalidateDomainQueries(domainId);
      toast.success('Live DNS audit completed.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Diagnostics run failed');
    },
  });

  const rotateDkimMutation = useMutation({
    mutationFn: ({
      domainId,
      selector,
      algorithm,
    }: {
      domainId: string;
      selector?: string | undefined;
      algorithm?: 'rsa2048' | 'ed25519' | undefined;
    }) =>
      api.rotateDomainDkim(domainId, {
        ...(selector ? { selector } : {}),
        ...(algorithm ? { algorithm } : {}),
      }),
    onSuccess: (_res, { domainId }) => {
      invalidateDomainQueries(domainId);
      toast.success('DKIM key generated and synced with mail engine. Publish the new TXT record before switching traffic.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to generate DKIM key');
    },
  });

  const revokeDkimMutation = useMutation({
    mutationFn: ({ domainId, keyId }: { domainId: string; keyId: string }) =>
      api.revokeDomainDkim(domainId, keyId),
    onSuccess: (_res, { domainId }) => {
      invalidateDomainQueries(domainId);
      toast.success('DKIM key revoked.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke DKIM key');
    },
  });

  const updateSettingsMutation = useMutation({
    mutationFn: ({ domainId, patch }: { domainId: string; patch: DomainUpdatePatch }) =>
      api.updateDomain(domainId, patch),
    onSuccess: (_res, { domainId }) => {
      invalidateDomainQueries(domainId);
      toast.success('Domain settings saved.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to save domain settings');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({
      domainId,
      confirmDomainName: confirmName,
      confirmCleanup: cleanup,
    }: {
      domainId: string;
      confirmDomainName: string;
      confirmCleanup: boolean;
    }) =>
      api.deleteDomain(domainId, {
        confirmDomainName: confirmName,
        confirmCleanup: cleanup,
      }),
    onSuccess: () => {
      setDeleteDialogOpen(false);
      setConfirmDomainName('');
      setConfirmCleanup(false);
      setSelectedDomainId(null);
      void qc.invalidateQueries({ queryKey: ['domains'] });
      toast.success('Domain deleted.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to delete domain');
    },
  });

  function openDomain(domain: DomainItem, tab: WorkspaceTab = 'overview') {
    setSelectedDomainId(domain.id);
    setActiveTab(tab);
  }

  // ---------------------------------------------------------------------------
  // FULL-WIDTH DOMAIN WORKSPACE (Selected Domain View)
  // ---------------------------------------------------------------------------
  if (selectedDomainId) {
    const activeDomain = detail?.domain ?? domains.find((d) => d.id === selectedDomainId) ?? null;
    const topAlert =
      detail?.notifications.find((n) => n.severity === 'error' || n.severity === 'warning') ?? null;

    return (
      <div className="mx-auto w-full max-w-6xl space-y-6">
        {/* Top Breadcrumb + Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedDomainId(null)}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              All Domains
            </Button>
            {domains.length > 1 ? (
              <select
                aria-label="Switch domain"
                value={selectedDomainId}
                onChange={(e) => {
                  setSelectedDomainId(e.target.value);
                  setActiveTab('overview');
                }}
                className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-sm text-[var(--color-text)]"
              >
                {domains.map((dom) => (
                  <option key={dom.id} value={dom.id}>
                    {dom.domainName}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setWizardOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add Domain
            </Button>
            {activeDomain ? (
              <Button
                size="sm"
                onClick={() => verifyAllMutation.mutate(activeDomain.id)}
                disabled={verifyAllMutation.isPending}
              >
                <RefreshCw
                  className={`mr-1.5 h-3.5 w-3.5 ${verifyAllMutation.isPending ? 'animate-spin' : ''}`}
                />
                {verifyAllMutation.isPending ? 'Checking...' : 'Verify DNS'}
              </Button>
            ) : null}
          </div>
        </div>

        {/* Workspace Header Card */}
        {activeDomain ? (
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl font-semibold tracking-tight text-[var(--color-text)]">
                    {activeDomain.domainName}
                  </h1>
                  <DomainHealthBadge status={activeDomain.healthStatus} />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--color-text-muted)]">
                  <span>{getDomainUsageLabel(activeDomain)}</span>
                  <span>
                    Last checked: {formatShortTimestamp(activeDomain.lastDnsCheckedAt)}
                  </span>
                  <span>
                    Created: {formatShortTimestamp(activeDomain.createdAt)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeDomain.ownershipVerifiedAt && activeDomain.sendingEnabled ? (
                  <Button variant="secondary" size="sm" onClick={navigateToSenderIdentities}>
                    Configure Sender Identities
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setConfirmDomainName('');
                    setConfirmCleanup(false);
                    setDeleteDialogOpen(true);
                  }}
                  className="text-red-600 hover:text-red-700 dark:text-red-400"
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                  Delete
                </Button>
              </div>
            </div>

            {/* 3 Clear Service Health Summaries */}
            <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3.5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--color-text-muted)]">
                  <span>Domain Ownership</span>
                  {activeDomain.ownershipVerifiedAt ? (
                    <Badge tone="success">Verified</Badge>
                  ) : (
                    <Badge tone="neutral">Pending</Badge>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-[var(--color-text)]">
                  {activeDomain.ownershipVerifiedAt
                    ? `Verified ${formatShortTimestamp(activeDomain.ownershipVerifiedAt)}`
                    : 'Publish the ownership TXT record in DNS Setup to verify control.'}
                </p>
              </div>

              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3.5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--color-text-muted)]">
                  <span>Outbound Sending</span>
                  {!activeDomain.sendingEnabled ? (
                    <Badge tone="neutral">Disabled</Badge>
                  ) : activeDomain.spfStatus === 'pass' && activeDomain.dkimStatus === 'pass' ? (
                    <Badge tone="success">Ready</Badge>
                  ) : (
                    <Badge tone="warning">Action required</Badge>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeDomain.sendingEnabled ? (
                    <>
                      <DnsStateBadge state={activeDomain.spfStatus} prefix="SPF" />
                      <DnsStateBadge state={activeDomain.dkimStatus} prefix="DKIM" />
                      <DnsStateBadge state={activeDomain.dmarcStatus} prefix="DMARC" />
                    </>
                  ) : (
                    <span className="text-xs text-[var(--color-text-muted)]">
                      Outbound sending is disabled for this domain.
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3.5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--color-text-muted)]">
                  <span>Inbound Hosting</span>
                  {!activeDomain.hostingEnabled ? (
                    <Badge tone="neutral">Not configured</Badge>
                  ) : (
                    <DnsStateBadge state={activeDomain.mxStatus} />
                  )}
                </div>
                <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">
                  {activeDomain.hostingEnabled
                    ? `Inbound MX routing ${activeDomain.mxStatus === 'pass' ? 'active' : 'needs MX DNS record'}.`
                    : 'Configured for outbound sending only — your existing inbox MX is untouched.'}
                </p>
              </div>
            </div>
          </Card>
        ) : null}

        {/* Single Consolidated Alert Banner */}
        {activeDomain?.isSuspended ? (
          <div className="flex items-start justify-between gap-4 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <div>
                <div className="font-semibold text-[var(--color-text)]">Domain suspended</div>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  {activeDomain.suspensionReason ?? 'Outbound sending for this domain is currently suspended.'}
                </p>
              </div>
            </div>
          </div>
        ) : topAlert ? (
          <div
            className={`flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4 ${
              topAlert.severity === 'error'
                ? 'border-red-500/30 bg-red-500/5'
                : 'border-amber-500/30 bg-amber-500/5'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <AlertTriangle
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  topAlert.severity === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--color-text)]">{topAlert.title}</div>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{topAlert.message}</p>
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setActiveTab(mapNotificationTab(topAlert.targetTab))}
            >
              {topAlert.recommendedAction ? 'Fix in DNS Setup' : 'Review'}
            </Button>
          </div>
        ) : null}

        {/* Workspace Tab Navigation */}
        <div className="border-b border-[var(--color-border)] overflow-x-auto">
          <nav className="flex items-center gap-1" aria-label="Domain sections">
            {WORKSPACE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'border-[var(--color-accent)] text-[var(--color-text)]'
                      : 'border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Workspace Body */}
        {detailQuery.isLoading ? (
          <div className="space-y-4">
            <Card className="p-5 animate-pulse space-y-3">
              <div className="h-5 w-44 rounded bg-[var(--color-surface-muted)]" />
              <div className="h-3.5 w-72 rounded bg-[var(--color-surface-muted)]" />
              <div className="grid grid-cols-1 gap-3 pt-2 md:grid-cols-3">
                <div className="h-16 rounded-lg bg-[var(--color-surface-muted)]" />
                <div className="h-16 rounded-lg bg-[var(--color-surface-muted)]" />
                <div className="h-16 rounded-lg bg-[var(--color-surface-muted)]" />
              </div>
            </Card>
          </div>
        ) : detailQuery.isError || !detail ? (
          <Card className="p-8 text-center text-sm text-red-600 dark:text-red-400">
            Unable to load domain details. Please click Verify DNS or return to All Domains.
          </Card>
        ) : (
          <div className="space-y-6">
            {activeTab === 'overview' && (
              <div className="space-y-5">
                <Card className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-[var(--color-text)]">
                        Domain Readiness &amp; Required Actions
                      </h3>
                      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                        {getConciseIssueSummary(detail.domain)}
                        {detail.domain.lastDnsCheckedAt
                          ? ` · Last checked ${formatShortTimestamp(detail.domain.lastDnsCheckedAt)}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setActiveTab('dns')}>
                        Open DNS Setup
                      </Button>
                      {detail.domain.sendingEnabled ? (
                        <Button size="sm" onClick={navigateToSenderIdentities}>
                          Sender Identities
                          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {/* Required Customer Actions */}
                  {(() => {
                    const actionItems = detail.diagnostics.records.filter(
                      (r) =>
                        r.managedBy !== 'platform' &&
                        r.configuredFor !== 'infrastructure' &&
                        (r.requirementTier === 'mandatory' || r.required) &&
                        r.status !== 'pass',
                    );
                    if (actionItems.length === 0) {
                      return (
                        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            All mandatory DNS checks passed. Your domain configuration looks healthy.
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
                        {actionItems.map((rec) => (
                          <div
                            key={rec.id}
                            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-2 font-medium text-[var(--color-text)]">
                                <span className="font-mono">{rec.type}</span>
                                <span>{rec.purpose ?? rec.host}</span>
                              </div>
                              <p className="text-[var(--color-text-muted)]">
                                {rec.recommendedAction || rec.error || rec.remediation}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <DnsStateBadge state={rec.status} />
                              <Button variant="secondary" size="sm" onClick={() => setActiveTab('dns')}>
                                Fix in DNS Setup
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </Card>
              </div>
            )}

            {activeTab === 'dns' && (
              <DomainDnsRecordsTab
                detail={detail}
                onVerify={() => verifyAllMutation.mutate(detail.domain.id)}
                onVerifyRecord={(recordId) =>
                  verifyRecordMutation.mutate({ domainId: detail.domain.id, recordId })
                }
                verifying={verifyAllMutation.isPending}
                verifyingRecordId={verifyingRecordId}
                autoDnsEnabled={autoDnsEnabled}
              />
            )}

            {activeTab === 'authentication' && (
              <DomainAuthenticationTab
                detail={detail}
                onRotateDkim={(selector, algorithm) =>
                  rotateDkimMutation.mutate({
                    domainId: detail.domain.id,
                    ...(selector ? { selector } : {}),
                    ...(algorithm ? { algorithm } : {}),
                  })
                }
                rotatingDkim={rotateDkimMutation.isPending}
                onRevokeDkim={(keyId) =>
                  revokeDkimMutation.mutate({ domainId: detail.domain.id, keyId })
                }
                onUpdateSettings={(patch) =>
                  updateSettingsMutation.mutate({ domainId: detail.domain.id, patch })
                }
                updatingSettings={updateSettingsMutation.isPending}
              />
            )}

            {activeTab === 'diagnostics' && (
              <div className="space-y-8">
                <DomainDiagnosticsTab
                  detail={detail}
                  onAudit={() => auditMutation.mutate(detail.domain.id)}
                  auditing={auditMutation.isPending}
                />
                <div className="border-t border-[var(--color-border)] pt-6">
                  <DomainDeliverabilityTab detail={detail} />
                </div>
                <div className="border-t border-[var(--color-border)] pt-6">
                  <DomainSecurityTab
                    detail={detail}
                    onUpdateSettings={(patch) =>
                      updateSettingsMutation.mutate({ domainId: detail.domain.id, patch })
                    }
                    updating={updateSettingsMutation.isPending}
                  />
                </div>
              </div>
            )}

            {activeTab === 'sending' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-4 py-3 text-xs">
                  <div className="text-[var(--color-text-muted)]">
                    Authorizing From email addresses is managed centrally in{' '}
                    <span className="font-medium text-[var(--color-text)]">Sender Identities</span>.
                  </div>
                  <Button variant="secondary" size="sm" onClick={navigateToSenderIdentities}>
                    Manage Sender Identities
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                </div>
                <DomainSendingConfigTab
                  detail={detail}
                  onUpdateSettings={(patch) =>
                    updateSettingsMutation.mutate({ domainId: detail.domain.id, patch })
                  }
                  updating={updateSettingsMutation.isPending}
                />
              </div>
            )}

            {activeTab === 'hosting' && (
              <DomainHostingTab
                detail={detail}
                onUpdateSettings={(patch) =>
                  updateSettingsMutation.mutate({ domainId: detail.domain.id, patch })
                }
              />
            )}

            {activeTab === 'history' && <DomainHistoryTab detail={detail} />}
          </div>
        )}

        {/* Delete Confirmation Dialog */}
        {activeDomain ? (
          <AppDialog
            open={deleteDialogOpen}
            onOpenChange={setDeleteDialogOpen}
            title={`Delete ${activeDomain.domainName}`}
            maxWidthClass="max-w-md"
          >
            <div className="space-y-4 text-sm">
              <p className="text-xs text-[var(--color-text-muted)]">
                Deleting this domain revokes DKIM signing for it and stops future sending under this domain. Type{' '}
                <span className="font-mono font-semibold text-[var(--color-text)]">
                  {activeDomain.domainName}
                </span>{' '}
                to confirm.
              </p>
              <Input
                value={confirmDomainName}
                onChange={(e) => setConfirmDomainName(e.target.value)}
                placeholder={activeDomain.domainName}
              />
              <label className="flex items-start gap-2 text-xs text-[var(--color-text-muted)]">
                <input
                  type="checkbox"
                  checked={confirmCleanup}
                  onChange={(e) => setConfirmCleanup(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I understand existing campaigns using this domain will no longer pass DKIM authentication.
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setDeleteDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  disabled={
                    deleteMutation.isPending ||
                    confirmDomainName.trim().toLowerCase() !== activeDomain.domainName.toLowerCase() ||
                    !confirmCleanup
                  }
                  onClick={() =>
                    deleteMutation.mutate({
                      domainId: activeDomain.id,
                      confirmDomainName: confirmDomainName.trim(),
                      confirmCleanup,
                    })
                  }
                >
                  {deleteMutation.isPending ? 'Deleting...' : 'Delete Domain'}
                </Button>
              </div>
            </div>
          </AppDialog>
        ) : null}

        <AddDomainWizard
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          onCompleted={(id) => {
            invalidateDomainQueries(id);
            setSelectedDomainId(id);
            setActiveTab('overview');
          }}
          onContinueToSenderIdentities={navigateToSenderIdentities}
          onContinueToMailboxes={() => navigate('/mailboxes')}
          autoDnsEnabled={autoDnsEnabled}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // FULL-WIDTH DOMAIN DIRECTORY (List View)
  // ---------------------------------------------------------------------------
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-text)]">
            Domains &amp; DNS
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Connect and verify sending domains so your broadcasts reach the inbox safely.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {autoDnsEnabled ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setProvidersDialogOpen(true)}
            >
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              DNS Providers
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void listQuery.refetch()}
            disabled={listQuery.isFetching}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${listQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setWizardOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Domain
          </Button>
        </div>
      </div>

      {/* Compact Summary Cards */}
      {summary ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card className="p-4">
            <div className="text-xs text-[var(--color-text-muted)]">Total Domains</div>
            <div className="mt-1 text-2xl font-semibold text-[var(--color-text)]">{summary.total}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-[var(--color-text-muted)]">Verified</div>
            <div className="mt-1 text-2xl font-semibold text-[var(--color-text)]">{summary.verified}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-[var(--color-text-muted)]">Needs Attention</div>
            <div className="mt-1 text-2xl font-semibold text-[var(--color-text)]">{summary.dnsIssues}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-[var(--color-text-muted)]">Sending Enabled</div>
            <div className="mt-1 text-2xl font-semibold text-[var(--color-text)]">
              {summary.sendingEnabled}
            </div>
          </Card>
        </div>
      ) : null}

      {/* Search & Status Filters */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <Input
              className="pl-9"
              placeholder="Search domains..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <SlidersHorizontal className="mr-1 h-3.5 w-3.5 text-[var(--color-text-muted)]" />
            {[
              { id: 'all', label: 'All' },
              { id: 'verified', label: 'Verified' },
              { id: 'dns_misconfigured', label: 'Action required' },
              { id: 'pending_verification', label: 'Pending' },
            ].map((filterOpt) => (
              <button
                key={filterOpt.id}
                type="button"
                onClick={() => setHealthFilter(filterOpt.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  healthFilter === filterOpt.id
                    ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)] text-[var(--color-text)]'
                    : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {filterOpt.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Clean Full-Width Domain Directory */}
      {listQuery.isLoading ? (
        <Card className="divide-y divide-[var(--color-border)] overflow-hidden">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center justify-between gap-4 px-5 py-4 animate-pulse">
              <div className="space-y-2">
                <div className="h-4 w-40 rounded bg-[var(--color-surface-muted)]" />
                <div className="h-3 w-64 rounded bg-[var(--color-surface-muted)]" />
              </div>
              <div className="h-4 w-28 rounded bg-[var(--color-surface-muted)]" />
            </div>
          ))}
        </Card>
      ) : domains.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-6 w-6" />}
          title="No domains configured"
          description="Connect your sending domain with SPF and DKIM authentication in a few minutes."
          action={
            <Button onClick={() => setWizardOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add your first domain
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-[var(--color-border)]">
            {domains.map((dom) => (
              <button
                key={dom.id}
                type="button"
                onClick={() => openDomain(dom, 'overview')}
                className="flex w-full flex-wrap items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-[var(--color-surface-muted)]/50"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-base font-semibold text-[var(--color-text)]">
                      {dom.domainName}
                    </span>
                    <DomainHealthBadge status={dom.healthStatus} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-text-muted)]">
                    <span>{getDomainUsageLabel(dom)}</span>
                    <span aria-hidden="true">&middot;</span>
                    <span className="inline-flex items-center gap-1">
                      {dom.healthStatus === 'verified' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : null}
                      {getConciseIssueSummary(dom)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0 text-xs text-[var(--color-text-muted)]">
                  <span>Last checked: {formatShortTimestamp(dom.lastDnsCheckedAt)}</span>
                  <ChevronRight className="h-4 w-4" />
                </div>
              </button>
            ))}
          </div>
        </Card>
      )}

      <AddDomainWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onCompleted={(id) => {
          invalidateDomainQueries(id);
          setSelectedDomainId(id);
          setActiveTab('overview');
        }}
        onContinueToSenderIdentities={navigateToSenderIdentities}
        onContinueToMailboxes={() => navigate('/mailboxes')}
        autoDnsEnabled={autoDnsEnabled}
      />

      {autoDnsEnabled ? (
        <DnsProviderConnectionsDialog
          open={providersDialogOpen}
          onOpenChange={setProvidersDialogOpen}
        />
      ) : null}
    </div>
  );
}
