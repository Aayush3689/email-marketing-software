import { randomUUID } from 'node:crypto';
import type {
  SenderIdentityItem,
  SenderIdentityStatus,
  SenderIdentityVerificationStatus,
} from '@mail/shared-types';
import { createSenderIdentitySchema, updateSenderIdentitySchema } from '@mail/validation';
import { Router } from 'express';
import { requireAuth, requireOrgRole } from '../auth/security.js';
import { AppError } from '../middleware/error-handler.js';
import type { DomainRecord, DomainStore } from './domains.js';

export interface SenderIdentityStore {
  listSenderIdentities(orgId: string): Promise<SenderIdentityItem[]>;
  listAvailableSenderIdentities(orgId: string): Promise<SenderIdentityItem[]>;
  getSenderIdentity(orgId: string, id: string): Promise<SenderIdentityItem | null>;
  findSenderIdentityByEmail(orgId: string, fromEmail: string): Promise<SenderIdentityItem | null>;
  createSenderIdentity(input: {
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
  }): Promise<SenderIdentityItem>;
  updateSenderIdentity(
    orgId: string,
    id: string,
    patch: {
      name?: string;
      replyToEmail?: string | null;
      status?: SenderIdentityStatus;
      verificationStatus?: SenderIdentityVerificationStatus;
      verifiedAt?: string | null;
    }
  ): Promise<SenderIdentityItem | null>;
  deleteSenderIdentity(orgId: string, id: string): Promise<boolean>;
}

export class InMemorySenderIdentityStore implements SenderIdentityStore {
  private readonly items = new Map<string, SenderIdentityItem>();

  constructor(private readonly domainStore?: DomainStore) {}

  private async enrich(item: SenderIdentityItem): Promise<SenderIdentityItem> {
    if (!this.domainStore) return item;
    const dom = await this.domainStore.getDomain(item.organizationId, item.domainId);
    if (!dom) return item;
    return {
      ...item,
      domainName: dom.domainName,
      domainVerified: Boolean(dom.ownershipVerifiedAt),
      domainSendingEnabled: dom.sendingEnabled,
      domainSuspended: dom.isSuspended,
    };
  }

