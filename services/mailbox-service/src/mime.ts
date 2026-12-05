import { randomBytes, randomUUID } from 'node:crypto';
import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import type { EmailAttachmentMeta, MailMessage } from './types.js';

export interface OutboundAttachmentInput {
  filename: string;
  contentType: string;
  contentBase64: string;
}

export interface BuildRfc5322Input {
  fromEmail: string;
  fromName?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  includeBccHeader?: boolean;
  subject: string;
  htmlBody: string;
  textBody: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: OutboundAttachmentInput[];
}

export interface ParsedImapMessageResult {
  message: MailMessage;
  messageIdHeader: string | undefined;
  inReplyToHeader: string | undefined;
  referencesHeaders: string[];
  attachmentBuffers: Map<string, { filename: string; contentType: string; bytes: Buffer }>;
}

/** Strip CR/LF/NUL bytes to block email header injection. */
export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

function formatAddress(email: string, name?: string): string {
  const cleanEmail = sanitizeHeaderValue(email);
  const cleanName = name ? sanitizeHeaderValue(name).replace(/"/g, '') : '';
  return cleanName ? `"${cleanName}" <${cleanEmail}>` : cleanEmail;
}

function wrapBase64(buf: Buffer): string {
  const b64 = buf.toString('base64');
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function generateMessageIdHeader(domain: string): string {
  const safeDom = sanitizeHeaderValue(domain || 'localhost').replace(/[^a-zA-Z0-9.-]/g, '') || 'localhost';
  return `<${randomUUID()}@${safeDom}>`;
}

/** Build a standards-compliant RFC 5322 MIME message (supporting multipart HTML/text & attachments). */
export function buildRfc5322Message(input: BuildRfc5322Input): { raw: Buffer; messageIdHeader: string } {
  const fromDomain = input.fromEmail.split('@')[1] ?? 'localhost';
  const messageIdHeader = input.messageId ? sanitizeHeaderValue(input.messageId) : generateMessageIdHeader(fromDomain);
  const cc = (input.cc ?? []).map((s) => sanitizeHeaderValue(s)).filter(Boolean);
  const bcc = (input.bcc ?? []).map((s) => sanitizeHeaderValue(s)).filter(Boolean);
  const to = input.to.map((s) => sanitizeHeaderValue(s)).filter(Boolean);

  const headers: string[] = [
    `From: ${formatAddress(input.fromEmail, input.fromName)}`,
    ...(to.length > 0 ? [`To: ${to.join(', ')}`] : []),
    ...(cc.length > 0 ? [`Cc: ${cc.join(', ')}`] : []),
    ...(input.includeBccHeader && bcc.length > 0 ? [`Bcc: ${bcc.join(', ')}`] : []),
    `Subject: ${sanitizeHeaderValue(input.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageIdHeader}`,
    ...(input.inReplyTo ? [`In-Reply-To: ${sanitizeHeaderValue(input.inReplyTo)}`] : []),
    ...(input.references && input.references.length > 0
      ? [`References: ${input.references.map((r) => sanitizeHeaderValue(r)).join(' ')}`]
      : []),
    'MIME-Version: 1.0',
  ];

  const plainText = (input.textBody || htmlToPlainText(input.htmlBody)).trim();
  const hasHtml = input.htmlBody.trim().length > 0;
  const attachments = input.attachments ?? [];

  const altBoundary = `=_alt_${randomBytes(12).toString('hex')}`;
  const altPart = hasHtml
    ? [
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
        '',
        `--${altBoundary}`,
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(plainText || ' ', 'utf8')),
        '',
        `--${altBoundary}`,
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(input.htmlBody, 'utf8')),
        '',
        `--${altBoundary}--`,
      ].join('\r\n')
    : [
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(plainText || ' ', 'utf8')),
      ].join('\r\n');

  if (attachments.length === 0) {
    const full = `${headers.join('\r\n')}\r\n${altPart}\r\n`;
    return { raw: Buffer.from(full, 'utf8'), messageIdHeader };
  }

  const mixedBoundary = `=_mix_${randomBytes(12).toString('hex')}`;
  const chunks: string[] = [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    '',
    `--${mixedBoundary}`,
    altPart,
    '',
  ];

  for (const att of attachments) {
    const safeName = sanitizeHeaderValue(att.filename).replace(/[^a-zA-Z0-9._ -]/g, '_') || 'attachment.bin';
    const safeType = sanitizeHeaderValue(att.contentType || 'application/octet-stream') || 'application/octet-stream';
    const bytes = Buffer.from(att.contentBase64, 'base64');
    chunks.push(
      `--${mixedBoundary}`,
      `Content-Type: ${safeType}; name="${safeName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${safeName}"`,
      '',
      wrapBase64(bytes),
      '',
    );
  }
  chunks.push(`--${mixedBoundary}--`, '');

  return { raw: Buffer.from(chunks.join('\r\n'), 'utf8'), messageIdHeader };
}

/** Encode (imapFolder, uid) into an Express URL-safe message ID. */
export function encodeImapMessageId(imapPath: string, uid: number): string {
  const encodedFolder = Buffer.from(imapPath, 'utf8').toString('base64url');
  return `${encodedFolder}.${uid}`;
}

