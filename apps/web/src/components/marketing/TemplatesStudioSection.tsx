import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppDialog, Badge, Button, Card, Input, Skeleton } from '@mail/ui';
import type { EmailTemplateBlock } from '@mail/shared-types';
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, type TemplateItem } from '../../lib/api.js';
import { useWorkspaceLayout } from '../../lib/workspaceLayout.js';
import {
  BUILT_IN_STARTER_TEMPLATES,
  type StarterTemplateDef,
} from './starterTemplates.js';
import { TemplateThumbnail } from './TemplateThumbnail.js';
import {
  compileClientBlocks,
  DEFAULT_TEMPLATE_BLOCKS,
  VisualEmailEditor,
} from './VisualEmailEditor.js';

export interface SelectedBroadcastTemplatePayload {
  templateId?: string;
  name: string;
  subject: string;
  previewText: string;
  blocks: EmailTemplateBlock[];
  htmlBody: string;
  textBody: string;
}

function getActiveVersion(tpl: TemplateItem) {
  return (
    tpl.versions.find((v) => v.versionNumber === tpl.activeVersion) ??
    tpl.versions[tpl.versions.length - 1] ?? {
      versionNumber: tpl.activeVersion ?? 1,
      subject: '',
      previewText: '',
      htmlBody: '',
      textBody: '',
      blocksJson: [],
      createdAt: tpl.createdAt,
    }
  );
}

