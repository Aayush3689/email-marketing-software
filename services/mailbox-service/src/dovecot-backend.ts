import { randomUUID } from 'node:crypto';
import type {
  FetchMessageObject,
  ListResponse,
  MessageStructureObject,
  SearchObject,
} from 'imapflow';
import { ImapFlow } from 'imapflow';
import type { Pool } from 'pg';
import {
  buildRfc5322Message,
  computeThreadId,
  decodeImapMessageId,
  encodeImapMessageId,
  normalizeSubjectForThread,
  parseRfc5322Message,
} from './mime.js';
import type { MailboxBackend } from './imap-backend.js';
import {
  enqueueWebmailOutbound,
  lookupActiveMailboxContext,
  type SpoolWriter,
} from './spool.js';
import type {
  MailboxFolder,
  MailboxSettings,
  MailMessage,
  MailThreadSummary,
  ThreadSearchQuery,
  WebmailContact,
} from './types.js';

export interface ImapClientLike {
  connect(): Promise<void>;
  logout(): Promise<void>;
  close(): void;
  list(options?: { statusQuery?: { messages?: boolean; unseen?: boolean } }): Promise<ListResponse[]>;
  mailboxCreate?(path: string | string[]): Promise<unknown>;
  getMailboxLock(path: string | string[]): Promise<{ release: () => void }>;
  search(query: SearchObject, options?: { uid?: boolean }): Promise<number[] | false>;
  fetchAll(
    range: string | number[] | SearchObject,
    query: Record<string, unknown>,
    options?: { uid?: boolean },
  ): Promise<FetchMessageObject[]>;
  fetchOne(
    seq: string,
    query: Record<string, unknown>,
    options?: { uid?: boolean },
  ): Promise<FetchMessageObject | false>;
  append(
    path: string | string[],
    content: string | Buffer,
    flags?: string[],
  ): Promise<{ destination: string; uid?: number } | false>;
  messageFlagsAdd(
    range: string | number[] | SearchObject,
    flags: string[],
    options?: { uid?: boolean },
  ): Promise<boolean>;
  messageFlagsRemove(
    range: string | number[] | SearchObject,
    flags: string[],
    options?: { uid?: boolean },
  ): Promise<boolean>;
  messageMove(
    range: string | number[] | SearchObject,
    destination: string | string[],
    options?: { uid?: boolean },
  ): Promise<unknown>;
  messageDelete(
    range: string | number[] | SearchObject,
    options?: { uid?: boolean },
  ): Promise<boolean>;
  getQuota?(path?: string): Promise<{ storage?: { used?: number; limit?: number } } | false>;
  noop?(): Promise<void>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  off?(event: string, listener: (...args: unknown[]) => void): void;
}

export interface DovecotBackendConfig {
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  rejectUnauthorized: boolean;
  masterUser: string;
  masterPassword: string;
  pgPool: Pool;
  spool: SpoolWriter;
  clientFactory?: (mailboxEmail: string, options?: { watch?: boolean }) => ImapClientLike;
}

interface SystemFolderMeta {
  id: 'inbox' | 'starred' | 'important' | 'sent' | 'drafts' | 'archive' | 'spam' | 'trash';
  name: string;
  defaultPath: string;
  specialUse?: string;
}

const SYSTEM_FOLDERS: SystemFolderMeta[] = [
  { id: 'inbox', name: 'Inbox', defaultPath: 'INBOX' },
  { id: 'starred', name: 'Starred', defaultPath: 'Starred' },
  { id: 'important', name: 'Important', defaultPath: 'Important' },
  { id: 'sent', name: 'Sent', defaultPath: 'Sent', specialUse: '\\Sent' },
  { id: 'drafts', name: 'Drafts', defaultPath: 'Drafts', specialUse: '\\Drafts' },
  { id: 'archive', name: 'Archive', defaultPath: 'Archive', specialUse: '\\Archive' },
  { id: 'spam', name: 'Spam', defaultPath: 'Spam', specialUse: '\\Junk' },
  { id: 'trash', name: 'Trash', defaultPath: 'Trash', specialUse: '\\Trash' },
];

const SYSTEM_FOLDER_IDS = new Set<string>(SYSTEM_FOLDERS.map((f) => f.id));

function hasBodyAttachment(struct: MessageStructureObject | undefined): boolean {
  if (!struct) return false;
  if (struct.disposition === 'attachment') return true;
  if (struct.childNodes && struct.childNodes.length > 0) {
    return struct.childNodes.some((child) => hasBodyAttachment(child));
  }
  return false;
}

function parseHeadersText(buf: Buffer | undefined): {
  messageId?: string;
  inReplyTo?: string;
  references: string[];
} {
  if (!buf || buf.length === 0) return { references: [] };
  const raw = buf.toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  const lines = raw.split(/\r?\n/);
  let messageId: string | undefined;
  let inReplyTo: string | undefined;
  let references: string[] = [];

  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === 'message-id' && val) messageId = val;
    else if (key === 'in-reply-to' && val) inReplyTo = val;
    else if (key === 'references' && val) {
      references = val.split(/\s+/).filter(Boolean);
    }
  }
  return {
    ...(messageId ? { messageId } : {}),
    ...(inReplyTo ? { inReplyTo } : {}),
    references,
  };
}

function formatEnvelopeAddresses(
  list: Array<{ name?: string; address?: string }> | undefined,
): Array<{ name: string; address: string }> {
  return (list ?? [])
    .filter((a): a is { name?: string; address: string } => Boolean(a.address))
    .map((a) => ({
      name: a.name?.trim() || a.address,
      address: a.address.toLowerCase(),
    }));
}

