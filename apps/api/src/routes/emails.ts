import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { OutboundDispatchJob } from '@mail/shared-types';
import { sendEmailRequestSchema } from '@mail/validation';
import { Router } from 'express';
import { type ApiKeyAuthenticator, requireAuthOrApiKey } from '../auth/security.js';
import { AppError } from '../middleware/error-handler.js';
import { uuidv7 } from '../utils/uuidv7.js';
import type { DomainStore } from './domains.js';
import { assertAuthorizedSenderIdentity, type SenderIdentityStore } from './sender-identities.js';

export interface EmailSubmissionStore {
  submitTransactionalEmail(params: {
    organizationId: string;
    domainId: string;
    idempotencyKey?: string;
    traceparent?: string;
    from: string;
    envelopeFrom?: string;
    recipients: string[];
    subject: string;
    bodyStorageKey: string;
    sizeBytes: number;
    sourceType?: 'api' | 'campaign';
    campaignId?: string;
    recipientId?: string;
    apiKeyId?: string;
    routingKey?: 'mail.outbound.transactional' | 'mail.outbound.bulk';
  }): Promise<{ messageId: string; recipientId?: string; recipientCount: number; deduplicated: boolean }>;
}

export interface SpoolWriter {
  writeMime(organizationId: string, mimeBytes: Buffer): Promise<{ storageKey: string; sizeBytes: number }>;
  deleteMime?(storageKey: string): Promise<void>;
}

export class LocalSpoolWriter implements SpoolWriter {
  constructor(private readonly spoolDir: string) {}

  async writeMime(
    organizationId: string,
    mimeBytes: Buffer
  ): Promise<{ storageKey: string; sizeBytes: number }> {
    const id = uuidv7();
    const shard = id.slice(0, 2);
    const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeOrg) {
      throw new AppError(400, 'INVALID_ORG', 'Invalid organization identifier');
    }
    const relDir = path.join(safeOrg, shard);
    const absDir = path.join(this.spoolDir, relDir);
    await mkdir(absDir, { recursive: true });

    const storageKey = path.posix.join(safeOrg, shard, `${id}.eml`);
    await writeFile(path.join(this.spoolDir, storageKey), mimeBytes);
    return { storageKey, sizeBytes: mimeBytes.byteLength };
  }

  async deleteMime(storageKey: string): Promise<void> {
    if (storageKey.includes('..') || storageKey.startsWith('/')) return;
    await unlink(path.join(this.spoolDir, storageKey)).catch(() => undefined);
  }
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

export class S3SpoolWriter implements SpoolWriter {
  constructor(
    private readonly cfg: {
      endpoint: string;
      region: string;
      bucket: string;
      accessKey: string;
      secretKey: string;
    }
  ) {}

  private signHeaders(method: string, objectKey: string, payloadHash: string) {
    const url = new URL(`${this.cfg.endpoint.replace(/\/+$/, '')}/${this.cfg.bucket}/${objectKey}`);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const canonicalUri = url.pathname
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = `${method}\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const scope = `${dateStamp}/${this.cfg.region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
    const kDate = hmacSha256(`AWS4${this.cfg.secretKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.cfg.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
    return {
      url: url.toString(),
      headers: {
        Host: url.host,
        'x-amz-date': amzDate,
        'x-amz-content-sha256': payloadHash,
        Authorization: `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
    };
  }

  async writeMime(
    organizationId: string,
    mimeBytes: Buffer
  ): Promise<{ storageKey: string; sizeBytes: number }> {
    const id = uuidv7();
    const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeOrg) throw new AppError(400, 'INVALID_ORG', 'Invalid organization identifier');
    const storageKey = `${safeOrg}/${id.slice(0, 2)}/${id}.eml`;
    const payloadHash = sha256Hex(mimeBytes);
    const { url, headers } = this.signHeaders('PUT', storageKey, payloadHash);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'message/rfc822' },
      body: new Uint8Array(mimeBytes),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new AppError(502, 'SPOOL_WRITE_FAILED', `S3 PUT failed with status ${res.status}`);
    }
    return { storageKey, sizeBytes: mimeBytes.byteLength };
  }

  async deleteMime(storageKey: string): Promise<void> {
    if (storageKey.includes('..') || storageKey.startsWith('/')) return;
    const payloadHash = sha256Hex('');
    const { url, headers } = this.signHeaders('DELETE', storageKey, payloadHash);
    await fetch(url, { method: 'DELETE', headers, signal: AbortSignal.timeout(10_000) }).catch(
      () => undefined
    );
  }
}