  async listSenderIdentities(orgId: string): Promise<SenderIdentityItem[]> {
    const raw = [...this.items.values()]
      .filter((x) => x.organizationId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Promise.all(raw.map((x) => this.enrich(x)));
  }

  async listAvailableSenderIdentities(orgId: string): Promise<SenderIdentityItem[]> {
    const all = await this.listSenderIdentities(orgId);
    return all.filter(
      (x) =>
        x.status === 'active' &&
        x.verificationStatus === 'verified' &&
        x.domainVerified &&
        x.domainSendingEnabled &&
        !x.domainSuspended
    );
  }

  async getSenderIdentity(orgId: string, id: string): Promise<SenderIdentityItem | null> {
    const found = this.items.get(id);
    if (!found || found.organizationId !== orgId) return null;
    return this.enrich(found);
  }

  async findSenderIdentityByEmail(orgId: string, fromEmail: string): Promise<SenderIdentityItem | null> {
    const target = fromEmail.trim().toLowerCase();
    for (const x of this.items.values()) {
      if (x.organizationId === orgId && x.fromEmail.toLowerCase() === target) {
        return this.enrich(x);
      }
    }
    return null;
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
    const normalizedEmail = input.fromEmail.trim().toLowerCase();
    const dup = [...this.items.values()].find(
      (x) => x.organizationId === input.organizationId && x.fromEmail.toLowerCase() === normalizedEmail
    );
    if (dup) {
      throw new AppError(409, 'SENDER_IDENTITY_EXISTS', `Sender identity ${normalizedEmail} already exists in this organization`);
    }
    const now = new Date().toISOString();
    const rec: SenderIdentityItem = {
      id: randomUUID(),
      organizationId: input.organizationId,
      domainId: input.domainId,
      domainName: input.domainName,
      domainVerified: input.domainVerified,
      domainSendingEnabled: input.domainSendingEnabled,
      domainSuspended: input.domainSuspended,
      name: input.name.trim(),
      fromEmail: normalizedEmail,
      replyToEmail: input.replyToEmail?.trim().toLowerCase() || null,
      status: 'active',
      verificationStatus: input.verificationStatus,
      verifiedAt: input.verifiedAt,
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(rec.id, rec);
    return rec;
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
    const found = this.items.get(id);
    if (!found || found.organizationId !== orgId) return null;
    if (patch.name !== undefined) found.name = patch.name.trim();
    if (patch.replyToEmail !== undefined) found.replyToEmail = patch.replyToEmail?.trim().toLowerCase() || null;
    if (patch.status !== undefined) found.status = patch.status;
    if (patch.verificationStatus !== undefined) found.verificationStatus = patch.verificationStatus;
    if (patch.verifiedAt !== undefined) found.verifiedAt = patch.verifiedAt;
    found.updatedAt = new Date().toISOString();
    return this.enrich(found);
  }

  async deleteSenderIdentity(orgId: string, id: string): Promise<boolean> {
    const found = this.items.get(id);
    if (!found || found.organizationId !== orgId) return false;
    return this.items.delete(id);
  }
}

export async function assertAuthorizedSenderIdentity(params: {
  orgId: string;
  senderIdentityId: string;
  senderIdentityStore: SenderIdentityStore;
  domainStore: DomainStore;
}): Promise<{ identity: SenderIdentityItem; domain: DomainRecord }> {
  const identity = await params.senderIdentityStore.getSenderIdentity(params.orgId, params.senderIdentityId);
  if (!identity) {
    throw new AppError(404, 'SENDER_IDENTITY_NOT_FOUND', 'Selected sender identity does not exist in your organization');
  }
  if (identity.status !== 'active') {
    throw new AppError(409, 'SENDER_IDENTITY_INACTIVE', `Sender identity ${identity.fromEmail} is inactive. Activate it or choose another sender.`);
  }
  if (identity.verificationStatus !== 'verified') {
    throw new AppError(403, 'SENDER_IDENTITY_UNVERIFIED', `Sender identity ${identity.fromEmail} has not completed verification.`);
  }
  const domain = await params.domainStore.getDomain(params.orgId, identity.domainId);
  if (!domain) {
    throw new AppError(403, 'DOMAIN_NOT_FOUND', 'Associated sending domain is no longer available in this organization');
  }
  if (domain.isSuspended) {
    throw new AppError(403, 'DOMAIN_SUSPENDED', `Domain ${domain.domainName} is suspended`);
  }
  if (!domain.ownershipVerifiedAt) {
    throw new AppError(403, 'DOMAIN_NOT_VERIFIED', `Domain ${domain.domainName} must pass ownership verification first`);
  }
  if (!domain.sendingEnabled) {
    throw new AppError(403, 'DOMAIN_SENDING_DISABLED', `Outbound sending is disabled on ${domain.domainName}`);
  }
  const emailDomain = identity.fromEmail.split('@')[1]?.toLowerCase();
  if (emailDomain !== domain.domainName.toLowerCase()) {
    throw new AppError(400, 'SENDER_DOMAIN_MISMATCH', 'Sender email domain does not match its authorized domain');
  }
  return { identity, domain };
}

export function createSenderIdentitiesRouter(deps: {
  store: SenderIdentityStore;
  domainStore: DomainStore;
  jwtSecret: string;
}): Router {
  const router = Router();
  const auth = requireAuth(deps.jwtSecret);

  router.get(
    '/sender-identities',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const senderIdentities = await deps.store.listSenderIdentities(req.auth!.orgId!);
      res.json({ senderIdentities });
    }
  );

  router.get(
    '/sender-identities/available',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const senderIdentities = await deps.store.listAvailableSenderIdentities(req.auth!.orgId!);
      res.json({ senderIdentities });
    }
  );

