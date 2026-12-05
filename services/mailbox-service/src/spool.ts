import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';

export interface SpoolWriter {
  writeMime(organizationId: string, mimeBytes: Buffer): Promise<{ storageKey: string; sizeBytes: number }>;
}

export class LocalSpoolWriter implements SpoolWriter {
  constructor(private readonly spoolDir: string) {}

  async writeMime(
    organizationId: string,
    mimeBytes: Buffer,
  ): Promise<{ storageKey: string; sizeBytes: number }> {
    const id = randomUUID();
    const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeOrg) {
      throw new Error('Invalid organization identifier for spool write');
    }
    const shard = id.slice(0, 2);
    const absDir = path.join(this.spoolDir, safeOrg, shard);
    await mkdir(absDir, { recursive: true });
    const storageKey = path.posix.join(safeOrg, shard, `${id}.eml`);
    await writeFile(path.join(this.spoolDir, storageKey), mimeBytes);
    return { storageKey, sizeBytes: mimeBytes.byteLength };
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
    },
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
    mimeBytes: Buffer,
  ): Promise<{ storageKey: string; sizeBytes: number }> {
    const id = randomUUID();
    const safeOrg = organizationId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeOrg) {
      throw new Error('Invalid organization identifier for S3 spool write');
    }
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
      throw new Error(`S3 spool PUT failed with HTTP ${res.status}`);
    }
    return { storageKey, sizeBytes: mimeBytes.byteLength };
  }
}

export function createSpoolWriterFromEnv(): SpoolWriter {
  const backend = process.env.SPOOL_BACKEND ?? 'local';
  if (
    backend === 's3' &&
    process.env.S3_ENDPOINT &&
    process.env.S3_BUCKET &&
    process.env.S3_ACCESS_KEY &&
    process.env.S3_SECRET_KEY
  ) {
    return new S3SpoolWriter({
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION ?? 'us-east-1',
      bucket: process.env.S3_BUCKET,
      accessKey: process.env.S3_ACCESS_KEY,
      secretKey: process.env.S3_SECRET_KEY,
    });
  }
  return new LocalSpoolWriter(process.env.SPOOL_DIR ?? '/var/spool/mailplat');
}

export interface WebmailDispatchContext {
  mailboxId: string;
  organizationId: string;
  domainId: string;
  domainName: string;
  customReturnPathDomain: string | null;
  displayName: string;
  quotaBytes: number;
  usedBytes: number;
}

export async function lookupActiveMailboxContext(
  pool: Pool,
  mailboxEmail: string,
): Promise<WebmailDispatchContext | null> {
  const res = await pool.query<{
    mailbox_id: string;
    organization_id: string;
    domain_id: string;
    domain_name: string;
    custom_return_path_domain: string | null;
    display_name: string;
    quota_bytes: string | number;
    used_bytes: string | number;
    is_suspended: boolean;
    hosting_enabled: boolean;
  }>(
    `SELECT m.id::text AS mailbox_id,
            m.organization_id::text,
            m.domain_id::text,
            d.domain_name::text,
            d.custom_return_path_domain::text,
            m.display_name,
            m.quota_bytes,
            m.used_bytes,
            d.is_suspended,
            d.hosting_enabled
       FROM mailboxes m
       JOIN domains d ON d.id = m.domain_id
      WHERE m.email_address = $1
        AND m.status = 'active'
      LIMIT 1`,
    [mailboxEmail.trim().toLowerCase()],
  );
  const row = res.rows[0];
  if (!row || row.is_suspended || !row.hosting_enabled) return null;
  return {
    mailboxId: row.mailbox_id,
    organizationId: row.organization_id,
    domainId: row.domain_id,
    domainName: row.domain_name,
    customReturnPathDomain: row.custom_return_path_domain,
    displayName: row.display_name,
    quotaBytes: Number(row.quota_bytes),
    usedBytes: Number(row.used_bytes),
  };
}

export interface QueuedRecipientEntry {
  email: string;
  type: 'to' | 'cc' | 'bcc';
}

/**
 * Spools raw RFC 5322 email bytes and writes transactional outbox rows
 * so `scheduler` + `mail-engine` DKIM-sign and deliver the message via SMTP.
 */
export async function enqueueWebmailOutbound(
  pool: Pool,
  spool: SpoolWriter,
  ctx: WebmailDispatchContext,
  params: {
    mailboxEmail: string;
    headerFrom: string;
    subject: string;
    messageIdHeader: string;
    mimeBytes: Buffer;
    recipients: QueuedRecipientEntry[];
  },
): Promise<{ messageId: string; storageKey: string; sizeBytes: number }> {
  const { storageKey, sizeBytes } = await spool.writeMime(ctx.organizationId, params.mimeBytes);
  const messageId = randomUUID();
  const returnDomain = ctx.customReturnPathDomain || ctx.domainName;
  const envelopeFrom = `bounces+${messageId}@${returnDomain}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO messages (
         id, organization_id, domain_id, campaign_id, source_type, direction,
         envelope_from, header_from, subject, message_id_header,
         body_storage_key, size_bytes, state
       ) VALUES ($1, $2, $3, NULL, 'webmail', 'outbound', $4, $5, $6, $7, $8, $9, 'queued')`,
      [
        messageId,
        ctx.organizationId,
        ctx.domainId,
        envelopeFrom,
        params.headerFrom,
        params.subject,
        params.messageIdHeader,
        storageKey,
        sizeBytes,
      ],
    );

    const seen = new Set<string>();
    for (const rcpt of params.recipients) {
      const normalized = rcpt.email.trim().toLowerCase();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);

      const recipientId = randomUUID();
      const recipientDomain = normalized.split('@')[1] ?? 'unknown';

      await client.query(
        `INSERT INTO message_recipients (
           id, message_id, organization_id, recipient_email, recipient_domain, recipient_type, state
         ) VALUES ($1, $2, $3, $4, $5, $6, 'queued')`,
        [recipientId, messageId, ctx.organizationId, normalized, recipientDomain, rcpt.type],
      );

      const job = {
        messageId,
        recipientId,
        organizationId: ctx.organizationId,
        domainId: ctx.domainId,
        sourceType: 'webmail',
        envelopeFrom,
        recipientEmail: normalized,
        bodyStorageKey: storageKey,
        ipPoolId: null,
        attemptNo: 1,
      };

      await client.query(
        `INSERT INTO outbox_events (aggregate_type, aggregate_id, exchange, routing_key, payload)
         VALUES ('message', $1, 'mail.events', 'mail.outbound.tx', $2::jsonb)`,
        [messageId, JSON.stringify(job)],
      );
    }

    await client.query('COMMIT');
    return { messageId, storageKey, sizeBytes };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
