import type { DomainItem, MailboxAliasItem, MailboxItem } from './api.js';

export function resolveWebmailUrl(): string {
  if (typeof window === 'undefined') return 'https://mail.fastconnect.in';
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    return `${window.location.protocol}//${host}:5174`;
  }
  const cleanHost = host.replace(/^app\./, '');
  return `${window.location.protocol}//mail.${cleanHost}`;
}

export type ReplyRoutingStatus =
  | { kind: 'webmail-direct'; target: string }
  | { kind: 'alias-direct'; target: string }
  | { kind: 'catch-all'; target: string; catchAllEmail: string }
  | { kind: 'webmail-reply-to'; target: string }
  | { kind: 'external-reply-to'; target: string }
  | { kind: 'missing-inbox'; target: string }
  | { kind: 'external-mx'; target: string };

export function evaluateIdentityReplyRouting({
  fromEmail,
  replyToEmail,
  domain,
  mailboxes,
  aliases,
}: {
  fromEmail: string;
  replyToEmail?: string | null | undefined;
  domain?: Pick<DomainItem, 'id' | 'domainName' | 'hostingEnabled'> | null | undefined;
  mailboxes: readonly MailboxItem[];
  aliases: readonly MailboxAliasItem[];
}): ReplyRoutingStatus {
  const cleanFrom = fromEmail.trim().toLowerCase();
  const cleanReplyTo = replyToEmail?.trim().toLowerCase() ?? '';
  const effectiveTarget = cleanReplyTo || cleanFrom;
  const usingSeparateReplyTo = Boolean(cleanReplyTo && cleanReplyTo !== cleanFrom);

  const activeMailboxes = mailboxes.filter((m) => m.status === 'active');
  const activeAliases = aliases.filter((a) => a.isActive);

  const hasMailbox = activeMailboxes.some((m) => m.emailAddress.toLowerCase() === effectiveTarget);
  const hasAlias = activeAliases.some((a) => a.sourceAddress.toLowerCase() === effectiveTarget);

  if (usingSeparateReplyTo) {
    if (hasMailbox || hasAlias) {
      return { kind: 'webmail-reply-to', target: effectiveTarget };
    }
    const targetDomain = effectiveTarget.split('@')[1] ?? '';
    if (domain && targetDomain === domain.domainName.toLowerCase() && domain.hostingEnabled) {
      const catchAll = activeMailboxes.find((m) => m.domainId === domain.id && m.isCatchAll);
      if (catchAll) {
        return { kind: 'catch-all', target: effectiveTarget, catchAllEmail: catchAll.emailAddress };
      }
      return { kind: 'missing-inbox', target: effectiveTarget };
    }
    return { kind: 'external-reply-to', target: effectiveTarget };
  }

  if (hasMailbox) {
    return { kind: 'webmail-direct', target: effectiveTarget };
  }
  if (hasAlias) {
    return { kind: 'alias-direct', target: effectiveTarget };
  }

  if (domain?.hostingEnabled) {
    const catchAll = activeMailboxes.find((m) => m.domainId === domain.id && m.isCatchAll);
    if (catchAll) {
      return { kind: 'catch-all', target: effectiveTarget, catchAllEmail: catchAll.emailAddress };
    }
    return { kind: 'missing-inbox', target: effectiveTarget };
  }

  return { kind: 'external-mx', target: effectiveTarget };
}
