import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { FetchMessageObject, ListResponse } from 'imapflow';
import type { Pool } from 'pg';
import { DovecotMailboxBackend, type ImapClientLike } from './dovecot-backend.js';
import {
  buildRfc5322Message,
  computeThreadId,
  decodeImapMessageId,
  encodeImapMessageId,
  parseRfc5322Message,
  sanitizeHeaderValue,
} from './mime.js';
import { LocalSpoolWriter } from './spool.js';

class MockImapClient implements ImapClientLike {
  readonly folders = new Map<string, Array<{ uid: number; source: Buffer; flags: Set<string>; date: Date }>>();
  readonly deletedUids: Array<{ folder: string; uid: number }> = [];
  readonly movedUids: Array<{ from: string; to: string; uid: number }> = [];
  private activePath = 'INBOX';
  private nextUid = 100;

  constructor() {
    this.folders.set('INBOX', []);
    this.folders.set('Sent', []);
    this.folders.set('Drafts', []);
    this.folders.set('Archive', []);
    this.folders.set('Spam', []);
    this.folders.set('Trash', []);
  }

  async connect(): Promise<void> {}
  async logout(): Promise<void> {}
  close(): void {}

  async list(): Promise<ListResponse[]> {
    const out: ListResponse[] = [];
    for (const [folderPath, items] of this.folders.entries()) {
      const specialUse =
        folderPath === 'Sent'
          ? '\\Sent'
          : folderPath === 'Drafts'
            ? '\\Drafts'
            : folderPath === 'Trash'
              ? '\\Trash'
              : folderPath === 'Spam'
                ? '\\Junk'
                : folderPath === 'Archive'
                  ? '\\Archive'
                  : undefined;
      out.push({
        path: folderPath,
        pathAsListed: folderPath,
        name: folderPath,
        delimiter: '/',
        parent: [],
        parentPath: '',
        flags: new Set<string>(),
        ...(specialUse ? { specialUse } : {}),
        status: {
          messages: items.length,
          unseen: items.filter((m) => !m.flags.has('\\Seen')).length,
        },
      } as unknown as ListResponse);
    }
    return out;
  }

  async mailboxCreate(folderPath: string | string[]): Promise<unknown> {
    const name = Array.isArray(folderPath) ? folderPath.join('/') : folderPath;
    if (!this.folders.has(name)) this.folders.set(name, []);
    return { path: name, created: true };
  }

  async getMailboxLock(folderPath: string | string[]): Promise<{ release: () => void }> {
    const name = Array.isArray(folderPath) ? folderPath.join('/') : folderPath;
    this.activePath = name;
    return { release: () => undefined };
  }

  async search(query: Record<string, unknown>): Promise<number[] | false> {
    const list = this.folders.get(this.activePath) ?? [];
    const matched = list.filter((m) => {
      if (query.flagged === true && !m.flags.has('\\Flagged')) return false;
      if (query.seen === false && m.flags.has('\\Seen')) return false;
      if (typeof query.keyword === 'string' && !m.flags.has(query.keyword)) return false;
      const header = query.header as Record<string, string> | undefined;
      if (header) {
        const text = m.source.toString('utf8').toLowerCase();
        for (const val of Object.values(header)) {
          if (!text.includes(val.toLowerCase())) return false;
        }
      }
      return true;
    });
    return matched.map((m) => m.uid);
  }

  async fetchAll(range: string | number[] | Record<string, unknown>): Promise<FetchMessageObject[]> {
    const list = this.folders.get(this.activePath) ?? [];
    const uidSet = Array.isArray(range) ? new Set(range) : null;
    return list
      .filter((m) => !uidSet || uidSet.has(m.uid))
      .map((m) => {
        const rawStr = m.source.toString('utf8');
        const subjMatch = /^Subject:\s*(.+)$/im.exec(rawStr);
        const msgIdMatch = /^Message-ID:\s*(.+)$/im.exec(rawStr);
        const fromMatch = /^From:\s*(.+)$/im.exec(rawStr);
        return {
          seq: m.uid,
          uid: m.uid,
          flags: m.flags,
          internalDate: m.date,
          source: m.source,
          envelope: {
            subject: subjMatch?.[1]?.trim() ?? '',
            messageId: msgIdMatch?.[1]?.trim(),
            from: [{ name: fromMatch?.[1]?.trim() ?? 'Sender', address: 'sender@example.com' }],
            date: m.date,
          },
          bodyStructure: rawStr.includes('Content-Disposition: attachment')
            ? { disposition: 'attachment', childNodes: [] }
            : { childNodes: [] },
        } as unknown as FetchMessageObject;
      });
  }