export class DovecotMailboxBackend implements MailboxBackend {
  private readonly folderCache = new Map<string, Map<string, string>>();
  private readonly attachmentCache = new Map<
    string,
    { filename: string; contentType: string; bytes: Buffer; expiresAt: number }
  >();
  private readonly eventHubs = new Map<
    string,
    {
      listeners: Set<(event: { type: string; unreadInbox: number }) => void>;
      graceTimer?: NodeJS.Timeout;
      stop: () => void;
    }
  >();

  constructor(private readonly cfg: DovecotBackendConfig) {}

  private createClient(mailboxEmail: string, options?: { watch?: boolean }): ImapClientLike {
    if (this.cfg.clientFactory) {
      return this.cfg.clientFactory(mailboxEmail, options);
    }
    const authUser = `${mailboxEmail.trim().toLowerCase()}*${this.cfg.masterUser}`;
    return new ImapFlow({
      host: this.cfg.imapHost,
      port: this.cfg.imapPort,
      secure: this.cfg.imapSecure,
      auth: {
        user: authUser,
        pass: this.cfg.masterPassword,
      },
      tls: {
        rejectUnauthorized: this.cfg.rejectUnauthorized,
      },
      // Persistent IDLE watch sockets must not drop after 15s of normal idle silence.
      socketTimeout: options?.watch ? 10 * 60_000 : 15_000,
      greetingTimeout: 10_000,
      logger: false,
    }) as unknown as ImapClientLike;
  }