export function TemplatesStudioSection({
  onBackToBroadcasts,
  onUseTemplateInBroadcast,
}: {
  onBackToBroadcasts?: () => void;
  onUseTemplateInBroadcast?: (tpl: SelectedBroadcastTemplatePayload) => void;
}) {
  const qc = useQueryClient();
  const { setFullScreen } = useWorkspaceLayout();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [search, setSearch] = useState('');

  // Full-screen Template Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'newsletter' | 'onboarding' | 'product' | 'transactional' | 'custom'>('newsletter');
  const [description, setDescription] = useState('');
  const [subject, setSubject] = useState('A quick update, {{firstName | fallback: "there"}}');
  const [previewText, setPreviewText] = useState('');
  const [blocks, setBlocks] = useState<EmailTemplateBlock[]>(DEFAULT_TEMPLATE_BLOCKS);
  const [htmlBody, setHtmlBody] = useState(() => compileClientBlocks(DEFAULT_TEMPLATE_BLOCKS).htmlBody);
  const [textBody, setTextBody] = useState(() => compileClientBlocks(DEFAULT_TEMPLATE_BLOCKS).textBody);

  const [deleteTarget, setDeleteTarget] = useState<TemplateItem | null>(null);

  useEffect(() => {
    setFullScreen(editorOpen);
    return () => setFullScreen(false);
  }, [editorOpen, setFullScreen]);

  const templatesQuery = useQuery({
    queryKey: ['templates', includeArchived],
    queryFn: () => api.listTemplates(includeArchived),
  });

  const openNewTemplate = () => {
    setEditingId(null);
    setName('');
    setCategory('newsletter');
    setDescription('');
    setSubject('A quick update, {{firstName | fallback: "there"}}');
    setPreviewText('');
    setBlocks(DEFAULT_TEMPLATE_BLOCKS);
    const compiled = compileClientBlocks(DEFAULT_TEMPLATE_BLOCKS);
    setHtmlBody(compiled.htmlBody);
    setTextBody(compiled.textBody);
    setEditorOpen(true);
  };

  const openStarterForCustomize = (starter: StarterTemplateDef) => {
    setEditingId(null);
    setName(`${starter.name} (Custom)`);
    setCategory(starter.category);
    setDescription(starter.description);
    setSubject(starter.subject);
    setPreviewText(starter.previewText);
    setBlocks(starter.blocks);
    setHtmlBody(starter.htmlBody);
    setTextBody(starter.textBody);
    setEditorOpen(true);
  };

  const openEditTemplate = (tpl: TemplateItem) => {
    const ver = getActiveVersion(tpl);
    setEditingId(tpl.id);
    setName(tpl.name);
    const cat = tpl.category as 'newsletter' | 'onboarding' | 'product' | 'transactional' | 'custom';
    setCategory(['newsletter', 'onboarding', 'product', 'transactional', 'custom'].includes(cat) ? cat : 'newsletter');
    setDescription(tpl.description ?? '');
    setSubject(ver.subject);
    setPreviewText(ver.previewText ?? '');
    setBlocks(ver.blocksJson ?? []);
    setHtmlBody(ver.htmlBody);
    setTextBody(ver.textBody);
    setEditorOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editingId) {
        return api.updateTemplate(editingId, {
          name: name.trim(),
          category,
          description,
          subject,
          previewText,
          htmlBody,
          textBody,
          blocksJson: blocks,
        });
      }
      return api.createTemplate({
        name: name.trim(),
        category,
        ...(description ? { description } : {}),
        subject,
        ...(previewText ? { previewText } : {}),
        htmlBody,
        textBody,
        ...(blocks.length > 0 ? { blocksJson: blocks } : {}),
      });
    },
    onSuccess: (res) => {
      toast.success(editingId ? 'Template updated (new version saved)' : 'Template created');
      setEditingId(res.template.id);
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to save template'),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => api.duplicateTemplate(id),
    onSuccess: () => {
      toast.success('Template duplicated');
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Duplicate failed'),
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => api.updateTemplate(id, { archived }),
    onSuccess: (_res, vars) => {
      toast.success(vars.archived ? 'Template archived' : 'Template restored');
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Archive toggle failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteTemplate(id),
    onSuccess: () => {
      toast.success('Template deleted');
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Delete failed'),
  });

  const templates = (templatesQuery.data?.templates ?? []).filter((t) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const ver = getActiveVersion(t);
    return (
      t.name.toLowerCase().includes(q) ||
      ver.subject.toLowerCase().includes(q) ||
      (t.category ?? '').toLowerCase().includes(q)
    );
  });

  const filteredStarters = BUILT_IN_STARTER_TEMPLATES.filter((st) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      st.name.toLowerCase().includes(q) ||
      st.description.toLowerCase().includes(q) ||
      st.category.toLowerCase().includes(q)
    );
  });

  if (editorOpen) {
    return (
      <div className="flex min-h-screen flex-col bg-[var(--color-surface)]">
        {/* Top Kit-style Full-Screen Template Editor Header */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
              aria-label="Back to Email templates"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Untitled Template"
              className="border-b border-transparent bg-transparent text-base font-semibold text-[var(--color-text)] focus:border-[var(--color-brand)] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2.5">
            {editingId && (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                Saved
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={!name.trim() || !subject.trim() || !htmlBody.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? 'Saving...' : 'Save template'}
            </Button>
            {onUseTemplateInBroadcast && (
              <Button
                size="sm"
                disabled={!htmlBody.trim()}
                onClick={() => {
                  setEditorOpen(false);
                  onUseTemplateInBroadcast({
                    ...(editingId ? { templateId: editingId } : {}),
                    name: name.trim() || 'Custom Template',
                    subject: subject.trim() || 'New Broadcast',
                    previewText,
                    blocks,
                    htmlBody,
                    textBody,
                  });
                }}
              >
                Create a broadcast
              </Button>
            )}
          </div>
        </header>

        {/* Two-Column Template Editor Workspace */}
        <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 p-6 lg:grid-cols-[1fr_300px]">
          <div>
            <VisualEmailEditor
              subject={subject}
              previewText={previewText}
              blocks={blocks}
              htmlBody={htmlBody}
              textBody={textBody}
              onChange={(patch) => {
                if (patch.subject !== undefined) setSubject(patch.subject);
                if (patch.previewText !== undefined) setPreviewText(patch.previewText);
                if (patch.blocks !== undefined) setBlocks(patch.blocks);
                if (patch.htmlBody !== undefined) setHtmlBody(patch.htmlBody);
                if (patch.textBody !== undefined) setTextBody(patch.textBody);
              }}
            />
          </div>

          <div className="space-y-4">
            <Card className="p-4 space-y-4">
              <div className="border-b border-[var(--color-border)] pb-2.5 text-sm font-semibold text-[var(--color-text)]">
                Template
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  Template Name
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Weekly Dispatch"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(
                      e.target.value as 'newsletter' | 'onboarding' | 'product' | 'transactional' | 'custom'
                    )
                  }
                  className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text)]"
                >
                  <option value="newsletter">Newsletter</option>
                  <option value="onboarding">Onboarding</option>
                  <option value="product">Product Update</option>
                  <option value="transactional">Transactional</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  Notes / Description
                </label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Internal description (optional)"
                />
              </div>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb + New Template CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          {onBackToBroadcasts && (
            <>
              <button
                type="button"
                onClick={onBackToBroadcasts}
                className="font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
              >
                Broadcasts
              </button>
              <span className="text-[var(--color-text-muted)]">/</span>
            </>
          )}
          <span className="font-semibold text-[var(--color-text)]">Email templates</span>
        </div>

        <Button onClick={openNewTemplate}>
          <Plus className="h-4 w-4" /> New email template
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--color-text-muted)]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="pl-8"
          />
        </div>
        <Button
          size="sm"
          variant={includeArchived ? 'primary' : 'secondary'}
          onClick={() => setIncludeArchived((v) => !v)}
        >
          <Archive className="h-3.5 w-3.5" />
          {includeArchived ? 'Showing Archived' : 'Show Archived'}
        </Button>
      </div>

      {/* Built-in Starter Templates */}
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Starter Templates
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {filteredStarters.map((st) => (
            <Card key={st.id} className="flex flex-col justify-between p-3.5 space-y-3 hover:border-[var(--color-border-strong)] transition-colors">
              <div className="space-y-3">
                <TemplateThumbnail htmlBody={st.htmlBody} title={`${st.name} preview`} heightClass="h-44" />
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--color-text)] truncate">{st.name}</h3>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <Badge tone="brand">{st.badge}</Badge>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 border-t border-[var(--color-border)] pt-2.5">
                {onUseTemplateInBroadcast && (
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() =>
                      onUseTemplateInBroadcast({
                        name: st.name,
                        subject: st.subject,
                        previewText: st.previewText,
                        blocks: st.blocks,
                        htmlBody: st.htmlBody,
                        textBody: st.textBody,
                      })
                    }
                  >
                    <Send className="h-3 w-3" /> Use
                  </Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => openStarterForCustomize(st)}>
                  <Pencil className="h-3 w-3" /> Customize
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* User Saved Custom Templates */}
      <div className="space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Your Saved Templates ({templates.length})
        </div>

        {templatesQuery.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : templates.length === 0 ? (
          <Card className="p-6 text-center text-xs text-[var(--color-text-muted)]">
            No custom templates saved yet. Click <strong>Customize</strong> on any starter template or <strong>New email template</strong> above to save your own reusable designs.
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {templates.map((tpl) => {
              const ver = getActiveVersion(tpl);
              const isArchived = Boolean(tpl.archivedAt);
              return (
                <Card key={tpl.id} className="flex flex-col justify-between p-3.5 space-y-3">
                  <div className="space-y-3">
                    <TemplateThumbnail
                      htmlBody={ver.htmlBody || '<p></p>'}
                      title={`${tpl.name} preview`}
                      heightClass="h-44"
                    />
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[var(--color-text)] truncate">{tpl.name}</h3>
                        <Badge tone="neutral">v{tpl.activeVersion}</Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Badge tone="brand">{tpl.category || 'custom'}</Badge>
                        {isArchived && <Badge tone="warning">Archived</Badge>}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[var(--color-border)] pt-2.5">
                    {onUseTemplateInBroadcast && (
                      <Button
                        size="sm"
                        className="w-full"
                        onClick={() =>
                          onUseTemplateInBroadcast({
                            templateId: tpl.id,
                            name: tpl.name,
                            subject: ver.subject,
                            previewText: ver.previewText ?? '',
                            blocks: ver.blocksJson ?? [],
                            htmlBody: ver.htmlBody,
                            textBody: ver.textBody,
                          })
                        }
                      >
                        <Send className="h-3 w-3" /> Use in broadcast
                      </Button>
                    )}
                    <div className="flex items-center justify-between gap-1">
                      <Button size="sm" variant="secondary" onClick={() => openEditTemplate(tpl)}>
                        <Pencil className="h-3 w-3" /> Edit
                      </Button>
                      <div className="flex items-center gap-0.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => duplicateMutation.mutate(tpl.id)}
                          title="Duplicate template"
                          aria-label={`Duplicate ${tpl.name}`}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => archiveMutation.mutate({ id: tpl.id, archived: !isArchived })}
                          title={isArchived ? 'Restore template' : 'Archive template'}
                          aria-label={isArchived ? `Restore ${tpl.name}` : `Archive ${tpl.name}`}
                        >
                          {isArchived ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setDeleteTarget(tpl)}
                          title="Delete template"
                          aria-label={`Delete ${tpl.name}`}
                          className="text-[var(--color-danger)] hover:text-[var(--color-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <AppDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete Template"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--color-text-muted)]">
            Are you sure you want to permanently delete &ldquo;{deleteTarget?.name ?? ''}&rdquo;?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </div>
        </div>
      </AppDialog>
    </div>
  );
}