  async fetchOne(seq: string): Promise<FetchMessageObject | false> {
    const uid = Number(seq);
    const list = this.folders.get(this.activePath) ?? [];
    const found = list.find((m) => m.uid === uid);
    if (!found) return false;
    return {
      seq: found.uid,
      uid: found.uid,
      flags: found.flags,
      internalDate: found.date,
      source: found.source,
    } as unknown as FetchMessageObject;
  }

  async append(
    folderPath: string | string[],
    content: string | Buffer,
    flags: string[] = [],
  ): Promise<{ destination: string; uid?: number }> {
    const target = Array.isArray(folderPath) ? folderPath.join('/') : folderPath;
    if (!this.folders.has(target)) this.folders.set(target, []);
    const uid = ++this.nextUid;
    this.folders.get(target)!.push({
      uid,
      source: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'),
      flags: new Set(flags),
      date: new Date(),
    });
    return { destination: target, uid };
  }

  async messageFlagsAdd(range: Record<string, unknown>, flags: string[]): Promise<boolean> {
    const uid = Number(range.uid);
    const item = (this.folders.get(this.activePath) ?? []).find((m) => m.uid === uid);
    if (!item) return false;
    for (const f of flags) item.flags.add(f);
    return true;
  }

  async messageFlagsRemove(range: Record<string, unknown>, flags: string[]): Promise<boolean> {
    const uid = Number(range.uid);
    const item = (this.folders.get(this.activePath) ?? []).find((m) => m.uid === uid);
    if (!item) return false;
    for (const f of flags) item.flags.delete(f);
    return true;
  }

  async messageMove(range: Record<string, unknown>, dest: string | string[]): Promise<unknown> {
    const uid = Number(range.uid);
    const destName = Array.isArray(dest) ? dest.join('/') : dest;
    const srcList = this.folders.get(this.activePath) ?? [];
    const idx = srcList.findIndex((m) => m.uid === uid);
    if (idx < 0) return false;
    const [moved] = srcList.splice(idx, 1);
    if (!this.folders.has(destName)) this.folders.set(destName, []);
    this.folders.get(destName)!.push(moved!);
    this.movedUids.push({ from: this.activePath, to: destName, uid });
    return { destination: destName };
  }

  private readonly eventListeners = new Map<string, Set<(...args: unknown[]) => void>>();

  on(event: string, listener: (...args: unknown[]) => void): void {
    const set = this.eventListeners.get(event) ?? new Set<(...args: unknown[]) => void>();
    set.add(listener);
    this.eventListeners.set(event, set);
  }

  emit(event: string, ...args: unknown[]): void {
    for (const fn of this.eventListeners.get(event) ?? []) {
      fn(...args);
    }
  }

  async messageDelete(range: Record<string, unknown>): Promise<boolean> {
    const uid = Number(range.uid);
    const list = this.folders.get(this.activePath) ?? [];
    const idx = list.findIndex((m) => m.uid === uid);
    if (idx < 0) return false;
    list.splice(idx, 1);
    this.deletedUids.push({ folder: this.activePath, uid });
    return true;
  }
}

