import type {
  DnsBindingSummary,
  DnsChangeOperationRecord,
  DnsChangePlan,
  DnsChangePlanAction,
  DnsProviderZone,
} from '@mail/shared-types';
import { Badge, Button, Card } from '@mail/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Plug,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api, type DomainItem } from '../../lib/api.js';
import { DnsProviderConnectionsDialog } from './DnsProviderConnectionsDialog.js';
import { truncateDnsValue } from './DomainStatusBadge.js';

function actionBadgeTone(action: DnsChangePlanAction): 'brand' | 'warning' | 'success' | 'neutral' | 'danger' {
  switch (action) {
    case 'create':
      return 'brand';
    case 'update':
      return 'warning';
    case 'no_change':
      return 'success';
    case 'manual_required':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AutoDnsSyncPanel({
  domain,
  onDnsUpdated,
}: {
  domain: DomainItem;
  onDnsUpdated?: () => void;
}) {
  const qc = useQueryClient();
  const [connectDialogOpen, setConnectDialogOpen] = useState(false);
  const [selectedConnId, setSelectedConnId] = useState<string>('');
  const [selectedZone, setSelectedZone] = useState<DnsProviderZone | null>(null);
  const [plan, setPlan] = useState<DnsChangePlan | null>(null);

  const detectionQuery = useQuery({
    queryKey: ['domain-provider-detection', domain.id],
    queryFn: () => api.detectDomainDnsProvider(domain.id),
  });

  const connectionsQuery = useQuery({
    queryKey: ['dns-connections'],
    queryFn: api.listDnsConnections,
  });

  const opsQuery = useQuery({
    queryKey: ['domain-dns-operations', domain.id],
    queryFn: () => api.listDomainDnsOperations(domain.id),
  });

  const detection = detectionQuery.data?.detection;
  const binding: DnsBindingSummary | null = detectionQuery.data?.binding ?? null;
  const domainConnect = detectionQuery.data?.domainConnect;
  const connections = useMemo(
    () => connectionsQuery.data?.connections ?? [],
    [connectionsQuery.data?.connections]
  );
  const latestOp: DnsChangeOperationRecord | undefined = opsQuery.data?.operations?.[0];

  useEffect(() => {
    if (binding?.connectionId && !selectedConnId) {
      setSelectedConnId(binding.connectionId);
    } else if (!selectedConnId && connections.length > 0 && detection?.detectedProviderId) {
      const match = connections.find((c) => c.providerId === detection.detectedProviderId && c.status === 'active');
      if (match) setSelectedConnId(match.id);
    }
  }, [binding?.connectionId, connections, detection?.detectedProviderId, selectedConnId]);

  const zonesQuery = useQuery({
    queryKey: ['dns-connection-zones', selectedConnId, domain.domainName],
    queryFn: () => api.listDnsConnectionZones(selectedConnId, domain.domainName),
    enabled: Boolean(selectedConnId),
  });

  useEffect(() => {
    const zones = zonesQuery.data?.zones ?? [];
    const exact = zones.find((z) => z.zoneName.toLowerCase() === domain.domainName.toLowerCase());
    if (exact) {
      setSelectedZone((prev) => (prev?.zoneId === exact.zoneId ? prev : exact));
    }
  }, [zonesQuery.data?.zones, domain.domainName]);

  const previewMutation = useMutation({
    mutationFn: () =>
      api.previewDomainDnsPlan(domain.id, {
        ...(selectedConnId ? { connectionId: selectedConnId } : {}),
        ...(selectedZone ? { zoneId: selectedZone.zoneId, zoneName: selectedZone.zoneName } : {}),
      }),
    onSuccess: (res) => {
      setPlan(res.plan);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to generate DNS Change Plan');
    },
  });

  const applyMutation = useMutation({
    mutationFn: () =>
      api.applyDomainDnsPlan(domain.id, {
        ...(selectedConnId ? { connectionId: selectedConnId } : {}),
        ...(selectedZone ? { zoneId: selectedZone.zoneId, zoneName: selectedZone.zoneName } : {}),
        approved: true,
        verifyImmediately: true,
      }),
    onSuccess: (res) => {
      toast.success(
        res.operation.status === 'verified'
          ? 'DNS configured and verified on public DNS!'
          : `DNS changes submitted (${res.operation.status}). Propagation check scheduled.`
      );
      setPlan(null);
      void qc.invalidateQueries({ queryKey: ['domain-dns-operations', domain.id] });
      void qc.invalidateQueries({ queryKey: ['domain-provider-detection', domain.id] });
      void qc.invalidateQueries({ queryKey: ['domain-dns-audit', domain.id] });
      onDnsUpdated?.();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed applying DNS changes');
    },
  });

  const verifyOpMutation = useMutation({
    mutationFn: (opId: string) => api.verifyDomainDnsOperation(domain.id, opId),
    onSuccess: (res) => {
      toast.success(`Verification status: ${res.operation.status}`);
      void qc.invalidateQueries({ queryKey: ['domain-dns-operations', domain.id] });
      onDnsUpdated?.();
    },
  });

  const checkDriftMutation = useMutation({
    mutationFn: () => api.checkDomainDnsDrift(domain.id),
    onSuccess: (res) => {
      toast.success(
        res.binding?.driftStatus === 'drifted'
          ? 'DNS configuration changed outside FastConnect.'
          : 'No unexpected external DNS drift detected.'
      );
      void qc.invalidateQueries({ queryKey: ['domain-provider-detection', domain.id] });
    },
  });

  const ignoreDriftMutation = useMutation({
    mutationFn: () => api.ignoreDomainDnsDrift(domain.id),
    onSuccess: () => {
      toast.info('Drift alert acknowledged.');
      void qc.invalidateQueries({ queryKey: ['domain-provider-detection', domain.id] });
    },
  });

  const actionableCount = plan?.items.filter((i) => i.action === 'create' || i.action === 'update').length ?? 0;

  return (
    <Card className="p-4 space-y-4 border-[var(--color-border)] bg-[var(--color-surface)]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--color-brand)]" />
            <h4 className="text-sm font-semibold text-[var(--color-text)]">
              Automatic Multi-Provider DNS Configuration
            </h4>
            {detection?.detectedProviderName ? (
              <Badge tone="brand">NS: {detection.detectedProviderName}</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            {detection?.distinctionNote ?? 'Detecting authoritative nameservers...'}
          </p>
          {detection && detection.authoritativeNameservers.length > 0 ? (
            <div className="mt-1 text-[11px] font-mono text-[var(--color-text-muted)]">
              Authoritative NS: {detection.authoritativeNameservers.join(', ')}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => checkDriftMutation.mutate()} disabled={checkDriftMutation.isPending}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${checkDriftMutation.isPending ? 'animate-spin' : ''}`} />
            Check Drift
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setConnectDialogOpen(true)}>
            <Plug className="mr-1.5 h-3.5 w-3.5" />
            Manage Providers
          </Button>
        </div>
      </div>

      {/* Drift Alert Banner */}
      {binding?.driftStatus === 'drifted' && binding.driftItems.length > 0 ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              DNS configuration changed outside FastConnect ({binding.driftItems.length} difference
              {binding.driftItems.length === 1 ? '' : 's'})
            </div>
            <div className="flex items-center gap-1.5">
              {selectedConnId ? (
                <Button size="sm" variant="secondary" onClick={() => previewMutation.mutate()}>
                  Inspect &amp; Reconcile
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => ignoreDriftMutation.mutate()}>
                Ignore
              </Button>
            </div>
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-amber-900/90 dark:text-amber-200/90">
            {binding.driftItems.map((d) => (
              <li key={d.recordId}>
                <span className="font-mono font-medium">{d.recordType} {d.hostname}</span>: {d.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Domain Connect Assisted Consent */}
      {domainConnect?.supported && domainConnect.consentApplyUrl ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-3 py-2 text-xs">
          <div>
            <span className="font-medium text-[var(--color-text)]">Domain Connect supported</span>
            <span className="ml-2 text-[11px] text-[var(--color-text-muted)]">
              ({domainConnect.providerDomain})
            </span>
          </div>
          <a
            href={domainConnect.consentApplyUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:border-[var(--color-border-strong)]"
          >
            Authorize via Domain Connect
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      ) : null}

      {/* Selector & Inspect Plan */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/30 p-3 text-xs">
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
            Connected DNS Provider Account
          </label>
          <select
            value={selectedConnId}
            onChange={(e) => {
              setSelectedConnId(e.target.value);
              setSelectedZone(null);
              setPlan(null);
            }}
            className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
          >
            <option value="">Select connected DNS provider...</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName} — {c.label} ({c.environment})
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[180px] flex-1">
          <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
            Matching DNS Zone
          </label>
          <div className="flex h-9 items-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]">
            {zonesQuery.isLoading ? (
              <span className="text-[var(--color-text-muted)]">Locating zone...</span>
            ) : selectedZone ? (
              <span className="inline-flex items-center gap-1.5 font-mono">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                {selectedZone.zoneName} ({selectedZone.zoneId})
              </span>
            ) : selectedConnId ? (
              <span className="text-[var(--color-text-muted)]">
                Will verify zone &ldquo;{domain.domainName}&rdquo; on inspect
              </span>
            ) : (
              <span className="text-[var(--color-text-muted)]">Connect or pick a provider</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {connections.length === 0 ? (
            <Button size="sm" onClick={() => setConnectDialogOpen(true)}>
              <Plug className="mr-1.5 h-3.5 w-3.5" />
              Connect {detection?.detectedProviderName || 'DNS Provider'}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={!selectedConnId || previewMutation.isPending}
              onClick={() => previewMutation.mutate()}
            >
              {previewMutation.isPending ? 'Inspecting Zone...' : 'Preview DNS Change Plan'}
            </Button>
          )}
        </div>
      </div>

      {/* Proposed DNS Change Plan Preview & Consent */}
      {plan ? (
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h5 className="font-semibold text-[var(--color-text)]">
                Proposed DNS Change Plan — {plan.zoneName} ({actionableCount} change
                {actionableCount === 1 ? '' : 's'})
              </h5>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Review each proposed operation below. Existing unrelated verification, web, and MX records are
                never deleted blindly.
              </p>
            </div>
            <Button
              size="sm"
              disabled={!plan.autoApplyAllowed || actionableCount === 0 || applyMutation.isPending}
              onClick={() => applyMutation.mutate()}
            >
              <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
              {applyMutation.isPending ? 'Applying...' : 'Configure DNS Automatically'}
            </Button>
          </div>

          {!plan.autoApplyAllowed && plan.autoApplyBlockedReason ? (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
              {plan.autoApplyBlockedReason}
            </div>
          ) : null}

          <div className="overflow-x-auto rounded border border-[var(--color-border)]">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 uppercase text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-2.5 py-2">Action</th>
                  <th className="px-2.5 py-2">Type</th>
                  <th className="px-2.5 py-2">Host</th>
                  <th className="px-2.5 py-2">Current -&gt; Proposed</th>
                  <th className="px-2.5 py-2">Safety / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {plan.items.map((item) => (
                  <tr key={item.recordId}>
                    <td className="px-2.5 py-2">
                      <Badge tone={actionBadgeTone(item.action)}>{item.action}</Badge>
                    </td>
                    <td className="px-2.5 py-2 font-mono">{item.recordType}</td>
                    <td className="px-2.5 py-2 font-mono">{item.relativeHost}</td>
                    <td className="px-2.5 py-2 font-mono break-all">
                      {item.currentValue ? (
                        <div className="text-[var(--color-text-muted)] line-through">
                          {truncateDnsValue(item.currentValue, 40)}
                        </div>
                      ) : null}
                      <div className="text-[var(--color-text)]">
                        {truncateDnsValue(item.proposedValue, 48)}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-[var(--color-text-muted)]">
                      <div>{item.reason}</div>
                      {item.safetyNote ? (
                        <div className="mt-0.5 text-[var(--color-text)]">{item.safetyNote}</div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Latest Operation Status */}
      {latestOp ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                latestOp.status === 'verified'
                  ? 'success'
                  : latestOp.status === 'failed' || latestOp.status === 'partial_failure'
                    ? 'danger'
                    : 'brand'
              }
            >
              {latestOp.status}
            </Badge>
            <span className="text-[var(--color-text)]">
              {latestOp.verificationStatus || `Last automated sync via ${latestOp.providerId}`}
            </span>
          </div>
          {latestOp.status === 'waiting_propagation' || latestOp.status === 'applying' ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={verifyOpMutation.isPending}
              onClick={() => verifyOpMutation.mutate(latestOp.id)}
            >
              <RefreshCw className={`mr-1 h-3 w-3 ${verifyOpMutation.isPending ? 'animate-spin' : ''}`} />
              Verify Public DNS
            </Button>
          ) : null}
        </div>
      ) : null}

      <DnsProviderConnectionsDialog
        open={connectDialogOpen}
        onOpenChange={setConnectDialogOpen}
        initialProviderId={detection?.detectedProviderId}
        targetDomainId={domain.id}
        targetDomainName={domain.domainName}
        onConnectionCreated={(conn) => {
          setSelectedConnId(conn.id);
          setConnectDialogOpen(false);
        }}
      />
    </Card>
  );
}
