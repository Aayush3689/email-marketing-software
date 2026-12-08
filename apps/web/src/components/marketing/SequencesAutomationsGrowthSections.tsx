import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppDialog, AppSwitch, Badge, Button, Card, EmptyState, Input, Skeleton } from '@mail/ui';
import type {
  EmailSequenceItem,
  SequenceStepItem,
} from '@mail/shared-types';
import {
  ListOrdered,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api.js';
import { SenderIdentitySelector } from './SenderIdentitiesSection.js';
import { stripHtmlToText } from './VisualEmailEditor.js';
import { TagMultiSelect, useCentralTags } from './TagSelector.js';

// ============================================================================
// 1. EMAIL SEQUENCES (DRIP WORKFLOWS)
// ============================================================================

export function SequencesSection() {
  const qc = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [domainId, setDomainId] = useState('');
  const [senderIdentityId, setSenderIdentityId] = useState('');
  const [fromName, setFromName] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [allowReentry, setAllowReentry] = useState(false);
  const [exitOnUnsubscribe, setExitOnUnsubscribe] = useState(true);
  const [steps, setSteps] = useState<
    Array<Omit<SequenceStepItem, 'sequenceId' | 'blocksJson'> & { blocksJson?: SequenceStepItem['blocksJson'] }>
  >([]);

  const [enrollTarget, setEnrollTarget] = useState<EmailSequenceItem | null>(null);
  const [enrollSubscriberId, setEnrollSubscriberId] = useState('');

  const sequencesQuery = useQuery({ queryKey: ['sequences'], queryFn: () => api.listSequences() });
  const senderIdentitiesQuery = useQuery({
    queryKey: ['sender-identities'],
    queryFn: () => api.listSenderIdentities(),
  });
  const subscribersQuery = useQuery({
    queryKey: ['subscribers', 'enroll-picker'],
    queryFn: () => api.listSubscribers({ status: 'subscribed', pageSize: 100 }),
  });
  const enrollmentsQuery = useQuery({
    queryKey: ['sequence-enrollments', enrollTarget?.id],
    queryFn: () => api.listSequenceEnrollments(enrollTarget!.id),
    enabled: Boolean(enrollTarget),
  });

  const allIdentities = senderIdentitiesQuery.data?.senderIdentities ?? [];
  const availableIdentities = allIdentities.filter(
    (si) =>
      si.status === 'active' &&
      si.verificationStatus === 'verified' &&
      si.domainVerified &&
      si.domainSendingEnabled &&
      !si.domainSuspended
  );

  const openNew = () => {
    const first = availableIdentities[0];
    setEditingId(null);
    setName('');
    setDescription('');
    setSenderIdentityId(first?.id ?? '');
    setDomainId(first?.domainId ?? '');
    setFromName(first?.name ?? '');
    setFromEmail(first?.fromEmail ?? '');
    setReplyTo(first?.replyToEmail ?? '');
    setEnabled(false);
    setAllowReentry(false);
    setExitOnUnsubscribe(true);
    setSteps([
      {
        id: `step_${Date.now()}`,
        position: 1,
        delayDays: 0,
        delayHours: 0,
        subject: 'Welcome, {{firstName | fallback: "friend"}}!',
        previewText: '',
        htmlBody: '<p>Thanks for joining. Reply anytime!</p><p><a href="{{unsubscribeUrl}}">Unsubscribe</a></p>',
        textBody: 'Thanks for joining. Unsubscribe: {{unsubscribeUrl}}',
        enabled: true,
      },
    ]);
    setEditorOpen(true);
  };

  const openEdit = (seq: EmailSequenceItem) => {
    setEditingId(seq.id);
    setName(seq.name);
    setDescription(seq.description);
    setSenderIdentityId(seq.senderIdentityId ?? '');
    setDomainId(seq.domainId ?? '');
    setFromName(seq.fromName);
    setFromEmail(seq.fromEmail ?? '');
    setReplyTo(seq.replyTo ?? '');
    setEnabled(seq.enabled);
    setAllowReentry(seq.allowReentry);
    setExitOnUnsubscribe(seq.exitOnUnsubscribe);
    setSteps(seq.steps.map((s) => ({ ...s })));
    setEditorOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name,
        description,
        senderIdentityId: senderIdentityId || null,
        domainId: domainId || null,
        fromName,
        ...(senderIdentityId ? { fromEmail: fromEmail || null } : {}),
        replyTo: replyTo || null,
        enabled,
        allowReentry,
        exitOnUnsubscribe,
        steps: steps.map((s, idx) => ({
          id: s.id,
          position: idx + 1,
          delayDays: Number(s.delayDays) || 0,
          delayHours: Number(s.delayHours) || 0,
          subject: s.subject,
          previewText: s.previewText,
          htmlBody: s.htmlBody,
          textBody: s.textBody || stripHtmlToText(s.htmlBody),
          enabled: s.enabled,
        })),
      };
      return editingId ? api.updateSequence(editingId, payload) : api.createSequence(payload);
    },
    onSuccess: () => {
      toast.success(editingId ? 'Sequence updated' : 'Sequence created');
      setEditorOpen(false);
      qc.invalidateQueries({ queryKey: ['sequences'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to save sequence'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteSequence(id),
    onSuccess: () => {
      toast.success('Sequence deleted');
      qc.invalidateQueries({ queryKey: ['sequences'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Delete failed'),
  });

  const enrollMutation = useMutation({
    mutationFn: ({ seqId, subId }: { seqId: string; subId: string }) => api.enrollInSequence(seqId, subId),
    onSuccess: () => {
      toast.success('Subscriber enrolled in sequence');
      setEnrollSubscriberId('');
      qc.invalidateQueries({ queryKey: ['sequence-enrollments', enrollTarget?.id] });
      qc.invalidateQueries({ queryKey: ['sequences'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Enrollment failed'),
  });

  const sequences = sequencesQuery.data?.sequences ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text)]">Automated Email Sequences</h3>
          <p className="text-xs text-[var(--color-text-muted)]">
            Multi-step drip series executed automatically on schedule by the background sequence processor.
          </p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" /> New Sequence
        </Button>
      </div>

      {sequencesQuery.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : sequences.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListOrdered className="h-5 w-5" />}
            title="No email sequences yet"
            description="Create an onboarding or nurture series with custom day/hour delays between emails."
            action={
              <Button onClick={openNew}>
                <Plus className="h-4 w-4" /> Create First Sequence
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sequences.map((seq) => (
            <Card key={seq.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-semibold text-[var(--color-text)]">{seq.name}</h4>
                    <Badge tone={seq.enabled ? 'success' : 'neutral'}>
                      {seq.enabled ? 'Active' : 'Paused'}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                    {seq.steps.length} step{seq.steps.length === 1 ? '' : 's'} â€¢ {seq.enrolledCount} active enrollment
                    {seq.enrolledCount === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setEnrollTarget(seq)}>
                    Enrollments
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openEdit(seq)}>
                    Edit
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => deleteMutation.mutate(seq.id)}
                    aria-label={`Delete ${seq.name}`}
                    className="text-[var(--color-danger)] hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              {seq.description && <p className="text-xs text-[var(--color-text-muted)]">{seq.description}</p>}
              <div className="space-y-1">
                {seq.steps.slice(0, 3).map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between rounded bg-[var(--color-surface-muted)] px-2.5 py-1 text-xs"
                  >
                    <span className="truncate font-medium text-[var(--color-text)]">
                      #{st.position}: {st.subject}
                    </span>
                    <span className="shrink-0 text-[var(--color-text-muted)]">
                      +{st.delayDays}d {st.delayHours}h
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <AppDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        title={editingId ? 'Edit Email Sequence' : 'Create Email Sequence'}
        maxWidthClass="max-w-3xl"
      >
        <div className="max-h-[80vh] overflow-y-auto space-y-4 pr-1">
          <p className="text-xs text-[var(--color-text-muted)]">
            Configure sender identity, drip delays, and personalized step emails.
          </p>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">Sequence Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 5-Day Onboarding" />
            </div>

            <SenderIdentitySelector
              senderIdentityId={senderIdentityId || null}
              legacyFromEmail={fromEmail}
              legacyMigrationStatus={!senderIdentityId && fromEmail ? 'needs_review' : 'ok'}
              onSelect={(identity) => {
                if (!identity) {
                  setSenderIdentityId('');
                  setFromEmail('');
                  return;
                }
                setSenderIdentityId(identity.id);
                setDomainId(identity.domainId);
                setFromName(identity.name);
                setFromEmail(identity.fromEmail);
                setReplyTo(identity.replyToEmail ?? '');
              }}
            />

            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">From Name</label>
                <Input
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  placeholder="FastConnect Team"
                  disabled={!senderIdentityId}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  From Email (Locked)
                </label>
                <Input value={fromEmail} disabled placeholder="Select identity above" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  Reply-To (Optional)
                </label>
                <Input
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                  placeholder="support@yourdomain.com"
                  disabled={!senderIdentityId}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 text-xs">
            <label className="flex items-center gap-2">
              <AppSwitch checked={enabled} onCheckedChange={setEnabled} />
              <span>Sequence Enabled</span>
            </label>
            <label className="flex items-center gap-2">
              <AppSwitch checked={allowReentry} onCheckedChange={setAllowReentry} />
              <span>Allow Re-entry</span>
            </label>
            <label className="flex items-center gap-2">
              <AppSwitch checked={exitOnUnsubscribe} onCheckedChange={setExitOnUnsubscribe} />
              <span>Exit on Unsubscribe</span>
            </label>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Sequence Emails ({steps.length})
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setSteps((prev) => [
                    ...prev,
                    {
                      id: `step_${Date.now()}_${prev.length}`,
                      position: prev.length + 1,
                      delayDays: 2,
                      delayHours: 0,
                      subject: `Follow-up #${prev.length + 1}`,
                      previewText: '',
                      htmlBody: '<p>Follow-up content here.</p><p><a href="{{unsubscribeUrl}}">Unsubscribe</a></p>',
                      textBody: 'Follow-up content here. Unsubscribe: {{unsubscribeUrl}}',
                      enabled: true,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Email Step
              </Button>
            </div>

            {steps.map((st, idx) => (
              <Card key={st.id} className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--color-text)]">Email #{idx + 1}</span>
                  <div className="flex items-center gap-2 text-xs">
                    <label className="flex items-center gap-1">
                      Days:
                      <input
                        type="number"
                        min={0}
                        value={st.delayDays}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, delayDays: Number(e.target.value) } : x))
                          )
                        }
                        className="w-16 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      Hours:
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={st.delayHours}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, delayHours: Number(e.target.value) } : x))
                          )
                        }
                        className="w-16 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs"
                      />
                    </label>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-[var(--color-danger)] hover:text-[var(--color-danger)]"
                      onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <Input
                  value={st.subject}
                  onChange={(e) =>
                    setSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, subject: e.target.value } : x)))
                  }
                  placeholder="Step subject"
                />
                <textarea
                  rows={3}
                  value={st.htmlBody}
                  onChange={(e) =>
                    setSteps((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, htmlBody: e.target.value, textBody: stripHtmlToText(e.target.value) } : x
                      )
                    )
                  }
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-2 font-mono text-xs text-[var(--color-text)]"
                />
              </Card>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-3">
            <Button variant="secondary" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!name.trim() || steps.length === 0 || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving...' : 'Save Sequence'}
            </Button>
          </div>
        </div>
      </AppDialog>

      <AppDialog
        open={Boolean(enrollTarget)}
        onOpenChange={(open) => {
          if (!open) setEnrollTarget(null);
        }}
        title={`Enrollments: ${enrollTarget?.name ?? ''}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--color-text-muted)]">
            Manually enroll a subscriber or inspect active progression.
          </p>
          <div className="flex gap-2">
            <select
              value={enrollSubscriberId}
              onChange={(e) => setEnrollSubscriberId(e.target.value)}
              className="h-9 flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text)]"
            >
              <option value="">Select subscribed contact...</option>
              {(subscribersQuery.data?.subscribers ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.email} ({s.firstName} {s.lastName})
                </option>
              ))}
            </select>
            <Button
              disabled={!enrollSubscriberId || enrollMutation.isPending}
              onClick={() => enrollTarget && enrollMutation.mutate({ seqId: enrollTarget.id, subId: enrollSubscriberId })}
            >
              Enroll
            </Button>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1.5">
            {(enrollmentsQuery.data?.enrollments ?? []).length === 0 ? (
              <p className="text-xs text-[var(--color-text-muted)]">No enrollments yet.</p>
            ) : (
              (enrollmentsQuery.data?.enrollments ?? []).map((en) => (
                <div
                  key={en.id}
                  className="flex items-center justify-between rounded border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-medium text-[var(--color-text)]">{en.subscriberEmail}</div>
                    <div className="text-[11px] text-[var(--color-text-muted)]">
                      Step index: {en.currentStepIndex} â€¢ Enrolled {new Date(en.enrolledAt).toLocaleString()}
                    </div>
                  </div>
                  <Badge tone={en.status === 'active' ? 'brand' : en.status === 'completed' ? 'success' : 'neutral'}>
                    {en.status}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </div>
      </AppDialog>
    </div>
  );
}
