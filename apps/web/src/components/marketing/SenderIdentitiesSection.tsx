import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppDialog, Badge, Button, Card, EmptyState, Input, Skeleton } from '@mail/ui';
import type { SenderIdentityItem } from '@mail/shared-types';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  Inbox,
  Info,
  MailCheck,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { api, type DomainItem } from '../../lib/api.js';
import { evaluateIdentityReplyRouting, resolveWebmailUrl } from '../../lib/webmail.js';

function domainReadyForSending(d: DomainItem): boolean {
  return Boolean(d.ownershipVerifiedAt && d.sendingEnabled && !d.isSuspended);
}

function verificationBadgeTone(status: SenderIdentityItem['verificationStatus']): 'success' | 'warning' | 'danger' {
  if (status === 'verified') return 'success';
  if (status === 'failed') return 'danger';
  return 'warning';
}

export function AddSenderIdentityDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (identity: SenderIdentityItem) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const domainsQuery = useQuery({ queryKey: ['domains'], queryFn: () => api.listDomains() });
  const mailboxesQuery = useQuery({
    queryKey: ['mailboxes'],
    queryFn: api.listMailboxes,
    enabled: open,
  });
  const aliasesQuery = useQuery({
    queryKey: ['mailbox-aliases'],
    queryFn: api.listAliases,
    enabled: open,
  });
  const allDomains = domainsQuery.data?.domains ?? [];
  const allMailboxes = mailboxesQuery.data?.mailboxes ?? [];
  const allAliases = aliasesQuery.data?.aliases ?? [];
  const readyDomains = useMemo(() => allDomains.filter(domainReadyForSending), [allDomains]);

  const [domainId, setDomainId] = useState('');
  const [name, setName] = useState('');
  const [localPartOrEmail, setLocalPartOrEmail] = useState('');
  const [replyToEmail, setReplyToEmail] = useState('');
  const [requireMailboxVerification, setRequireMailboxVerification] = useState(false);

  const activeDomainId = domainId || readyDomains[0]?.id || '';
  const selectedDomain = allDomains.find((d) => d.id === activeDomainId) ?? null;

  const domainMailboxes = useMemo(
    () => allMailboxes.filter((m) => m.domainId === activeDomainId && m.status === 'active'),
    [allMailboxes, activeDomainId]
  );
  const domainAliases = useMemo(
    () => allAliases.filter((a) => a.domainId === activeDomainId && a.isActive),
    [allAliases, activeDomainId]
  );

  const computedFromEmail = useMemo(() => {
    const raw = localPartOrEmail.trim().toLowerCase();
    if (!raw) return '';
    if (raw.includes('@')) return raw;
    return selectedDomain ? `${raw}@${selectedDomain.domainName.toLowerCase()}` : raw;
  }, [localPartOrEmail, selectedDomain]);

  const emailDomainPart = computedFromEmail.includes('@') ? computedFromEmail.split('@')[1] ?? '' : '';
  const emailSyntaxOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(computedFromEmail);
  const domainMatches = Boolean(selectedDomain && emailDomainPart === selectedDomain.domainName.toLowerCase());

  const selectedMailboxPreset = useMemo(() => {
    if (!computedFromEmail) return '';
    if (domainMailboxes.some((m) => m.emailAddress.toLowerCase() === computedFromEmail)) {
      return `mb:${computedFromEmail}`;
    }
    if (domainAliases.some((a) => a.sourceAddress.toLowerCase() === computedFromEmail)) {
      return `al:${computedFromEmail}`;
    }
    return '';
  }, [computedFromEmail, domainMailboxes, domainAliases]);

  const replyRouting = useMemo(() => {
    if (!computedFromEmail || !emailSyntaxOk || !domainMatches || !selectedDomain) return null;
    return evaluateIdentityReplyRouting({
      fromEmail: computedFromEmail,
      replyToEmail,
      domain: selectedDomain,
      mailboxes: allMailboxes,
      aliases: allAliases,
    });
  }, [computedFromEmail, emailSyntaxOk, domainMatches, selectedDomain, replyToEmail, allMailboxes, allAliases]);

  const createMutation = useMutation({
    mutationFn: () => {
      if (!selectedDomain) throw new Error('Select a verified sending domain first');
      if (!name.trim()) throw new Error('Sender Display Name is required');
      if (!computedFromEmail || !emailSyntaxOk) throw new Error('Enter a valid From email address');
      if (!domainMatches) {
        throw new Error(`From email domain must match ${selectedDomain.domainName}`);
      }
      return api.createSenderIdentity({
        domainId: selectedDomain.id,
        name: name.trim(),
        fromEmail: computedFromEmail,
        replyToEmail: replyToEmail.trim() || null,
        requireMailboxVerification,
      });
    },
    onSuccess: (res) => {
      toast.success(`Added sender identity ${res.senderIdentity.fromEmail}`);
      qc.invalidateQueries({ queryKey: ['sender-identities'] });
      setName('');
      setLocalPartOrEmail('');
      setReplyToEmail('');
      setRequireMailboxVerification(false);
      onCreated?.(res.senderIdentity);
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not create sender identity');
    },
  });

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add Sender Identity"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 text-xs text-[var(--color-text-muted)]">
          <div className="flex items-start gap-2">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-[var(--color-brand)]" />
            <span>
              Sender identities authorize <strong>From</strong> &amp; <strong>Reply-To</strong> headers for broadcasts,
              sequences, and automations. To receive replies directly in Webmail, pick an existing{' '}
              <strong>Mailbox</strong> or route replies to a valid Reply-To inbox.
            </span>
          </div>
        </div>

        {readyDomains.length === 0 ? (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-[var(--color-danger)]">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              No verified, sending-enabled domain is available. Verify domain ownership and enable sending in{' '}
              <strong>Domains &amp; DNS</strong> first.
            </span>
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                Verified Sending Domain <span className="text-[var(--color-danger)]">*</span>
              </label>
              <select
                value={activeDomainId}
                onChange={(e) => setDomainId(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text)]"
              >
                {allDomains.map((d) => {
                  const ready = domainReadyForSending(d);
                  const reason = d.isSuspended
                    ? 'Suspended'
                    : !d.ownershipVerifiedAt
                      ? 'Unverified'
                      : !d.sendingEnabled
                        ? 'Sending disabled'
                        : 'Verified & Ready';
                  return (
                    <option key={d.id} value={d.id} disabled={!ready}>
                      {d.domainName} — {reason}
                    </option>
                  );
                })}
              </select>
            </div>

            {domainMailboxes.length > 0 || domainAliases.length > 0 ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                  Pick Existing Webmail Mailbox or Alias (Optional)
                </label>
                <select
                  value={selectedMailboxPreset}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    if (val.startsWith('mb:')) {
                      const addr = val.slice(3);
                      const mb = domainMailboxes.find((m) => m.emailAddress.toLowerCase() === addr);
                      if (mb) {
                        setLocalPartOrEmail(mb.emailAddress);
                        setName(mb.displayName.trim() || name.trim() || mb.localPart);
                        setReplyToEmail(mb.emailAddress);
                      }
                    } else if (val.startsWith('al:')) {
                      const addr = val.slice(3);
                      setLocalPartOrEmail(addr);
                      setReplyToEmail(addr);
                    }
                  }}
                  className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs text-[var(--color-text)]"
                >
                  <option value="">Custom From address (enter manually below)</option>
                  {domainMailboxes.map((mb) => (
                    <option key={mb.id} value={`mb:${mb.emailAddress.toLowerCase()}`}>
                      {mb.emailAddress}
                      {mb.displayName ? ` (${mb.displayName})` : ''} — Webmail Inbox
                    </option>
                  ))}
                  {domainAliases.map((al) => (
                    <option key={al.id} value={`al:${al.sourceAddress.toLowerCase()}`}>
                      {al.sourceAddress} — Alias
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                Sender Display Name <span className="text-[var(--color-danger)]">*</span>
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="FastConnect Team"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                From Email Address <span className="text-[var(--color-danger)]">*</span>
              </label>
              <div className="flex items-center gap-2">
                <Input
                  value={localPartOrEmail}
                  onChange={(e) => setLocalPartOrEmail(e.target.value)}
                  placeholder={selectedDomain ? `support@${selectedDomain.domainName}` : 'support@yourdomain.com'}
                />
              </div>
              <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                {computedFromEmail ? (
                  domainMatches && emailSyntaxOk ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Authorized address: <strong>{computedFromEmail}</strong>
                    </span>
                  ) : (
                    <span className="text-[var(--color-danger)]">
                      Address domain ({emailDomainPart || 'missing'}) must match {selectedDomain?.domainName ?? 'selected domain'}.
                    </span>
                  )
                ) : (
                  `Enter a local-part (e.g. newsletter) or full email on @${selectedDomain?.domainName ?? 'domain'}.`
                )}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                Reply-To Email Address (Optional)
              </label>
              <Input
                value={replyToEmail}
                onChange={(e) => setReplyToEmail(e.target.value)}
                placeholder={selectedDomain ? `help@${selectedDomain.domainName}` : 'help@yourdomain.com'}
              />
              {replyRouting ? (
                replyRouting.kind === 'missing-inbox' ? (
                  <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-[var(--color-text)] space-y-1.5">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>
                        <strong>No active Webmail inbox for replies to {replyRouting.target}.</strong> Because{' '}
                        {selectedDomain?.domainName} uses FastConnect Inbound Hosting, subscriber replies will bounce
                        unless you set a valid Reply-To address or create this mailbox.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pl-5">
                      {domainMailboxes.slice(0, 3).map((mb) => (
                        <button
                          key={mb.id}
                          type="button"
                          onClick={() => setReplyToEmail(mb.emailAddress)}
                          className="rounded border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                        >
                          Use {mb.emailAddress}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          navigate('/mailboxes');
                        }}
                        className="inline-flex items-center gap-1 font-medium text-[var(--color-brand)] hover:underline cursor-pointer"
                      >
                        <Inbox className="h-3 w-3" />
                        Create Mailbox instead
                      </button>
                    </div>
                  </div>
                ) : replyRouting.kind === 'webmail-direct' ||
                  replyRouting.kind === 'webmail-reply-to' ||
                  replyRouting.kind === 'alias-direct' ||
                  replyRouting.kind === 'catch-all' ? (
                  <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                    {replyRouting.kind === 'catch-all'
                      ? `Replies to ${replyRouting.target} will route to catch-all inbox ${replyRouting.catchAllEmail}.`
                      : replyRouting.kind === 'alias-direct'
                        ? `Replies to ${replyRouting.target} forward through your active alias.`
                        : `Replies will land directly in Webmail inbox ${replyRouting.target}.`}
                  </p>
                ) : null
              ) : null}
            </div>

            <label className="flex items-start gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={requireMailboxVerification}
                onChange={(e) => setRequireMailboxVerification(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <div className="font-medium text-[var(--color-text)]">
                  Hold in pending mailbox-check status before enabling
                </div>
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  Leave unchecked for instant domain-authorized sending (recommended for role aliases like{' '}
                  <code>newsletter@</code> or <code>noreply@</code> without a dedicated inbox).
                </div>
              </div>
            </label>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={
              readyDomains.length === 0 ||
              !name.trim() ||
              !emailSyntaxOk ||
              !domainMatches ||
              createMutation.isPending
            }
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? 'Saving...' : 'Create Sender Identity'}
          </Button>
        </div>
      </div>
    </AppDialog>
  );
}

export function SenderIdentitySelector({
  senderIdentityId,
  legacyFromEmail,
  legacyMigrationStatus,
  onSelect,
  label = 'From Identity',
  required = true,
}: {
  senderIdentityId: string | null;
  legacyFromEmail?: string | null | undefined;
  legacyMigrationStatus?: 'ok' | 'needs_review' | undefined;
  onSelect: (identity: SenderIdentityItem | null) => void;
  label?: string;
  required?: boolean;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const allQuery = useQuery({ queryKey: ['sender-identities'], queryFn: () => api.listSenderIdentities() });
  const allIdentities = allQuery.data?.senderIdentities ?? [];

  const availableIdentities = useMemo(
    () =>
      allIdentities.filter(
        (si) =>
          si.status === 'active' &&
          si.verificationStatus === 'verified' &&
          si.domainVerified &&
          si.domainSendingEnabled &&
          !si.domainSuspended
      ),
    [allIdentities]
  );

  const selectedRecord = senderIdentityId ? allIdentities.find((si) => si.id === senderIdentityId) ?? null : null;
  const selectedIsUnavailable = Boolean(
    selectedRecord &&
      (selectedRecord.status !== 'active' ||
        selectedRecord.verificationStatus !== 'verified' ||
        !selectedRecord.domainVerified ||
        !selectedRecord.domainSendingEnabled ||
        selectedRecord.domainSuspended)
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-[var(--color-text)]">
          {label} {required && <span className="text-[var(--color-danger)]">*</span>}
        </label>
        <Button size="sm" variant="secondary" type="button" onClick={() => setAddOpen(true)}>
          <Plus className="h-3.5 w-3.5" /> Add Sender Identity
        </Button>
      </div>

      {allQuery.isLoading ? (
        <Skeleton className="h-9 w-full" />
      ) : availableIdentities.length === 0 ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
          <div className="font-semibold text-amber-800 dark:text-amber-300">No sender identities configured yet.</div>
          <p className="text-[var(--color-text-muted)]">
            Configure at least one active, verified sender identity under a verified sending domain before scheduling or
            sending.
          </p>
          <Button size="sm" type="button" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Add your first sender identity
          </Button>
        </div>
      ) : (
        <select
          value={senderIdentityId ?? ''}
          onChange={(e) => {
            const id = e.target.value;
            const found = availableIdentities.find((si) => si.id === id) ?? null;
            onSelect(found);
          }}
          className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text)]"
        >
          <option value="">Select an active verified sender identity...</option>
          {selectedIsUnavailable && selectedRecord && (
            <option value={selectedRecord.id} disabled>
              {selectedRecord.name} — {selectedRecord.fromEmail} ({selectedRecord.domainName} ·{' '}
              {selectedRecord.status === 'inactive' ? 'Deactivated' : 'Domain Unavailable'})
            </option>
          )}
          {availableIdentities.map((si) => (
            <option key={si.id} value={si.id}>
              {si.name} — {si.fromEmail} ({si.domainName} · Verified)
            </option>
          ))}
        </select>
      )}

      {selectedIsUnavailable && selectedRecord && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            The previously assigned sender identity <strong>{selectedRecord.fromEmail}</strong> is currently{' '}
            {selectedRecord.status !== 'active' ? 'deactivated' : 'not ready to send'}. Select another active sender
            identity or reactivate it before sending.
          </span>
        </div>
      )}

      {!selectedRecord && legacyMigrationStatus === 'needs_review' && legacyFromEmail && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            This legacy draft previously used <strong>{legacyFromEmail}</strong>, which is not matched to an active
            sender identity. Select an authorized sender identity above before scheduling or sending.
          </span>
        </div>
      )}

      {selectedRecord && !selectedIsUnavailable && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
          <Badge tone="success">Verified · {selectedRecord.domainName}</Badge>
          <span>From Email locked to {selectedRecord.fromEmail}</span>
          {selectedRecord.replyToEmail && <span>· Reply-To: {selectedRecord.replyToEmail}</span>}
        </div>
      )}

      <AddSenderIdentityDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={(created) => {
          if (created.status === 'active' && created.verificationStatus === 'verified') {
            onSelect(created);
          }
        }}
      />
    </div>
  );
}