  private async withClient<T>(
    mailboxEmail: string,
    fn: (client: ImapClientLike) => Promise<T>,
  ): Promise<T> {
    const client = this.createClient(mailboxEmail);
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.logout().catch(() => {
        client.close();
      });
    }
  }

  private resolveFolderMap(list: ListResponse[]): Map<string, string> {
    const map = new Map<string, string>();
    map.set('inbox', 'INBOX');

    for (const sys of SYSTEM_FOLDERS) {
      if (sys.id === 'inbox' || sys.id === 'starred' || sys.id === 'important') continue;
      const bySpecial = sys.specialUse
        ? list.find((item) => item.specialUse === sys.specialUse)
        : undefined;
      const byName = list.find(
        (item) => item.path.toLowerCase() === sys.defaultPath.toLowerCase(),
      );
      map.set(sys.id, bySpecial?.path ?? byName?.path ?? sys.defaultPath);
    }
    return map;
  }

  private async ensureImapFolder(client: ImapClientLike, imapPath: string): Promise<void> {
    if (imapPath === 'INBOX') return;
    if (client.mailboxCreate) {
      await client.mailboxCreate(imapPath).catch(() => undefined);
    }
  }

  private async getResolvedFolderPath(
    client: ImapClientLike,
    mailboxEmail: string,
    folderId: string,
  ): Promise<string> {
    const lowerEmail = mailboxEmail.trim().toLowerCase();
    let map = this.folderCache.get(lowerEmail);
    if (!map) {
      const list = await client.list();
      map = this.resolveFolderMap(list);
      this.folderCache.set(lowerEmail, map);
    }
    const mapped = map.get(folderId.toLowerCase());
    if (mapped) return mapped;
    if (folderId.toLowerCase() === 'inbox') return 'INBOX';
    return folderId;
  }

  private mapImapPathToFolderId(imapPath: string, listMap: Map<string, string>): string {
    if (imapPath.toUpperCase() === 'INBOX') return 'inbox';
    for (const [id, pathVal] of listMap.entries()) {
      if (pathVal.toLowerCase() === imapPath.toLowerCase()) return id;
    }
    return imapPath;
  }

  async createFolder(mailboxEmail: string, name: string): Promise<MailboxFolder> {
    const clean = name.trim().replace(/[/*%<>|]/g, '').slice(0, 64);
    if (!clean) throw new Error('Folder name is required');
    return this.withClient(mailboxEmail, async (client) => {
      await this.ensureImapFolder(client, clean);
      return {
        id: clean,
        name: clean,
        imapPath: clean,
        kind: 'custom',
        unreadCount: 0,
        totalCount: 0,
      };
    });
  }

  async deleteContact(mailboxEmail: string, contactId: string): Promise<boolean> {
    const ctx = await lookupActiveMailboxContext(this.cfg.pgPool, mailboxEmail);
    if (!ctx) return false;
    const res = await this.cfg.pgPool.query(
      `DELETE FROM webmail_contacts WHERE id = $1 AND mailbox_id = $2`,
      [contactId, ctx.mailboxId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listFolders(mailboxEmail: string): Promise<MailboxFolder[]> {
    return this.withClient(mailboxEmail, async (client) => {
      const listed = await client.list({ statusQuery: { messages: true, unseen: true } });
      const folderMap = this.resolveFolderMap(listed);
      this.folderCache.set(mailboxEmail.trim().toLowerCase(), folderMap);

      const byPath = new Map<string, ListResponse>();
      for (const item of listed) {
        byPath.set(item.path.toLowerCase(), item);
      }

      // Query flagged & important counts across primary folders
      const primaryPaths = [
        'INBOX',
        folderMap.get('sent') ?? 'Sent',
        folderMap.get('archive') ?? 'Archive',
      ];
      let starredCount = 0;
      let importantCount = 0;
      for (const p of primaryPaths) {
        if (!byPath.has(p.toLowerCase())) continue;
        const lock = await client.getMailboxLock(p).catch(() => null);
        if (!lock) continue;
        try {
          const starred = await client.search({ flagged: true }, { uid: true });
          if (Array.isArray(starred)) starredCount += starred.length;
          const important = await client.search({ keyword: '$Important' }, { uid: true });
          if (Array.isArray(important)) importantCount += important.length;
        } finally {
          lock.release();
        }
      }

      const result: MailboxFolder[] = [];
      const claimedPaths = new Set<string>(['inbox']);

      for (const sys of SYSTEM_FOLDERS) {
        if (sys.id === 'starred') {
          result.push({
            id: 'starred',
            name: 'Starred',
            imapPath: 'Starred',
            kind: 'system',
            unreadCount: 0,
            totalCount: starredCount,
          });
          continue;
        }
        if (sys.id === 'important') {
          result.push({
            id: 'important',
            name: 'Important',
            imapPath: 'Important',
            kind: 'system',
            unreadCount: 0,
            totalCount: importantCount,
          });
          continue;
        }
        const imapPath = folderMap.get(sys.id) ?? sys.defaultPath;
        claimedPaths.add(imapPath.toLowerCase());
        const item = byPath.get(imapPath.toLowerCase()) as
          | (ListResponse & { status?: { messages?: number; unseen?: number } })
          | undefined;
        result.push({
          id: sys.id,
          name: sys.name,
          imapPath,
          kind: 'system',
          unreadCount: item?.status?.unseen ?? 0,
          totalCount: item?.status?.messages ?? 0,
        });
      }

      for (const item of listed as Array<ListResponse & { status?: { messages?: number; unseen?: number } }>) {
        if (claimedPaths.has(item.path.toLowerCase())) continue;
        if (item.flags.has('\\Noselect')) continue;
        result.push({
          id: item.path,
          name: item.name,
          imapPath: item.path,
          kind: 'custom',
          unreadCount: item.status?.unseen ?? 0,
          totalCount: item.status?.messages ?? 0,
        });
      }

      return result;
    });
  }

  private buildSearchQuery(query: ThreadSearchQuery): SearchObject {
    const searchObj: SearchObject = {};
    if (query.unreadOnly) searchObj.seen = false;
    if (query.from) searchObj.from = query.from;
    if (query.to) searchObj.to = query.to;
    if (query.subject) searchObj.subject = query.subject;
    if (query.dateFrom) searchObj.since = new Date(query.dateFrom);
    if (query.dateTo) searchObj.before = new Date(query.dateTo);
    if (query.label) searchObj.keyword = query.label;
    if (query.q) {
      searchObj.or = [{ subject: query.q }, { from: query.q }, { body: query.q }];
    }
    if (Object.keys(searchObj).length === 0) {
      return { all: true };
    }
    return searchObj;
  }

  async listThreads(
    mailboxEmail: string,
    query: ThreadSearchQuery,
  ): Promise<{ threads: MailThreadSummary[]; total: number }> {
    return this.withClient(mailboxEmail, async (client) => {
      const listed = await client.list();
      const folderMap = this.resolveFolderMap(listed);
      this.folderCache.set(mailboxEmail.trim().toLowerCase(), folderMap);

      const folderId = (query.folder || 'inbox').toLowerCase();
      const searchTargets: string[] = [];
      let baseCriteria = this.buildSearchQuery(query);

      if (folderId === 'starred') {
        searchTargets.push(
          'INBOX',
          folderMap.get('sent') ?? 'Sent',
          folderMap.get('archive') ?? 'Archive',
        );
        baseCriteria = { ...baseCriteria, flagged: true };
      } else if (folderId === 'important') {
        searchTargets.push(
          'INBOX',
          folderMap.get('sent') ?? 'Sent',
          folderMap.get('archive') ?? 'Archive',
        );
        baseCriteria = { ...baseCriteria, keyword: '$Important' };
      } else {
        const target = folderMap.get(folderId) ?? (query.folder || 'INBOX');
        searchTargets.push(target);
      }

      const existingPaths = new Set(listed.map((l) => l.path.toLowerCase()));
      const grouped = new Map<
        string,
        Array<{
          uid: number;
          folderId: string;
          subject: string;
          snippet: string;
          from: { name: string; address: string };
          receivedAt: string;
          isRead: boolean;
          isStarred: boolean;
          isImportant: boolean;
          hasAttachment: boolean;
          labels: string[];
        }>
      >();

      for (const imapPath of searchTargets) {
        if (imapPath !== 'INBOX' && !existingPaths.has(imapPath.toLowerCase())) continue;
        const lock = await client.getMailboxLock(imapPath).catch(() => null);
        if (!lock) continue;
        try {
          const uidsRaw = await client.search(baseCriteria, { uid: true });
          const uids = Array.isArray(uidsRaw) ? [...uidsRaw].sort((a, b) => a - b) : [];
          if (uids.length === 0) continue;

          // Keep latest 300 matching messages per folder for responsive UI latency
          const windowUids = uids.slice(-300);
          const fetched = await client.fetchAll(
            windowUids,
            {
              uid: true,
              envelope: true,
              flags: true,
              internalDate: true,
              bodyStructure: true,
              headers: ['message-id', 'in-reply-to', 'references'],
            },
            { uid: true },
          );

          const mappedFolderId = this.mapImapPathToFolderId(imapPath, folderMap);
          for (const msg of fetched) {
            const hasAtt = hasBodyAttachment(msg.bodyStructure);
            if (query.hasAttachment && !hasAtt) continue;

            const flags = msg.flags ?? new Set<string>();
            const headersMeta = parseHeadersText(msg.headers);
            const subject = msg.envelope?.subject?.trim() || '(no subject)';
            const msgIdHeader = msg.envelope?.messageId || headersMeta.messageId;
            const inReplyTo = msg.envelope?.inReplyTo || headersMeta.inReplyTo;
            const threadId = computeThreadId({
              messageId: msgIdHeader,
              inReplyTo,
              references: headersMeta.references,
              subject,
            });
            const fromList = formatEnvelopeAddresses(
              msg.envelope?.from as Array<{ name?: string; address?: string }> | undefined,
            );
            const from = fromList[0] ?? { name: 'Unknown Sender', address: 'unknown@localhost' };
            const receivedAt =
              msg.internalDate instanceof Date
                ? msg.internalDate.toISOString()
                : typeof msg.internalDate === 'string'
                  ? msg.internalDate
                  : msg.envelope?.date
                    ? new Date(msg.envelope.date).toISOString()
                    : new Date().toISOString();

            const labels = Array.from(flags).filter(
              (f) => !f.startsWith('\\') && f !== '$Important',
            );

            const entry = {
              uid: msg.uid,
              folderId: mappedFolderId,
              subject,
              snippet: subject,
              from,
              receivedAt,
              isRead: flags.has('\\Seen'),
              isStarred: flags.has('\\Flagged'),
              isImportant: flags.has('$Important'),
              hasAttachment: hasAtt,
              labels,
            };

            const arr = grouped.get(threadId) ?? [];
            arr.push(entry);
            grouped.set(threadId, arr);
          }
        } finally {
          lock.release();
        }
      }

      const summaries: MailThreadSummary[] = [];
      for (const [threadId, msgs] of grouped.entries()) {
        msgs.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
        const latest = msgs[msgs.length - 1]!;
        const participants = new Map<string, { name: string; address: string }>();
        for (const m of msgs) {
          participants.set(m.from.address, m.from);
        }
        summaries.push({
          threadId,
          subject: latest.subject,
          snippet: latest.snippet,
          participants: [...participants.values()],
          lastMessageAt: latest.receivedAt,
          messageCount: msgs.length,
          unreadCount: msgs.filter((m) => !m.isRead).length,
          isStarred: msgs.some((m) => m.isStarred),
          isImportant: msgs.some((m) => m.isImportant),
          hasAttachments: msgs.some((m) => m.hasAttachment),
          labels: [...new Set(msgs.flatMap((m) => m.labels))],
          folder: latest.folderId,
        });
      }

      summaries.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
      const start = (query.page - 1) * query.pageSize;
      return {
        threads: summaries.slice(start, start + query.pageSize),
        total: summaries.length,
      };
    });
  }

  async getThread(mailboxEmail: string, threadId: string): Promise<MailMessage[]> {
    const isMsgThread = threadId.startsWith('m_');
    const isSubjThread = threadId.startsWith('s_');
    let decodedNeedle = '';
    try {
      if (isMsgThread || isSubjThread) {
        decodedNeedle = Buffer.from(threadId.slice(2), 'base64url').toString('utf8');
      }
    } catch {
      decodedNeedle = '';
    }
    if (!decodedNeedle) return [];

    return this.withClient(mailboxEmail, async (client) => {
      const listed = await client.list();
      const folderMap = this.resolveFolderMap(listed);
      const searchPaths = listed
        .filter((item) => !item.flags.has('\\Noselect'))
        .map((item) => item.path);

      const collected: MailMessage[] = [];
      const seenMsgIds = new Set<string>();

      for (const imapPath of searchPaths) {
        const lock = await client.getMailboxLock(imapPath).catch(() => null);
        if (!lock) continue;
        try {
          let uids: number[] = [];
          if (isMsgThread) {
            const matchedSet = new Set<number>();
            for (const criteria of [
              { header: { 'message-id': decodedNeedle } },
              { header: { references: decodedNeedle } },
              { header: { 'in-reply-to': decodedNeedle } },
            ] as SearchObject[]) {
              const found = await client.search(criteria, { uid: true });
              if (Array.isArray(found)) {
                for (const u of found) matchedSet.add(u);
              }
            }
            uids = [...matchedSet];
          } else {
            const found = await client.search({ subject: decodedNeedle }, { uid: true });
            if (Array.isArray(found)) uids = found;
          }

          if (uids.length === 0) continue;
          const fetched = await client.fetchAll(
            uids.slice(-50),
            { uid: true, flags: true, internalDate: true, source: true },
            { uid: true },
          );

          const mappedFolder = this.mapImapPathToFolderId(imapPath, folderMap);
          for (const item of fetched) {
            if (!item.source) continue;
            const id = encodeImapMessageId(imapPath, item.uid);
            const parsed = await parseRfc5322Message(item.source, {
              id,
              folder: mappedFolder,
              flags: item.flags ?? new Set<string>(),
              receivedAt:
                item.internalDate instanceof Date
                  ? item.internalDate.toISOString()
                  : typeof item.internalDate === 'string'
                    ? item.internalDate
                    : undefined,
              overrideThreadId: threadId,
            });

            if (isSubjThread && normalizeSubjectForThread(parsed.message.subject) !== decodedNeedle) {
              continue;
            }
            const dedupeKey = parsed.messageIdHeader ?? id;
            if (seenMsgIds.has(dedupeKey)) continue;
            seenMsgIds.add(dedupeKey);

            const expiresAt = Date.now() + 10 * 60_000;
            for (const [partId, buf] of parsed.attachmentBuffers.entries()) {
              this.attachmentCache.set(`${mailboxEmail.toLowerCase()}:${id}:${partId}`, {
                ...buf,
                expiresAt,
              });
            }
            collected.push(parsed.message);
          }
        } finally {
          lock.release();
        }
      }

      collected.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
      return collected;
    });
  }

  async getAttachment(
    mailboxEmail: string,
    messageId: string,
    partId: string,
  ): Promise<{ filename: string; contentType: string; bytes: Buffer } | null> {
    const cacheKey = `${mailboxEmail.toLowerCase()}:${messageId}:${partId}`;
    const cached = this.attachmentCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { filename: cached.filename, contentType: cached.contentType, bytes: cached.bytes };
    }

    const decoded = decodeImapMessageId(messageId);
    if (!decoded) return null;

    return this.withClient(mailboxEmail, async (client) => {
      const lock = await client.getMailboxLock(decoded.imapPath).catch(() => null);
      if (!lock) return null;
      try {
        const fetched = await client.fetchOne(
          String(decoded.uid),
          { uid: true, flags: true, source: true },
          { uid: true },
        );
        if (!fetched || !fetched.source) return null;
        const parsed = await parseRfc5322Message(fetched.source, {
          id: messageId,
          folder: decoded.imapPath,
          flags: fetched.flags ?? new Set<string>(),
        });
        return parsed.attachmentBuffers.get(partId) ?? null;
      } finally {
        lock.release();
      }
    });
  }

  async saveDraft(
    mailboxEmail: string,
    draft: {
      id?: string;
      to: string[];
      cc: string[];
      bcc: string[];
      subject: string;
      htmlBody: string;
      textBody: string;
      attachments?: Array<{ filename: string; contentType: string; contentBase64: string }>;
    },
  ): Promise<MailMessage> {
    const ctx = await lookupActiveMailboxContext(this.cfg.pgPool, mailboxEmail);
    const displayName = ctx?.displayName || mailboxEmail;

    const { raw, messageIdHeader } = buildRfc5322Message({
      fromEmail: mailboxEmail,
      fromName: displayName,
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      includeBccHeader: true,
      subject: draft.subject || '(No subject)',
      htmlBody: draft.htmlBody,
      textBody: draft.textBody,
      ...(draft.attachments ? { attachments: draft.attachments } : {}),
    });

    return this.withClient(mailboxEmail, async (client) => {
      const draftsPath = await this.getResolvedFolderPath(client, mailboxEmail, 'drafts');
      await this.ensureImapFolder(client, draftsPath);

      if (draft.id) {
        const prev = decodeImapMessageId(draft.id);
        if (prev && prev.imapPath.toLowerCase() === draftsPath.toLowerCase()) {
          const lock = await client.getMailboxLock(draftsPath).catch(() => null);
          if (lock) {
            try {
              await client.messageDelete({ uid: prev.uid }, { uid: true }).catch(() => undefined);
            } finally {
              lock.release();
            }
          }
        }
      }

      const appended = await client.append(draftsPath, raw, ['\\Draft', '\\Seen']);
      const uid = appended && appended.uid ? appended.uid : Math.floor(Date.now() / 1000);
      const id = encodeImapMessageId(draftsPath, uid);
      const parsed = await parseRfc5322Message(raw, {
        id,
        folder: 'drafts',
        flags: new Set(['\\Draft', '\\Seen']),
        overrideThreadId: computeThreadId({ messageId: messageIdHeader, subject: draft.subject }),
      });
      return parsed.message;
    });
  }

  async sendMessage(
    mailboxEmail: string,
    input: {
      to: string[];
      cc: string[];
      bcc: string[];
      subject: string;
      htmlBody: string;
      textBody: string;
      inReplyToThreadId?: string;
      scheduledAt?: string;
      draftId?: string;
      attachments?: Array<{ filename: string; contentType: string; contentBase64: string }>;
    },
  ): Promise<MailMessage> {
    const ctx = await lookupActiveMailboxContext(this.cfg.pgPool, mailboxEmail);
    if (!ctx) {
      throw new Error('Mailbox or domain is inactive or suspended');
    }

    let inReplyTo: string | undefined;
    let references: string[] | undefined;
    if (input.inReplyToThreadId?.startsWith('m_')) {
      try {
        const rootMsgId = Buffer.from(input.inReplyToThreadId.slice(2), 'base64url').toString('utf8');
        if (rootMsgId) {
          inReplyTo = rootMsgId;
          references = [rootMsgId];
        }
      } catch {
        // ignore invalid thread token
      }
    }

    // Handle scheduled messages via persistent Postgres queue + Drafts visibility
    if (input.scheduledAt) {
      const sendAtMs = Date.parse(input.scheduledAt);
      if (Number.isFinite(sendAtMs) && sendAtMs > Date.now() + 5_000) {
        const schedId = randomUUID();
        await this.cfg.pgPool.query(
          `INSERT INTO webmail_scheduled_messages (
             id, mailbox_id, mailbox_email, organization_id, domain_id, payload_json, send_at
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [
            schedId,
            ctx.mailboxId,
            mailboxEmail.trim().toLowerCase(),
            ctx.organizationId,
            ctx.domainId,
            JSON.stringify({
              to: input.to,
              cc: input.cc,
              bcc: input.bcc,
              subject: input.subject,
              htmlBody: input.htmlBody,
              textBody: input.textBody,
              ...(input.inReplyToThreadId ? { inReplyToThreadId: input.inReplyToThreadId } : {}),
              ...(input.attachments ? { attachments: input.attachments } : {}),
            }),
            new Date(sendAtMs).toISOString(),
          ],
        );

        const draftSaved = await this.saveDraft(mailboxEmail, {
          to: input.to,
          cc: input.cc,
          bcc: input.bcc,
          subject: input.subject,
          htmlBody: input.htmlBody,
          textBody: input.textBody,
          ...(input.attachments ? { attachments: input.attachments } : {}),
        });
        return {
          ...draftSaved,
          labels: [...draftSaved.labels, 'Scheduled'],
          scheduledAt: new Date(sendAtMs).toISOString(),
        };
      }
    }

    const displayName = ctx.displayName?.trim() || '';
    const headerFrom = displayName
      ? `"${displayName.replace(/"/g, '')}" <${mailboxEmail}>`
      : mailboxEmail;

    const outboundBuilt = buildRfc5322Message({
      fromEmail: mailboxEmail,
      ...(displayName ? { fromName: displayName } : {}),
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      includeBccHeader: false, // Never expose Bcc in transmitted SMTP headers
      subject: input.subject,
      htmlBody: input.htmlBody,
      textBody: input.textBody,
      ...(inReplyTo ? { inReplyTo } : {}),
      ...(references ? { references } : {}),
      ...(input.attachments ? { attachments: input.attachments } : {}),
    });

    const sentArchiveBuilt = buildRfc5322Message({
      fromEmail: mailboxEmail,
      ...(displayName ? { fromName: displayName } : {}),
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      includeBccHeader: true,
      subject: input.subject,
      htmlBody: input.htmlBody,
      textBody: input.textBody,
      messageId: outboundBuilt.messageIdHeader,
      ...(inReplyTo ? { inReplyTo } : {}),
      ...(references ? { references } : {}),
      ...(input.attachments ? { attachments: input.attachments } : {}),
    });

    const recipients = [
      ...input.to.map((email) => ({ email, type: 'to' as const })),
      ...input.cc.map((email) => ({ email, type: 'cc' as const })),
      ...input.bcc.map((email) => ({ email, type: 'bcc' as const })),
    ];

    await enqueueWebmailOutbound(this.cfg.pgPool, this.cfg.spool, ctx, {
      mailboxEmail,
      headerFrom,
      subject: input.subject,
      messageIdHeader: outboundBuilt.messageIdHeader,
      mimeBytes: outboundBuilt.raw,
      recipients,
    });

    return this.withClient(mailboxEmail, async (client) => {
      const sentPath = await this.getResolvedFolderPath(client, mailboxEmail, 'sent');
      await this.ensureImapFolder(client, sentPath);
      const appended = await client.append(sentPath, sentArchiveBuilt.raw, ['\\Seen']);

      if (input.draftId) {
        const draftRef = decodeImapMessageId(input.draftId);
        if (draftRef) {
          const dLock = await client.getMailboxLock(draftRef.imapPath).catch(() => null);
          if (dLock) {
            try {
              await client.messageDelete({ uid: draftRef.uid }, { uid: true }).catch(() => undefined);
            } finally {
              dLock.release();
            }
          }
        }
      }

      const uid = appended && appended.uid ? appended.uid : Math.floor(Date.now() / 1000);
      const id = encodeImapMessageId(sentPath, uid);
      const parsed = await parseRfc5322Message(sentArchiveBuilt.raw, {
        id,
        folder: 'sent',
        flags: new Set(['\\Seen']),
        overrideThreadId:
          input.inReplyToThreadId ??
          computeThreadId({
            messageId: outboundBuilt.messageIdHeader,
            inReplyTo,
            references,
            subject: input.subject,
          }),
      });
      return parsed.message;
    });
  }

  async patchMessage(
    mailboxEmail: string,
    messageId: string,
    patch: {
      isRead?: boolean;
      isStarred?: boolean;
      isImportant?: boolean;
      folder?: string;
      addLabel?: string;
      removeLabel?: string;
    },
  ): Promise<MailMessage | null> {
    const decoded = decodeImapMessageId(messageId);
    if (!decoded) return null;

    return this.withClient(mailboxEmail, async (client) => {
      const listed = await client.list();
      const folderMap = this.resolveFolderMap(listed);

      const lock = await client.getMailboxLock(decoded.imapPath).catch(() => null);
      if (!lock) return null;

      let deletedForever = false;
      let finalPath = decoded.imapPath;

      try {
        const range = { uid: decoded.uid };
        if (patch.isRead === true) {
          await client.messageFlagsAdd(range, ['\\Seen'], { uid: true });
        } else if (patch.isRead === false) {
          await client.messageFlagsRemove(range, ['\\Seen'], { uid: true });
        }

        if (patch.isStarred === true) {
          await client.messageFlagsAdd(range, ['\\Flagged'], { uid: true });
        } else if (patch.isStarred === false) {
          await client.messageFlagsRemove(range, ['\\Flagged'], { uid: true });
        }

        if (patch.isImportant === true) {
          await client.messageFlagsAdd(range, ['$Important'], { uid: true });
        } else if (patch.isImportant === false) {
          await client.messageFlagsRemove(range, ['$Important'], { uid: true });
        }

        if (patch.addLabel) {
          const safeFlag = patch.addLabel.replace(/[^a-zA-Z0-9_-]/g, '');
          if (safeFlag) await client.messageFlagsAdd(range, [safeFlag], { uid: true });
        }
        if (patch.removeLabel) {
          const safeFlag = patch.removeLabel.replace(/[^a-zA-Z0-9_-]/g, '');
          if (safeFlag) await client.messageFlagsRemove(range, [safeFlag], { uid: true });
        }

        if (patch.folder) {
          const trashPath = folderMap.get('trash') ?? 'Trash';
          if (
            patch.folder === 'deleteForever' ||
            (patch.folder === 'trash' && decoded.imapPath.toLowerCase() === trashPath.toLowerCase())
          ) {
            await client.messageDelete(range, { uid: true });
            deletedForever = true;
          } else {
            const destPath =
              folderMap.get(patch.folder.toLowerCase()) ??
              (SYSTEM_FOLDER_IDS.has(patch.folder.toLowerCase()) ? patch.folder : patch.folder);
            if (destPath.toLowerCase() !== decoded.imapPath.toLowerCase()) {
              await this.ensureImapFolder(client, destPath);
              await client.messageMove(range, destPath, { uid: true });
              finalPath = destPath;
            }
          }
        }

        if (deletedForever) {
          return {
            id: messageId,
            threadId: '',
            folder: 'trash',
            from: { name: '', address: '' },
            to: [],
            cc: [],
            bcc: [],
            subject: '',
            snippet: '',
            htmlBody: '',
            textBody: '',
            receivedAt: new Date().toISOString(),
            isRead: true,
            isStarred: false,
            isImportant: false,
            labels: [],
            attachments: [],
          };
        }

        if (finalPath === decoded.imapPath) {
          const fetched = await client.fetchOne(
            String(decoded.uid),
            { uid: true, flags: true, internalDate: true, source: true },
            { uid: true },
          );
          if (fetched && fetched.source) {
            const parsed = await parseRfc5322Message(fetched.source, {
              id: messageId,
              folder: this.mapImapPathToFolderId(finalPath, folderMap),
              flags: fetched.flags ?? new Set<string>(),
            });
            return parsed.message;
          }
        }

        return {
          id: messageId,
          threadId: '',
          folder: this.mapImapPathToFolderId(finalPath, folderMap),
          from: { name: '', address: '' },
          to: [],
          cc: [],
          bcc: [],
          subject: '',
          snippet: '',
          htmlBody: '',
          textBody: '',
          receivedAt: new Date().toISOString(),
          isRead: patch.isRead ?? true,
          isStarred: patch.isStarred ?? false,
          isImportant: patch.isImportant ?? false,
          labels: [],
          attachments: [],
        };
      } finally {
        lock.release();
      }
    });
  }

  async listContacts(mailboxEmail: string): Promise<WebmailContact[]> {
    const res = await this.cfg.pgPool.query<{
      id: string;
      name: string;
      email: string;
      company: string;
    }>(
      `SELECT c.id::text, c.name, c.email::text, c.company
         FROM webmail_contacts c
         JOIN mailboxes m ON m.id = c.mailbox_id
        WHERE m.email_address = $1
        ORDER BY c.name ASC, c.email ASC`,
      [mailboxEmail.trim().toLowerCase()],
    );
    return res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      ...(r.company ? { company: r.company } : {}),
    }));
  }

  async upsertContact(
    mailboxEmail: string,
    contact: { name: string; email: string; company?: string },
  ): Promise<WebmailContact> {
    const ctx = await lookupActiveMailboxContext(this.cfg.pgPool, mailboxEmail);
    if (!ctx) throw new Error('Mailbox not found');

    const normalizedEmail = contact.email.trim().toLowerCase();
    const res = await this.cfg.pgPool.query<{
      id: string;
      name: string;
      email: string;
      company: string;
    }>(
      `INSERT INTO webmail_contacts (id, mailbox_id, name, email, company)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (mailbox_id, email)
       DO UPDATE SET name = EXCLUDED.name, company = EXCLUDED.company, updated_at = NOW()
       RETURNING id::text, name, email::text, company`,
      [randomUUID(), ctx.mailboxId, contact.name.trim(), normalizedEmail, (contact.company ?? '').trim()],
    );
    const row = res.rows[0]!;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      ...(row.company ? { company: row.company } : {}),
    };
  }

  async getSettings(mailboxEmail: string): Promise<MailboxSettings> {
    const normalized = mailboxEmail.trim().toLowerCase();
    const res = await this.cfg.pgPool.query<{
      display_name: string;
      quota_bytes: string | number;
      used_bytes: string | number;
      signature_html: string | null;
      signature_enabled: boolean | null;
    }>(
      `SELECT m.display_name, m.quota_bytes, m.used_bytes,
              ws.signature_html, ws.signature_enabled
         FROM mailboxes m
         LEFT JOIN webmail_settings ws ON ws.mailbox_id = m.id
        WHERE m.email_address = $1
        LIMIT 1`,
      [normalized],
    );
    const row = res.rows[0];
    let quotaBytes = row ? Number(row.quota_bytes) : 5_368_709_120;
    let usedBytes = row ? Number(row.used_bytes) : 0;

    // Best-effort live quota read from Dovecot
    try {
      await this.withClient(normalized, async (client) => {
        if (!client.getQuota) return;
        const quota = await client.getQuota('INBOX');
        if (quota && quota.storage) {
          if (typeof quota.storage.used === 'number') usedBytes = quota.storage.used;
          if (typeof quota.storage.limit === 'number' && quota.storage.limit > 0) {
            quotaBytes = quota.storage.limit;
          }
        }
      });
    } catch {
      // keep DB quota values
    }

    return {
      displayName: row?.display_name || normalized.split('@')[0] || normalized,
      signatureHtml: row?.signature_html ?? '',
      signatureEnabled: row?.signature_enabled ?? false,
      quotaBytes,
      usedBytes,
    };
  }

  async updateSettings(
    mailboxEmail: string,
    patch: Partial<MailboxSettings>,
  ): Promise<MailboxSettings> {
    const ctx = await lookupActiveMailboxContext(this.cfg.pgPool, mailboxEmail);
    if (!ctx) throw new Error('Mailbox not found');

    if (patch.displayName !== undefined) {
      await this.cfg.pgPool.query(
        `UPDATE mailboxes SET display_name = $1, updated_at = NOW() WHERE id = $2`,
        [patch.displayName.trim(), ctx.mailboxId],
      );
    }

    if (patch.signatureHtml !== undefined || patch.signatureEnabled !== undefined) {
      await this.cfg.pgPool.query(
        `INSERT INTO webmail_settings (mailbox_id, signature_html, signature_enabled, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (mailbox_id)
         DO UPDATE SET
           signature_html = COALESCE($4, webmail_settings.signature_html),
           signature_enabled = COALESCE($5, webmail_settings.signature_enabled),
           updated_at = NOW()`,
        [
          ctx.mailboxId,
          patch.signatureHtml ?? '',
          patch.signatureEnabled ?? false,
          patch.signatureHtml ?? null,
          patch.signatureEnabled ?? null,
        ],
      );
    }

    return this.getSettings(mailboxEmail);
  }

  subscribeEvents(
    mailboxEmail: string,
    listener: (event: { type: string; unreadInbox: number }) => void,
  ): () => void {
    const key = mailboxEmail.trim().toLowerCase();
    let hub = this.eventHubs.get(key);
    if (hub) {
      if (hub.graceTimer) {
        clearTimeout(hub.graceTimer);
        delete hub.graceTimer;
      }
      hub.listeners.add(listener);
    } else {
      const listeners = new Set<(event: { type: string; unreadInbox: number }) => void>([listener]);
      let closed = false;
      let activeClient: ImapClientLike | null = null;
      let activeLock: { release: () => void } | null = null;
      let reconnectTimer: NodeJS.Timeout | undefined;
      let heartbeatTimer: NodeJS.Timeout | undefined;
      let notifyInFlight = false;
      let notifyQueued = false;

      const scheduleReconnect = (delayMs: number) => {
        if (closed || reconnectTimer) return;
        reconnectTimer = setTimeout(() => {
          reconnectTimer = undefined;
          void startWatch();
        }, delayMs);
        reconnectTimer.unref?.();
      };

      const broadcast = (event: { type: string; unreadInbox: number }) => {
        for (const fn of listeners) {
          try {
            fn(event);
          } catch {
            // ignore individual subscriber errors
          }
        }
      };

      const startWatch = async () => {
        if (closed) return;
        try {
          const client = this.createClient(mailboxEmail, { watch: true });
          activeClient = client;

          const cleanupClient = () => {
            if (heartbeatTimer) {
              clearInterval(heartbeatTimer);
              heartbeatTimer = undefined;
            }
            activeLock?.release();
            activeLock = null;
            if (activeClient === client) {
              activeClient = null;
            }
          };

          client.on?.('error', () => {
            cleanupClient();
            scheduleReconnect(3_000);
          });

          await client.connect();
          if (closed) {
            await client.logout().catch(() => client.close());
            return;
          }

          const lock = await client.getMailboxLock('INBOX');
          if (closed) {
            lock.release();
            await client.logout().catch(() => client.close());
            return;
          }
          activeLock = lock;

          const notify = async () => {
            if (closed) return;
            if (notifyInFlight) {
              notifyQueued = true;
              return;
            }
            notifyInFlight = true;
            try {
              const unseen = await client.search({ seen: false }, { uid: true });
              broadcast({
                type: 'mailbox_updated',
                unreadInbox: Array.isArray(unseen) ? unseen.length : 0,
              });
            } catch {
              // ignore transient search error
            } finally {
              notifyInFlight = false;
              if (notifyQueued && !closed) {
                notifyQueued = false;
                void notify();
              }
            }
          };

          client.on?.('exists', () => {
            void notify();
          });
          client.on?.('flags', () => {
            void notify();
          });
          client.on?.('expunge', () => {
            void notify();
          });
          client.on?.('close', () => {
            cleanupClient();
            scheduleReconnect(3_000);
          });

          heartbeatTimer = setInterval(() => {
            if (!closed) {
              void client.noop?.().catch(() => undefined);
            }
          }, 90_000);
          heartbeatTimer.unref?.();

          // Sync once immediately upon (re)connect so updates during brief disconnects are pushed.
          void notify();
        } catch {
          scheduleReconnect(5_000);
        }
      };

      const stop = () => {
        closed = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = undefined;
        }
        activeLock?.release();
        activeLock = null;
        const client = activeClient;
        activeClient = null;
        if (client) {
          void client.logout().catch(() => client.close());
        }
      };

      hub = { listeners, stop };
      this.eventHubs.set(key, hub);
      void startWatch();
    }

    const currentHub = hub;
    return () => {
      currentHub.listeners.delete(listener);
      if (currentHub.listeners.size === 0 && !currentHub.graceTimer) {
        currentHub.graceTimer = setTimeout(() => {
          if (currentHub.listeners.size === 0) {
            currentHub.stop();
            if (this.eventHubs.get(key) === currentHub) {
              this.eventHubs.delete(key);
            }
          }
        }, 2_000);
        currentHub.graceTimer.unref?.();
      }
    };
  }

  /** Sweep due scheduled webmail rows and dispatch them through spool + PostgreSQL outbox. */
  async dispatchDueScheduledMessages(): Promise<number> {
    const client = await this.cfg.pgPool.connect();
    let processed = 0;
    try {
      await client.query('BEGIN');
      const due = await client.query<{
        id: string;
        mailbox_email: string;
        payload_json: {
          to: string[];
          cc: string[];
          bcc: string[];
          subject: string;
          htmlBody: string;
          textBody: string;
          inReplyToThreadId?: string;
          attachments?: Array<{ filename: string; contentType: string; contentBase64: string }>;
        };
      }>(
        `SELECT id::text, mailbox_email::text, payload_json
           FROM webmail_scheduled_messages
          WHERE status = 'scheduled'
            AND send_at <= NOW()
          ORDER BY send_at ASC
          LIMIT 25
          FOR UPDATE SKIP LOCKED`,
      );

      for (const row of due.rows) {
        try {
          await this.sendMessage(row.mailbox_email, {
            to: row.payload_json.to,
            cc: row.payload_json.cc,
            bcc: row.payload_json.bcc,
            subject: row.payload_json.subject,
            htmlBody: row.payload_json.htmlBody,
            textBody: row.payload_json.textBody,
            ...(row.payload_json.inReplyToThreadId
              ? { inReplyToThreadId: row.payload_json.inReplyToThreadId }
              : {}),
            ...(row.payload_json.attachments ? { attachments: row.payload_json.attachments } : {}),
          });
          await client.query(
            `UPDATE webmail_scheduled_messages
                SET status = 'dispatched', dispatched_at = NOW()
              WHERE id = $1`,
            [row.id],
          );
          processed += 1;
        } catch (err) {
          await client.query(
            `UPDATE webmail_scheduled_messages
                SET status = 'failed', error_message = $2
              WHERE id = $1`,
            [row.id, err instanceof Error ? err.message : 'Scheduled dispatch failed'],
          );
        }
      }

      await client.query('COMMIT');
      return processed;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
