import type { ApiKeyScope, ApiKeySummary, CredentialEnvironment } from '@mail/shared-types';
import { AppDialog, Badge, Button, Card, EmptyState, Input } from '@mail/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, KeyRound, Plus, RotateCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { RevealSecretDialog } from '../RevealSecretDialog.js';
import { api, type DomainItem } from '../../lib/api.js';
import {
  API_SCOPE_META,
  formatShortRelativeTime,
  getCredentialLifecycleStatus,
} from './developerHelpers.js';

function computeExpirationIso(preset: string, customIso: string): string | null {
  const now = Date.now();
  switch (preset) {
    case '7d':
      return new Date(now + 7 * 86_400_000).toISOString();
    case '30d':
      return new Date(now + 30 * 86_400_000).toISOString();
    case '90d':
      return new Date(now + 90 * 86_400_000).toISOString();
    case '365d':
      return new Date(now + 365 * 86_400_000).toISOString();
    case 'custom':
      return customIso ? new Date(customIso).toISOString() : null;
    default:
      return null;
  }
}

export function ApiKeysPanel({
  apiKeys,
  domains,
  isLoading,
  onUseSecretInQuickstart,
}: {
  apiKeys: ApiKeySummary[];
  domains: DomainItem[];
  isLoading: boolean;
  onUseSecretInQuickstart?: (secret: string, meta: ApiKeySummary) => void;
}) {
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [environment, setEnvironment] = useState<CredentialEnvironment>('production');
  const [scopes, setScopes] = useState<ApiKeyScope[]>(['emails:send']);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
  const [ipAllowlistText, setIpAllowlistText] = useState('');
  const [rateLimitRpm, setRateLimitRpm] = useState(600);
  const [expiryPreset, setExpiryPreset] = useState<'never' | '7d' | '30d' | '90d' | '365d' | 'custom'>('never');
  const [customExpiryDate, setCustomExpiryDate] = useState('');

  const [revealed, setRevealed] = useState<{ secret: string; meta: ApiKeySummary } | null>(null);
  const [inspectKey, setInspectKey] = useState<ApiKeySummary | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'rotate' | 'revoke' | 'delete';
    key: ApiKeySummary;
  } | null>(null);

  const verifiedSendingDomains = domains.filter(
    (d) => Boolean(d.ownershipVerifiedAt) && d.sendingEnabled && !d.isSuspended
  );

  const resetCreateForm = () => {
    setName('');
    setEnvironment('production');
    setScopes(['emails:send']);
    setAllowedDomains([]);
    setIpAllowlistText('');
    setRateLimitRpm(600);
    setExpiryPreset('never');
    setCustomExpiryDate('');
  };

  const invalidateKeyData = async () => {
    await queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    await queryClient.invalidateQueries({ queryKey: ['developer-overview'] });
    await queryClient.invalidateQueries({ queryKey: ['developer-usage'] });
  };

  const createKey = useMutation({
    mutationFn: () => {
      const ipAllowlist = ipAllowlistText
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const expiresAt = computeExpirationIso(expiryPreset, customExpiryDate);
      return api.createApiKey({
        name: name.trim(),
        environment,
        scopes,
        allowedDomains,
        ipAllowlist,
        rateLimitRpm,
        ...(expiresAt ? { expiresAt } : {}),
      });
    },
    onSuccess: async (res) => {
      setCreateOpen(false);
      resetCreateForm();
      setRevealed({ secret: res.secret, meta: res.apiKey });
      toast.success('API key created');
      await invalidateKeyData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to create API key'),
  });

  const rotateKey = useMutation({
    mutationFn: (id: string) => api.rotateApiKey(id),
    onSuccess: async (res) => {
      setConfirmAction(null);
      setRevealed({ secret: res.secret, meta: res.apiKey });
      toast.success('API key rotated');
      await invalidateKeyData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to rotate API key'),
  });

  const revokeKey = useMutation({
    mutationFn: async ({ id, permanent }: { id: string; permanent: boolean }) => {
      await api.revokeApiKey(id, permanent);
    },
    onSuccess: async (_res, vars) => {
      setConfirmAction(null);
      toast.success(vars.permanent ? 'API key permanently deleted' : 'API key revoked');
      await invalidateKeyData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update API key'),
  });

  const toggleScope = (scope: ApiKeyScope) => {
    setScopes((curr) =>
      curr.includes(scope) ? curr.filter((s) => s !== scope) : [...curr, scope]
    );
  };

  const toggleDomain = (domainName: string) => {
    setAllowedDomains((curr) =>
      curr.includes(domainName) ? curr.filter((d) => d !== domainName) : [...curr, domainName]
    );
  };

  return (
    <div className="space-y-4">
      <RevealSecretDialog
        secret={revealed?.secret ?? null}
        title="API Key Created — Copy It Now"
        description="Your API key has been created. Copy it now because you will not be able to view the full key again. FastConnect stores only a SHA-256 hash."
        onClose={() => setRevealed(null)}
        secondaryAction={
          revealed && onUseSecretInQuickstart ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const { secret, meta } = revealed;
                setRevealed(null);
                onUseSecretInQuickstart(secret, meta);
              }}
            >
              Use in Quickstart Wizard
            </Button>
          ) : undefined
        }
      />

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text)]">REST API Keys</h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Authenticate via <code className="font-mono">Authorization: Bearer &lt;key&gt;</code>. Keys are hashed with SHA-256 and support domain allowlists, IP restrictions, expiration, and least-privilege scopes.
            </p>
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Create API Key
          </Button>
        </div>

        <div className="mt-4">
          {isLoading ? (
            <div className="py-10 text-center text-xs text-[var(--color-text-muted)]">
              Loading API keys...
            </div>
          ) : apiKeys.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="No API keys created yet"
              description="Create a least-privilege API key to start sending transactional emails or reading activity telemetry over HTTPS."
              action={
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Create First API Key
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
                    <th className="py-2.5 pr-3">Name</th>
                    <th className="py-2.5 px-3">Key Prefix</th>
                    <th className="py-2.5 px-3">Environment</th>
                    <th className="py-2.5 px-3">Permissions</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Last Used</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {apiKeys.map((key) => {
                    const status = getCredentialLifecycleStatus(key);
                    return (
                      <tr key={key.id} className="hover:bg-[var(--color-surface-muted)]/50">
                        <td className="py-3 pr-3">
                          <div className="font-medium text-[var(--color-text)]">{key.name}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                            {key.rateLimitRpm} rpm
                            {key.allowedDomains.length > 0
                              ? ` • ${key.allowedDomains.join(', ')}`
                              : ' • All verified domains'}
                            {key.ipAllowlist.length > 0
                              ? ` • ${key.ipAllowlist.length} IP rule${key.ipAllowlist.length === 1 ? '' : 's'}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text)]">
                          {key.keyPrefix}••••••
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={key.environment === 'test' ? 'warning' : 'brand'}>
                            {key.environment === 'test' ? 'Test' : 'Production'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1 max-w-[230px]">
                            {key.scopes.map((s) => (
                              <Badge key={s}>{s}</Badge>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            tone={
                              status === 'active'
                                ? 'success'
                                : status === 'expired'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {status === 'active'
                              ? 'Active'
                              : status === 'expired'
                                ? 'Expired'
                                : 'Revoked'}
                          </Badge>
                          {key.expiresAt && status === 'active' && (
                            <div className="mt-0.5 text-[10px] text-[var(--color-text-muted)]">
                              Exp {new Date(key.expiresAt).toLocaleDateString()}
                            </div>
                          )}
                        </td>
                        <td
                          className="py-3 px-3 text-[var(--color-text-muted)]"
                          title={key.lastUsedAt ?? 'Never used'}
                        >
                          {formatShortRelativeTime(key.lastUsedAt)}
                        </td>
                        <td className="py-3 px-3 text-[var(--color-text-muted)]">
                          {new Date(key.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Inspect metadata"
                              onClick={() => setInspectKey(key)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {status !== 'revoked' && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Rotate API key secret"
                                  onClick={() => setConfirmAction({ type: 'rotate', key })}
                                >
                                  <RotateCw className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Revoke API key"
                                  onClick={() => setConfirmAction({ type: 'revoke', key })}
                                >
                                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--color-danger)]" />
                                </Button>
                              </>
                            )}
                            {status === 'revoked' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Delete revoked API key permanently"
                                onClick={() => setConfirmAction({ type: 'delete', key })}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-[var(--color-danger)]" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {/* Guided API Key Creation Dialog */}
      <AppDialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) resetCreateForm();
        }}
        title="Create Least-Privilege API Key"
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">
                API Key Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Checkout Service Production"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">
                Environment Prefix
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['production', 'test'] as const).map((env) => (
                  <button
                    key={env}
                    type="button"
                    onClick={() => setEnvironment(env)}
                    className={`rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                      environment === env
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)] text-[var(--color-text)]'
                        : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    <div className="font-medium capitalize">{env}</div>
                    <div className="font-mono text-[10px]">
                      {env === 'test' ? 'mk_test_...' : 'mk_live_...'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-medium text-[var(--color-text)]">
                Permission Scopes (Least Privilege)
              </label>
              <span className="text-[11px] text-[var(--color-text-muted)]">
                Select only what your integration needs
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {API_SCOPE_META.map((item) => {
                const checked = scopes.includes(item.scope);
                return (
                  <button
                    key={item.scope}
                    type="button"
                    onClick={() => toggleScope(item.scope)}
                    className={`flex items-start gap-2.5 rounded-md border p-2.5 text-left transition-colors cursor-pointer ${
                      checked
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      readOnly
                      className="mt-0.5 accent-[var(--color-brand)]"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium text-[var(--color-text)]">
                        <span>{item.label}</span>
                        <code className="font-mono text-[10px] text-[var(--color-text-muted)]">
                          {item.scope}
                        </code>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--color-text-muted)]">
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">
              Allowed Sending Domains (Optional)
            </label>
            <p className="mb-1.5 text-[11px] text-[var(--color-text-muted)]">
              Leave unselected to allow any verified sending domain in your organization, or restrict this key to specific verified domains.
            </p>
            {verifiedSendingDomains.length === 0 ? (
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2 text-[11px] text-[var(--color-text-muted)]">
                No verified sending domains yet. Verify a domain under Domains &amp; DNS before sending.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {verifiedSendingDomains.map((d) => {
                  const selected = allowedDomains.includes(d.domainName);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDomain(d.domainName)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                        selected
                          ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)] text-[var(--color-text)]'
                          : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                      }`}
                    >
                      <ShieldCheck className="h-3 w-3 text-[var(--color-success)]" />
                      {d.domainName}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">
                Rate Limit (req / min)
              </label>
              <Input
                type="number"
                min={10}
                max={60000}
                value={rateLimitRpm}
                onChange={(e) => setRateLimitRpm(Number(e.target.value) || 600)}
              />
              <div className="mt-1 flex gap-1">
                {[120, 600, 1200, 5000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setRateLimitRpm(v)}
                    className="rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[10px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">
                Expiration Policy
              </label>
              <select
                value={expiryPreset}
                onChange={(e) =>
                  setExpiryPreset(e.target.value as typeof expiryPreset)
                }
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
              >
                <option value="never">No expiration</option>
                <option value="7d">Expires in 7 days</option>
                <option value="30d">Expires in 30 days</option>
                <option value="90d">Expires in 90 days</option>
                <option value="365d">Expires in 1 year</option>
                <option value="custom">Custom date</option>
              </select>
              {expiryPreset === 'custom' && (
                <Input
                  type="date"
                  className="mt-1.5"
                  value={customExpiryDate}
                  onChange={(e) => setCustomExpiryDate(e.target.value)}
                />
              )}
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">
                IP Allowlist (Optional)
              </label>
              <Input
                value={ipAllowlistText}
                onChange={(e) => setIpAllowlistText(e.target.value)}
                placeholder="e.g. 203.0.113.10, 10.0.0.0/24"
              />
              <p className="mt-1 text-[10px] text-[var(--color-text-muted)]">
                Comma-separated IPs or IPv4 CIDRs. Blank allows any IP.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-3">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={createKey.isPending || name.trim().length < 2 || scopes.length === 0}
              onClick={() => createKey.mutate()}
            >
              {createKey.isPending ? 'Creating...' : 'Create API Key'}
            </Button>
          </div>
        </div>
      </AppDialog>

      {/* Metadata Inspection Dialog */}
      <AppDialog
        open={inspectKey !== null}
        onOpenChange={(open) => !open && setInspectKey(null)}
        title="API Key Policy & Metadata"
      >
        {inspectKey && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3">
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Name</div>
                <div className="font-medium text-[var(--color-text)]">{inspectKey.name}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Masked Prefix</div>
                <div className="font-mono text-[var(--color-text)]">{inspectKey.keyPrefix}••••••</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Environment</div>
                <div className="capitalize text-[var(--color-text)]">{inspectKey.environment}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Rate Limit</div>
                <div className="text-[var(--color-text)]">{inspectKey.rateLimitRpm} requests/min</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Created</div>
                <div className="text-[var(--color-text)]">{new Date(inspectKey.createdAt).toLocaleString()}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Last Used</div>
                <div className="text-[var(--color-text)]">
                  {inspectKey.lastUsedAt ? new Date(inspectKey.lastUsedAt).toLocaleString() : 'Never'}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 font-medium text-[var(--color-text)]">Granted Scopes</div>
              <div className="flex flex-wrap gap-1.5">
                {inspectKey.scopes.map((s) => (
                  <Badge key={s}>{s}</Badge>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 font-medium text-[var(--color-text)]">Allowed Sending Domains</div>
              <div className="text-[var(--color-text-muted)]">
                {inspectKey.allowedDomains.length > 0
                  ? inspectKey.allowedDomains.join(', ')
                  : 'All verified sending domains in your organization'}
              </div>
            </div>

            <div>
              <div className="mb-1 font-medium text-[var(--color-text)]">IP Allowlist</div>
              <div className="font-mono text-[var(--color-text-muted)]">
                {inspectKey.ipAllowlist.length > 0
                  ? inspectKey.ipAllowlist.join(', ')
                  : 'Any IP address'}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button size="sm" onClick={() => setInspectKey(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </AppDialog>

      {/* Confirmation Dialog for Destructive / Rotating Actions */}
      <AppDialog
        open={confirmAction !== null}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={
          confirmAction?.type === 'rotate'
            ? 'Rotate API Key?'
            : confirmAction?.type === 'delete'
              ? 'Permanently Delete API Key?'
              : 'Revoke API Key?'
        }
      >
        {confirmAction && (
          <div className="space-y-4 text-xs">
            <p className="text-[var(--color-text-muted)]">
              {confirmAction.type === 'rotate' &&
                `Rotating "${confirmAction.key.name}" (${confirmAction.key.keyPrefix}...) immediately invalidates the old secret and generates a new key to copy once.`}
              {confirmAction.type === 'revoke' &&
                `Revoking "${confirmAction.key.name}" immediately rejects all API calls using this key. Existing message logs remain preserved.`}
              {confirmAction.type === 'delete' &&
                `Deleting revoked key "${confirmAction.key.name}" removes its credential record permanently. Message history logs remain intact.`}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                variant={confirmAction.type === 'rotate' ? 'primary' : 'danger'}
                size="sm"
                disabled={rotateKey.isPending || revokeKey.isPending}
                onClick={() => {
                  if (confirmAction.type === 'rotate') {
                    rotateKey.mutate(confirmAction.key.id);
                  } else if (confirmAction.type === 'revoke') {
                    revokeKey.mutate({ id: confirmAction.key.id, permanent: false });
                  } else {
                    revokeKey.mutate({ id: confirmAction.key.id, permanent: true });
                  }
                }}
              >
                {confirmAction.type === 'rotate'
                  ? 'Confirm Rotate'
                  : confirmAction.type === 'revoke'
                    ? 'Revoke Key'
                    : 'Delete Permanently'}
              </Button>
            </div>
          </div>
        )}
      </AppDialog>
    </div>
  );
}