export function SenderIdentitiesSection() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const identitiesQuery = useQuery({
    queryKey: ['sender-identities'],
    queryFn: () => api.listSenderIdentities(),
  });
  const domainsQuery = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.listDomains(),
  });
  const mailboxesQuery = useQuery({
    queryKey: ['mailboxes'],
    queryFn: api.listMailboxes,
  });
  const aliasesQuery = useQuery({
    queryKey: ['mailbox-aliases'],
    queryFn: api.listAliases,
  });

  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<SenderIdentityItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editReplyTo, setEditReplyTo] = useState('');
  const [viewing, setViewing] = useState<SenderIdentityItem | null>(null);
  const [deleting, setDeleting] = useState<SenderIdentityItem | null>(null);

  const editMutation = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error('No sender identity selected');
      return api.updateSenderIdentity(editing.id, {
        name: editName.trim(),
        replyToEmail: editReplyTo.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success('Sender identity updated');
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['sender-identities'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Update failed'),
  });

  const toggleMutation = useMutation({
    mutationFn: (item: SenderIdentityItem) =>
      item.status === 'active' ? api.deactivateSenderIdentity(item.id) : api.activateSenderIdentity(item.id),
    onSuccess: (res) => {
      toast.success(
        res.senderIdentity.status === 'active'
          ? `Activated ${res.senderIdentity.fromEmail}`
          : `Deactivated ${res.senderIdentity.fromEmail}`
      );
      qc.invalidateQueries({ queryKey: ['sender-identities'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Status update failed'),
  });

  const validateMutation = useMutation({
    mutationFn: (id: string) => api.validateSenderIdentity(id),
    onSuccess: (res) => {
      if (res.valid) {
        toast.success(`${res.senderIdentity.fromEmail} verified and ready to send`);
      } else {
        toast.warning(res.reason || 'Sender identity failed domain readiness check');
      }
      qc.invalidateQueries({ queryKey: ['sender-identities'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Validation check failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteSenderIdentity(id),
    onSuccess: () => {
      toast.success('Sender identity deleted');
      setDeleting(null);
      qc.invalidateQueries({ queryKey: ['sender-identities'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Delete failed'),
  });

  const identities = identitiesQuery.data?.senderIdentities ?? [];
  const domains = useMemo(() => domainsQuery.data?.domains ?? [], [domainsQuery.data?.domains]);
  const mailboxes = useMemo(() => mailboxesQuery.data?.mailboxes ?? [], [mailboxesQuery.data?.mailboxes]);
  const aliases = useMemo(() => aliasesQuery.data?.aliases ?? [], [aliasesQuery.data?.aliases]);
  const domainById = useMemo(() => new Map(domains.map((d) => [d.id, d])), [domains]);
  const webmailUrl = resolveWebmailUrl();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text)]">
            Campaign From &amp; Reply-To Identities
          </h3>
          <p className="text-xs text-[var(--color-text-muted)]">
            Authorize verified <strong>From</strong> and <strong>Reply-To</strong> addresses for Broadcasts, Sequences,
            and Automations. Connect an existing Webmail mailbox to receive replies, or route replies to a separate inbox.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => navigate('/mailboxes')}>
            <Inbox className="h-3.5 w-3.5" /> Manage Webmail Mailboxes
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Sender Identity
          </Button>
        </div>
      </div>

      {identitiesQuery.isLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : identities.length === 0 ? (
        <EmptyState
          icon={<MailCheck className="h-6 w-6" />}
          title="No sender identities configured yet"
          description="Create your first authorized From identity backed by a verified sending domain or existing Webmail mailbox."
          action={
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add your first sender identity
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[11px] uppercase tracking-wide text-[var(--color-text-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Sender Name</th>
                  <th className="px-4 py-2.5">From Email</th>
                  <th className="px-4 py-2.5">Domain</th>
                  <th className="px-4 py-2.5">Reply-To &amp; Inbox</th>
                  <th className="px-4 py-2.5">Verification</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Updated</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {identities.map((item) => {
                  const dom = domainById.get(item.domainId);
                  const routing = evaluateIdentityReplyRouting({
                    fromEmail: item.fromEmail,
                    replyToEmail: item.replyToEmail,
                    domain: dom,
                    mailboxes,
                    aliases,
                  });
                  return (
                    <tr key={item.id} className="hover:bg-[var(--color-surface-muted)]/40">
                      <td className="px-4 py-3 font-medium text-[var(--color-text)]">{item.name}</td>
                      <td className="px-4 py-3 font-mono text-[var(--color-text)]">{item.fromEmail}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[var(--color-text)]">{item.domainName}</span>
                          {item.domainSuspended ? (
                            <Badge tone="danger">Suspended</Badge>
                          ) : !item.domainVerified || !item.domainSendingEnabled ? (
                            <Badge tone="warning">Domain Not Ready</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <div className="text-[var(--color-text-muted)]">
                            {item.replyToEmail ?? 'Same as From'}
                          </div>
                          {routing.kind === 'webmail-direct' || routing.kind === 'webmail-reply-to' ? (
                            <div className="flex items-center gap-1.5">
                              <Badge tone="success">Receives replies in Webmail</Badge>
                              <a
                                href={webmailUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--color-brand)] hover:underline"
                              >
                                Webmail <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                          ) : routing.kind === 'alias-direct' ? (
                            <Badge tone="success">Alias Forwarding</Badge>
                          ) : routing.kind === 'catch-all' ? (
                            <Badge tone="neutral">Catch-all: {routing.catchAllEmail}</Badge>
                          ) : routing.kind === 'external-reply-to' ? (
                            <Badge tone="neutral">External Reply-To</Badge>
                          ) : routing.kind === 'missing-inbox' ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone="warning">No inbox for replies</Badge>
                              <button
                                type="button"
                                onClick={() => navigate('/mailboxes')}
                                className="text-[11px] font-medium text-[var(--color-brand)] hover:underline cursor-pointer"
                              >
                                Create Mailbox
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--color-text-muted)]">External MX domain</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={verificationBadgeTone(item.verificationStatus)}>
                          {item.verificationStatus === 'verified' && <CheckCircle2 className="mr-1 inline h-3 w-3" />}
                          {item.verificationStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={item.status === 'active' ? 'brand' : 'neutral'}>{item.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-[var(--color-text-muted)]">
                        {new Date(item.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="ghost" title="View Details" onClick={() => setViewing(item)}>
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Edit Sender Identity"
                            onClick={() => {
                              setEditing(item);
                              setEditName(item.name);
                              setEditReplyTo(item.replyToEmail ?? '');
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Validate Domain & Identity"
                            disabled={validateMutation.isPending}
                            onClick={() => validateMutation.mutate(item.id)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            title={item.status === 'active' ? 'Deactivate' : 'Activate'}
                            disabled={toggleMutation.isPending}
                            onClick={() => toggleMutation.mutate(item)}
                          >
                            <Power className="h-3.5 w-3.5" />
                            {item.status === 'active' ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Delete Sender Identity"
                            onClick={() => setDeleting(item)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-[var(--color-danger)]" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <AddSenderIdentityDialog open={addOpen} onOpenChange={setAddOpen} />

      <AppDialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title="Edit Sender Identity"
      >
        {editing && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text-muted)]">From Email Address (Locked)</label>
              <Input value={editing.fromEmail} disabled />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">Sender Display Name</label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-text)]">Reply-To Address (Optional)</label>
              <Input
                value={editReplyTo}
                onChange={(e) => setEditReplyTo(e.target.value)}
                placeholder="Leave blank to receive replies at From email"
              />
              {mailboxes.some((m) => m.domainId === editing.domainId && m.status === 'active') ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--color-text-muted)]">Route to Webmail inbox:</span>
                  {mailboxes
                    .filter((m) => m.domainId === editing.domainId && m.status === 'active')
                    .slice(0, 4)
                    .map((mb) => (
                      <button
                        key={mb.id}
                        type="button"
                        onClick={() => setEditReplyTo(mb.emailAddress)}
                        className="rounded border border-[var(--color-border-strong)] bg-[var(--color-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--color-text)] hover:bg-[var(--color-surface)] cursor-pointer"
                      >
                        {mb.emailAddress}
                      </button>
                    ))}
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button disabled={!editName.trim() || editMutation.isPending} onClick={() => editMutation.mutate()}>
                {editMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </div>
        )}
      </AppDialog>

      <AppDialog
        open={Boolean(viewing)}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
        title="Sender Identity Details"
      >
        {viewing && (
          <div className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3">
              <div>
                <div className="text-[var(--color-text-muted)]">Sender Name</div>
                <div className="font-medium text-[var(--color-text)]">{viewing.name}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">From Email</div>
                <div className="font-mono text-[var(--color-text)]">{viewing.fromEmail}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">Sending Domain</div>
                <div className="text-[var(--color-text)]">{viewing.domainName}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">Reply-To</div>
                <div className="text-[var(--color-text)]">{viewing.replyToEmail ?? 'Same as From'}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">Status</div>
                <div className="font-medium text-[var(--color-text)]">{viewing.status}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">Verification</div>
                <div className="font-medium text-[var(--color-text)]">{viewing.verificationStatus}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">Created</div>
                <div className="text-[var(--color-text)]">{new Date(viewing.createdAt).toLocaleString()}</div>
              </div>
              <div>
                <div className="text-[var(--color-text-muted)]">Last Updated</div>
                <div className="text-[var(--color-text)]">{new Date(viewing.updatedAt).toLocaleString()}</div>
              </div>
            </div>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              Identity ID: <code>{viewing.id}</code> · Domain Authorization ID: <code>{viewing.domainId}</code>.
              FastConnect verifies domain ownership, active DKIM signing keys, and sender identity authorization in
              both the API and Rust MTA before message delivery.
            </p>
            <div className="flex justify-end pt-1">
              <Button variant="secondary" onClick={() => setViewing(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </AppDialog>

      <AppDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete Sender Identity"
      >
        {deleting && (
          <div className="space-y-3 text-xs text-[var(--color-text-muted)]">
            <p>
              Delete sender identity <strong>{deleting.name}</strong> (<code>{deleting.fromEmail}</code>)? Existing
              drafts referencing this identity will require selecting another active identity before sending.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleting(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleting.id)}
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete Identity'}
              </Button>
            </div>
          </div>
        )}
      </AppDialog>
    </div>
  );
}
