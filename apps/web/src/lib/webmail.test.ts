import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DomainItem, MailboxAliasItem, MailboxItem } from './api.js';
import { evaluateIdentityReplyRouting } from './webmail.js';

const DOMAIN: Pick<DomainItem, 'id' | 'domainName' | 'hostingEnabled'> = {
  id: 'dom-1',
  domainName: 'acme.test',
  hostingEnabled: true,
};

function makeMailbox(overrides: Partial<MailboxItem>): MailboxItem {
  return {
    id: 'mb-1',
    organizationId: 'org-1',
    domainId: 'dom-1',
    serverId: 'srv-1',
    localPart: 'hello',
    emailAddress: 'hello@acme.test',
    displayName: 'Hello',
    quotaBytes: 5_368_709_120,
    usedBytes: 0,
    status: 'active',
    isCatchAll: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAlias(overrides: Partial<MailboxAliasItem>): MailboxAliasItem {
  return {
    id: 'al-1',
    organizationId: 'org-1',
    domainId: 'dom-1',
    sourceAddress: 'news@acme.test',
    destinationAddresses: ['hello@acme.test'],
    isActive: true,
    ...overrides,
  };
}

describe('evaluateIdentityReplyRouting', () => {
  it('returns webmail-direct when From matches an active mailbox', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'hello@acme.test',
      domain: DOMAIN,
      mailboxes: [makeMailbox({})],
      aliases: [],
    });
    assert.deepEqual(res, { kind: 'webmail-direct', target: 'hello@acme.test' });
  });

  it('returns alias-direct when From matches an active alias', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'news@acme.test',
      domain: DOMAIN,
      mailboxes: [],
      aliases: [makeAlias({})],
    });
    assert.deepEqual(res, { kind: 'alias-direct', target: 'news@acme.test' });
  });

  it('returns webmail-reply-to when separate Reply-To resolves to an active mailbox', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'newsletter@acme.test',
      replyToEmail: 'hello@acme.test',
      domain: DOMAIN,
      mailboxes: [makeMailbox({})],
      aliases: [],
    });
    assert.deepEqual(res, { kind: 'webmail-reply-to', target: 'hello@acme.test' });
  });

  it('returns external-reply-to when Reply-To points outside the hosted domain', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'newsletter@acme.test',
      replyToEmail: 'founder@gmail.com',
      domain: DOMAIN,
      mailboxes: [],
      aliases: [],
    });
    assert.deepEqual(res, { kind: 'external-reply-to', target: 'founder@gmail.com' });
  });

  it('returns catch-all when hosting is enabled and domain has a catch-all mailbox', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'newsletter@acme.test',
      domain: DOMAIN,
      mailboxes: [makeMailbox({ emailAddress: 'catch@acme.test', isCatchAll: true })],
      aliases: [],
    });
    assert.deepEqual(res, {
      kind: 'catch-all',
      target: 'newsletter@acme.test',
      catchAllEmail: 'catch@acme.test',
    });
  });

  it('warns missing-inbox when hosting is enabled and neither active mailbox, alias, nor catch-all exists', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'newsletter@acme.test',
      domain: DOMAIN,
      mailboxes: [makeMailbox({ emailAddress: 'newsletter@acme.test', status: 'suspended' })],
      aliases: [],
    });
    assert.deepEqual(res, { kind: 'missing-inbox', target: 'newsletter@acme.test' });
  });

  it('returns external-mx when inbound hosting is turned off on the domain', () => {
    const res = evaluateIdentityReplyRouting({
      fromEmail: 'newsletter@acme.test',
      domain: { ...DOMAIN, hostingEnabled: false },
      mailboxes: [],
      aliases: [],
    });
    assert.deepEqual(res, { kind: 'external-mx', target: 'newsletter@acme.test' });
  });
});