  router.get(
    '/sender-identities/:id',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const item = await deps.store.getSenderIdentity(req.auth!.orgId!, String(req.params.id ?? ''));
      if (!item) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');
      res.json({ senderIdentity: item });
    }
  );

  router.post(
    '/sender-identities',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth!.orgId!;
      const parsed = createSenderIdentitySchema.parse(req.body);
      const domain = await deps.domainStore.getDomain(orgId, parsed.domainId);
      if (!domain) {
        throw new AppError(404, 'DOMAIN_NOT_FOUND', 'Selected sending domain not found in your organization');
      }
      if (domain.isSuspended) {
        throw new AppError(403, 'DOMAIN_SUSPENDED', `Domain ${domain.domainName} is suspended and cannot create sender identities`);
      }
      if (!domain.ownershipVerifiedAt) {
        throw new AppError(403, 'DOMAIN_NOT_VERIFIED', `Verify ownership of ${domain.domainName} before creating a sender identity`);
      }
      if (!domain.sendingEnabled) {
        throw new AppError(403, 'DOMAIN_SENDING_DISABLED', `Enable outbound sending on ${domain.domainName} before creating a sender identity`);
      }

      const emailDomain = parsed.fromEmail.split('@')[1]?.toLowerCase() ?? '';
      if (emailDomain !== domain.domainName.toLowerCase()) {
        throw new AppError(
          400,
          'SENDER_DOMAIN_MISMATCH',
          `From email domain (${emailDomain}) must match the selected verified sending domain (${domain.domainName})`
        );
      }

      const verificationStatus: SenderIdentityVerificationStatus = parsed.requireMailboxVerification ? 'pending' : 'verified';
      const senderIdentity = await deps.store.createSenderIdentity({
        organizationId: orgId,
        domainId: domain.id,
        domainName: domain.domainName,
        domainVerified: Boolean(domain.ownershipVerifiedAt),
        domainSendingEnabled: domain.sendingEnabled,
        domainSuspended: domain.isSuspended,
        name: parsed.name,
        fromEmail: parsed.fromEmail,
        replyToEmail: parsed.replyToEmail ?? null,
        verificationStatus,
        verifiedAt: verificationStatus === 'verified' ? new Date().toISOString() : null,
      });

      res.status(201).json({ senderIdentity });
    }
  );

  router.patch(
    '/sender-identities/:id',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth!.orgId!;
      const id = String(req.params.id ?? '');
      const existing = await deps.store.getSenderIdentity(orgId, id);
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');

      const parsed = updateSenderIdentitySchema.parse(req.body);
      if (parsed.status === 'active') {
        const domain = await deps.domainStore.getDomain(orgId, existing.domainId);
        if (!domain || domain.isSuspended || !domain.ownershipVerifiedAt || !domain.sendingEnabled) {
          throw new AppError(409, 'DOMAIN_NOT_READY', 'Cannot activate sender identity while its domain is unverified, disabled, or suspended');
        }
      }

      const updated = await deps.store.updateSenderIdentity(orgId, id, {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.replyToEmail !== undefined ? { replyToEmail: parsed.replyToEmail } : {}),
        ...(parsed.status !== undefined ? { status: parsed.status } : {}),
      });
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');
      res.json({ senderIdentity: updated });
    }
  );

  router.post(
    '/sender-identities/:id/activate',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth!.orgId!;
      const id = String(req.params.id ?? '');
      const existing = await deps.store.getSenderIdentity(orgId, id);
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');

      const domain = await deps.domainStore.getDomain(orgId, existing.domainId);
      if (!domain || domain.isSuspended || !domain.ownershipVerifiedAt || !domain.sendingEnabled) {
        throw new AppError(409, 'DOMAIN_NOT_READY', 'Associated domain must be verified, active, and enabled for outbound sending');
      }

      const updated = await deps.store.updateSenderIdentity(orgId, id, { status: 'active' });
      res.json({ senderIdentity: updated });
    }
  );

  router.post(
    '/sender-identities/:id/deactivate',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const updated = await deps.store.updateSenderIdentity(req.auth!.orgId!, String(req.params.id ?? ''), {
        status: 'inactive',
      });
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');
      res.json({ senderIdentity: updated });
    }
  );

  router.post(
    '/sender-identities/:id/validate',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth!.orgId!;
      const id = String(req.params.id ?? '');
      const existing = await deps.store.getSenderIdentity(orgId, id);
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');

      const domain = await deps.domainStore.getDomain(orgId, existing.domainId);
      const domainOk = Boolean(domain && !domain.isSuspended && domain.ownershipVerifiedAt && domain.sendingEnabled);
      const nextVerif: SenderIdentityVerificationStatus = domainOk ? 'verified' : 'failed';
      const updated = await deps.store.updateSenderIdentity(orgId, id, {
        verificationStatus: nextVerif,
        verifiedAt: domainOk ? existing.verifiedAt ?? new Date().toISOString() : null,
      });
      res.json({
        valid: domainOk && existing.status === 'active',
        senderIdentity: updated,
        reason: domainOk ? null : 'Associated domain is unverified, sending-disabled, or suspended',
      });
    }
  );

  router.delete(
    '/sender-identities/:id',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const deleted = await deps.store.deleteSenderIdentity(req.auth!.orgId!, String(req.params.id ?? ''));
      if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Sender identity not found');
      res.status(204).send();
    }
  );

  return router;
}
