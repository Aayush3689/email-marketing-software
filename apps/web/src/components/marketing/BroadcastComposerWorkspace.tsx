import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppDialog, Badge, Button, Card, Input } from '@mail/ui';
import type { AudienceEstimate, AudienceSelectionSpec, SubscriberRecord } from '@mail/shared-types';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CloudOff,
  Eye,
  Loader2,
  Mail,
  Monitor,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api, type CampaignItem } from '../../lib/api.js';
import { useWorkspaceLayout } from '../../lib/workspaceLayout.js';
import { SenderIdentitySelector } from './SenderIdentitiesSection.js';
import { BUILT_IN_STARTER_TEMPLATES } from './starterTemplates.js';
import { TagMultiSelect, useCentralTags } from './TagSelector.js';
import type { SelectedBroadcastTemplatePayload } from './TemplatesStudioSection.js';
import { TemplateThumbnail } from './TemplateThumbnail.js';
import {
  compileClientBlocks,
  DEFAULT_TEMPLATE_BLOCKS,
  sanitizePreviewHtml,
  VisualEmailEditor,
} from './VisualEmailEditor.js';
import {
  type BroadcastDraftPayload,
  clearLocalDraftRecovery,
  readLocalDraftRecovery,
  useBroadcastDraftAutosave,
} from './useBroadcastDraftAutosave.js';

