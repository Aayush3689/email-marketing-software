import { MailboxManager } from '../components/mailboxes/MailboxManager.js';

export function MailboxesView() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--color-text)]">
          Webmail Mailboxes &amp; Aliases
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Create custom domain email accounts, set Webmail login passwords, manage storage quotas, and configure forwarding or aliases. Verified mailboxes can also be enabled in 1 click as Campaign Sender Identities.
        </p>
      </div>

      <MailboxManager />
    </div>
  );
}
