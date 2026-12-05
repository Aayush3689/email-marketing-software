import type { DnsProviderAuthType, DnsProviderConnectionSummary, DnsProviderRegistryEntry } from '@mail/shared-types';
import { AppDialog, Badge, Button, Card, Input } from '@mail/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api.js';

function statusBadgeTone(
  status: DnsProviderRegistryEntry['implementationStatus']
): 'success' | 'brand' | 'warning' | 'neutral' {
  switch (status) {
    case 'supported':
      return 'success';
    case 'beta':
      return 'brand';
    case 'planned':
      return 'neutral';
    default:
      return 'warning';
  }
}

export function DnsProviderConnectionsDialog({
  open,
  onOpenChange,
  initialProviderId,
  onConnectionCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialProviderId?: string | null | undefined;
  onConnectionCreated?: (conn: DnsProviderConnectionSummary) => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState<string>(initialProviderId || 'cloudflare');
  const [authType, setAuthType] = useState<DnsProviderAuthType>('scoped_token');
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('production');
  const [label, setLabel] = useState('');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});

  const registryQuery = useQuery({
    queryKey: ['dns-providers-registry'],
    queryFn: api.listDnsProviders,
    enabled: open,
  });

  const connectionsQuery = useQuery({
    queryKey: ['dns-connections'],
    queryFn: api.listDnsConnections,
    enabled: open,
  });

  const providers = registryQuery.data?.providers ?? [];
  const autoApplyEnabled = registryQuery.data?.autoApplyEnabled ?? false;
  const connections = connectionsQuery.data?.connections ?? [];

  useEffect(() => {
    if (initialProviderId) {
      setSelectedProviderId(initialProviderId);
    }
  }, [initialProviderId]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.providerId === selectedProviderId) ?? providers[0] ?? null,
    [providers, selectedProviderId]
  );

  useEffect(() => {
    if (!activeProvider) return;
    setAuthType(activeProvider.authenticationType);
    setLabel(`${activeProvider.displayName} (${environment === 'sandbox' ? 'Sandbox' : 'Live'})`);
    setFieldValues({});
  }, [activeProvider?.providerId]);

  const filteredProviders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.providerId.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [providers, search]);

  const createMutation = useMutation({
    mutationFn: api.createDnsConnection,
    onSuccess: (res) => {
      toast.success(`Connected ${res.connection.displayName} (${res.connection.label}).`);
      setFieldValues({});
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
      onConnectionCreated?.(res.connection);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to connect DNS provider');
    },
  });

  const validateMutation = useMutation({
    mutationFn: api.validateDnsConnection,
    onSuccess: (res) => {
      if (res.valid) {
        toast.success(`Connection verified: ${res.accountLabel ?? res.connection.label}`);
      } else {
        toast.error(res.error ?? 'Connection check failed');
      }
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Validation failed');
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (id: string) => api.rotateDnsConnection(id, {}),
    onSuccess: () => {
      toast.success('Rotated encryption envelope for stored provider credentials.');
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Key rotation failed');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteDnsConnection,
    onSuccess: () => {
      toast.success('DNS provider connection removed.');
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to remove connection');
    },
  });

  function handleConnectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProvider) return;
    if (activeProvider.implementationStatus === 'planned') {
      toast.info(`${activeProvider.displayName} is queued on our roadmap.`);
      return;
    }
    const cleanCreds: Record<string, string> = {};
    for (const field of activeProvider.credentialFields) {
      const val = (fieldValues[field.key] ?? '').trim();
      if (field.required && !val) {
        toast.error(`${field.label} is required.`);
        return;
      }
      if (val) cleanCreds[field.key] = val;
    }
    createMutation.mutate({
      providerId: activeProvider.providerId,
      label: label.trim() || activeProvider.displayName,
      authType,
      environment,
      credentials: cleanCreds,
    });
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="DNS Providers & Secure Connections"
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-5 text-xs">
        {/* Global Auto-Apply Policy Banner */}
        <div
          className={`flex items-start gap-2.5 rounded-lg border p-3 ${
            autoApplyEnabled
              ? 'border-emerald-500/30 bg-emerald-500/5 text-[var(--color-text)]'
              : 'border-amber-500/30 bg-amber-500/10 text-[var(--color-text)]'
          }`}
        >
          {autoApplyEnabled ? (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
          <div className="space-y-0.5">
            <div className="font-semibold">
              {autoApplyEnabled
                ? 'Live DNS Auto-Apply Enabled (Explicit Approval Required Per Domain)'
                : 'Safety Gate Active: Preview & Sandbox Mode'}
            </div>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              {autoApplyEnabled
                ? 'FastConnect validates zones, previews diffs safely, and only applies changes after your explicit approval.'
                : 'Production live writes are gated by server setting (DNS_AUTO_APPLY_ENABLED=false). You can connect credentials, inspect zones, generate safe DNS Change Plans, and execute tests in Sandbox connections.'}
            </p>
          </div>
        </div>

        {/* Saved Connections */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[var(--color-text)]">
              Connected Accounts ({connections.length})
            </h4>
            <span className="text-[11px] text-[var(--color-text-muted)]">
              Credentials are envelope-encrypted (AES-256-GCM) and never returned in plaintext.
            </span>
          </div>

          {connections.length === 0 ? (
            <Card className="p-4 text-[var(--color-text-muted)]">
              No DNS provider accounts connected yet. Select an integrated provider below to connect.
            </Card>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {connections.map((conn) => (
                <Card key={conn.id} className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--color-text)] truncate">
                        <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--color-brand)]" />
                        <span className="truncate">{conn.label}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                        {conn.displayName} &middot; {conn.environment} &middot;{' '}
                        <span className="font-mono">{conn.credentialFingerprint}</span>
                      </div>
                    </div>
                    <Badge tone={conn.status === 'active' ? 'success' : 'danger'}>{conn.status}</Badge>
                  </div>
                  {conn.lastError ? (
                    <div className="rounded bg-red-500/10 px-2 py-1 text-[11px] text-red-600 dark:text-red-300">
                      {conn.lastError}
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={validateMutation.isPending}
                      onClick={() => validateMutation.mutate(conn.id)}
                    >
                      <RefreshCw className="mr-1 h-3 w-3" />
                      Test
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={rotateMutation.isPending}
                      onClick={() => rotateMutation.mutate(conn.id)}
                    >
                      Rotate Key
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(conn.id)}
                    >
                      <Trash2 className="mr-1 h-3 w-3" />
                      Revoke
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Provider Catalog + Form */}
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)] border-t border-[var(--color-border)] pt-4">
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" />
              <Input
                className="pl-8 text-xs"
                placeholder="Search 23+ providers..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
              {filteredProviders.map((prov) => {
                const isSelected = activeProvider?.providerId === prov.providerId;
                return (
                  <button
                    key={prov.providerId}
                    type="button"
                    onClick={() => setSelectedProviderId(prov.providerId)}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)] font-medium text-[var(--color-text)]'
                        : 'border-transparent hover:bg-[var(--color-surface-muted)]/50 text-[var(--color-text)]'
                    }`}
                  >
                    <span className="truncate">{prov.displayName}</span>
                    <Badge tone={statusBadgeTone(prov.implementationStatus)}>
                      {prov.implementationStatus === 'beta'
                        ? 'Beta'
                        : prov.implementationStatus === 'planned'
                          ? 'Planned'
                          : prov.implementationStatus}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </div>

          {activeProvider ? (
            <Card className="p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h5 className="text-sm font-semibold text-[var(--color-text)]">
                      {activeProvider.displayName}
                    </h5>
                    <Badge tone={statusBadgeTone(activeProvider.implementationStatus)}>
                      {activeProvider.implementationStatus === 'beta'
                        ? 'Beta (Sandbox Verified Required)'
                        : activeProvider.implementationStatus === 'planned'
                          ? 'Planned Roadmap'
                          : activeProvider.implementationStatus}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                    Auth: <code className="font-mono">{activeProvider.supportedAuthTypes.join(', ')}</code>
                  </p>
                </div>
                <a
                  href={activeProvider.documentationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-brand)] hover:underline"
                >
                  Official API Docs
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="space-y-1.5 rounded-md bg-[var(--color-surface-muted)]/50 p-3">
                <div className="text-[11px] font-semibold text-[var(--color-text)]">
                  Connection Instructions &amp; Capabilities
                </div>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[var(--color-text-muted)]">
                  {activeProvider.connectionInstructions.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                  {activeProvider.limitations.map((lim, i) => (
                    <li key={`lim-${i}`} className="text-amber-700 dark:text-amber-300">
                      {lim}
                    </li>
                  ))}
                </ul>
              </div>

              {activeProvider.implementationStatus === 'planned' ? (
                <div className="rounded-md border border-[var(--color-border)] p-3 text-[11px] text-[var(--color-text-muted)]">
                  This provider is tracked in the FastConnect registry with researched official API specs, but an
                  active adapter has not yet been enabled. Use Manual DNS Setup cleanly in the meantime — no fake
                  adapter calls are simulated.
                </div>
              ) : (
                <form onSubmit={handleConnectSubmit} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
                        Connection Label
                      </label>
                      <Input
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        placeholder={`Primary ${activeProvider.displayName}`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
                        Environment
                      </label>
                      <select
                        value={environment}
                        onChange={(e) => setEnvironment(e.target.value as 'sandbox' | 'production')}
                        className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                      >
                        <option value="production">Production</option>
                        <option value="sandbox">Sandbox / OTE Test</option>
                      </select>
                    </div>
                  </div>

                  {activeProvider.supportedAuthTypes.length > 1 ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
                        Authentication Method
                      </label>
                      <select
                        value={authType}
                        onChange={(e) => setAuthType(e.target.value as DnsProviderAuthType)}
                        className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                      >
                        {activeProvider.supportedAuthTypes.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <div className="space-y-2.5">
                    {activeProvider.credentialFields.map((field) => (
                      <div key={field.key}>
                        <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
                          {field.label} {field.required ? '*' : '(Optional)'}
                        </label>
                        <Input
                          type={field.inputType}
                          value={fieldValues[field.key] ?? ''}
                          onChange={(e) =>
                            setFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          autoComplete="off"
                        />
                        {field.helpText ? (
                          <p className="mt-0.5 text-[10px] text-[var(--color-text-muted)]">
                            {field.helpText}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button type="submit" disabled={createMutation.isPending}>
                      {createMutation.isPending ? (
                        <>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          Validating &amp; Connecting...
                        </>
                      ) : (
                        <>
                          <Plus className="mr-1.5 h-3.5 w-3.5" />
                          Verify &amp; Connect {activeProvider.displayName}
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </AppDialog>
  );
}
