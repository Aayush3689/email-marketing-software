import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SenderIdentityItem } from '@mail/shared-types';
import { AppDialog, AppSwitch, Badge, Button, Card, EmptyState, Input } from '@mail/ui';
import {
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Forward,
  Inbox,
  KeyRound,
  MailPlus,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, api, type DomainItem, type MailboxItem } from '../../lib/api.js';
import { resolveWebmailUrl } from '../../lib/webmail.js';

const QUOTA_OPTIONS = [
  { label: '1 GB', bytes: 1_073_741_824 },
  { label: '5 GB (Default)', bytes: 5_368_709_120 },
  { label: '10 GB', bytes: 10_737_418_240 },
  { label: '25 GB', bytes: 26_843_545_600 },
] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function generateStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
  const arr = new Uint32Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length] ?? 'A').join('');
}

function domainCanSendMarketing(d: DomainItem | undefined): boolean {
  return Boolean(d?.ownershipVerifiedAt && d.sendingEnabled && !d.isSuspended);
}

export function MailboxManager({
  fixedDomain,
  onRefreshDomain,
}: {
  fixedDomain?: DomainItem | undefined;
  onRefreshDomain?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState<string>(fixedDomain?.id ?? 'all');

  // Create mailbox modal
  const [createOpen, setCreateOpen] = useState(false);
  const [formDomainId, setFormDomainId] = useState<string>(fixedDomain?.id ?? '');
  const [localPart, setLocalPart] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [quotaBytes, setQuotaBytes] = useState<number>(5_368_709_120);
  const [isCatchAll, setIsCatchAll] = useState(false);
  const [autoEnableHosting, setAutoEnableHosting] = useState(true);
  const [createSenderIdentityToo, setCreateSenderIdentityToo] = useState(true);
  const [lastCreatedCreds, setLastCreatedCreds] = useState<{
    emailAddress: string;
    domainName: string;
    mxVerified: boolean;
    senderIdentityAdded: boolean;
  } | null>(null);

  // Edit / password reset modal
  const [editingMailbox, setEditingMailbox] = useState<MailboxItem | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editQuotaBytes, setEditQuotaBytes] = useState<number>(5_368_709_120);
  const [editCatchAll, setEditCatchAll] = useState(false);

  // Forwarding modal
  const [forwardingMailbox, setForwardingMailbox] = useState<MailboxItem | null>(null);
  const [forwardAddress, setForwardAddress] = useState('');
  const [keepLocalCopy, setKeepLocalCopy] = useState(true);

  // Delete confirmation modal
  const [deletingMailbox, setDeletingMailbox] = useState<MailboxItem | null>(null);

  // Create alias modal
  const [aliasOpen, setAliasOpen] = useState(false);
  const [aliasDomainId, setAliasDomainId] = useState<string>(fixedDomain?.id ?? '');
  const [aliasSourceLocal, setAliasSourceLocal] = useState('');
  const [aliasDestinations, setAliasDestinations] = useState('');

  const domainsQuery = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.listDomains({ sort: 'domainName' }),
    enabled: !fixedDomain,
  });

  const mailboxesQuery = useQuery({
    queryKey: ['mailboxes'],
    queryFn: api.listMailboxes,
  });

  const aliasesQuery = useQuery({
    queryKey: ['mailbox-aliases'],
    queryFn: api.listAliases,
  });

  const senderIdentitiesQuery = useQuery({
    queryKey: ['sender-identities'],
    queryFn: api.listSenderIdentities,
  });

  const forwardingQuery = useQuery({
    queryKey: ['mailbox-forwarding', forwardingMailbox?.id],
    queryFn: () => api.listMailboxForwarding(forwardingMailbox!.id),
    enabled: Boolean(forwardingMailbox?.id),
  });

  const domains = useMemo(
    () => (fixedDomain ? [fixedDomain] : domainsQuery.data?.domains ?? []),
    [fixedDomain, domainsQuery.data?.domains]
  );

  const domainById = useMemo(() => {
    const map = new Map<string, DomainItem>();
    for (const d of domains) map.set(d.id, d);
    return map;
  }, [domains]);

  const senderIdentityByEmail = useMemo(() => {
    const map = new Map<string, SenderIdentityItem>();
    for (const si of senderIdentitiesQuery.data?.senderIdentities ?? []) {
      map.set(si.fromEmail.toLowerCase(), si);
    }
    return map;
  }, [senderIdentitiesQuery.data?.senderIdentities]);

  const hostingDomains = useMemo(
    () => domains.filter((d) => d.hostingEnabled && !d.isSuspended),
    [domains]
  );

  const mailboxes = useMemo(() => {
    const all = mailboxesQuery.data?.mailboxes ?? [];
    const scoped = fixedDomain
      ? all.filter((m) => m.domainId === fixedDomain.id)
      : domainFilter === 'all'
        ? all
        : all.filter((m) => m.domainId === domainFilter);
    const q = search.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(
      (m) => m.emailAddress.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)
    );
  }, [mailboxesQuery.data?.mailboxes, fixedDomain, domainFilter, search]);

  const aliases = useMemo(() => {
    const all = aliasesQuery.data?.aliases ?? [];
    if (fixedDomain) return all.filter((a) => a.domainId === fixedDomain.id);
    if (domainFilter !== 'all') return all.filter((a) => a.domainId === domainFilter);
    return all;
  }, [aliasesQuery.data?.aliases, fixedDomain, domainFilter]);

  function invalidateAll() {
    void qc.invalidateQueries({ queryKey: ['mailboxes'] });
    void qc.invalidateQueries({ queryKey: ['mailbox-aliases'] });
    void qc.invalidateQueries({ queryKey: ['domains'] });
    void qc.invalidateQueries({ queryKey: ['sender-identities'] });
    if (fixedDomain) {
      void qc.invalidateQueries({ queryKey: ['domain', fixedDomain.id] });
    }
    onRefreshDomain?.();
  }

  const activeDomains = useMemo(() => domains.filter((d) => !d.isSuspended), [domains]);

  function openCreateModal() {
    const defaultDom = fixedDomain ?? hostingDomains[0] ?? activeDomains[0] ?? domains[0];
    setFormDomainId(defaultDom?.id ?? '');
    setLocalPart('');
    setDisplayName('');
    setPassword('');
    setShowPassword(false);
    setQuotaBytes(5_368_709_120);
    setIsCatchAll(false);
    setAutoEnableHosting(true);
    setCreateSenderIdentityToo(true);
    setCreateOpen(true);
  }

  function openAliasModal() {
    const defaultDom = fixedDomain ?? hostingDomains[0] ?? domains[0];
    setAliasDomainId(defaultDom?.id ?? '');
    setAliasSourceLocal('');
    setAliasDestinations('');
    setAliasOpen(true);
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const dom = domains.find((d) => d.id === formDomainId);
      if (!dom) throw new Error('Select a valid domain');
      if (!dom.hostingEnabled) {
        if (!autoEnableHosting) {
          throw new Error('Enable Inbound Mail Hosting on this domain before creating mailboxes.');
        }
        await api.updateDomain(dom.id, { hostingEnabled: true });
      }
      const res = await api.createMailbox({
        domainId: dom.id,
        domainName: dom.domainName,
        localPart: localPart.trim().toLowerCase(),
        password,
        displayName: displayName.trim(),
        quotaBytes,
        isCatchAll,
      });

      let senderIdentityAdded = false;
      let senderIdentityNote: string | null = null;
      if (createSenderIdentityToo && domainCanSendMarketing(dom)) {
        try {
          await api.createSenderIdentity({
            domainId: dom.id,
            name: displayName.trim() || res.mailbox.localPart,
            fromEmail: res.mailbox.emailAddress,
            replyToEmail: res.mailbox.emailAddress,
          });
          senderIdentityAdded = true;
        } catch (err) {
          if (err instanceof ApiError && (err.status === 409 || err.code === 'SENDER_IDENTITY_EXISTS')) {
            senderIdentityAdded = true;
          } else {
            senderIdentityNote =
              err instanceof Error ? err.message : 'Unable to register sender identity automatically';
          }
        }
      }

      return { res, dom, senderIdentityAdded, senderIdentityNote };
    },
    onSuccess: ({ res, dom, senderIdentityAdded, senderIdentityNote }) => {
      if (senderIdentityAdded) {
        toast.success(`Mailbox ${res.mailbox.emailAddress} created & enabled for Marketing.`);
      } else {
        toast.success(`Mailbox ${res.mailbox.emailAddress} created.`);
        if (senderIdentityNote) {
          toast.warning(`Marketing Sender Identity was skipped: ${senderIdentityNote}`);
        }
      }
      setLastCreatedCreds({
        emailAddress: res.mailbox.emailAddress,
        domainName: dom.domainName,
        mxVerified: dom.mxStatus === 'pass',
        senderIdentityAdded,
      });
      setCreateOpen(false);
      invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to create mailbox');
    },
  });

  const enableMarketingMutation = useMutation({
    mutationFn: (mb: MailboxItem) => {
      const dom = domainById.get(mb.domainId);
      if (!dom || !domainCanSendMarketing(dom)) {
        throw new Error('Domain must be verified and sending-enabled to authorize a Sender Identity.');
      }
      return api.createSenderIdentity({
        domainId: mb.domainId,
        name: mb.displayName.trim() || mb.localPart,
        fromEmail: mb.emailAddress,
        replyToEmail: mb.emailAddress,
      });
    },
    onSuccess: (res) => {
      toast.success(`${res.senderIdentity.fromEmail} is now enabled as a Campaign Sender Identity.`);
      void qc.invalidateQueries({ queryKey: ['sender-identities'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to enable sender identity');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: { status?: 'active' | 'suspended'; quotaBytes?: number; isCatchAll?: boolean; password?: string };
    }) => api.updateMailbox(id, patch),
    onSuccess: (res) => {
      toast.success(`Updated ${res.mailbox.emailAddress}.`);
      setEditingMailbox(null);
      setEditPassword('');
      invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to update mailbox');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteMailbox(id),
    onSuccess: () => {
      toast.success('Mailbox deleted.');
      setDeletingMailbox(null);
      invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to delete mailbox');
    },
  });

  const createForwardMutation = useMutation({
    mutationFn: () =>
      api.createMailboxForwarding(forwardingMailbox!.id, {
        forwardToAddress: forwardAddress.trim().toLowerCase(),
        keepLocalCopy,
      }),
    onSuccess: () => {
      toast.success('Forwarding rule added.');
      setForwardAddress('');
      void qc.invalidateQueries({ queryKey: ['mailbox-forwarding', forwardingMailbox?.id] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to add forwarding rule');
    },
  });

  const deleteForwardMutation = useMutation({
    mutationFn: ({ mailboxId, ruleId }: { mailboxId: string; ruleId: string }) =>
      api.deleteMailboxForwarding(mailboxId, ruleId),
    onSuccess: () => {
      toast.success('Forwarding rule removed.');
      void qc.invalidateQueries({ queryKey: ['mailbox-forwarding', forwardingMailbox?.id] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to remove forwarding rule');
    },
  });

  const createAliasMutation = useMutation({
    mutationFn: () => {
      const dom = domains.find((d) => d.id === aliasDomainId);
      if (!dom) throw new Error('Select a domain');
      const local = aliasSourceLocal.trim().toLowerCase().replace(/@.*$/, '');
      const dests = aliasDestinations
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (!local) throw new Error('Enter an alias address');
      if (dests.length === 0) throw new Error('Enter at least one destination email');
      return api.createAlias({
        domainId: dom.id,
        sourceAddress: `${local}@${dom.domainName}`,
        destinationAddresses: dests,
      });
    },
    onSuccess: (res) => {
      toast.success(`Alias ${res.alias.sourceAddress} created.`);
      setAliasOpen(false);
      void qc.invalidateQueries({ queryKey: ['mailbox-aliases'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to create alias');
    },
  });

  const deleteAliasMutation = useMutation({
    mutationFn: (id: string) => api.deleteAlias(id),
    onSuccess: () => {
      toast.success('Alias removed.');
      void qc.invalidateQueries({ queryKey: ['mailbox-aliases'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Unable to remove alias');
    },
  });

  const selectedCreateDomain = domains.find((d) => d.id === formDomainId) ?? null;
  const selectedAliasDomain = domains.find((d) => d.id === aliasDomainId) ?? null;
  const webmailUrl = resolveWebmailUrl();

  const copyText = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value).then(
      () => toast.success(`${label} copied`),
      () => toast.error(`Unable to copy ${label.toLowerCase()}`)
    );
  };

  return (
    <div className="space-y-5">
      {lastCreatedCreds ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-[var(--color-text)]">
          <div className="space-y-0.5">
            <div className="font-semibold">
              Mailbox created: <span className="font-mono">{lastCreatedCreds.emailAddress}</span>
            </div>
            <div className="text-[var(--color-text-muted)]">
              Sign in at{' '}
              <a
                href={webmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--color-brand)] underline"
              >
                {webmailUrl}
              </a>{' '}
              using <strong>{lastCreatedCreds.emailAddress}</strong> and the password you set.
              {lastCreatedCreds.senderIdentityAdded
                ? ' Also registered as an active Sender Identity for Broadcasts & Automations.'
                : ''}
              {!lastCreatedCreds.mxVerified
                ? ` Make sure your MX record for ${lastCreatedCreds.domainName} is verified in Domains & DNS so inbound emails arrive here.`
                : ''}
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setLastCreatedCreds(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {/* Hosting info if no domain has inbound hosting enabled */}
      {fixedDomain && !fixedDomain.hostingEnabled ? (
        <div className="flex flex-wrap items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-[var(--color-text)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-0.5">
            <div className="font-medium">Inbound Mail Hosting is currently turned off for {fixedDomain.domainName}</div>
            <div className="text-[var(--color-text-muted)]">
              Creating a mailbox will automatically turn on Inbound Mail Hosting for {fixedDomain.domainName} (just verify your MX record in DNS Setup to receive inbound email).
            </div>
          </div>
        </div>
      ) : !fixedDomain && domains.length > 0 && hostingDomains.length === 0 ? (
        <div className="flex flex-wrap items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-[var(--color-text)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="space-y-0.5">
            <div className="font-medium">Inbound Mail Hosting is off on your domains</div>
            <div className="text-[var(--color-text-muted)]">
              Click <strong>Create Mailbox</strong> to set up an inbox and password—FastConnect can turn on Inbound Mail Hosting automatically when creating the mailbox.
            </div>
          </div>
        </div>
      ) : null}

      {/* Controls toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mailboxes..."
              className="pl-8 text-xs"
            />
          </div>
          {!fixedDomain && domains.length > 1 ? (
            <select
              aria-label="Filter by domain"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
            >
              <option value="all">All domains</option>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.domainName}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={webmailUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]"
          >
            Open Webmail
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void mailboxesQuery.refetch();
              void aliasesQuery.refetch();
            }}
            disabled={mailboxesQuery.isFetching}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${mailboxesQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={openAliasModal}
            disabled={domains.length === 0}
          >
            <Forward className="mr-1.5 h-3.5 w-3.5" />
            Add Alias
          </Button>
          <Button
            size="sm"
            onClick={openCreateModal}
            disabled={fixedDomain ? fixedDomain.isSuspended : activeDomains.length === 0}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Create Mailbox
          </Button>
        </div>
      </div>

      {/* Mailboxes List */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-2.5 text-xs font-medium">
          <span className="flex items-center gap-1.5 text-[var(--color-text)]">
            <Inbox className="h-3.5 w-3.5" />
            {fixedDomain ? `Mailboxes for ${fixedDomain.domainName}` : 'Organization Mailboxes'}
            <Badge tone="neutral">{mailboxes.length}</Badge>
          </span>
          <span className="text-[11px] text-[var(--color-text-muted)]">
            Users sign in at{' '}
            <a
              href={webmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-[var(--color-text)]"
            >
              {webmailUrl}
            </a>{' '}
            using full email + mailbox password
          </span>
        </div>

        {mailboxesQuery.isLoading ? (
          <div className="p-6 text-xs text-[var(--color-text-muted)]">Loading mailboxes...</div>
        ) : mailboxes.length === 0 ? (
          <EmptyState
            icon={<MailPlus className="h-5 w-5" />}
            title="No mailboxes created yet"
            description={
              activeDomains.length === 0
                ? 'Add a domain in Domains & DNS first, then create your custom domain inbox and password here.'
                : 'Create your first custom domain inbox (e.g. support@, hello@) with its own Webmail login password.'
            }
            action={
              (fixedDomain ? !fixedDomain.isSuspended : activeDomains.length > 0) ? (
                <Button size="sm" onClick={openCreateModal}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Create Mailbox
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-[var(--color-border)]">
            {mailboxes.map((mb) => {
              const matchingIdentity = senderIdentityByEmail.get(mb.emailAddress.toLowerCase());
              const mbDomain = domainById.get(mb.domainId);
              const canEnableMarketing =
                !matchingIdentity && mb.status === 'active' && domainCanSendMarketing(mbDomain);
              return (
                <div
                  key={mb.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium text-[var(--color-text)]">{mb.emailAddress}</span>
                      <Badge tone={mb.status === 'active' ? 'success' : 'danger'}>{mb.status}</Badge>
                      {mb.isCatchAll ? <Badge tone="brand">Catch-All</Badge> : null}
                      {matchingIdentity ? (
                        <Badge tone={matchingIdentity.status === 'active' ? 'brand' : 'neutral'}>
                          <Send className="mr-1 inline h-2.5 w-2.5" />
                          {matchingIdentity.status === 'active'
                            ? 'Used in Marketing'
                            : 'Marketing Identity Inactive'}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-[var(--color-text-muted)]">
                      {mb.displayName ? `${mb.displayName} • ` : ''}
                      Storage: {formatBytes(mb.usedBytes)} / {formatBytes(mb.quotaBytes)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canEnableMarketing ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={enableMarketingMutation.isPending}
                        onClick={() => enableMarketingMutation.mutate(mb)}
                        title="Add as a Campaign Sender Identity so Broadcasts and Automations can send from this address"
                      >
                        <Send className="mr-1 h-3 w-3" />
                        Enable for Marketing
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setForwardingMailbox(mb);
                        setForwardAddress('');
                        setKeepLocalCopy(true);
                      }}
                    >
                      <Forward className="mr-1 h-3 w-3" />
                      Forwarding
                    </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingMailbox(mb);
                      setEditPassword('');
                      setShowEditPassword(false);
                      setEditQuotaBytes(mb.quotaBytes);
                      setEditCatchAll(mb.isCatchAll);
                    }}
                  >
                    <KeyRound className="mr-1 h-3 w-3" />
                    Edit / Password
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updateMutation.isPending}
                    onClick={() =>
                      updateMutation.mutate({
                        id: mb.id,
                        patch: { status: mb.status === 'active' ? 'suspended' : 'active' },
                      })
                    }
                  >
                    {mb.status === 'active' ? 'Suspend' : 'Activate'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-600 hover:text-red-700 dark:text-red-400"
                    onClick={() => setDeletingMailbox(mb)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Domain Aliases Section */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5 text-xs font-medium">
          <span className="flex items-center gap-1.5 text-[var(--color-text)]">
            <Forward className="h-3.5 w-3.5" />
            Aliases &amp; Distribution Lists
            <Badge tone="neutral">{aliases.length}</Badge>
          </span>
          <span className="text-[11px] text-[var(--color-text-muted)]">
            Route group addresses (e.g. team@) to one or more recipients
          </span>
        </div>
        {aliases.length === 0 ? (
          <div className="p-4 text-xs text-[var(--color-text-muted)]">
            No aliases configured yet. Use <strong>Add Alias</strong> to forward an address like{' '}
            <code className="font-mono">sales@{fixedDomain?.domainName ?? 'yourdomain.com'}</code> to one or more destination inboxes.
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-border)]">
            {aliases.map((al) => (
              <div key={al.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="space-y-0.5">
                  <div className="font-mono font-medium text-[var(--color-text)]">{al.sourceAddress}</div>
                  <div className="text-[11px] text-[var(--color-text-muted)]">
                    → {al.destinationAddresses.join(', ')}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-600 hover:text-red-700 dark:text-red-400"
                  disabled={deleteAliasMutation.isPending}
                  onClick={() => deleteAliasMutation.mutate(al.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Create Mailbox Dialog */}
      <AppDialog open={createOpen} onOpenChange={setCreateOpen} title="Create Mailbox" maxWidthClass="max-w-lg">
        <form
          className="space-y-4 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          {!fixedDomain ? (
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">Domain</label>
              <select
                value={formDomainId}
                onChange={(e) => setFormDomainId(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                required
              >
                {domains.map((d) => (
                  <option key={d.id} value={d.id} disabled={d.isSuspended}>
                    {d.domainName}
                    {d.isSuspended ? ' (Suspended)' : !d.hostingEnabled ? ' (Inbound hosting will be enabled)' : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {selectedCreateDomain && !selectedCreateDomain.hostingEnabled ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5">
              <AppSwitch
                checked={autoEnableHosting}
                onCheckedChange={setAutoEnableHosting}
                label={`Enable Inbound Mail Hosting on ${selectedCreateDomain.domainName}`}
              />
            </div>
          ) : null}

          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">Email Address</label>
            <div className="flex items-center gap-1.5">
              <Input
                value={localPart}
                onChange={(e) => setLocalPart(e.target.value.replace(/@.*/, ''))}
                placeholder="support"
                required
                pattern="[a-zA-Z0-9._+-]{1,64}"
                className="flex-1"
              />
              <span className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-2.5 py-2 font-mono text-[var(--color-text-muted)]">
                @{selectedCreateDomain?.domainName ?? 'domain'}
              </span>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">Display Name</label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Acme Support"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-medium text-[var(--color-text)]">Mailbox Password</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = generateStrongPassword();
                    setPassword(next);
                    setShowPassword(true);
                  }}
                  className="text-[11px] font-medium text-[var(--color-brand)] hover:underline cursor-pointer"
                >
                  Generate strong password
                </button>
                {password ? (
                  <button
                    type="button"
                    onClick={() => copyText(password, 'Password')}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                ) : null}
              </div>
            </div>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 10 characters"
                minLength={10}
                required
                className="pr-9"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">Storage Quota</label>
              <select
                value={String(quotaBytes)}
                onChange={(e) => setQuotaBytes(Number(e.target.value))}
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
              >
                {QUOTA_OPTIONS.map((q) => (
                  <option key={q.bytes} value={String(q.bytes)}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-1">
              <AppSwitch
                checked={isCatchAll}
                onCheckedChange={setIsCatchAll}
                label="Set as domain catch-all"
              />
            </div>
          </div>

          {selectedCreateDomain ? (
            domainCanSendMarketing(selectedCreateDomain) ? (
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-2.5 space-y-1">
                <AppSwitch
                  checked={createSenderIdentityToo}
                  onCheckedChange={setCreateSenderIdentityToo}
                  label="Also add as a verified Sender Identity for Broadcasts & Automations"
                />
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Lets you select this address in Campaign Broadcasts and Sequences immediately, with subscriber replies landing in this Webmail inbox.
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Tip: Once {selectedCreateDomain.domainName} has verified ownership &amp; sending enabled, you can enable this mailbox as a Campaign Sender Identity in 1 click.
              </p>
            )
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create Mailbox'}
            </Button>
          </div>
        </form>
      </AppDialog>

      {/* Edit / Password Reset Dialog */}
      <AppDialog
        open={Boolean(editingMailbox)}
        onOpenChange={(o) => !o && setEditingMailbox(null)}
        title={`Edit ${editingMailbox?.emailAddress ?? 'Mailbox'}`}
        maxWidthClass="max-w-md"
      >
        {editingMailbox ? (
          <form
            className="space-y-4 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate({
                id: editingMailbox.id,
                patch: {
                  quotaBytes: editQuotaBytes,
                  isCatchAll: editCatchAll,
                  ...(editPassword.trim().length > 0 ? { password: editPassword } : {}),
                },
              });
            }}
          >
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-medium text-[var(--color-text)]">New Password (leave blank to keep current)</label>
                <button
                  type="button"
                  onClick={() => {
                    setEditPassword(generateStrongPassword());
                    setShowEditPassword(true);
                  }}
                  className="text-[11px] font-medium text-[var(--color-brand)] hover:underline cursor-pointer"
                >
                  Generate
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showEditPassword ? 'text' : 'password'}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Min 10 characters to reset"
                  minLength={editPassword.length > 0 ? 10 : undefined}
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowEditPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                >
                  {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">Storage Quota</label>
              <select
                value={String(editQuotaBytes)}
                onChange={(e) => setEditQuotaBytes(Number(e.target.value))}
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
              >
                {QUOTA_OPTIONS.map((q) => (
                  <option key={q.bytes} value={String(q.bytes)}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>

            <AppSwitch
              checked={editCatchAll}
              onCheckedChange={setEditCatchAll}
              label="Catch-all mailbox for unmatched addresses"
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setEditingMailbox(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        ) : null}
      </AppDialog>

      {/* Forwarding Rules Dialog */}
      <AppDialog
        open={Boolean(forwardingMailbox)}
        onOpenChange={(o) => !o && setForwardingMailbox(null)}
        title={`Forwarding for ${forwardingMailbox?.emailAddress ?? ''}`}
        maxWidthClass="max-w-lg"
      >
        {forwardingMailbox ? (
          <div className="space-y-4 text-xs">
            <form
              className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                createForwardMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block font-medium text-[var(--color-text)]">Forward incoming emails to</label>
                <Input
                  type="email"
                  required
                  value={forwardAddress}
                  onChange={(e) => setForwardAddress(e.target.value)}
                  placeholder="teammate@gmail.com"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <AppSwitch
                  checked={keepLocalCopy}
                  onCheckedChange={setKeepLocalCopy}
                  label="Keep local copy in this mailbox"
                />
                <Button type="submit" size="sm" disabled={createForwardMutation.isPending}>
                  {createForwardMutation.isPending ? 'Adding...' : 'Add Rule'}
                </Button>
              </div>
            </form>

            <div className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
              {(forwardingQuery.data?.rules ?? []).length === 0 ? (
                <div className="p-3 text-[var(--color-text-muted)]">No forwarding rules configured.</div>
              ) : (
                (forwardingQuery.data?.rules ?? []).map((rule) => (
                  <div key={rule.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div>
                      <div className="font-mono font-medium text-[var(--color-text)]">{rule.forwardToAddress}</div>
                      <div className="text-[11px] text-[var(--color-text-muted)]">
                        {rule.keepLocalCopy ? 'Keeps local copy' : 'Forwards without local copy'}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-red-600 hover:text-red-700 dark:text-red-400"
                      onClick={() =>
                        deleteForwardMutation.mutate({ mailboxId: forwardingMailbox.id, ruleId: rule.id })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </AppDialog>

      {/* Create Alias Dialog */}
      <AppDialog open={aliasOpen} onOpenChange={setAliasOpen} title="Add Email Alias" maxWidthClass="max-w-md">
        <form
          className="space-y-4 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            createAliasMutation.mutate();
          }}
        >
          {!fixedDomain ? (
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">Domain</label>
              <select
                value={aliasDomainId}
                onChange={(e) => setAliasDomainId(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
                required
              >
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.domainName}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">Alias Address</label>
            <div className="flex items-center gap-1.5">
              <Input
                value={aliasSourceLocal}
                onChange={(e) => setAliasSourceLocal(e.target.value.replace(/@.*/, ''))}
                placeholder="sales"
                required
                className="flex-1"
              />
              <span className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-2.5 py-2 font-mono text-[var(--color-text-muted)]">
                @{selectedAliasDomain?.domainName ?? 'domain'}
              </span>
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--color-text)]">
              Destination Addresses (comma or newline separated)
            </label>
            <textarea
              value={aliasDestinations}
              onChange={(e) => setAliasDestinations(e.target.value)}
              rows={3}
              required
              placeholder="alice@yourdomain.com, bob@yourdomain.com"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 text-xs text-[var(--color-text)]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setAliasOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createAliasMutation.isPending}>
              {createAliasMutation.isPending ? 'Saving...' : 'Create Alias'}
            </Button>
          </div>
        </form>
      </AppDialog>

      {/* Delete Mailbox Confirmation */}
      <AppDialog
        open={Boolean(deletingMailbox)}
        onOpenChange={(o) => !o && setDeletingMailbox(null)}
        title={`Delete ${deletingMailbox?.emailAddress ?? 'mailbox'}?`}
        maxWidthClass="max-w-md"
      >
        {deletingMailbox ? (
          <div className="space-y-4 text-xs">
            <p className="text-[var(--color-text-muted)]">
              Deleting <strong className="text-[var(--color-text)]">{deletingMailbox.emailAddress}</strong> removes mailbox login access and forwarding rules permanently.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeletingMailbox(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deletingMailbox.id)}
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete Mailbox'}
              </Button>
            </div>
          </div>
        ) : null}
      </AppDialog>
    </div>
  );
}