export function decodeImapMessageId(messageId: string): { imapPath: string; uid: number } | null {
  const dotIdx = messageId.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const folderPart = messageId.slice(0, dotIdx);
  const uidNum = Number(messageId.slice(dotIdx + 1));
  if (!Number.isInteger(uidNum) || uidNum <= 0) return null;
  try {
    const imapPath = Buffer.from(folderPart, 'base64url').toString('utf8');
    if (!imapPath) return null;
    return { imapPath, uid: uidNum };
  } catch {
    return null;
  }
}

export function normalizeSubjectForThread(subject: string): string {
  return subject.replace(/^\s*((re|fwd?|aw):\s*)+/gi, '').trim().toLowerCase() || '(no subject)';
}

/** Encode a thread key into a URL-safe ID for Express routes. */
export function computeThreadId(input: {
  messageId?: string | undefined;
  inReplyTo?: string | undefined;
  references?: string[] | undefined;
  subject?: string | undefined;
}): string {
  const refRoot = input.references?.find((r) => r.trim().length > 0)?.trim();
  const rootMsgId = refRoot || input.inReplyTo?.trim() || input.messageId?.trim();
  if (rootMsgId) {
    return `m_${Buffer.from(rootMsgId, 'utf8').toString('base64url')}`;
  }
  const subj = normalizeSubjectForThread(input.subject ?? '');
  return `s_${Buffer.from(subj, 'utf8').toString('base64url')}`;
}

function extractAddresses(
  field: AddressObject | AddressObject[] | undefined,
): Array<{ name: string; address: string }> {
  if (!field) return [];
  const arr = Array.isArray(field) ? field : [field];
  const out: Array<{ name: string; address: string }> = [];
  for (const item of arr) {
    for (const addr of item.value ?? []) {
      if (addr.address) {
        out.push({
          name: addr.name?.trim() || addr.address,
          address: addr.address.toLowerCase(),
        });
      }
    }
  }
  return out;
}

function parseReferences(parsed: ParsedMail): string[] {
  if (Array.isArray(parsed.references)) {
    return parsed.references.filter((r) => typeof r === 'string' && r.trim().length > 0);
  }
  if (typeof parsed.references === 'string' && parsed.references.trim()) {
    return parsed.references.trim().split(/\s+/).filter(Boolean);
  }
  return [];
}

/** Parse raw RFC 5322 bytes using `mailparser` into `MailMessage` + attachment payloads. */
export async function parseRfc5322Message(
  raw: Buffer,
  meta: {
    id: string;
    folder: string;
    flags: Set<string>;
    receivedAt?: string | undefined;
    overrideThreadId?: string | undefined;
  },
): Promise<ParsedImapMessageResult> {
  const parsed = await simpleParser(raw);
  const fromList = extractAddresses(parsed.from);
  const from = fromList[0] ?? { name: 'Unknown Sender', address: 'unknown@localhost' };
  const to = extractAddresses(parsed.to);
  const cc = extractAddresses(parsed.cc);
  const bcc = extractAddresses(parsed.bcc);

  const htmlBody = typeof parsed.html === 'string' ? parsed.html : '';
  const textBody = parsed.text ?? (htmlBody ? htmlToPlainText(htmlBody) : '');
  const snippet = (textBody || htmlToPlainText(htmlBody)).replace(/\s+/g, ' ').trim().slice(0, 140);

  const refs = parseReferences(parsed);
  const inReplyToHeader = typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo : undefined;
  const messageIdHeader = typeof parsed.messageId === 'string' ? parsed.messageId : undefined;
  const subject = parsed.subject ?? '(no subject)';

  const threadId =
    meta.overrideThreadId ??
    computeThreadId({
      messageId: messageIdHeader,
      inReplyTo: inReplyToHeader,
      references: refs,
      subject,
    });

  const attachmentBuffers = new Map<string, { filename: string; contentType: string; bytes: Buffer }>();
  const attachments: EmailAttachmentMeta[] = (parsed.attachments ?? []).map((att, idx) => {
    const partId = `att-${idx}`;
    const filename = att.filename || `attachment-${idx + 1}.bin`;
    const contentType = att.contentType || 'application/octet-stream';
    attachmentBuffers.set(partId, {
      filename,
      contentType,
      bytes: Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content),
    });
    return {
      partId,
      filename,
      contentType,
      sizeBytes: att.size ?? att.content.length,
      isInline: att.contentDisposition === 'inline',
      ...(att.cid ? { contentId: att.cid } : {}),
    };
  });

  const labels = Array.from(meta.flags).filter((f) => !f.startsWith('\\') && f !== '$Important');

  const receivedAt =
    meta.receivedAt ?? (parsed.date ? parsed.date.toISOString() : new Date().toISOString());

  return {
    message: {
      id: meta.id,
      threadId,
      folder: meta.folder,
      from,
      to,
      cc,
      bcc,
      subject,
      snippet,
      htmlBody,
      textBody,
      receivedAt,
      isRead: meta.flags.has('\\Seen'),
      isStarred: meta.flags.has('\\Flagged'),
      isImportant: meta.flags.has('$Important'),
      labels,
      attachments,
    },
    messageIdHeader,
    inReplyToHeader,
    referencesHeaders: refs,
    attachmentBuffers,
  };
}