export class PgEmailSubmissionStore implements EmailSubmissionStore {
  constructor(
    private readonly queryable: {
      connect(): Promise<{
        query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
        release(): void;
      }>;
    }
  ) {}

  async submitTransactionalEmail(params: {
    organizationId: string;
    domainId: string;
    idempotencyKey?: string;
    traceparent?: string;
    from: string;
    envelopeFrom?: string;
    recipients: string[];
    subject: string;
    bodyStorageKey: string;
    sizeBytes: number;
    sourceType?: 'api' | 'campaign';
    campaignId?: string;
    recipientId?: string;
    apiKeyId?: string;
    routingKey?: 'mail.outbound.transactional' | 'mail.outbound.bulk';
  }): Promise<{ messageId: string; recipientId?: string; recipientCount: number; deduplicated: boolean }> {
    const client = await this.queryable.connect();
    try {
      await client.query('BEGIN');

      const quotaRes = await client.query(
        `SELECT o.status, o.daily_send_limit, o.monthly_send_limit,
                (SELECT COUNT(*)::int FROM message_recipients mr WHERE mr.organization_id = $1 AND mr.created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')) AS sent_today,
                (SELECT COUNT(*)::int FROM message_recipients mr WHERE mr.organization_id = $1 AND mr.created_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC')) AS sent_month,
                d.daily_send_limit AS domain_daily_limit,
                (SELECT COUNT(*)::int FROM message_recipients mr JOIN messages msg ON msg.id = mr.message_id WHERE msg.domain_id = $2 AND mr.created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')) AS domain_sent_today
           FROM organizations o
           LEFT JOIN domains d ON d.id = $2
          WHERE o.id = $1 LIMIT 1`,
        [params.organizationId, params.domainId]
      );
      const orgRow = quotaRes.rows[0] as
        | {
            status?: string;
            daily_send_limit?: number;
            monthly_send_limit?: number;
            sent_today?: number;
            sent_month?: number;
            domain_daily_limit?: number | null;
            domain_sent_today?: number;
          }
        | undefined;
      if (orgRow) {
        if (orgRow.status === 'suspended') {
          throw new AppError(403, 'ORG_SUSPENDED', 'Organization sending is suspended');
        }
        const dailyLimit = Number(orgRow.daily_send_limit ?? 0);
        const monthlyLimit = Number(orgRow.monthly_send_limit ?? 0);
        if (dailyLimit > 0 && Number(orgRow.sent_today ?? 0) + params.recipients.length > dailyLimit) {
          throw new AppError(429, 'DAILY_QUOTA_EXCEEDED', 'Daily sending quota exceeded');
        }
        if (monthlyLimit > 0 && Number(orgRow.sent_month ?? 0) + params.recipients.length > monthlyLimit) {
          throw new AppError(429, 'MONTHLY_QUOTA_EXCEEDED', 'Monthly sending quota exceeded');
        }
        const domainDailyLimit = orgRow.domain_daily_limit !== null && orgRow.domain_daily_limit !== undefined ? Number(orgRow.domain_daily_limit) : null;
        if (domainDailyLimit !== null && domainDailyLimit >= 0 && Number(orgRow.domain_sent_today ?? 0) + params.recipients.length > domainDailyLimit) {
          throw new AppError(429, 'DOMAIN_DAILY_QUOTA_EXCEEDED', 'Domain daily sending limit exceeded');
        }
      }

      if (params.idempotencyKey) {
        const existing = await client.query(
          `SELECT id FROM messages WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1`,
          [params.organizationId, params.idempotencyKey]
        );
        if (existing.rows[0]?.id) {
          await client.query('COMMIT');
          return {
            messageId: String(existing.rows[0].id),
            recipientCount: params.recipients.length,
            deduplicated: true,
          };
        }
      }

      const messageId = uuidv7();
      const senderDomain = extractEmailDomain(params.from);
      const msgIdHeader = `<${messageId}@${senderDomain}>`;
      const effectiveEnvelopeFrom = params.envelopeFrom ?? params.from;
      const effectiveSource = params.sourceType ?? 'api';
      const effectiveRoutingKey =
        params.routingKey ?? (effectiveSource === 'campaign' ? 'mail.outbound.bulk' : 'mail.outbound.transactional');

      await client.query(
        `INSERT INTO messages (
           id, organization_id, domain_id, campaign_id, source_type, direction, idempotency_key,
           api_key_id, envelope_from, header_from, subject, message_id_header, body_storage_key, size_bytes, state
         ) VALUES ($1, $2, $3, $4, $5, 'outbound', $6, $7, $8::citext, $9::text, $10, $11, $12, $13, 'queued')`,
        [
          messageId,
          params.organizationId,
          params.domainId,
          params.campaignId ?? null,
          effectiveSource,
          params.idempotencyKey ?? null,
          params.apiKeyId ?? null,
          effectiveEnvelopeFrom,
          params.from,
          params.subject,
          msgIdHeader,
          params.bodyStorageKey,
          params.sizeBytes,
        ]
      );

      let firstRecipientId: string | undefined;
      for (const recipientEmail of params.recipients) {
        const recipientId =
          params.recipientId && params.recipients.length === 1 ? params.recipientId : uuidv7();
        if (!firstRecipientId) firstRecipientId = recipientId;
        const domain = recipientEmail.split('@')[1]?.toLowerCase() ?? 'unknown';

        await client.query(
          `INSERT INTO message_recipients (
             id, message_id, organization_id, recipient_email, recipient_domain, recipient_type, state
           ) VALUES ($1, $2, $3, $4, $5, 'to', 'queued')`,
          [recipientId, messageId, params.organizationId, recipientEmail, domain]
        );

        await client.query(
          `INSERT INTO email_events (id, organization_id, domain_id, campaign_id, message_id, message_recipient_id, event_type, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, 'accepted', $7::jsonb)`,
          [
            uuidv7(),
            params.organizationId,
            params.domainId,
            params.campaignId ?? null,
            messageId,
            recipientId,
            JSON.stringify({
              recipientEmail: recipientEmail.toLowerCase(),
              domain: senderDomain,
              sourceType: effectiveSource,
              ...(params.apiKeyId ? { apiKeyId: params.apiKeyId } : {}),
              detail: `Accepted by FastConnect ${effectiveSource.toUpperCase()} pipeline`,
            }),
          ]
        );

        const job: OutboundDispatchJob = {
          messageId,
          recipientId,
          organizationId: params.organizationId,
          domainId: params.domainId,
          sourceType: effectiveSource,
          envelopeFrom: effectiveEnvelopeFrom,
          recipientEmail,
          bodyStorageKey: params.bodyStorageKey,
          ipPoolId: null,
          attemptNo: 1,
          ...(params.traceparent ? { traceparent: params.traceparent } : {}),
        };

        await client.query(
          `INSERT INTO outbox_events (aggregate_type, aggregate_id, exchange, routing_key, payload)
           VALUES ('message', $1, 'mail.events', $2, $3::jsonb)`,
          [messageId, effectiveRoutingKey, JSON.stringify(job)]
        );
      }

      await client.query('COMMIT');
      return {
        messageId,
        ...(firstRecipientId ? { recipientId: firstRecipientId } : {}),
        recipientCount: params.recipients.length,
        deduplicated: false,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

const PROTECTED_HEADERS = new Set([
  'from',
  'to',
  'cc',
  'bcc',
  'subject',
  'date',
  'message-id',
  'mime-version',
  'content-type',
  'dkim-signature',
  'authentication-results',
  'received',
  'return-path',
]);

function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function extractBareEmailAddress(raw: string): string {
  const clean = stripHeaderControls(raw);
  const angleMatch = /<([^<>@\s]+@[^<>@\s]+)>/.exec(clean);
  if (angleMatch?.[1]) {
    return angleMatch[1].trim();
  }
  return clean.replace(/^[<\s]+|[>\s]+$/g, '');
}

export function extractEmailDomain(raw: string): string {
  const bare = extractBareEmailAddress(raw);
  const atIdx = bare.lastIndexOf('@');
  if (atIdx < 0) return 'mail.platform.local';
  const candidate = bare
    .slice(atIdx + 1)
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '')
    .replace(/^\.+|\.+$/g, '');
  return candidate || 'mail.platform.local';
}

export function formatRfc5322AddressHeader(emailOrHeader: string, displayName?: string | null): string {
  const clean = stripHeaderControls(emailOrHeader);
  const angleMatch = /^(.*)<([^<>@\s]+@[^<>@\s]+)>$/.exec(clean);
  const bareEmail = extractBareEmailAddress(angleMatch?.[2] ?? clean);
  const resolvedName = stripHeaderControls(displayName ?? angleMatch?.[1] ?? '');

  if (!resolvedName) {
    return bareEmail;
  }

  let safeName = resolvedName;
  if (safeName.startsWith('"') && safeName.endsWith('"') && safeName.length >= 2) {
    safeName = safeName.slice(1, -1).replace(/\\(.)/g, '$1').trim();
  }
  if (!safeName) {
    return bareEmail;
  }
  if (/[^\x20-\x7E]/.test(safeName)) {
    const encoded = Buffer.from(safeName, 'utf8').toString('base64');
    return `=?UTF-8?B?${encoded}?= <${bareEmail}>`;
  }
  if (/[()<>\[\]:;@\\,."]/.test(safeName)) {
    const escaped = safeName.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `"${escaped}" <${bareEmail}>`;
  }
  return `${safeName} <${bareEmail}>`;
}

function encodeSubjectHeader(subject: string): string {
  const clean = stripHeaderControls(subject);
  if (/[^\x20-\x7E]/.test(clean)) {
    return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
  }
  return clean;
}

function formatRfc5322MessageId(fromHeader: string, explicitMsgId?: string): string {
  const domain = extractEmailDomain(fromHeader);
  if (explicitMsgId) {
    const stripped = stripHeaderControls(explicitMsgId).replace(/^[<\s]+|[>\s]+$/g, '');
    if (/^[^<>@\s]+@[a-zA-Z0-9.-]+$/.test(stripped)) {
      return `<${stripped}>`;
    }
  }
  return `<${uuidv7()}@${domain}>`;
}

export function encodeQuotedPrintable(rawText: string): string {
  const crlf = rawText.replace(/\r\n|\r|\n/g, '\r\n');
  const logicalLines = crlf.split('\r\n');
  const encodedLines: string[] = [];

  for (const line of logicalLines) {
    const bytes = Buffer.from(line, 'utf8');
    let current = '';
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i]!;
      const isLastByte = i === bytes.length - 1;
      const isLineStartDot = (i === 0 || current.length === 0) && b === 0x2e;
      const isTrailingWs = isLastByte && (b === 0x20 || b === 0x09);
      const mustEncode =
        b === 0x3d || // '='
        (b < 0x20 && b !== 0x09) ||
        b >= 0x7f ||
        isLineStartDot ||
        isTrailingWs;

      const token = mustEncode
        ? `=${b.toString(16).toUpperCase().padStart(2, '0')}`
        : String.fromCharCode(b);

      if (current.length + token.length > 75) {
        encodedLines.push(`${current}=`);
        // Guard leading '.' after soft line wrap as well
        current = token === '.' ? '=2E' : token;
      } else {
        current += token;
      }
    }
    encodedLines.push(current);
  }

  return encodedLines.join('\r\n');
}

export interface EmailMimeAttachment {
  filename: string;
  contentType: string;
  contentBase64: string;
  contentId?: string | undefined;
}

function wrapBase64(b64Raw: string): string {
  const clean = b64Raw.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += 76) {
    lines.push(clean.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

export function buildBasicRfc5322Mime(input: {
  from: string;
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text?: string;
  html?: string;
  headers?: Record<string, string>;
  attachments?: EmailMimeAttachment[];
  messageIdHeader?: string;
}): Buffer {
  const altBoundary = `----=_Alt_${createHash('sha256').update(uuidv7()).digest('hex').slice(0, 16)}`;
  const mixedBoundary = `----=_Mix_${createHash('sha256').update(uuidv7()).digest('hex').slice(0, 16)}`;
  const lines = [
    `From: ${formatRfc5322AddressHeader(input.from)}`,
    `To: ${input.to.map(stripHeaderControls).join(', ')}`,
    ...(input.cc && input.cc.length > 0 ? [`Cc: ${input.cc.map(stripHeaderControls).join(', ')}`] : []),
    ...(input.replyTo ? [`Reply-To: ${formatRfc5322AddressHeader(input.replyTo)}`] : []),
    `Subject: ${encodeSubjectHeader(input.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${formatRfc5322MessageId(input.from, input.messageIdHeader)}`,
    'MIME-Version: 1.0',
  ];

  if (input.headers) {
    for (const [rawName, rawVal] of Object.entries(input.headers)) {
      const name = stripHeaderControls(rawName);
      if (!name || !/^[a-zA-Z0-9-]+$/.test(name) || PROTECTED_HEADERS.has(name.toLowerCase())) {
        continue;
      }
      lines.push(`${name}: ${stripHeaderControls(rawVal)}`);
    }
  }

  const bodyLines: string[] = [];
  if (input.html && input.text) {
    bodyLines.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`, '');
    bodyLines.push(
      `--${altBoundary}`,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      encodeQuotedPrintable(input.text),
      ''
    );
    bodyLines.push(
      `--${altBoundary}`,
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      encodeQuotedPrintable(input.html),
      ''
    );
    bodyLines.push(`--${altBoundary}--`, '');
  } else if (input.html) {
    bodyLines.push(
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      encodeQuotedPrintable(input.html),
      ''
    );
  } else {
    bodyLines.push(
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      encodeQuotedPrintable(input.text ?? ''),
      ''
    );
  }

  const attachments = input.attachments ?? [];
  if (attachments.length === 0) {
    lines.push(...bodyLines);
  } else {
    lines.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`, '');
    lines.push(`--${mixedBoundary}`, ...bodyLines);
    for (const att of attachments) {
      const safeName = stripHeaderControls(att.filename).replace(/"/g, '_');
      const safeType = stripHeaderControls(att.contentType);
      lines.push(
        `--${mixedBoundary}`,
        `Content-Type: ${safeType}; name="${safeName}"`,
        'Content-Transfer-Encoding: base64',
        att.contentId
          ? `Content-ID: <${stripHeaderControls(att.contentId)}>`
          : `Content-Disposition: attachment; filename="${safeName}"`,
        '',
        wrapBase64(att.contentBase64),
        ''
      );
    }
    lines.push(`--${mixedBoundary}--`, '');
  }

  return Buffer.from(lines.join('\r\n'), 'utf8');
}

export function createEmailsRouter(deps: {
  store: EmailSubmissionStore;
  spool: SpoolWriter;
  jwtSecret?: string;
  apiKeys?: ApiKeyAuthenticator;
  domainStore?: DomainStore;
  senderIdentityStore?: SenderIdentityStore;
  filterSuppressedRecipients?: (orgId: string, emails: string[]) => Promise<string[]> | string[];
  enforceQuota?: (orgId: string, count: number) => Promise<void> | void;
  onSubmitted?: (entry: {
    messageId: string;
    organizationId: string;
    domainId: string;
    domainName: string;
    from: string;
    recipients: string[];
    subject: string;
    deduplicated: boolean;
    apiKeyId?: string | undefined;
    environment?: 'production' | 'test' | undefined;
  }) => Promise<void> | void;
}): Router {
  const router = Router();
  const auth = requireAuthOrApiKey({
    jwtSecret: deps.jwtSecret,
    apiKeys: deps.apiKeys,
    requiredScope: 'emails:send',
    allowedOrgRoles: ['owner', 'admin', 'developer'],
  });

  router.post('/emails', auth, async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) {
      throw new AppError(403, 'NO_ORG', 'Authenticated organization context required');
    }

    const parsed = sendEmailRequestSchema.parse(req.body);
    const fromDomain = parsed.from.split('@')[1]?.toLowerCase() ?? '';
    const requestedDomainId = parsed.domainId ?? req.header('x-domain-id') ?? undefined;

    if (
      req.auth?.apiKeyAllowedDomains &&
      req.auth.apiKeyAllowedDomains.length > 0 &&
      !req.auth.apiKeyAllowedDomains.some((d) => d.toLowerCase() === fromDomain)
    ) {
      throw new AppError(
        403,
        'DOMAIN_NOT_ALLOWED_FOR_KEY',
        `API key is restricted to domains [${req.auth.apiKeyAllowedDomains.join(', ')}] and cannot send from ${fromDomain}`
      );
    }

    if (parsed.attachments && parsed.attachments.length > 0) {
      let decodedTotal = 0;
      for (const att of parsed.attachments) {
        const clean = att.contentBase64.replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
          throw new AppError(400, 'INVALID_ATTACHMENT_BASE64', `Attachment "${att.filename}" has invalid base64 content`);
        }
        decodedTotal += Math.floor((clean.length * 3) / 4);
      }
      if (decodedTotal > 10 * 1024 * 1024) {
        throw new AppError(400, 'PAYLOAD_TOO_LARGE', 'Decoded attachment payload exceeds 10 MiB limit');
      }
    }

    let resolvedDomainId = requestedDomainId ?? '';
    let resolvedDomainName = fromDomain;
    let envelopeFromAddress = parsed.from;
    let effectiveReplyTo = parsed.replyTo;

    if (parsed.senderIdentityId && deps.senderIdentityStore && deps.domainStore) {
      const verified = await assertAuthorizedSenderIdentity({
        orgId,
        senderIdentityId: parsed.senderIdentityId,
        senderIdentityStore: deps.senderIdentityStore,
        domainStore: deps.domainStore,
      });
      if (verified.identity.fromEmail.toLowerCase() !== parsed.from.trim().toLowerCase()) {
        throw new AppError(
          403,
          'SENDER_IDENTITY_MISMATCH',
          `From address (${parsed.from}) does not match selected sender identity (${verified.identity.fromEmail})`
        );
      }
      resolvedDomainId = verified.domain.id;
      resolvedDomainName = verified.domain.domainName;
      if (!effectiveReplyTo && verified.identity.replyToEmail) {
        effectiveReplyTo = verified.identity.replyToEmail;
      }
    }

    if (deps.domainStore) {
      const domain = resolvedDomainId
        ? await deps.domainStore.getDomain(orgId, resolvedDomainId)
        : (await deps.domainStore.listDomains(orgId)).find((d) => d.domainName === fromDomain) ?? null;

      if (!domain) {
        throw new AppError(403, 'DOMAIN_NOT_OWNED', 'Sender domain is not registered under your organization');
      }
      if (!domain.ownershipVerifiedAt) {
        throw new AppError(403, 'DOMAIN_UNVERIFIED', 'Sender domain ownership is not verified');
      }
      if (!domain.sendingEnabled || domain.isSuspended) {
        throw new AppError(403, 'DOMAIN_SENDING_DISABLED', 'Sending is disabled or suspended for this domain');
      }
      if (domain.domainName !== fromDomain) {
        throw new AppError(403, 'SENDER_DOMAIN_MISMATCH', 'From address domain must match the verified domain');
      }
      resolvedDomainId = domain.id;
      resolvedDomainName = domain.domainName;
      if (domain.customReturnPathDomain) {
        envelopeFromAddress = `bounces+${domain.id}@${domain.customReturnPathDomain}`;
      }
    } else if (!resolvedDomainId) {
      throw new AppError(400, 'MISSING_DOMAIN', 'Verified sending domain is required');
    }

    const rawRecipients = [...parsed.to, ...(parsed.cc ?? []), ...(parsed.bcc ?? [])];
    const recipients = deps.filterSuppressedRecipients
      ? await deps.filterSuppressedRecipients(orgId, rawRecipients)
      : rawRecipients;

    if (recipients.length === 0) {
      throw new AppError(422, 'ALL_RECIPIENTS_SUPPRESSED', 'All recipients are on the suppression list');
    }

    if (deps.enforceQuota) {
      await deps.enforceQuota(orgId, recipients.length);
    }

    const mime = buildBasicRfc5322Mime({
      from: parsed.from,
      to: parsed.to,
      ...(parsed.cc && parsed.cc.length > 0 ? { cc: parsed.cc } : {}),
      ...(effectiveReplyTo !== undefined ? { replyTo: effectiveReplyTo } : {}),
      subject: parsed.subject,
      ...(parsed.text !== undefined ? { text: parsed.text } : {}),
      ...(parsed.html !== undefined ? { html: parsed.html } : {}),
      ...(parsed.headers !== undefined ? { headers: parsed.headers } : {}),
      ...(parsed.attachments !== undefined ? { attachments: parsed.attachments } : {}),
    });

    const { storageKey, sizeBytes } = await deps.spool.writeMime(orgId, mime);
    const traceId = randomBytes(16).toString('hex');
    const spanId = randomBytes(8).toString('hex');
    const traceparent = `00-${traceId}-${spanId}-01`;

    try {
      const result = await deps.store.submitTransactionalEmail({
        organizationId: orgId,
        domainId: resolvedDomainId,
        ...(parsed.idempotencyKey !== undefined ? { idempotencyKey: parsed.idempotencyKey } : {}),
        traceparent,
        from: parsed.from,
        envelopeFrom: envelopeFromAddress,
        recipients,
        subject: parsed.subject,
        bodyStorageKey: storageKey,
        sizeBytes,
        ...(req.auth?.apiKeyId ? { apiKeyId: req.auth.apiKeyId } : {}),
      });

      if (req.auth?.apiKeyId && deps.apiKeys?.recordUsage && !result.deduplicated) {
        void Promise.resolve(
          deps.apiKeys.recordUsage({
            organizationId: orgId,
            credentialType: 'api_key',
            credentialId: req.auth.apiKeyId,
            emailsSubmitted: result.recipientCount,
          })
        ).catch(() => undefined);
      }

      if (deps.onSubmitted) {
        await Promise.resolve(
          deps.onSubmitted({
            messageId: result.messageId,
            organizationId: orgId,
            domainId: resolvedDomainId,
            domainName: resolvedDomainName,
            from: parsed.from,
            recipients,
            subject: parsed.subject,
            deduplicated: result.deduplicated,
            apiKeyId: req.auth?.apiKeyId,
            environment: req.auth?.apiKeyEnvironment,
          })
        ).catch(() => undefined);
      }

      res.setHeader('x-trace-id', traceId);
      res.status(202).json({
        id: result.messageId,
        status: 'queued',
        recipientCount: result.recipientCount,
        deduplicated: result.deduplicated,
        traceId,
      });
    } catch (err) {
      if (deps.spool.deleteMime) {
        await deps.spool.deleteMime(storageKey);
      }
      throw err;
    }
  });

  return router;
}
