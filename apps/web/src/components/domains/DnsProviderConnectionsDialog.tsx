import type { DnsProviderConnectionSummary, DnsProviderRegistryEntry, DnsProviderZone } from '@mail/shared-types';
import { AppDialog, Badge, Button, Card, Input } from '@mail/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api.js';
import { DnsProviderLogo } from './DnsProviderLogo.js';
import { copyToClipboard, formatShortTimestamp } from './DomainStatusBadge.js';

type ModalStep = 'catalog' | 'connect' | 'connected_summary';

function uiStatusTone(
  label: DnsProviderRegistryEntry['uiStatusLabel']
): 'success' | 'brand' | 'warning' | 'neutral' {
  switch (label) {
    case 'Available':
      return 'success';
    case 'Beta':
      return 'brand';
    case 'Coming soon':
      return 'neutral';
    default:
      return 'warning';
  }
}

export function DnsProviderConnectionsDialog({
  open,
  onOpenChange,
  initialProviderId,
  targetDomainId,
  targetDomainName,
  onConnectionCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialProviderId?: string | null | undefined;
  targetDomainId?: string | undefined;
  targetDomainName?: string | undefined;
  onConnectionCreated?: (conn: DnsProviderConnectionSummary) => void;
}) {
  const qc = useQueryClient();
  const [step, setStep] = useState<ModalStep>('catalog');
  const [search, setSearch] = useState('');
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(initialProviderId ?? null);
  const [showApiFallback, setShowApiFallback] = useState(false);
  const [label, setLabel] = useState('');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [justConnected, setJustConnected] = useState<DnsProviderConnectionSummary | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const providers = useMemo(
    () => registryQuery.data?.providers ?? [],
    [registryQuery.data?.providers]
  );
  const serverEnvironment = registryQuery.data?.serverEnvironment ?? 'production';
  const outboundPublicIp = registryQuery.data?.outboundPublicIp ?? null;
  const connections = useMemo(
    () => connectionsQuery.data?.connections ?? [],
    [connectionsQuery.data?.connections]
  );

  // Reset transient modal form state only on an open -> closed transition, never while already closed.
  const prevOpenRef = useRef(open);
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (!open && wasOpen) {
      setStep('catalog');
      setShowApiFallback(false);
      setFieldValues({});
      setRevealedSecrets({});
      setJustConnected(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !initialProviderId) return;
    const matched = providers.find((p) => p.providerId === initialProviderId);
    if (matched && matched.implementationStatus !== 'planned') {
      setSelectedProviderId(initialProviderId);
      setStep('connect');
    }
  }, [open, initialProviderId, providers]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.providerId === selectedProviderId) ?? null,
    [providers, selectedProviderId]
  );

  const route53TemplateQuery = useQuery({
    queryKey: ['route53-delegation-template'],
    queryFn: api.getRoute53DelegationTemplate,
    enabled: open && step === 'connect' && activeProvider?.providerId === 'route53',
  });

  const connectedZonesQuery = useQuery({
    queryKey: ['dns-connection-zones', justConnected?.id],
    queryFn: () => api.listDnsConnectionZones(justConnected!.id, targetDomainName),
    enabled: open && step === 'connected_summary' && Boolean(justConnected?.id),
  });

  useEffect(() => {
    if (!activeProvider) return;
    setLabel(`${activeProvider.displayName}`);
    setFieldValues({});
    setRevealedSecrets({});
    setShowApiFallback(false);
  }, [activeProvider?.providerId]);

  const filteredProviders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q) ||
        p.authBadgeLabel.toLowerCase().includes(q)
    );
  }, [providers, search]);

  const createMutation = useMutation({
    mutationFn: api.createDnsConnection,
    onSuccess: (res) => {
      toast.success(`${res.connection.displayName} connected and verified.`);
      setFieldValues({});
      setJustConnected(res.connection);
      setStep('connected_summary');
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
      onConnectionCreated?.(res.connection);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to verify and connect DNS provider');
    },
  });

  const oauthStartMutation = useMutation({
    mutationFn: (providerId: string) =>
      api.startDnsOAuth(providerId, {
        ...(targetDomainId ? { domainId: targetDomainId } : {}),
        returnTo: '/domains',
      }),
    onSuccess: (res) => {
      window.location.assign(res.authorizeUrl);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to start provider authorization');
    },
  });

  const reauthorizeMutation = useMutation({
    mutationFn: api.reauthorizeDnsConnection,
    onSuccess: (res) => {
      if (res.requiresOAuthRedirect && res.providerId) {
        oauthStartMutation.mutate(res.providerId);
        return;
      }
      if (res.reauthorized) {
        toast.success('Connection verified and active.');
      } else {
        toast.error('Connection needs updated authorization.');
      }
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Reauthorization check failed');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteDnsConnection,
    onSuccess: () => {
      toast.success('Provider disconnected.');
      void qc.invalidateQueries({ queryKey: ['dns-connections'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to disconnect provider');
    },
  });

  async function handleCopyText(id: string, title: string, value: string) {
    await copyToClipboard(title, value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  }

  function handleSelectProvider(provider: DnsProviderRegistryEntry) {
    if (provider.implementationStatus === 'planned' || provider.implementationStatus === 'unsupported') {
      return;
    }
    setSelectedProviderId(provider.providerId);
    setStep('connect');
  }

  function handleCredentialSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProvider) return;
    const cleanCreds: Record<string, string> = {};
    for (const field of activeProvider.credentialFields) {
      const val = (fieldValues[field.key] ?? '').trim();
      if (field.required && !val) {
        toast.error(`${field.label} is required.`);
        return;
      }
      if (val) cleanCreds[field.key] = val;
    }

    if (activeProvider.providerId === 'route53' && route53TemplateQuery.data?.template.externalId) {
      if (!cleanCreds.externalId) {
        cleanCreds.externalId = route53TemplateQuery.data.template.externalId;
      }
    }

    createMutation.mutate({
      providerId: activeProvider.providerId,
      label: label.trim() || activeProvider.displayName,
      authType:
        activeProvider.providerId === 'cloudflare' && showApiFallback
          ? 'scoped_token'
          : activeProvider.authenticationType,
      credentials: cleanCreds,
    });
  }

  function renderCapabilitiesPills(conn: DnsProviderConnectionSummary) {
    const caps = conn.capabilities;
    if (!caps) return null;
    const items: string[] = [];
    if (caps.supportsTxtCreate && caps.supportsTxtUpdate) items.push('SPF / DKIM / DMARC Sync');
    if (caps.supportsMxManage) items.push('MX Management');
    if (caps.supportsProxyControl) items.push('DNS-Only Proxy Guard');
    if (caps.supportsChangeStatusPolling) items.push('INSYNC Tracking');
    return (
      <div className="flex flex-wrap gap-1.5">
        {items.map((txt) => (
          <span
            key={txt}
            className="rounded-md bg-[var(--color-surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text-muted)]"
          >
            {txt}
          </span>
        ))}
      </div>
    );
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        step === 'catalog'
          ? 'Connect Your DNS Provider'
          : step === 'connect' && activeProvider
            ? `Connect ${activeProvider.displayName}`
            : 'DNS Provider Connected'
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-5 text-xs">
        {/* ================================================================ */}
        {/* SCREEN 1: Connected Account Cards + Searchable Provider Directory */}
        {/* ================================================================ */}
        {step === 'catalog' ? (
          <div className="space-y-5">
            {serverEnvironment === 'sandbox' ? (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Staging / Sandbox environment active by server policy — use sandbox provider credentials.
                </span>
              </div>
            ) : null}

            {/* Connected Accounts */}
            {connections.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-[var(--color-text)]">
                    Connected Accounts ({connections.length})
                  </h4>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-text-muted)]">
                    <Lock className="h-3 w-3" />
                    Encrypted at rest; provider passwords are never requested.
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {connections.map((conn) => (
                    <Card key={conn.id} className="p-3.5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <DnsProviderLogo providerId={conn.providerId} displayName={conn.displayName} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold text-[var(--color-text)] truncate">
                              <span>{conn.displayName}</span>
                              {conn.label && conn.label !== conn.displayName ? (
                                <span className="font-normal text-[var(--color-text-muted)] truncate">
                                  &middot; {conn.label}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                              Checked {conn.lastValidatedAt ? formatShortTimestamp(conn.lastValidatedAt) : 'recently'}
                            </div>
                          </div>
                        </div>
                        <Badge tone={conn.status === 'active' ? 'success' : 'danger'}>
                          {conn.status === 'active' ? 'Connected' : conn.status}
                        </Badge>
                      </div>

                      {conn.boundZones && conn.boundZones.length > 0 ? (
                        <div className="rounded-md bg-[var(--color-surface-muted)]/60 px-2.5 py-1.5 text-[11px]">
                          <span className="text-[var(--color-text-muted)]">Selected zones: </span>
                          <span className="font-mono font-medium text-[var(--color-text)]">
                            {conn.boundZones.map((z) => z.zoneName).join(', ')}
                          </span>
                        </div>
                      ) : (
                        <div className="rounded-md bg-[var(--color-surface-muted)]/40 px-2.5 py-1.5 text-[11px] text-[var(--color-text-muted)]">
                          Ready to link — select a domain to inspect existing DNS records.
                        </div>
                      )}

                      {renderCapabilitiesPills(conn)}

                      {conn.lastError ? (
                        <div className="rounded bg-red-500/10 px-2 py-1 text-[11px] text-red-600 dark:text-red-300">
                          {conn.lastError}
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={reauthorizeMutation.isPending}
                          onClick={() => reauthorizeMutation.mutate(conn.id)}
                        >
                          <RefreshCw className="mr-1.5 h-3 w-3" />
                          Reauthorize
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(conn.id)}
                        >
                          <Trash2 className="mr-1.5 h-3 w-3" />
                          Disconnect
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Provider Search & Catalog Grid */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-[var(--color-text)]">
                    Choose a DNS Provider
                  </h4>
                  <p className="text-[11px] text-[var(--color-text-muted)]">
                    Select where your domain&apos;s authoritative DNS is hosted. FastConnect uses the safest supported sign-in method for each provider.
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" />
                  <Input
                    className="pl-8 text-xs"
                    placeholder="Search providers..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid max-h-[380px] gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {filteredProviders.map((prov) => {
                  const connectable =
                    prov.implementationStatus === 'supported' || prov.implementationStatus === 'beta';
                  return (
                    <Card
                      key={prov.providerId}
                      className={`flex flex-col justify-between p-3.5 space-y-3 ${
                        !connectable ? 'opacity-70' : 'hover:border-[var(--color-border-strong)] transition'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <DnsProviderLogo
                              providerId={prov.providerId}
                              displayName={prov.displayName}
                              category={prov.category}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--color-text)] truncate">
                                {prov.displayName}
                              </div>
                              <div className="text-[11px] text-[var(--color-text-muted)] truncate">
                                {prov.authBadgeLabel}
                              </div>
                            </div>
                          </div>
                          <Badge tone={uiStatusTone(prov.uiStatusLabel)}>{prov.uiStatusLabel}</Badge>
                        </div>
                        <p className="text-[11px] leading-relaxed text-[var(--color-text-muted)]">
                          {prov.shortDescription}
                        </p>
                      </div>

                      <div className="flex items-center justify-end pt-1">
                        {connectable ? (
                          <Button size="sm" variant="secondary" onClick={() => handleSelectProvider(prov)}>
                            Connect
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                          </Button>
                        ) : (
                          <Badge tone="neutral">{prov.uiStatusLabel}</Badge>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* SCREEN 2: Provider-Specific Guided Authorization Flow            */}
        {/* ================================================================ */}
        {step === 'connect' && activeProvider ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setStep('catalog');
                  setSelectedProviderId(null);
                }}
              >
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                All DNS Providers
              </Button>
              <a
                href={activeProvider.documentationUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-brand)] hover:underline"
              >
                Provider API Documentation
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <Card className="p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <DnsProviderLogo
                    providerId={activeProvider.providerId}
                    displayName={activeProvider.displayName}
                  />
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--color-text)]">
                      {activeProvider.displayName}
                    </h4>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      {activeProvider.shortDescription}
                    </p>
                  </div>
                </div>
                <Badge tone={uiStatusTone(activeProvider.uiStatusLabel)}>{activeProvider.uiStatusLabel}</Badge>
              </div>

              {/* A. ONE-CLICK OAUTH 2.0 + PKCE (Cloudflare when configured) */}
              {activeProvider.providerId === 'cloudflare' && activeProvider.oauthConfigured && !showApiFallback ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--color-text)]">
                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        Permissions Requested
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--color-text-muted)]">
                        {activeProvider.requiredPermissions.map((perm) => (
                          <li key={perm}>{perm}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--color-text)]">
                        <ShieldOff className="h-4 w-4 text-[var(--color-text-muted)]" />
                        Never Accessed
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--color-text-muted)]">
                        {activeProvider.forbiddenPermissions.map((perm) => (
                          <li key={perm}>{perm}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/30 p-4">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[var(--color-text)]">
                        Authorize safely on Cloudflare&apos;s official website
                      </div>
                      <div className="text-[11px] text-[var(--color-text-muted)]">
                        Uses OAuth 2.0 + PKCE (S256). FastConnect never sees your Cloudflare password.
                      </div>
                    </div>
                    <Button
                      disabled={oauthStartMutation.isPending}
                      onClick={() => oauthStartMutation.mutate('cloudflare')}
                    >
                      {oauthStartMutation.isPending ? 'Redirecting...' : 'Connect with Cloudflare'}
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div className="text-right">
                    <button
                      type="button"
                      onClick={() => setShowApiFallback(true)}
                      className="text-[11px] text-[var(--color-text-muted)] underline hover:text-[var(--color-text)]"
                    >
                      Prefer to connect using a Scoped API Token instead?
                    </button>
                  </div>
                </div>
              ) : null}

              {/* B. AWS ROUTE 53 DELEGATED IAM ROLE */}
              {activeProvider.providerId === 'route53' ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3 text-[11px] text-[var(--color-text-muted)]">
                    Amazon Route 53 uses cross-account IAM Role delegation with an{' '}
                    <strong className="text-[var(--color-text)]">External ID</strong> — FastConnect never asks
                    for AWS root credentials or long-lived IAM user secret keys.
                  </div>

                  {route53TemplateQuery.data?.template ? (
                    <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--color-text)]">
                          Step 1: Create Least-Privilege Route 53 Role in AWS IAM
                        </span>
                        <div className="flex items-center gap-2">
                          {route53TemplateQuery.data.template.cloudFormationLaunchUrl ? (
                            <a
                              href={route53TemplateQuery.data.template.cloudFormationLaunchUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--color-brand)] px-2.5 py-1 text-[11px] font-medium text-white"
                            >
                              Launch AWS CloudFormation Stack
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <a
                              href={route53TemplateQuery.data.template.consoleCreateRoleUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)]"
                            >
                              Open AWS IAM Console
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--color-surface-muted)] px-2.5 py-1.5 text-[11px]">
                        <span>
                          Generated External ID:{' '}
                          <code className="font-mono font-semibold text-[var(--color-text)]">
                            {route53TemplateQuery.data.template.externalId}
                          </code>
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void handleCopyText(
                              'r53-ext',
                              'External ID',
                              route53TemplateQuery.data!.template.externalId
                            )
                          }
                        >
                          {copiedId === 'r53-ext' ? (
                            <Check className="mr-1 h-3 w-3" />
                          ) : (
                            <Copy className="mr-1 h-3 w-3" />
                          )}
                          Copy ID
                        </Button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void handleCopyText(
                              'r53-trust',
                              'IAM Trust Policy JSON',
                              route53TemplateQuery.data!.template.trustPolicyJson
                            )
                          }
                        >
                          {copiedId === 'r53-trust' ? 'Copied Trust Policy' : 'Copy Trust Policy JSON'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void handleCopyText(
                              'r53-perm',
                              'Least-Privilege Route 53 Policy JSON',
                              route53TemplateQuery.data!.template.permissionsPolicyJson
                            )
                          }
                        >
                          {copiedId === 'r53-perm'
                            ? 'Copied Route 53 Permissions'
                            : 'Copy Route 53 Permissions JSON'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* C. GUIDED RESTRICTED API CREDENTIAL FALLBACK */}
              {activeProvider.providerId !== 'cloudflare' || !activeProvider.oauthConfigured || showApiFallback ? (
                <form onSubmit={handleCredentialSubmit} className="space-y-4" autoComplete="off">
                  {activeProvider.providerId !== 'route53' ? (
                    <>
                      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--color-text)]">
                            {activeProvider.providerId === 'cloudflare' && !activeProvider.oauthConfigured
                              ? 'Guided Cloudflare Scoped API Token'
                              : `${activeProvider.displayName} requires a restricted DNS credential`}
                          </span>
                          {activeProvider.credentialSetupUrl ? (
                            <a
                              href={activeProvider.credentialSetupUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:border-[var(--color-border-strong)]"
                            >
                              Create Key in {activeProvider.displayName}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-[var(--color-text-muted)]">
                          You are connecting a restricted DNS credential, never sharing your {activeProvider.displayName} login password.
                          {activeProvider.providerId === 'cloudflare' && !activeProvider.oauthConfigured
                            ? ' (One-click Cloudflare OAuth can also be enabled by configuring CLOUDFLARE_OAUTH_CLIENT_ID on the server.)'
                            : ''}
                        </p>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1">
                          <div className="font-semibold text-[var(--color-text)]">
                            Exact Permissions Required
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--color-text-muted)]">
                            {activeProvider.requiredPermissions.map((perm) => (
                              <li key={perm}>{perm}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3 space-y-1">
                          <div className="font-semibold text-[var(--color-text)]">
                            Do NOT Grant
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--color-text-muted)]">
                            {activeProvider.forbiddenPermissions.map((perm) => (
                              <li key={perm}>{perm}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {activeProvider.supportedCapabilities.requiresIpWhitelisting && outboundPublicIp ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2 text-[11px]">
                          <span>
                            Whitelist FastConnect outbound IP in {activeProvider.displayName}:{' '}
                            <code className="font-mono font-semibold text-[var(--color-text)]">
                              {outboundPublicIp}
                            </code>
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleCopyText('outbound-ip', 'Server IP', outboundPublicIp)}
                          >
                            {copiedId === 'outbound-ip' ? 'Copied' : 'Copy IP'}
                          </Button>
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
                        Account Label
                      </label>
                      <Input
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        autoComplete="off"
                      />
                    </div>

                    {activeProvider.credentialFields.map((field) => {
                      const isSecret = field.inputType === 'password';
                      const visible = Boolean(revealedSecrets[field.key]);
                      return (
                        <div key={field.key}>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-text)]">
                            {field.label} {field.required ? '*' : '(Optional)'}
                          </label>
                          <div className="relative">
                            <Input
                              type={isSecret && !visible ? 'password' : 'text'}
                              value={fieldValues[field.key] ?? ''}
                              onChange={(e) =>
                                setFieldValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                              }
                              autoComplete="new-password"
                              className={isSecret ? 'pr-9' : ''}
                            />
                            {isSecret ? (
                              <button
                                type="button"
                                aria-label={visible ? `Hide ${field.label}` : `Show ${field.label}`}
                                onClick={() =>
                                  setRevealedSecrets((prev) => ({ ...prev, [field.key]: !prev[field.key] }))
                                }
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                              >
                                {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            ) : null}
                          </div>
                          {field.helpText ? (
                            <p className="mt-0.5 text-[10px] text-[var(--color-text-muted)]">
                              {field.helpText}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    {showApiFallback && activeProvider.oauthConfigured ? (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setShowApiFallback(false)}>
                        Back to One-Click OAuth
                      </Button>
                    ) : (
                      <span className="text-[11px] text-[var(--color-text-muted)]">
                        Validated &amp; encrypted immediately upon submission.
                      </span>
                    )}
                    <Button type="submit" disabled={createMutation.isPending}>
                      {createMutation.isPending ? (
                        <>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          Validating...
                        </>
                      ) : (
                        `Verify & Connect ${activeProvider.displayName}`
                      )}
                    </Button>
                  </div>
                </form>
              ) : null}
            </Card>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* SCREEN 3: Clean Connected Account Card & Zone Discovery          */}
        {/* ================================================================ */}
        {step === 'connected_summary' && justConnected ? (
          <Card className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <h4 className="text-sm font-semibold text-[var(--color-text)]">
                    {justConnected.displayName} Connected
                  </h4>
                  <p className="text-[11px] text-[var(--color-text-muted)]">
                    Credentials encrypted cleanly. Ready to inspect DNS zones and preview changes.
                  </p>
                </div>
              </div>
              <Badge tone="success">Active</Badge>
            </div>

            {renderCapabilitiesPills(justConnected)}

            <div className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/30 p-3">
              <div className="font-medium text-[var(--color-text)]">Accessible DNS Zones</div>
              {connectedZonesQuery.isLoading ? (
                <div className="text-[11px] text-[var(--color-text-muted)]">Loading DNS zones...</div>
              ) : (connectedZonesQuery.data?.zones ?? []).length === 0 ? (
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  No matching zones returned yet. Ensure your authorization includes the target domain zone.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(connectedZonesQuery.data?.zones ?? []).slice(0, 10).map((z: DnsProviderZone) => (
                    <span
                      key={z.zoneId}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--color-text)]"
                    >
                      {z.zoneName}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button variant="ghost" onClick={() => setStep('catalog')}>
                Manage All Connections
              </Button>
              <Button onClick={() => onOpenChange(false)}>
                Inspect Domain DNS Records
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            </div>
          </Card>
        ) : null}
      </div>
    </AppDialog>
  );
}
