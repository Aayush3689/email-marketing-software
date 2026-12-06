import { MailboxManager } from '../components/mailboxes/MailboxManager.js';

export function MailboxesView() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--color-text)]">
          Mailboxes &amp; Aliases
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Create custom domain email inboxes, manage storage quotas, reset mailbox passwords, and configure forwarding or aliases for Webmail &amp; IMAP access.
        </p>
      </div>

      <MailboxManager />
    </div>
  );
}
