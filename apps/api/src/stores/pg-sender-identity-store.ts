import type {
  SenderIdentityItem,
  SenderIdentityStatus,
  SenderIdentityVerificationStatus,
} from '@mail/shared-types';
import type { Pool } from 'pg';
import { AppError } from '../middleware/error-handler.js';
import type { SenderIdentityStore } from '../routes/sender-identities.js';
import { uuidv7 } from '../utils/uuidv7.js';

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function isoOrNull(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

export class PgSenderIdentityStore implements SenderIdentityStore {
  constructor(private readonly pool: Pool) {}

  private static readonly BASE_SELECT = `
    SELECT si.id::text, si.organization_id::text, si.domain_id::text,
           d.domain_name::text AS domain_name,
           (d.ownership_verified_at IS NOT NULL) AS domain_verified,
           d.sending_enabled AS domain_sending_enabled,
           d.is_suspended AS domain_suspended,
           si.name, si.from_email::text, si.reply_to_email::text,
           si.status, si.verification_status, si.verified_at,
           si.created_at, si.updated_at
      FROM sender_identities si
      JOIN domains d ON d.id = si.domain_id AND d.organization_id = si.organization_id
  `;

  private mapRow(r: Record<string, unknown>): SenderIdentityItem {
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      domainId: String(r.domain_id),
      domainName: String(r.domain_name).toLowerCase(),
      domainVerified: Boolean(r.domain_verified),
      domainSendingEnabled: Boolean(r.domain_sending_enabled),
      domainSuspended: Boolean(r.domain_suspended),
      name: String(r.name),
      fromEmail: String(r.from_email).toLowerCase(),
      replyToEmail: (r.reply_to_email as string | null)?.toLowerCase() ?? null,
      status: r.status === 'inactive' ? 'inactive' : 'active',
      verificationStatus:
        r.verification_status === 'pending' || r.verification_status === 'failed'
          ? r.verification_status
          : 'verified',
      verifiedAt: isoOrNull(r.verified_at as Date | string | null),
      createdAt: iso(r.created_at as Date | string),
      updatedAt: iso(r.updated_at as Date | string),
    };
  }

  async listSenderIdentities(orgId: string): Promise<SenderIdentityItem[]> {
    const res = await this.pool.query(
      `${PgSenderIdentityStore.BASE_SELECT}
       WHERE si.organization_id = $1
       ORDER BY si.created_at DESC`,
      [orgId]
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async listAvailableSenderIdentities(orgId: string): Promise<SenderIdentityItem[]> {
    const res = await this.pool.query(
      `${PgSenderIdentityStore.BASE_SELECT}
       WHERE si.organization_id = $1
         AND si.status = 'active'
         AND si.verification_status = 'verified'
         AND d.ownership_verified_at IS NOT NULL
         AND d.sending_enabled = TRUE
         AND d.is_suspended = FALSE
       ORDER BY si.created_at DESC`,
      [orgId]
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async getSenderIdentity(orgId: string, id: string): Promise<SenderIdentityItem | null> {
    if (!UUID_RX.test(id)) return null;
    const res = await this.pool.query(
      `${PgSenderIdentityStore.BASE_SELECT}
       WHERE si.organization_id = $1 AND si.id = $2
       LIMIT 1`,
      [orgId, id]
    );
    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  async findSenderIdentityByEmail(orgId: string, fromEmail: string): Promise<SenderIdentityItem | null> {
    const res = await this.pool.query(
      `${PgSenderIdentityStore.BASE_SELECT}
       WHERE si.organization_id = $1 AND LOWER(si.from_email::text) = LOWER($2)
       LIMIT 1`,
      [orgId, fromEmail.trim()]
    );
    return res.rows[0] ? this.mapRow(res.rows[0]) : null;
  }

  async createSenderIdentity(input: {
    organizationId: string;
    domainId: string;
    domainName: string;
    domainVerified: boolean;
    domainSendingEnabled: boolean;
    domainSuspended: boolean;
    name: string;
    fromEmail: string;
    replyToEmail: string | null;
    verificationStatus: SenderIdentityVerificationStatus;
    verifiedAt: string | null;
  }): Promise<SenderIdentityItem> {
    const id = uuidv7();
    try {
      await this.pool.query(
        `INSERT INTO sender_identities (
           id, organization_id, domain_id, name, from_email, reply_to_email, status, verification_status, verified_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8)`,
        [
          id,
          input.organizationId,
          input.domainId,
          input.name.trim(),
          input.fromEmail.trim().toLowerCase(),
          input.replyToEmail?.trim().toLowerCase() || null,
          input.verificationStatus,
          input.verifiedAt,
        ]
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new AppError(
          409,
          'SENDER_IDENTITY_EXISTS',
          `Sender identity ${input.fromEmail.toLowerCase()} already exists in this organization`
        );
      }
      throw err;
    }
    const created = await this.getSenderIdentity(input.organizationId, id);
    if (!created) throw new Error('Failed reading newly created sender identity');
    return created;
  }

  async updateSenderIdentity(
    orgId: string,
    id: string,
    patch: {
      name?: string;
      replyToEmail?: string | null;
      status?: SenderIdentityStatus;
      verificationStatus?: SenderIdentityVerificationStatus;
      verifiedAt?: string | null;
    }
  ): Promise<SenderIdentityItem | null> {
    if (!UUID_RX.test(id)) return null;
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [orgId, id];
    const add = (col: string, val: unknown) => {
      vals.push(val);
      sets.push(`${col} = $${vals.length}`);
    };
    if (patch.name !== undefined) add('name', patch.name.trim());
    if (patch.replyToEmail !== undefined) add('reply_to_email', patch.replyToEmail?.trim().toLowerCase() || null);
    if (patch.status !== undefined) add('status', patch.status);
    if (patch.verificationStatus !== undefined) add('verification_status', patch.verificationStatus);
    if (patch.verifiedAt !== undefined) add('verified_at', patch.verifiedAt);

    await this.pool.query(
      `UPDATE sender_identities SET ${sets.join(', ')} WHERE organization_id = $1 AND id = $2`,
      vals
    );
    return this.getSenderIdentity(orgId, id);
  }

  async deleteSenderIdentity(orgId: string, id: string): Promise<boolean> {
    if (!UUID_RX.test(id)) return false;
    const res = await this.pool.query(
      `DELETE FROM sender_identities WHERE organization_id = $1 AND id = $2`,
      [orgId, id]
    );
    return (res.rowCount ?? 0) > 0;
  }
}
