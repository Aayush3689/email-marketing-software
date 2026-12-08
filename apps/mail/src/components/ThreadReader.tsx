import { Badge, Button } from '@mail/ui';
import {
  Archive,
  ArrowLeft,
  Download,
  Forward,
  Inbox,
  MailOpen,
  Paperclip,
  Printer,
  Reply,
  ReplyAll,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MessageDto } from '../lib/api.js';
import { getAvatarTone, getSenderInitials } from '../lib/formatDate.js';
import { sanitizeEmailHtml } from '../lib/sanitize.js';

export function ThreadReader({
  messages,
  onPatch,
  onReply,
  onEditDraft,
  onDownloadAttachment,
  onBack,
}: {
  messages: MessageDto[];
  onPatch: (
    id: string,
    patch: { isRead?: boolean; isStarred?: boolean; folder?: string }
  ) => void;
  onReply: (mode: 'reply' | 'replyAll' | 'forward', msg: MessageDto) => void;
  onEditDraft?: (msg: MessageDto) => void;
  onDownloadAttachment: (messageId: string, partId: string, filename: string) => void;
  onBack?: () => void;
}) {
  const latestId = messages.length > 0 ? messages[messages.length - 1]!.id : null;
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(latestId ? [latestId] : [])
  );

  useEffect(() => {
    if (!latestId) return;
    setExpandedIds((prev) => {
      if (prev.has(latestId)) return prev;
      const next = new Set(prev);
      next.add(latestId);
      return next;
    });
  }, [latestId]);

  const latest = messages[messages.length - 1];
  if (!latest) return null;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--color-surface)]">
      {/* Compact Gmail-style Reading Toolbar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border)] px-3 sm:px-5">
        <div className="flex items-center gap-1">
          {onBack && (
            <Button
              size="icon"
              variant="ghost"
              title="Back to list"
              aria-label="Back to list"
              onClick={onBack}
              className="lg:hidden rounded-full"
            >
              <ArrowLeft className="h-[18px] w-[18px]" />
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            title="Archive"
            aria-label="Archive"
            className="rounded-full"
            onClick={() => onPatch(latest.id, { folder: 'archive' })}
          >
            <Archive className="h-[18px] w-[18px]" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title="Report spam"
            aria-label="Report spam"
            className="rounded-full"
            onClick={() => onPatch(latest.id, { folder: 'spam' })}
          >
            <ShieldAlert className="h-[18px] w-[18px]" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={latest.folder === 'trash' ? 'Delete forever' : 'Move to Trash'}
            aria-label={latest.folder === 'trash' ? 'Delete forever' : 'Move to Trash'}
            className="rounded-full"
            onClick={() =>
              onPatch(latest.id, { folder: latest.folder === 'trash' ? 'deleteForever' : 'trash' })
            }
          >
            <Trash2 className="h-[18px] w-[18px]" />
          </Button>
          <span className="mx-1 h-4 w-px bg-[var(--color-border)]" />
          <Button
            size="icon"
            variant="ghost"
            title={latest.isRead ? 'Mark as unread' : 'Mark as read'}
            aria-label={latest.isRead ? 'Mark as unread' : 'Mark as read'}
            className="rounded-full"
            onClick={() => onPatch(latest.id, { isRead: !latest.isRead })}
          >
            <MailOpen className="h-[18px] w-[18px]" />
          </Button>
          {(latest.folder === 'spam' || latest.folder === 'trash' || latest.folder === 'archive') && (
            <Button
              size="sm"
              variant="ghost"
              title="Move to Inbox"
              onClick={() => onPatch(latest.id, { folder: 'inbox' })}
            >
              <Inbox className="h-4 w-4" />
              <span className="hidden sm:inline">Move to Inbox</span>
            </Button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {latest.folder === 'drafts' && onEditDraft && (
            <Button size="sm" variant="secondary" onClick={() => onEditDraft(latest)}>
              Resume draft
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            title="Print"
            aria-label="Print"
            className="rounded-full"
            onClick={() => window.print()}
          >
            <Printer className="h-[18px] w-[18px]" />
          </Button>
        </div>
      </div>

      {/* Scrollable Email Content Area */}
      <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
        {/* Prominent Subject Header */}
        <div className="mb-5 flex flex-wrap items-center gap-2.5">
          <h2 className="text-[22px] leading-snug font-normal text-[var(--color-text)] break-words">
            {latest.subject || '(no subject)'}
          </h2>
          {latest.labels.map((lbl) => (
            <Badge key={lbl} tone="neutral">
              {lbl}
            </Badge>
          ))}
        </div>

        <div className="divide-y divide-[var(--color-border)]/70">
          {messages.map((msg, idx) => {
            const isOpen = expandedIds.has(msg.id) || messages.length === 1;
            const sanitized = msg.htmlBody ? sanitizeEmailHtml(msg.htmlBody) : '';
            const senderDisplay = msg.from.name || msg.from.address;
            const toneClass = getAvatarTone(msg.from.address || senderDisplay);

            return (
              <div key={msg.id} className={idx === 0 ? 'pb-6' : 'py-6'}>
                {/* Sender Row */}
                <div
                  onClick={() => {
                    if (messages.length > 1) toggleExpand(msg.id);
                  }}
                  className={`flex items-start justify-between gap-3 ${
                    messages.length > 1 ? 'cursor-pointer' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${toneClass}`}
                    >
                      {getSenderInitials(senderDisplay)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-[14.5px] font-semibold text-[var(--color-text)] truncate">
                          {senderDisplay}
                        </span>
                        <span className="text-[12.5px] text-[var(--color-text-muted)] truncate">
                          &lt;{msg.from.address}&gt;
                        </span>
                      </div>
                      {isOpen ? (
                        <div className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)] break-all">
                          to {msg.to.map((t) => t.address).join(', ')}
                          {msg.cc.length > 0 && ` · cc ${msg.cc.map((c) => c.address).join(', ')}`}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[13px] text-[var(--color-text-muted)] truncate">
                          {msg.snippet}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-[var(--color-text-muted)]">
                    <span className="hidden sm:inline">
                      {new Date(msg.receivedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPatch(msg.id, { isStarred: !msg.isStarred });
                      }}
                      className="rounded-full p-1.5 hover:bg-[var(--color-surface-muted)] cursor-pointer"
                      aria-label={msg.isStarred ? 'Unstar message' : 'Star message'}
                      title={msg.isStarred ? 'Starred' : 'Not starred'}
                    >
                      <Star
                        className={`h-[18px] w-[18px] ${
                          msg.isStarred ? 'fill-amber-400 text-amber-400' : 'text-[var(--color-text-muted)]'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onReply('reply', msg);
                      }}
                      className="rounded-full p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)] cursor-pointer"
                      aria-label="Reply"
                      title="Reply"
                    >
                      <Reply className="h-[18px] w-[18px]" />
                    </button>
                  </div>
                </div>

                {/* Email Body */}
                {isOpen && (
                  <div className="mt-5 sm:pl-[52px]">
                    {sanitized ? (
                      <div
                        className="prose prose-sm max-w-none overflow-x-auto text-[14.5px] leading-relaxed text-[var(--color-text)] break-words [&_img]:max-w-full [&_table]:max-w-full [&_a]:text-[var(--color-brand)] [&_a]:underline"
                        dangerouslySetInnerHTML={{ __html: sanitized }}
                      />
                    ) : (
                      <pre className="whitespace-pre-wrap font-sans text-[14.5px] leading-relaxed text-[var(--color-text)] break-words">
                        {msg.textBody}
                      </pre>
                    )}

                    {msg.attachments.length > 0 && (
                      <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--color-border)]/70 pt-4">
                        {msg.attachments.map((att) => (
                          <button
                            key={att.partId}
                            type="button"
                            onClick={() => onDownloadAttachment(msg.id, att.partId, att.filename)}
                            className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                          >
                            <Paperclip className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                            <span>{att.filename}</span>
                            <span className="text-[var(--color-text-muted)]">
                              ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                            </span>
                            <Download className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Pill Reply Actions (Gmail style) */}
                    <div className="mt-6 flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() => onReply('reply', msg)}
                        className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 py-2 text-[13.5px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer transition-colors"
                      >
                        <Reply className="h-4 w-4 text-[var(--color-text-muted)]" />
                        Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => onReply('replyAll', msg)}
                        className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 py-2 text-[13.5px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer transition-colors"
                      >
                        <ReplyAll className="h-4 w-4 text-[var(--color-text-muted)]" />
                        Reply all
                      </button>
                      <button
                        type="button"
                        onClick={() => onReply('forward', msg)}
                        className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 py-2 text-[13.5px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer transition-colors"
                      >
                        <Forward className="h-4 w-4 text-[var(--color-text-muted)]" />
                        Forward
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