const COMMON_TIMEZONES = ['UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'Asia/Singapore'];

const STATUS_BADGE: Record<CampaignItem['status'], 'neutral' | 'brand' | 'warning' | 'success' | 'danger'> = {
  draft: 'neutral',
  scheduled: 'brand',
  sending: 'warning',
  running: 'warning',
  paused: 'warning',
  completed: 'success',
  cancelled: 'neutral',
  failed: 'danger',
};

function buildInitialDraft(
  campaign: CampaignItem | null,
  initialTemplate: SelectedBroadcastTemplatePayload | null | undefined,
  defaultVerifiedDomain?: { id: string; domainName: string; defaultSenderLocalPart?: string | null }
): BroadcastDraftPayload {
  if (campaign) {
    const spec: AudienceSelectionSpec = campaign.audienceSpec
      ? campaign.audienceSpec
      : campaign.tagFilter
        ? { mode: 'filtered', includeTags: [campaign.tagFilter] }
        : { mode: 'all' };

    return {
      domainId: campaign.domainId,
      senderIdentityId: campaign.senderIdentityId ?? '',
      senderMigrationStatus: campaign.senderMigrationStatus,
      templateId: campaign.templateId ?? '',
      name: campaign.name,
      fromName: campaign.fromName ?? '',
      fromEmail: campaign.fromEmail ?? '',
      replyTo: campaign.replyTo ?? '',
      subject: campaign.subject ?? '',
      previewText: campaign.previewText ?? '',
      blocks: campaign.blocksJson ?? [],
      htmlBody: campaign.htmlBody ?? '',
      textBody: campaign.textBody ?? '',
      audienceSpec: spec,
      deliveryChoice: campaign.scheduledAt ? 'schedule' : 'now',
      scheduledLocal: campaign.scheduledAt ? campaign.scheduledAt.slice(0, 16) : '',
      timezone: campaign.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      wizardStep: 1,
    };
  }

  if (initialTemplate) {
    return {
      domainId: defaultVerifiedDomain?.id ?? '',
      senderIdentityId: '',
      senderMigrationStatus: 'ok',
      templateId: initialTemplate.templateId ?? '',
      name: initialTemplate.subject || 'New Broadcast',
      fromName: '',
      fromEmail: '',
      replyTo: '',
      subject: initialTemplate.subject || 'New Broadcast',
      previewText: initialTemplate.previewText ?? '',
      blocks: initialTemplate.blocks,
      htmlBody: initialTemplate.htmlBody,
      textBody: initialTemplate.textBody,
      audienceSpec: { mode: 'all' },
      deliveryChoice: 'now',
      scheduledLocal: '',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      wizardStep: 1,
    };
  }

  const compiled = compileClientBlocks(DEFAULT_TEMPLATE_BLOCKS);
  return {
    domainId: defaultVerifiedDomain?.id ?? '',
    senderIdentityId: '',
    senderMigrationStatus: 'ok',
    templateId: '',
    name: 'New Broadcast',
    fromName: '',
    fromEmail: '',
    replyTo: '',
    subject: 'New Broadcast',
    previewText: '',
    blocks: DEFAULT_TEMPLATE_BLOCKS,
    htmlBody: compiled.htmlBody,
    textBody: compiled.textBody,
    audienceSpec: { mode: 'all' },
    deliveryChoice: 'now',
    scheduledLocal: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    wizardStep: 1,
  };
}

export function BroadcastComposerWorkspace({
  initialCampaign,
  initialTemplate,
  onBack,
  onCampaignSaved,
}: {
  initialCampaign: CampaignItem | null;
  initialTemplate?: SelectedBroadcastTemplatePayload | null;
  onBack: () => void;
  onCampaignSaved: (campaign: CampaignItem) => void;
}) {
  const qc = useQueryClient();
  const { setFullScreen } = useWorkspaceLayout();
  const { byId: tagById } = useCentralTags();

  // Automatically close sidebar / enter full-screen composer mode
  useEffect(() => {
    setFullScreen(true);
    return () => setFullScreen(false);
  }, [setFullScreen]);

  const domainsQuery = useQuery({ queryKey: ['domains'], queryFn: () => api.listDomains() });
  const senderIdentitiesQuery = useQuery({
    queryKey: ['sender-identities'],
    queryFn: () => api.listSenderIdentities(),
  });
  const templatesQuery = useQuery({ queryKey: ['templates', false], queryFn: () => api.listTemplates(false) });
  const segmentsQuery = useQuery({ queryKey: ['segments'], queryFn: () => api.listSegments() });

  const allDomains = domainsQuery.data?.domains ?? [];
  const allIdentities = senderIdentitiesQuery.data?.senderIdentities ?? [];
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
  const verifiedSendingDomains = useMemo(
    () => allDomains.filter((d) => Boolean(d.ownershipVerifiedAt) && d.sendingEnabled && !d.isSuspended),
    [allDomains]
  );

  const [draft, setDraft] = useState<BroadcastDraftPayload>(() =>
    buildInitialDraft(initialCampaign, initialTemplate, verifiedSendingDomains[0])
  );
  const [selectedTemplateLabel, setSelectedTemplateLabel] = useState<string>(
    initialTemplate?.name || 'Text only'
  );
  const [showPreviewTextInput, setShowPreviewTextInput] = useState(
    Boolean(initialCampaign?.previewText || initialTemplate?.previewText)
  );
  const [recoveryCandidate, setRecoveryCandidate] = useState<BroadcastDraftPayload | null>(() => {
    const rec = readLocalDraftRecovery(initialCampaign?.id ?? null);
    if (!rec || !rec.dirty) return null;
    if (initialCampaign?.updatedAt && rec.serverUpdatedAt && rec.serverUpdatedAt !== initialCampaign.updatedAt) {
      return rec.draft;
    }
    return initialCampaign ? rec.draft : null;
  });

  const [activeStatus, setActiveStatus] = useState<CampaignItem['status']>(initialCampaign?.status ?? 'draft');
  const [estimateResult, setEstimateResult] = useState<{ estimate: AudienceEstimate; sample: SubscriberRecord[] } | null>(null);
  const [estimating, setEstimating] = useState(false);

  // Modals (all using global AppDialog)
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const [subjectPromptOpen, setSubjectPromptOpen] = useState(false);
  const [browseTemplatesOpen, setBrowseTemplatesOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [saveTemplateName, setSaveTemplateName] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [congratsInfo, setCongratsInfo] = useState<{ count: number; scheduledAt?: string } | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  const isLocked =
    activeStatus === 'sending' ||
    activeStatus === 'running' ||
    activeStatus === 'completed' ||
    activeStatus === 'cancelled';

  const {
    campaignId,
    saveState,
    lastSavedAt,
    saveError,
    conflictCampaign,
    scheduleAutosave,
    flushNow,
    acceptServerConflictVersion,
  } = useBroadcastDraftAutosave({
    initialCampaignId: initialCampaign?.id ?? null,
    initialUpdatedAt: initialCampaign?.updatedAt ?? initialCampaign?.createdAt ?? null,
    draft,
    isLocked,
    onCampaignIdAssigned: (newId, saved) => {
      onCampaignSaved(saved);
      setActiveStatus(saved.status);
      try {
        sessionStorage.setItem('fastconnect_active_broadcast_id', newId);
      } catch {
        // Ignore session storage errors
      }
      qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onServerSaved: (saved) => {
      setActiveStatus(saved.status);
      onCampaignSaved(saved);
      qc.invalidateQueries({ queryKey: ['campaigns'] });
    },
  });

  // Backfill first active sender identity when opening a blank composer after queries load
  useEffect(() => {
    if (!initialCampaign && !draft.senderIdentityId && availableIdentities[0]) {
      const si = availableIdentities[0];
      setDraft((prev) => ({
        ...prev,
        senderIdentityId: si.id,
        senderMigrationStatus: 'ok',
        domainId: si.domainId,
        fromName: prev.fromName || si.name,
        fromEmail: si.fromEmail,
        replyTo: prev.replyTo || si.replyToEmail || '',
      }));
    } else if (!initialCampaign && !draft.domainId && verifiedSendingDomains[0]) {
      const dom = verifiedSendingDomains[0];
      setDraft((prev) => ({
        ...prev,
        domainId: dom.id,
      }));
    }
  }, [availableIdentities, draft.domainId, draft.senderIdentityId, initialCampaign, verifiedSendingDomains]);

  const updateDraft = (updater: Partial<BroadcastDraftPayload> | ((prev: BroadcastDraftPayload) => BroadcastDraftPayload)) => {
    setDraft((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      if (!next.name.trim() && next.subject.trim()) {
        next.name = next.subject.trim();
      }
      scheduleAutosave(next);
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setEstimating(true);
      void api
        .estimateCampaignAudience(draft.audienceSpec)
        .then((res) => {
          if (active) setEstimateResult(res);
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setEstimating(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [draft.audienceSpec]);

  const selectedIdentity = allIdentities.find((si) => si.id === draft.senderIdentityId) ?? null;
  const selectedIdentityReady = Boolean(
    selectedIdentity &&
      selectedIdentity.status === 'active' &&
      selectedIdentity.verificationStatus === 'verified' &&
      selectedIdentity.domainVerified &&
      selectedIdentity.domainSendingEnabled &&
      !selectedIdentity.domainSuspended
  );

  const composeValid = Boolean(draft.subject.trim() && draft.htmlBody.trim());
  const publishReady = Boolean(composeValid && selectedIdentityReady && draft.senderMigrationStatus !== 'needs_review');

  const currentStep: 1 | 2 = draft.wizardStep >= 2 ? 2 : 1;

  const handleBack = async () => {
    if (saveState === 'unsaved' || saveState === 'offline' || saveState === 'saving') {
      await flushNow(false);
    }
    try {
      sessionStorage.removeItem('fastconnect_active_broadcast_id');
    } catch {
      // ignore
    }
    onBack();
  };

  const handleComposeContinue = () => {
    const sub = draft.subject.trim();
    if (!sub || sub.toLowerCase() === 'new broadcast' || sub.toLowerCase() === 'untitled broadcast') {
      setSubjectPromptOpen(true);
      return;
    }
    updateDraft({ wizardStep: 2 });
  };

  const handleSendTest = async () => {
    if (!testEmail.trim()) {
      toast.error('Enter a test recipient email address');
      return;
    }
    if (!selectedIdentityReady) {
      toast.error('Select an active, verified sender identity first');
      return;
    }
    setSendingTest(true);
    try {
      const saved = await flushNow(false);
      const idToTest = saved?.id ?? campaignId;
      if (!idToTest) {
        toast.error('Save draft before sending a test email');
        return;
      }
      await api.sendCampaignTest(idToTest, testEmail.trim());
      toast.success(`Test email queued for ${testEmail.trim()}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test send failed');
    } finally {
      setSendingTest(false);
    }
  };

  const saveAsTemplateMutation = useMutation({
    mutationFn: () =>
      api.createTemplate({
        name: saveTemplateName.trim(),
        category: 'newsletter',
        subject: draft.subject || 'New Broadcast',
        ...(draft.previewText ? { previewText: draft.previewText } : {}),
        htmlBody: draft.htmlBody,
        textBody: draft.textBody,
        ...(draft.blocks.length > 0 ? { blocksJson: draft.blocks } : {}),
      }),
    onSuccess: (res) => {
      toast.success(`Saved template "${res.template.name}"`);
      setSelectedTemplateLabel(res.template.name);
      updateDraft({ templateId: res.template.id });
      setSaveTemplateOpen(false);
      setSaveTemplateName('');
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to save template'),
  });

  const scheduleOrSendMutation = useMutation({
    mutationFn: async (mode: 'now' | 'schedule') => {
      if (submittingAction) throw new Error('Submission already in progress');
      setSubmittingAction(true);
      try {
        if (mode === 'schedule' && !draft.scheduledLocal) {
          throw new Error('Pick a scheduled date & time before scheduling');
        }
        const saved = await flushNow(false);
        const id = saved?.id ?? campaignId;
        if (!id) throw new Error('Unable to save campaign draft before dispatch');

        if (mode === 'schedule') {
          const scheduledIso = new Date(draft.scheduledLocal).toISOString();
          const res = await api.updateCampaign(id, { scheduledAt: scheduledIso, status: 'scheduled' });
          clearLocalDraftRecovery(id);
          return { mode, campaign: res.campaign, count: res.campaign.targetCount };
        }
        const res = await api.transitionCampaign(id, 'start');
        clearLocalDraftRecovery(id);
        return {
          mode,
          campaign: res.campaign,
          count: res.dispatchedCount ?? estimateResult?.estimate.eligibleCount ?? res.campaign.targetCount,
        };
      } finally {
        setSubmittingAction(false);
      }
    },
    onSuccess: (res) => {
      setReviewOpen(false);
      setActiveStatus(res.campaign.status);
      onCampaignSaved(res.campaign);
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      setCongratsInfo({
        count: res.count,
        ...(res.mode === 'schedule' && res.campaign.scheduledAt ? { scheduledAt: res.campaign.scheduledAt } : {}),
      });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Action failed'),
  });

  const segments = segmentsQuery.data?.segments ?? [];
  const templates = templatesQuery.data?.templates ?? [];

  const toggleIdInSpec = (
    field: 'includeTagIds' | 'excludeTagIds' | 'includeSegmentIds' | 'excludeSegmentIds',
    nextIds: string[]
  ) => {
    updateDraft((prev) => ({
      ...prev,
      audienceSpec: {
        ...prev.audienceSpec,
        [field]: nextIds,
      },
    }));
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-surface)] text-[var(--color-text)]">
      {/* Top Kit Full-Screen Header */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => void handleBack()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
            aria-label="Back to Broadcasts"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="truncate text-base font-semibold text-[var(--color-text)]">
            {draft.subject.trim() || 'New Broadcast'}
          </span>
          <Badge tone={STATUS_BADGE[activeStatus]}>{activeStatus}</Badge>
        </div>

        {/* Right Breadcrumb: Draft > Publish */}
        <div className="flex items-center gap-2.5 text-sm">
          <button
            type="button"
            onClick={() => updateDraft({ wizardStep: 1 })}
            className={`inline-flex items-center gap-1.5 cursor-pointer ${
              currentStep === 1
                ? 'font-semibold text-[var(--color-text)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                currentStep === 1 ? 'bg-[var(--color-text)]' : 'bg-emerald-500'
              }`}
            />
            Draft
          </button>
          <ChevronRight className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
          <button
            type="button"
            onClick={() => updateDraft({ wizardStep: 2 })}
            className={`inline-flex items-center gap-1.5 cursor-pointer ${
              currentStep === 2
                ? 'font-semibold text-[var(--color-text)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                currentStep === 2 ? 'bg-[var(--color-text)]' : 'bg-[var(--color-border-strong)]'
              }`}
            />
            Publish
          </button>
        </div>
      </header>

      {/* Banners (Recovery / Conflict / Locked) */}
      <div className="mx-auto w-full max-w-6xl space-y-3 px-5 pt-4 empty:hidden">
        {recoveryCandidate && !isLocked && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Unsaved local draft edits were recovered from this browser. Restore them?</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  clearLocalDraftRecovery(campaignId);
                  setRecoveryCandidate(null);
                }}
              >
                Discard
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setDraft(recoveryCandidate);
                  setRecoveryCandidate(null);
                  scheduleAutosave(recoveryCandidate);
                  toast.success('Restored local draft');
                }}
              >
                Restore Edits
              </Button>
            </div>
          </div>
        )}

        {conflictCampaign && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-danger)]/50 bg-[var(--color-danger)]/10 px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-[var(--color-danger)]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Newer edits exist on the server (updated {new Date(conflictCampaign.updatedAt ?? conflictCampaign.createdAt).toLocaleString()}).
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  acceptServerConflictVersion(conflictCampaign);
                  setDraft(buildInitialDraft(conflictCampaign, null));
                }}
              >
                Load Server Version
              </Button>
              <Button size="sm" variant="danger" onClick={() => void flushNow(true)}>
                Overwrite Server
              </Button>
            </div>
          </div>
        )}

        {isLocked && (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
            This broadcast is currently <strong>{activeStatus}</strong> and locked from further edits.
          </div>
        )}
      </div>

      {/* Main Step Body */}
      <div className="flex-1 px-5 py-6 sm:px-7 lg:px-8">
        {currentStep === 1 ? (
          /* STEP 1: CLEAN TWO-COLUMN COMPOSE CANVAS (MATCHING KIT SCREENSHOT) */
          <div className="mx-auto grid max-w-[1480px] gap-6 lg:grid-cols-[1fr_340px]">
            {/* Left Main Canvas */}
            <div className="space-y-5">
              <Card className="p-5 sm:p-6 space-y-3.5">
                <div>
                  <label className="mb-1.5 block fc-label text-[var(--color-text-muted)]">
                    Subject Line
                  </label>
                  <Input
                    id="broadcast-subject-input"
                    value={draft.subject}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateDraft({
                        subject: val,
                        name: val.trim() || 'New Broadcast',
                      });
                    }}
                    placeholder="Write your email subject line..."
                    className="h-11 text-[15px] font-medium"
                  />
                </div>

                {showPreviewTextInput ? (
                  <div>
                    <label className="mb-1.5 block fc-label text-[var(--color-text-muted)]">
                      Preview Text
                    </label>
                    <Input
                      value={draft.previewText}
                      onChange={(e) => updateDraft({ previewText: e.target.value })}
                      placeholder="Short inbox snippet shown next to subject line..."
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowPreviewTextInput(true)}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" /> Add preview text
                  </button>
                )}
              </Card>

              <VisualEmailEditor
                hideHeaderFields
                subject={draft.subject}
                previewText={draft.previewText}
                blocks={draft.blocks}
                htmlBody={draft.htmlBody}
                textBody={draft.textBody}
                onChange={(patch) => {
                  updateDraft({
                    ...(patch.subject !== undefined ? { subject: patch.subject } : {}),
                    ...(patch.previewText !== undefined ? { previewText: patch.previewText } : {}),
                    ...(patch.blocks !== undefined ? { blocks: patch.blocks } : {}),
                    ...(patch.htmlBody !== undefined ? { htmlBody: patch.htmlBody } : {}),
                    ...(patch.textBody !== undefined ? { textBody: patch.textBody } : {}),
                  });
                }}
              />
            </div>

            {/* Right Clean Inspector Sidebar (Email -> Template + Sender) */}
            <div className="space-y-4">
              <Card className="p-5 space-y-4">
                <div className="border-b border-[var(--color-border)] pb-3 fc-card-title text-[var(--color-text)]">
                  Email
                </div>

                {/* Template Picker Widget */}
                <div className="space-y-2.5">
                  <div className="fc-label text-[var(--color-text-muted)]">Template</div>
                  <div className="flex items-start gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3">
                    <div className="w-20 shrink-0">
                      <TemplateThumbnail
                        htmlBody={draft.htmlBody || '<p></p>'}
                        title="Selected template thumbnail"
                        heightClass="h-24"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="truncate text-[13px] font-semibold text-[var(--color-text)]">
                        {selectedTemplateLabel}
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="w-full"
                        onClick={() => setBrowseTemplatesOpen(true)}
                      >
                        Browse templates
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="w-full"
                        onClick={() => {
                          setSaveTemplateName(draft.subject.trim() || 'Custom Template');
                          setSaveTemplateOpen(true);
                        }}
                      >
                        Save template
                      </Button>
                    </div>
                  </div>
                </div>

                {/* From Sender Identity */}
                <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
                  <SenderIdentitySelector
                    senderIdentityId={draft.senderIdentityId || null}
                    legacyFromEmail={draft.fromEmail || null}
                    legacyMigrationStatus={draft.senderMigrationStatus}
                    onSelect={(identity) => {
                      if (!identity) {
                        updateDraft({
                          senderIdentityId: '',
                          fromEmail: '',
                        });
                        return;
                      }
                      updateDraft({
                        senderIdentityId: identity.id,
                        senderMigrationStatus: 'ok',
                        domainId: identity.domainId,
                        fromName: identity.name,
                        fromEmail: identity.fromEmail,
                        replyTo: identity.replyToEmail ?? '',
                      });
                    }}
                  />
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                      From Name
                    </label>
                    <Input
                      value={draft.fromName}
                      onChange={(e) => updateDraft({ fromName: e.target.value })}
                      placeholder={selectedIdentity?.name || 'FastConnect Sender'}
                      disabled={!draft.senderIdentityId}
                    />
                  </div>
                </div>
              </Card>
            </div>
          </div>
        ) : (
          /* STEP 2: PUBLISH BROADCAST (SEND EMAIL ONLY — MATCHING SCREENSHOTS) */
          <div className="mx-auto max-w-3xl space-y-6 py-2">
            <div className="text-center">
              <h2 className="fc-page-title text-[var(--color-text)]">
                Publish Broadcast
              </h2>
              <p className="mt-1.5 text-[15px] text-[var(--color-text-muted)]">
                Review sender identity and choose who should receive this email
              </p>
            </div>

            <Card className="overflow-hidden">
              {/* Single Option Header: Send email */}
              <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-5 py-3.5">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--color-text)]">
                  <Mail className="h-4 w-4 text-[var(--color-brand)]" />
                  <span>Send email</span>
                </div>
                <span className="flex h-5 w-5 items-center justify-center rounded bg-[var(--color-accent)] text-[var(--color-accent-fg)]">
                  <Check className="h-3.5 w-3.5" />
                </span>
              </div>

              <div className="space-y-5 p-5">
                <div>
                  <div className="text-xs font-medium text-[var(--color-text-muted)]">Subject</div>
                  <div className="mt-1 text-sm font-semibold text-[var(--color-text)]">
                    {draft.subject || '(No subject)'}
                  </div>
                </div>

                {/* From Address */}
                <div>
                  <SenderIdentitySelector
                    senderIdentityId={draft.senderIdentityId || null}
                    legacyFromEmail={draft.fromEmail || null}
                    legacyMigrationStatus={draft.senderMigrationStatus}
                    onSelect={(identity) => {
                      if (!identity) {
                        updateDraft({
                          senderIdentityId: '',
                          fromEmail: '',
                        });
                        return;
                      }
                      updateDraft({
                        senderIdentityId: identity.id,
                        senderMigrationStatus: 'ok',
                        domainId: identity.domainId,
                        fromName: identity.name,
                        fromEmail: identity.fromEmail,
                        replyTo: identity.replyToEmail ?? '',
                      });
                    }}
                  />
                </div>

                {/* Subscribers Filter Box */}
                <div className="space-y-3 border-t border-[var(--color-border)] pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-[var(--color-text)]">
                        Who would you like to send this to?
                      </div>
                      <div className="text-xs text-[var(--color-text-muted)]">
                        Select your subscribers
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text)]">
                      {estimating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-text-muted)]" />
                      ) : (
                        <Users className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                      )}
                      {estimateResult?.estimate.eligibleCount ?? 0} subscribers
                    </span>
                  </div>

                  <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant={draft.audienceSpec.mode === 'all' ? 'primary' : 'secondary'}
                        onClick={() => updateDraft({ audienceSpec: { ...draft.audienceSpec, mode: 'all' } })}
                      >
                        All Subscribers
                      </Button>
                      <Button
                        size="sm"
                        variant={draft.audienceSpec.mode === 'filtered' ? 'primary' : 'secondary'}
                        onClick={() => updateDraft({ audienceSpec: { ...draft.audienceSpec, mode: 'filtered' } })}
                      >
                        Filter by Tags / Segments
                      </Button>
                      <button
                        type="button"
                        onClick={() => {
                          setEstimating(true);
                          void api
                            .estimateCampaignAudience(draft.audienceSpec)
                            .then((res) => setEstimateResult(res))
                            .finally(() => setEstimating(false));
                        }}
                        className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${estimating ? 'animate-spin' : ''}`} />
                        Refresh count
                      </button>
                    </div>

                    {draft.audienceSpec.mode === 'filtered' && (
                      <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
                        <div>
                          <div className="mb-1.5 text-xs font-medium text-[var(--color-text)]">
                            Include Tags
                          </div>
                          <TagMultiSelect
                            selectedTagIds={draft.audienceSpec.includeTagIds ?? []}
                            onChange={(ids) => toggleIdInSpec('includeTagIds', ids)}
                          />
                        </div>
                        {segments.length > 0 && (
                          <div>
                            <div className="mb-1.5 text-xs font-medium text-[var(--color-text)]">
                              Include Dynamic Segments
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {segments.map((s) => {
                                const active = (draft.audienceSpec.includeSegmentIds ?? []).includes(s.id);
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() =>
                                      toggleIdInSpec(
                                        'includeSegmentIds',
                                        active
                                          ? (draft.audienceSpec.includeSegmentIds ?? []).filter((x) => x !== s.id)
                                          : [...(draft.audienceSpec.includeSegmentIds ?? []), s.id]
                                      )
                                    }
                                    className={`rounded-full border px-2.5 py-1 text-xs cursor-pointer ${
                                      active
                                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)] text-[var(--color-brand)] font-medium'
                                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                                    }`}
                                  >
                                    {s.name} ({s.subscriberCount ?? 0})
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="mb-1.5 text-xs font-medium text-[var(--color-text)]">
                            Exclude Tags
                          </div>
                          <TagMultiSelect
                            tone="danger"
                            prefix="Exclude"
                            selectedTagIds={draft.audienceSpec.excludeTagIds ?? []}
                            onChange={(ids) => toggleIdInSpec('excludeTagIds', ids)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Delivery Timing (Now vs Schedule) */}
                <div className="space-y-3 border-t border-[var(--color-border)] pt-4">
                  <div className="text-xs font-medium text-[var(--color-text-muted)]">
                    When should this email go out?
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={draft.deliveryChoice === 'now' ? 'primary' : 'secondary'}
                      onClick={() => updateDraft({ deliveryChoice: 'now' })}
                    >
                      <Send className="h-3.5 w-3.5" /> Send now
                    </Button>
                    <Button
                      size="sm"
                      variant={draft.deliveryChoice === 'schedule' ? 'primary' : 'secondary'}
                      onClick={() => updateDraft({ deliveryChoice: 'schedule' })}
                    >
                      <Calendar className="h-3.5 w-3.5" /> Schedule for later
                    </Button>
                  </div>

                  {draft.deliveryChoice === 'schedule' && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                          Date &amp; Time
                        </label>
                        <input
                          type="datetime-local"
                          value={draft.scheduledLocal}
                          onChange={(e) => updateDraft({ scheduledLocal: e.target.value })}
                          className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text)]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--color-text)]">
                          Timezone
                        </label>
                        <select
                          value={draft.timezone}
                          onChange={(e) => updateDraft({ timezone: e.target.value })}
                          className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text)]"
                        >
                          {!COMMON_TIMEZONES.includes(draft.timezone) && (
                            <option value={draft.timezone}>{draft.timezone}</option>
                          )}
                          {COMMON_TIMEZONES.map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>

      {/* Bottom Sticky Action Footer Bar (Matching Kit Screenshots) */}
      <footer className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3">
        <div className="flex items-center gap-2">
          {currentStep === 2 && (
            <Button variant="secondary" size="sm" onClick={() => updateDraft({ wizardStep: 1 })}>
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setPreviewOpen(true)}>
            <Eye className="h-3.5 w-3.5" /> Preview
          </Button>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
            {saveState === 'saving' && (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-brand)]" />
                <span>Saving...</span>
              </>
            )}
            {saveState === 'saved' && (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                <span>Saved {lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString() : ''}</span>
              </>
            )}
            {saveState === 'unsaved' && (
              <>
                <Clock className="h-3.5 w-3.5 text-amber-500" />
                <span>Unsaved</span>
              </>
            )}
            {saveState === 'offline' && (
              <>
                <CloudOff className="h-3.5 w-3.5 text-amber-500" />
                <span>Offline</span>
              </>
            )}
            {saveState === 'error' && (
              <button
                type="button"
                onClick={() => void flushNow(false)}
                className="inline-flex items-center gap-1 text-[var(--color-danger)] underline cursor-pointer"
              >
                <AlertCircle className="h-3.5 w-3.5" /> {saveError || 'Retry save'}
              </button>
            )}
          </div>

          {currentStep === 1 ? (
            <Button
              size="md"
              disabled={!composeValid || isLocked}
              onClick={handleComposeContinue}
            >
              Continue <ChevronRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              size="md"
              disabled={!publishReady || isLocked}
              onClick={() => {
                if (draft.deliveryChoice === 'schedule' && !draft.scheduledLocal) {
                  toast.error('Select a scheduled date and time first');
                  return;
                }
                setReviewOpen(true);
              }}
            >
              Continue <ChevronRight className="h-4 w-4" />
            </Button>
          )}
        </div>
      </footer>

      {/* GLOBAL POPUP 1: Subject Line Reminder */}
      <AppDialog open={subjectPromptOpen} onOpenChange={setSubjectPromptOpen} maxWidthClass="max-w-md">
        <div className="space-y-5">
          <p className="text-base font-medium text-[var(--color-text)]">
            The subject line for this broadcast is still &ldquo;{draft.subject.trim() || 'New Broadcast'}&rdquo;
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              onClick={() => {
                setSubjectPromptOpen(false);
                setTimeout(() => document.getElementById('broadcast-subject-input')?.focus(), 50);
              }}
            >
              Change Subject
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setSubjectPromptOpen(false);
                updateDraft({ wizardStep: 2 });
              }}
            >
              Continue anyway
            </Button>
          </div>
        </div>
      </AppDialog>

      {/* GLOBAL POPUP 2: Email Preview & Send Test */}
      <AppDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Email Preview"
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
            <div className="min-w-0 text-xs">
              <div className="font-semibold text-[var(--color-text)] truncate">
                Subject: {draft.subject || '(none)'}
              </div>
              <div className="text-[var(--color-text-muted)] truncate">
                From: {draft.fromName ? `${draft.fromName} <${draft.fromEmail}>` : draft.fromEmail || '(select sender identity)'}
              </div>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-0.5">
              <button
                type="button"
                onClick={() => setPreviewViewport('desktop')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer ${
                  previewViewport === 'desktop'
                    ? 'bg-[var(--color-surface)] font-medium text-[var(--color-text)] shadow-xs'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport('mobile')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer ${
                  previewViewport === 'mobile'
                    ? 'bg-[var(--color-surface)] font-medium text-[var(--color-text)] shadow-xs'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> Mobile
              </button>
            </div>
          </div>

          <div className="flex justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-4">
            <iframe
              title="Broadcast Live Preview"
              sandbox=""
              srcDoc={sanitizePreviewHtml(draft.htmlBody)}
              style={{
                width: previewViewport === 'mobile' ? '375px' : '100%',
                height: '380px',
                border: '1px solid #e4e4e7',
                borderRadius: '8px',
                background: '#ffffff',
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <Input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="Send test email to..."
                className="max-w-xs"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={sendingTest || !selectedIdentityReady}
                onClick={() => void handleSendTest()}
              >
                <Send className="h-3.5 w-3.5" /> {sendingTest ? 'Sending...' : 'Send Test'}
              </Button>
            </div>
            <Button onClick={() => setPreviewOpen(false)}>Done</Button>
          </div>
        </div>
      </AppDialog>

      {/* GLOBAL POPUP 3: Browse Templates Switcher */}
      <AppDialog
        open={browseTemplatesOpen}
        onOpenChange={setBrowseTemplatesOpen}
        title="Choose Email Template"
        maxWidthClass="max-w-4xl"
      >
        <div className="max-h-[70vh] overflow-y-auto pr-1 space-y-5">
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Starter Templates
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {BUILT_IN_STARTER_TEMPLATES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    updateDraft({
                      templateId: '',
                      blocks: st.blocks,
                      htmlBody: st.htmlBody,
                      textBody: st.textBody,
                    });
                    setSelectedTemplateLabel(st.name);
                    setBrowseTemplatesOpen(false);
                    toast.success(`Applied "${st.name}" template`);
                  }}
                  className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 text-left transition-colors hover:border-[var(--color-brand)] cursor-pointer"
                >
                  <TemplateThumbnail htmlBody={st.htmlBody} title={st.name} heightClass="h-32" />
                  <div className="mt-2 truncate text-xs font-semibold text-[var(--color-text)]">{st.name}</div>
                </button>
              ))}
            </div>
          </div>

          {templates.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Your Saved Templates
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {templates.map((t) => {
                  const ver =
                    t.versions.find((v) => v.versionNumber === t.activeVersion) ??
                    t.versions[t.versions.length - 1];
                  if (!ver) return null;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        updateDraft({
                          templateId: t.id,
                          blocks: ver.blocksJson ?? [],
                          htmlBody: ver.htmlBody,
                          textBody: ver.textBody,
                        });
                        setSelectedTemplateLabel(t.name);
                        setBrowseTemplatesOpen(false);
                        toast.success(`Applied "${t.name}" template`);
                      }}
                      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 text-left transition-colors hover:border-[var(--color-brand)] cursor-pointer"
                    >
                      <TemplateThumbnail htmlBody={ver.htmlBody} title={t.name} heightClass="h-32" />
                      <div className="mt-2 truncate text-xs font-semibold text-[var(--color-text)]">{t.name}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </AppDialog>

      {/* GLOBAL POPUP 4: Save Current Design as Template */}
      <AppDialog open={saveTemplateOpen} onOpenChange={setSaveTemplateOpen} title="Save as Template" maxWidthClass="max-w-md">
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--color-text-muted)]">
              Template Name
            </label>
            <Input
              value={saveTemplateName}
              onChange={(e) => setSaveTemplateName(e.target.value)}
              placeholder="e.g. Monthly Newsletter"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSaveTemplateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!saveTemplateName.trim() || saveAsTemplateMutation.isPending}
              onClick={() => saveAsTemplateMutation.mutate()}
            >
              {saveAsTemplateMutation.isPending ? 'Saving...' : 'Save Template'}
            </Button>
          </div>
        </div>
      </AppDialog>

      {/* GLOBAL POPUP 5: Review Broadcast (Matching Screenshot) */}
      <AppDialog open={reviewOpen} onOpenChange={setReviewOpen} maxWidthClass="max-w-md">
        <div className="space-y-5">
          <div className="text-center">
            <h3 className="text-xl font-bold text-[var(--color-text)]">Review Broadcast</h3>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Your broadcast is ready to be published. Review the details below.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-[var(--color-border)] p-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
              <Mail className="h-4 w-4 text-[var(--color-text-muted)]" />
              <span>Email</span>
            </div>

            <div>
              <div className="font-semibold text-[var(--color-text)]">Subject line</div>
              <div className="mt-0.5 text-[var(--color-text-muted)]">{draft.subject || '(none)'}</div>
            </div>

            <div>
              <div className="font-semibold text-[var(--color-text)]">Sending from</div>
              <div className="mt-0.5 text-[var(--color-text-muted)]">
                {draft.fromName ? `${draft.fromName} <${draft.fromEmail}>` : draft.fromEmail}
              </div>
            </div>

            <div>
              <div className="font-semibold text-[var(--color-text)]">Sending to</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge tone="neutral">
                  {draft.audienceSpec.mode === 'all'
                    ? 'All Subscribers'
                    : `${(draft.audienceSpec.includeTagIds ?? [])
                        .map((id) => tagById.get(id)?.name ?? id)
                        .join(', ') || 'Filtered Subscribers'}`}
                </Badge>
              </div>
              <div className="mt-1 text-[var(--color-text-muted)]">
                {estimateResult?.estimate.eligibleCount ?? 0} subscriber(s)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] px-4 py-3 text-xs font-medium text-[var(--color-text)]">
            <Clock className="h-4 w-4 text-[var(--color-text-muted)]" />
            <span>
              {draft.deliveryChoice === 'schedule' && draft.scheduledLocal
                ? `Scheduled for ${new Date(draft.scheduledLocal).toLocaleString()} (${draft.timezone})`
                : 'Sending now'}
            </span>
          </div>

          <div className="space-y-2">
            <Button
              className="w-full"
              disabled={submittingAction || scheduleOrSendMutation.isPending}
              onClick={() => scheduleOrSendMutation.mutate(draft.deliveryChoice === 'schedule' ? 'schedule' : 'now')}
            >
              <Send className="h-4 w-4" />
              {submittingAction
                ? 'Sending...'
                : draft.deliveryChoice === 'schedule'
                  ? 'Schedule email'
                  : 'Send email'}
            </Button>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => setReviewOpen(false)}
            >
              Go back to edit
            </Button>
          </div>
        </div>
      </AppDialog>

      {/* GLOBAL POPUP 6: CONGRATS! (Matching Screenshot) */}
      <AppDialog
        open={Boolean(congratsInfo)}
        onOpenChange={(open) => {
          if (!open) {
            setCongratsInfo(null);
            onBack();
          }
        }}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 py-2 text-center">
          <h3 className="text-3xl font-extrabold tracking-tight text-[var(--color-text)]">
            CONGRATS
          </h3>
          <p className="text-sm text-[var(--color-text)]">
            {congratsInfo?.scheduledAt
              ? `Your broadcast has been scheduled for ${new Date(congratsInfo.scheduledAt).toLocaleString()}.`
              : `Your broadcast has been queued for ${congratsInfo?.count ?? 0} subscriber(s).`}
          </p>
          <div className="pt-2">
            <Button
              className="w-full"
              onClick={() => {
                setCongratsInfo(null);
                onBack();
              }}
            >
              Done
            </Button>
          </div>
        </div>
      </AppDialog>
    </div>
  );
}
