import { zodResolver } from '@hookform/resolvers/zod';
import { AppDialog, Button } from '@mail/ui';
import { Bold, Clock, Italic, List, Paperclip, Send, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import type { WebmailApiClient } from '../lib/api.js';

const composeSchema = z.object({
  to: z.string().min(3, 'At least one recipient is required'),
  cc: z.string().optional(),
  bcc: z.string().optional(),
  subject: z.string().min(1, 'Subject is required'),
  body: z.string().min(1, 'Message body is required'),
  scheduledAt: z.string().optional(),
});

type ComposeFormValues = z.infer<typeof composeSchema>;

interface StagedAttachment {
  filename: string;
  contentType: string;
  contentBase64: string;
  sizeBytes: number;
}

export interface ComposeInitialState {
  draftId?: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  inReplyToThreadId?: string;
}

export function ComposeDialog({
  open,
  onOpenChange,
  api,
  initial,
  signatureHtml,
  signatureEnabled,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: WebmailApiClient;
  initial?: ComposeInitialState;
  signatureHtml?: string;
  signatureEnabled?: boolean;
  onSent: () => void;
}) {
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [isHtmlMode, setIsHtmlMode] = useState(true);
  const [attachments, setAttachments] = useState<StagedAttachment[]>([]);
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ComposeFormValues>({
    resolver: zodResolver(composeSchema),
    defaultValues: {
      to: initial?.to ?? '',
      cc: initial?.cc ?? '',
      bcc: '',
      subject: initial?.subject ?? '',
      body: initial?.body ?? '',
      scheduledAt: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        to: initial?.to ?? '',
        cc: initial?.cc ?? '',
        bcc: initial?.bcc ?? '',
        subject: initial?.subject ?? '',
        body: initial?.body ?? '',
        scheduledAt: '',
      });
      setShowCcBcc(Boolean(initial?.cc || initial?.bcc));
      setAttachments([]);
      setDraftId(initial?.draftId);
    }
  }, [open, initial, reset]);

  const watched = watch();

  // Debounced draft autosave
  useEffect(() => {
    if (!open || (!watched.subject && !watched.body && !watched.to)) return;
    const timer = setTimeout(() => {
      const splitList = (v?: string) =>
        (v ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      void api
        .saveDraft({
          ...(draftId ? { id: draftId } : {}),
          to: splitList(watched.to),
          cc: splitList(watched.cc),
          bcc: splitList(watched.bcc),
          subject: watched.subject ?? '',
          htmlBody: isHtmlMode ? `<p>${watched.body ?? ''}</p>` : '',
          textBody: watched.body ?? '',
        })
        .then((res) => setDraftId(res.draft.id))
        .catch(() => undefined);
    }, 1500);
    return () => clearTimeout(timer);
  }, [open, watched.to, watched.cc, watched.bcc, watched.subject, watched.body, isHtmlMode, draftId, api]);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      setAttachments((prev) => [
        ...prev,
        {
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          contentBase64: btoa(bin),
          sizeBytes: file.size,
        },
      ]);
    }
  };

  const applyFormat = (tag: 'b' | 'i' | 'li') => {
    const current = watched.body ?? '';
    const snippet =
      tag === 'b' ? '<strong>bold text</strong>' : tag === 'i' ? '<em>italic text</em>' : '\n<ul><li>Item</li></ul>';
    setValue('body', `${current}${snippet}`);
  };

  const onSubmit = async (values: ComposeFormValues) => {
    const splitEmails = (raw?: string) =>
      (raw ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    const sigBlock = signatureEnabled && signatureHtml ? `\n${signatureHtml}` : '';
    const htmlBody = isHtmlMode ? `<div>${values.body.replace(/\n/g, '<br/>')}</div>${sigBlock}` : '';

    try {
      await api.sendMessage({
        to: splitEmails(values.to),
        cc: splitEmails(values.cc),
        bcc: splitEmails(values.bcc),
        subject: values.subject,
        htmlBody,
        textBody: values.body,
        ...(initial?.inReplyToThreadId ? { inReplyToThreadId: initial.inReplyToThreadId } : {}),
        ...(values.scheduledAt ? { scheduledAt: new Date(values.scheduledAt).toISOString() } : {}),
        ...(draftId ? { draftId } : {}),
        attachments: attachments.map(({ filename, contentType, contentBase64 }) => ({
          filename,
          contentType,
          contentBase64,
        })),
      });

      toast.success(values.scheduledAt ? 'Email scheduled' : 'Email sent');
      onOpenChange(false);
      onSent();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to send email');
    }
  };

  return (
    <AppDialog open={open} onOpenChange={onOpenChange} title="New message" maxWidthClass="max-w-2xl">
      <form
        onSubmit={handleSubmit(onSubmit)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleFiles(e.dataTransfer.files);
        }}
        className="space-y-3 text-sm"
      >
        {/* Gmail-style Hairline Input Rows */}
        <div className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
          <div className="flex items-center gap-2 py-2">
            <span className="w-14 shrink-0 text-xs font-medium text-[var(--color-text-muted)]">To</span>
            <input
              {...register('to')}
              placeholder="Recipients (comma-separated)"
              className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowCcBcc((v) => !v)}
              className="shrink-0 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
            >
              Cc / Bcc
            </button>
          </div>
          {errors.to && <p className="py-1 text-xs text-[var(--color-danger)]">{errors.to.message}</p>}

          {showCcBcc && (
            <>
              <div className="flex items-center gap-2 py-2">
                <span className="w-14 shrink-0 text-xs font-medium text-[var(--color-text-muted)]">Cc</span>
                <input
                  {...register('cc')}
                  placeholder="Cc recipients"
                  className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2 py-2">
                <span className="w-14 shrink-0 text-xs font-medium text-[var(--color-text-muted)]">Bcc</span>
                <input
                  {...register('bcc')}
                  placeholder="Bcc recipients"
                  className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
                />
              </div>
            </>
          )}

          <div className="flex items-center gap-2 py-2">
            <span className="w-14 shrink-0 text-xs font-medium text-[var(--color-text-muted)]">Subject</span>
            <input
              {...register('subject')}
              placeholder="Subject"
              className="w-full bg-transparent text-sm font-medium text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
            />
          </div>
          {errors.subject && <p className="py-1 text-xs text-[var(--color-danger)]">{errors.subject.message}</p>}
        </div>

        {/* Formatting Strip + Editor */}
        <div>
          <div className="flex items-center justify-between rounded-t-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 px-2.5 py-1.5">
            <div className="flex items-center gap-1">
              <Button type="button" size="icon" variant="ghost" onClick={() => applyFormat('b')} title="Bold">
                <Bold className="h-4 w-4" />
              </Button>
              <Button type="button" size="icon" variant="ghost" onClick={() => applyFormat('i')} title="Italic">
                <Italic className="h-4 w-4" />
              </Button>
              <Button type="button" size="icon" variant="ghost" onClick={() => applyFormat('li')} title="Bulleted list">
                <List className="h-4 w-4" />
              </Button>
            </div>
            <button
              type="button"
              onClick={() => setIsHtmlMode((v) => !v)}
              className="text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
            >
              Mode: {isHtmlMode ? 'Rich HTML' : 'Plain text'}
            </button>
          </div>

          <textarea
            {...register('body')}
            rows={10}
            placeholder="Write your message or drag & drop attachments here..."
            className="w-full rounded-b-lg border border-t-0 border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 text-sm leading-relaxed text-[var(--color-text)] focus:outline-none"
          />
          {errors.body && <p className="mt-1 text-xs text-[var(--color-danger)]">{errors.body.message}</p>}
        </div>

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att, idx) => (
              <span
                key={`${att.filename}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-2.5 py-1 text-xs"
              >
                <Paperclip className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                <span>{att.filename}</span>
                <span className="text-[var(--color-text-muted)]">({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-[var(--color-text-muted)] hover:text-[var(--color-danger)] cursor-pointer"
                  aria-label={`Remove ${att.filename}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <Button type="button" size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Attach
            </Button>
            <div className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
              <Clock className="h-4 w-4" />
              <input
                type="datetime-local"
                {...register('scheduledAt')}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs text-[var(--color-text)]"
                title="Optional scheduled send time"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {draftId && <span className="text-xs text-[var(--color-text-muted)]">Draft saved</span>}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Discard
            </Button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--color-brand)] px-5 text-sm font-semibold text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              {watched.scheduledAt ? 'Schedule' : 'Send'}
            </button>
          </div>
        </div>
      </form>
    </AppDialog>
  );
}