describe('Webmail MIME & DovecotMailboxBackend', () => {
  it('builds and parses multipart RFC 5322 emails cleanly and blocks header injection', async () => {
    assert.equal(sanitizeHeaderValue('Hello\r\nBcc: evil@attacker.tld'), 'Hello Bcc: evil@attacker.tld');

    const { raw, messageIdHeader } = buildRfc5322Message({
      fromEmail: 'alice@fastconnect.in',
      fromName: 'Alice',
      to: ['bob@example.com'],
      cc: ['carol@example.com'],
      bcc: ['secret@example.com'],
      includeBccHeader: false,
      subject: 'Hello UTF-8 World',
      htmlBody: '<p>Hi <strong>Bob</strong>!</p>',
      textBody: 'Hi Bob!',
      attachments: [
        {
          filename: 'note.txt',
          contentType: 'text/plain',
          contentBase64: Buffer.from('attachment payload', 'utf8').toString('base64'),
        },
      ],
    });

    const rawText = raw.toString('utf8');
    assert.equal(rawText.includes('secret@example.com'), false, 'Outbound SMTP MIME must exclude Bcc header');

    const encodedId = encodeImapMessageId('INBOX', 42);
    assert.deepEqual(decodeImapMessageId(encodedId), { imapPath: 'INBOX', uid: 42 });

    const parsed = await parseRfc5322Message(raw, {
      id: encodedId,
      folder: 'inbox',
      flags: new Set(['\\Seen', '\\Flagged', 'VIP']),
    });
    assert.equal(parsed.messageIdHeader, messageIdHeader);
    assert.equal(parsed.message.subject, 'Hello UTF-8 World');
    assert.equal(parsed.message.isRead, true);
    assert.equal(parsed.message.isStarred, true);
    assert.deepEqual(parsed.message.labels, ['VIP']);
    assert.equal(parsed.message.attachments.length, 1);
    assert.equal(
      parsed.attachmentBuffers.get('att-0')?.bytes.toString('utf8'),
      'attachment payload',
    );
  });

  it('dispatches outbound webmail to spool + outbox_events, archives Sent, and operates on Dovecot folders', async () => {
    const tmpSpool = await mkdtemp(path.join(os.tmpdir(), 'fastconnect-mail-spool-'));
    const mockImap = new MockImapClient();
    const sqlQueries: Array<{ text: string; params: unknown[] | undefined }> = [];

    const mockPool = {
      query: async (text: string, params?: unknown[]) => {
        sqlQueries.push({ text, params });
        if (text.includes('FROM mailboxes m')) {
          return {
            rows: [
              {
                mailbox_id: '11111111-1111-1111-1111-111111111111',
                organization_id: '22222222-2222-2222-2222-222222222222',
                domain_id: '33333333-3333-3333-3333-333333333333',
                domain_name: 'fastconnect.in',
                custom_return_path_domain: null,
                display_name: 'FastConnect Support',
                quota_bytes: 5_368_709_120,
                used_bytes: 1024,
                is_suspended: false,
                hosting_enabled: true,
              },
            ],
          };
        }
        return { rows: [], rowCount: 1 };
      },
      connect: async () => ({
        query: async (text: string, params?: unknown[]) => {
          sqlQueries.push({ text, params });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined,
      }),
    } as unknown as Pool;

    try {
      const backend = new DovecotMailboxBackend({
        imapHost: 'dovecot',
        imapPort: 993,
        imapSecure: true,
        rejectUnauthorized: false,
        masterUser: 'fastconnect_master',
        masterPassword: 'test-master-password',
        pgPool: mockPool,
        spool: new LocalSpoolWriter(tmpSpool),
        clientFactory: () => mockImap,
      });

      const sent = await backend.sendMessage('support@fastconnect.in', {
        to: ['customer@example.org'],
        cc: ['team@fastconnect.in'],
        bcc: ['audit@fastconnect.in'],
        subject: 'Your account update',
        htmlBody: '<p>Done</p>',
        textBody: 'Done',
      });

      assert.equal(sent.folder, 'sent');
      assert.equal(mockImap.folders.get('Sent')?.length, 1);

      // Verify Sent archive copy retains Bcc while spooled SMTP copy strips Bcc
      const sentRaw = mockImap.folders.get('Sent')![0]!.source.toString('utf8');
      assert.ok(sentRaw.includes('audit@fastconnect.in'));

      const outboxInsert = sqlQueries.find((q) => q.text.includes('INSERT INTO outbox_events'));
      assert.ok(outboxInsert, 'Must insert outbox_events for scheduler + mail-engine dispatch');
      const rcptInserts = sqlQueries.filter((q) => q.text.includes('INSERT INTO message_recipients'));
      assert.equal(rcptInserts.length, 3, 'Must enqueue To, Cc, and Bcc recipients');

      const outboxPayload = JSON.parse(String(outboxInsert.params?.[1] ?? '{}')) as {
        bodyStorageKey: string;
        sourceType: string;
      };
      assert.equal(outboxPayload.sourceType, 'webmail');
      const spooledMime = await readFile(path.join(tmpSpool, outboxPayload.bodyStorageKey), 'utf8');
      assert.equal(spooledMime.includes('Bcc:'), false, 'Spooled outbound SMTP file must never expose Bcc');

      // List folders & move Sent message to Trash & permanently delete
      const folders = await backend.listFolders('support@fastconnect.in');
      assert.ok(folders.some((f) => f.id === 'inbox'));
      assert.ok(folders.some((f) => f.id === 'sent' && f.totalCount === 1));

      const moved = await backend.patchMessage('support@fastconnect.in', sent.id, {
        isStarred: true,
        folder: 'trash',
      });
      assert.equal(moved?.folder, 'trash');
      assert.equal(mockImap.movedUids.length, 1);

      const trashUid = mockImap.folders.get('Trash')![0]!.uid;
      const trashMsgId = encodeImapMessageId('Trash', trashUid);
      await backend.patchMessage('support@fastconnect.in', trashMsgId, {
        folder: 'deleteForever',
      });
      assert.equal(mockImap.deletedUids.length, 1);
      assert.equal(computeThreadId({ messageId: '<abc@fastconnect.in>' }).startsWith('m_'), true);
    } finally {
      await rm(tmpSpool, { recursive: true, force: true });
    }
  });

  it('multiplexes SSE IMAP watchers per mailbox with watch option and pushes on exists/connect', async () => {
    const tmpSpool = await mkdtemp(path.join(os.tmpdir(), 'fastconnect-watch-spool-'));
    const mockImap = new MockImapClient();
    let watchClientsCreated = 0;

    const backend = new DovecotMailboxBackend({
      imapHost: '127.0.0.1',
      imapPort: 993,
      imapSecure: true,
      rejectUnauthorized: false,
      masterUser: 'master',
      masterPassword: 'secret',
      pgPool: {} as unknown as Pool,
      spool: new LocalSpoolWriter(tmpSpool),
      clientFactory: (_email, options) => {
        if (options?.watch) watchClientsCreated += 1;
        return mockImap;
      },
    });

    try {
      const evA: Array<{ type: string; unreadInbox: number }> = [];
      const evB: Array<{ type: string; unreadInbox: number }> = [];

      const unsubA = backend.subscribeEvents('support@fastconnect.in', (ev) => evA.push(ev));
      const unsubB = backend.subscribeEvents('SUPPORT@fastconnect.in', (ev) => evB.push(ev));

      await new Promise((r) => setTimeout(r, 30));
      assert.equal(watchClientsCreated, 1, 'Multiple tabs/watchers for same mailbox share one IMAP watch connection');
      assert.equal(evA.length >= 1, true, 'Initial connect triggers immediate sync notification');

      await mockImap.append('INBOX', Buffer.from('Subject: Reply\r\n\r\nHello'), []);
      mockImap.emit('exists');
      await new Promise((r) => setTimeout(r, 30));

      assert.equal(evA.some((e) => e.unreadInbox === 1), true);
      assert.equal(evB.some((e) => e.unreadInbox === 1), true);

      // Should not throw when IMAP socket emits an error
      mockImap.emit('error', new Error('Transient socket reset'));

      unsubA();
      unsubB();
    } finally {
      await rm(tmpSpool, { recursive: true, force: true });
    }
  });
});
