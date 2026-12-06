import { randomBytes, randomUUID } from 'node:crypto';
import net from 'node:net';
import type {
  CredentialEnvironment,
  SmtpConnectionConfigInfo,
  SmtpTestConnectionResult,
} from '@mail/shared-types';
import {
  createApiKeyRequestSchema,
  createSmtpCredentialRequestSchema,
  normalizeDomainName,
  testSmtpConnectionRequestSchema,
} from '@mail/validation';
import { type Request, Router } from 'express';
import {
  type ApiKeyUsageEvent,
  hashPasswordArgon2id,
  hashTokenSha256,
  requireAuth,
  requireOrgRole,
} from '../auth/security.js';
import { AppError } from '../middleware/error-handler.js';
import { runLiveSmtpConnectionTest } from '../services/smtp-tester.js';
import type { AsyncCompatible } from '../utils/async-store.js';
import type { DomainRecord, DomainStore } from './domains.js';

export interface ApiKeyRecord {
  id: string;
  organizationId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  environment: CredentialEnvironment;
  scopes: string[];
  allowedDomains: string[];
  ipAllowlist: string[];
  rateLimitRpm: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface SmtpCredentialRecord {
  id: string;
  organizationId: string;
  domainId: string | null;
  domainName?: string | null | undefined;
  name: string;
  environment: CredentialEnvironment;
  username: string;
  passwordHash: string;
  allowedSenderPatterns: string[];
  maxRatePerMin: number;
  lastUsedAt: string | null;
  failedAuthCount: number;
  lastAuthFailureAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CredentialUsageBucketRecord {
  organizationId: string;
  credentialType: 'api_key' | 'smtp';
  credentialId: string;
  bucketHour: string;
  requestsTotal: number;
  requestsSuccess: number;
  requestsFailed: number;
  status2xx: number;
  status4xx: number;
  status5xx: number;
  rateLimitHits: number;
  emailsSubmitted: number;
  authAttempts: number;
  authSuccess: number;
  authFailure: number;
  smtpSessions: number;
  messagesAccepted: number;
}

export interface SmtpRuntimeEndpointConfig {
  connectionInfo: SmtpConnectionConfigInfo;
  connectHost: string;
  connectStarttlsPort: number;
  connectTlsPort: number;
  rejectUnauthorized: boolean;
}

export interface CredentialAuditInput {
  actorUserId: string | null;
  actorIp: string | null;
  organizationId: string;
  action: string;
  resourceType: 'api_key' | 'smtp_credential';
  resourceId: string;
  beforeState?: unknown;
  afterState?: unknown;
}

export interface CreateApiKeyInput {
  organizationId: string;
  name: string;
  environment?: CredentialEnvironment | undefined;
  scopes: string[];
  allowedDomains?: string[] | undefined;
  ipAllowlist?: string[] | undefined;
  rateLimitRpm: number;
  expiresAt?: string | null | undefined;
}

export interface CreateSmtpCredentialInput {
  organizationId: string;
  domainId: string | null;
  name?: string | undefined;
  environment?: CredentialEnvironment | undefined;
  allowedSenderPatterns: string[];
  maxRatePerMin: number;
  expiresAt?: string | null | undefined;
}

const SENDER_PATTERN_RX = /^(\*|[a-z0-9._+-]+)@[a-z0-9.-]+\.[a-z]{2,}$/;

function validateIpOrCidrEntry(raw: string): string {
  const trimmed = raw.trim();
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx > 0) {
    const ipPart = trimmed.slice(0, slashIdx);
    const prefix = Number(trimmed.slice(slashIdx + 1));
    if (!net.isIPv4(ipPart) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      throw new AppError(400, 'INVALID_IP_ALLOWLIST', `Invalid IPv4 CIDR range: ${trimmed}`);
    }
    return `${ipPart}/${prefix}`;
  }
  if (net.isIP(trimmed) === 0) {
    throw new AppError(400, 'INVALID_IP_ALLOWLIST', `Invalid IP address in allowlist: ${trimmed}`);
  }
  return trimmed;
}

function toHourIso(tsMs = Date.now()): string {
  const d = new Date(tsMs);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

export function smtpPatternMatchesEmail(email: string, patterns: readonly string[]): boolean {
  const lower = email.trim().toLowerCase();
  const domain = lower.split('@')[1] ?? '';
  return patterns.some((raw) => {
    const pat = raw.trim().toLowerCase();
    if (pat === lower) return true;
    if (pat.startsWith('*@')) {
      return domain === pat.slice(2);
    }
    return false;
  });
}

export class InMemoryCredentialsStore {
  private readonly apiKeys = new Map<string, ApiKeyRecord>();
  private readonly smtpCreds = new Map<string, SmtpCredentialRecord>();
  private readonly usageBuckets = new Map<string, CredentialUsageBucketRecord>();
  private readonly domainNameLookup?: (orgId: string, domainId: string) => Promise<string | null> | string | null;

  constructor(domainNameLookup?: (orgId: string, domainId: string) => Promise<string | null> | string | null) {
    if (domainNameLookup) this.domainNameLookup = domainNameLookup;
  }

  listApiKeys(orgId: string): Omit<ApiKeyRecord, 'keyHash'>[] {
    return [...this.apiKeys.values()]
      .filter((k) => k.organizationId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ keyHash: _h, ...pub }) => pub);
  }

  getApiKey(orgId: string, id: string): Omit<ApiKeyRecord, 'keyHash'> | null {
    const found = this.apiKeys.get(id);
    if (!found || found.organizationId !== orgId) return null;
    const { keyHash: _h, ...pub } = found;
    return pub;
  }

  createApiKey(
    orgIdOrInput: string | CreateApiKeyInput,
    legacyName?: string,
    legacyScopes?: string[],
    legacyRateLimitRpm?: number
  ) {
    const input: CreateApiKeyInput =
      typeof orgIdOrInput === 'string'
        ? {
            organizationId: orgIdOrInput,
            name: legacyName ?? 'API Key',
            scopes: legacyScopes ?? ['emails:send'],
            rateLimitRpm: legacyRateLimitRpm ?? 600,
          }
        : orgIdOrInput;
    const env: CredentialEnvironment = input.environment ?? 'production';
    const prefixBase = env === 'test' ? 'mk_test_' : 'mk_live_';
    const secret = `${prefixBase}${randomBytes(24).toString('base64url')}`;
    const record: ApiKeyRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      name: input.name,
      keyPrefix: secret.slice(0, 14),
      keyHash: hashTokenSha256(secret),
      environment: env,
      scopes: [...input.scopes],
      allowedDomains: [...(input.allowedDomains ?? [])],
      ipAllowlist: [...(input.ipAllowlist ?? [])],
      rateLimitRpm: input.rateLimitRpm,
      lastUsedAt: null,
      expiresAt: input.expiresAt ?? null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.apiKeys.set(record.id, record);
    const { keyHash: _h, ...pub } = record;
    return { apiKey: pub, secret };
  }

  rotateApiKey(orgId: string, id: string) {
    const existing = this.apiKeys.get(id);
    if (!existing || existing.organizationId !== orgId || existing.revokedAt) {
      return null;
    }
    const prefixBase = existing.environment === 'test' ? 'mk_test_' : 'mk_live_';
    const secret = `${prefixBase}${randomBytes(24).toString('base64url')}`;
    existing.keyPrefix = secret.slice(0, 14);
    existing.keyHash = hashTokenSha256(secret);
    const { keyHash: _h, ...pub } = existing;
    return { apiKey: pub, secret };
  }

  revokeApiKey(orgId: string, id: string): boolean {
    const existing = this.apiKeys.get(id);
    if (!existing || existing.organizationId !== orgId || existing.revokedAt) return false;
    existing.revokedAt = new Date().toISOString();
    return true;
  }

  deleteApiKey(orgId: string, id: string): boolean {
    const existing = this.apiKeys.get(id);
    if (!existing || existing.organizationId !== orgId) return false;
    if (!existing.revokedAt) {
      throw new AppError(409, 'KEY_MUST_BE_REVOKED', 'Revoke an active API key before permanently deleting it');
    }
    return this.apiKeys.delete(id);
  }

  findActiveByHash(keyHash: string) {
    const match = [...this.apiKeys.values()].find(
      (k) => k.keyHash === keyHash && k.revokedAt === null
    );
    if (!match) return null;
    return {
      id: match.id,
      organizationId: match.organizationId,
      environment: match.environment,
      scopes: match.scopes,
      allowedDomains: match.allowedDomains,
      ipAllowlist: match.ipAllowlist,
      rateLimitRpm: match.rateLimitRpm,
      expiresAt: match.expiresAt,
      revokedAt: match.revokedAt,
    };
  }

  touchLastUsed(id: string): void {
    const existing = this.apiKeys.get(id);
    if (existing) {
      existing.lastUsedAt = new Date().toISOString();
    }
  }

  recordUsage(event: ApiKeyUsageEvent): void {
    const hour = toHourIso();
    const mapKey = `${event.organizationId}:${event.credentialType}:${event.credentialId}:${hour}`;
    const existing = this.usageBuckets.get(mapKey) ?? {
      organizationId: event.organizationId,
      credentialType: event.credentialType,
      credentialId: event.credentialId,
      bucketHour: hour,
      requestsTotal: 0,
      requestsSuccess: 0,
      requestsFailed: 0,
      status2xx: 0,
      status4xx: 0,
      status5xx: 0,
      rateLimitHits: 0,
      emailsSubmitted: 0,
      authAttempts: 0,
      authSuccess: 0,
      authFailure: 0,
      smtpSessions: 0,
      messagesAccepted: 0,
    };
    existing.requestsTotal += event.requestsTotal ?? 0;
    existing.requestsSuccess += event.requestsSuccess ?? 0;
    existing.requestsFailed += event.requestsFailed ?? 0;
    existing.status2xx += event.status2xx ?? 0;
    existing.status4xx += event.status4xx ?? 0;
    existing.status5xx += event.status5xx ?? 0;
    existing.rateLimitHits += event.rateLimitHits ?? 0;
    existing.emailsSubmitted += event.emailsSubmitted ?? 0;
    this.usageBuckets.set(mapKey, existing);
  }

  queryUsageBuckets(orgId: string, startMs: number, endMs: number): CredentialUsageBucketRecord[] {
    return [...this.usageBuckets.values()].filter((b) => {
      if (b.organizationId !== orgId) return false;
      const ms = Date.parse(b.bucketHour);
      return ms >= startMs - 3_600_000 && ms <= endMs;
    });
  }

  async listSmtpCredentials(orgId: string): Promise<Omit<SmtpCredentialRecord, 'passwordHash'>[]> {
    const list = [...this.smtpCreds.values()]
      .filter((c) => c.organizationId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Promise.all(
      list.map(async ({ passwordHash: _h, ...pub }) => ({
        ...pub,
        ...(pub.domainId && this.domainNameLookup
          ? { domainName: await this.domainNameLookup(orgId, pub.domainId) }
          : {}),
      }))
    );
  }

  async getSmtpCredential(orgId: string, id: string): Promise<Omit<SmtpCredentialRecord, 'passwordHash'> | null> {
    const found = this.smtpCreds.get(id);
    if (!found || found.organizationId !== orgId) return null;
    const { passwordHash: _h, ...pub } = found;
    return {
      ...pub,
      ...(pub.domainId && this.domainNameLookup
        ? { domainName: await this.domainNameLookup(orgId, pub.domainId) }
        : {}),
    };
  }

  async createSmtpCredential(input: CreateSmtpCredentialInput) {
    const username = `smtp_${randomBytes(6).toString('hex')}`;
    const password = randomBytes(24).toString('base64url');
    const passwordHash = await hashPasswordArgon2id(password);
    const domainName =
      input.domainId && this.domainNameLookup
        ? await this.domainNameLookup(input.organizationId, input.domainId)
        : null;
    const record: SmtpCredentialRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      domainId: input.domainId,
      domainName,
      name: input.name?.trim() || `${username} (${input.allowedSenderPatterns[0] ?? 'SMTP'})`,
      environment: input.environment ?? 'production',
      username,
      passwordHash,
      allowedSenderPatterns: [...input.allowedSenderPatterns],
      maxRatePerMin: input.maxRatePerMin,
      lastUsedAt: null,
      failedAuthCount: 0,
      lastAuthFailureAt: null,
      expiresAt: input.expiresAt ?? null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.smtpCreds.set(record.id, record);
    const { passwordHash: _h, ...pub } = record;
    return { credential: pub, secretPassword: password };
  }

  async rotateSmtpCredential(orgId: string, id: string) {
    const existing = this.smtpCreds.get(id);
    if (!existing || existing.organizationId !== orgId || existing.revokedAt) {
      return null;
    }
    const password = randomBytes(24).toString('base64url');
    existing.passwordHash = await hashPasswordArgon2id(password);
    const { passwordHash: _h, ...pub } = existing;
    return { credential: pub, secretPassword: password };
  }

  revokeSmtpCredential(orgId: string, id: string): boolean {
    const existing = this.smtpCreds.get(id);
    if (!existing || existing.organizationId !== orgId || existing.revokedAt) return false;
    existing.revokedAt = new Date().toISOString();
    return true;
  }

  deleteSmtpCredential(orgId: string, id: string): boolean {
    const existing = this.smtpCreds.get(id);
    if (!existing || existing.organizationId !== orgId) return false;
    if (!existing.revokedAt) {
      throw new AppError(409, 'CREDENTIAL_MUST_BE_REVOKED', 'Revoke an active SMTP credential before deleting it');
    }
    return this.smtpCreds.delete(id);
  }
}

export type CredentialsStore = AsyncCompatible<InMemoryCredentialsStore> & {
  recordAudit?(entry: CredentialAuditInput): Promise<void> | void;
};

export function resolveDefaultSmtpRuntimeConfig(): SmtpRuntimeEndpointConfig {
  const host =
    process.env.SMTP_PUBLIC_HOST?.trim() ||
    process.env.MAIL_HELO_DOMAIN?.trim() ||
    (process.env.PRIMARY_DOMAIN ? `mx1.${process.env.PRIMARY_DOMAIN.trim()}` : 'mx1.fastconnect.in');
  const starttlsPort = Number(process.env.SMTP_PUBLIC_PORT_STARTTLS || 587);
  const implicitTlsPort = Number(process.env.SMTP_PUBLIC_PORT_TLS || 465);
  const connectHost = process.env.SMTP_INTERNAL_HOST?.trim() || host;
  const connectStarttlsPort = process.env.SMTP_INTERNAL_HOST?.trim()
    ? Number(process.env.SMTP_INTERNAL_PORT_STARTTLS || 2587)
    : starttlsPort;
  const connectTlsPort = process.env.SMTP_INTERNAL_HOST?.trim()
    ? Number(process.env.SMTP_INTERNAL_PORT_TLS || 2465)
    : implicitTlsPort;
  const rejectUnauthorized =
    process.env.SMTP_TEST_REJECT_UNAUTHORIZED === 'true'
      ? true
      : process.env.SMTP_TEST_REJECT_UNAUTHORIZED === 'false'
        ? false
        : !process.env.SMTP_INTERNAL_HOST?.trim();

  return {
    connectionInfo: {
      host,
      starttlsPort,
      implicitTlsPort,
      authRequired: true,
      authMethods: ['PLAIN', 'LOGIN'],
      tlsRequired: true,
      starttlsSupported: true,
      implicitTlsSupported: true,
      notes: [
        'STARTTLS upgrades plaintext submission on port 587 before advertising AUTH PLAIN / LOGIN.',
        'Implicit TLS negotiates encryption immediately on connect on port 465.',
        'Your MAIL FROM sender address must match both the credential sender pattern and a verified sending domain.',
      ],
    },
    connectHost,
    connectStarttlsPort,
    connectTlsPort,
    rejectUnauthorized,
  };
}

export function createCredentialsRouter(deps: {
  store: CredentialsStore;
  jwtSecret: string;
  domainStore?: DomainStore | undefined;
  smtpConfigResolver?: (() => SmtpRuntimeEndpointConfig) | undefined;
  smtpConnectionTester?: typeof runLiveSmtpConnectionTest | undefined;
}): Router {
  const router = Router();
  const auth = requireAuth(deps.jwtSecret);
  const smtpTester = deps.smtpConnectionTester ?? runLiveSmtpConnectionTest;

  async function emitAudit(
    req: Request,
    entry: Omit<CredentialAuditInput, 'actorUserId' | 'actorIp'>
  ) {
    await deps.store.recordAudit?.({
      ...entry,
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
    });
  }

  async function resolveVerifiedOrgDomains(orgId: string): Promise<DomainRecord[]> {
    if (!deps.domainStore) return [];
    const list = await deps.domainStore.listDomains(orgId);
    return list;
  }

  router.get('/api-keys', auth, requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    res.json({ apiKeys: await deps.store.listApiKeys(orgId) });
  });

  router.post('/api-keys', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const parsed = createApiKeyRequestSchema.parse(req.body);
    const normalizedIps = parsed.ipAllowlist.map(validateIpOrCidrEntry);
    const normalizedDomains = [...new Set(parsed.allowedDomains.map(normalizeDomainName))];

    if (deps.domainStore && normalizedDomains.length > 0) {
      const orgDomains = await resolveVerifiedOrgDomains(orgId);
      const ownedNames = new Set(orgDomains.map((d) => d.domainName.toLowerCase()));
      for (const dom of normalizedDomains) {
        if (!ownedNames.has(dom)) {
          throw new AppError(403, 'DOMAIN_NOT_OWNED', `Allowed domain "${dom}" is not registered under your organization`);
        }
      }
    }

    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      throw new AppError(400, 'INVALID_EXPIRATION', 'Expiration timestamp must be in the future');
    }

    const created = await deps.store.createApiKey({
      organizationId: orgId,
      name: parsed.name,
      environment: parsed.environment,
      scopes: [...new Set(parsed.scopes)],
      allowedDomains: normalizedDomains,
      ipAllowlist: normalizedIps,
      rateLimitRpm: parsed.rateLimitRpm,
      expiresAt: parsed.expiresAt ?? null,
    });

    await emitAudit(req, {
      organizationId: orgId,
      action: 'api_key.created',
      resourceType: 'api_key',
      resourceId: created.apiKey.id,
      afterState: {
        name: created.apiKey.name,
        keyPrefix: created.apiKey.keyPrefix,
        environment: created.apiKey.environment,
        scopes: created.apiKey.scopes,
        allowedDomains: created.apiKey.allowedDomains,
        rateLimitRpm: created.apiKey.rateLimitRpm,
        expiresAt: created.apiKey.expiresAt,
      },
    });

    res.status(201).json(created);
  });

  router.post('/api-keys/:id/rotate', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    const before = await deps.store.getApiKey(orgId, id);
    const rotated = await deps.store.rotateApiKey(orgId, id);
    if (!rotated) throw new AppError(404, 'NOT_FOUND', 'Active API key not found');

    await emitAudit(req, {
      organizationId: orgId,
      action: 'api_key.rotated',
      resourceType: 'api_key',
      resourceId: id,
      beforeState: before ? { keyPrefix: before.keyPrefix } : null,
      afterState: { keyPrefix: rotated.apiKey.keyPrefix },
    });

    res.json(rotated);
  });

  router.post('/api-keys/:id/revoke', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    if (!(await deps.store.revokeApiKey(orgId, id))) {
      throw new AppError(404, 'NOT_FOUND', 'Active API key not found');
    }
    await emitAudit(req, {
      organizationId: orgId,
      action: 'api_key.revoked',
      resourceType: 'api_key',
      resourceId: id,
    });
    res.json({ apiKey: await deps.store.getApiKey(orgId, id) });
  });

  router.delete('/api-keys/:id', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    const permanent = req.query.permanent === 'true';
    if (permanent) {
      const deleted = await deps.store.deleteApiKey(orgId, id);
      if (!deleted) throw new AppError(404, 'NOT_FOUND', 'API key not found');
      await emitAudit(req, {
        organizationId: orgId,
        action: 'api_key.deleted',
        resourceType: 'api_key',
        resourceId: id,
      });
      res.status(204).send();
      return;
    }
    if (!(await deps.store.revokeApiKey(orgId, id))) {
      throw new AppError(404, 'NOT_FOUND', 'API key not found');
    }
    await emitAudit(req, {
      organizationId: orgId,
      action: 'api_key.revoked',
      resourceType: 'api_key',
      resourceId: id,
    });
    res.status(204).send();
  });

  router.get('/smtp-credentials', auth, requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    res.json({ credentials: await deps.store.listSmtpCredentials(orgId) });
  });

  router.post('/smtp-credentials', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const parsed = createSmtpCredentialRequestSchema.parse(req.body);

    const patterns = [...new Set(parsed.allowedSenderPatterns.map((p) => p.trim().toLowerCase()))];
    for (const pat of patterns) {
      if (pat === '*') {
        throw new AppError(400, 'WILDCARD_SENDER_FORBIDDEN', 'Global "*" wildcard is not allowed. Restrict SMTP senders to a verified domain such as *@yourdomain.com.');
      }
      if (!SENDER_PATTERN_RX.test(pat)) {
        throw new AppError(400, 'INVALID_SENDER_PATTERN', `Invalid sender pattern "${pat}". Use exact address (noreply@domain.com) or domain wildcard (*@domain.com).`);
      }
    }

    let resolvedDomainId = parsed.domainId;
    if (deps.domainStore) {
      const orgDomains = await resolveVerifiedOrgDomains(orgId);
      const selectedDomain = resolvedDomainId
        ? orgDomains.find((d) => d.id === resolvedDomainId) ?? null
        : null;
      if (resolvedDomainId && !selectedDomain) {
        throw new AppError(404, 'DOMAIN_NOT_FOUND', 'Selected sending domain was not found in your organization');
      }

      const matchedDomainIds = new Set<string>();
      for (const pat of patterns) {
        const patDomain = pat.split('@')[1] ?? '';
        if (selectedDomain && patDomain !== selectedDomain.domainName.toLowerCase()) {
          throw new AppError(
            400,
            'SENDER_PATTERN_DOMAIN_MISMATCH',
            `Allowed sender pattern "${pat}" must belong to ${selectedDomain.domainName}`
          );
        }
        const ownerDom = orgDomains.find((d) => d.domainName.toLowerCase() === patDomain);
        if (!ownerDom) {
          throw new AppError(
            403,
            'DOMAIN_NOT_OWNED',
            `Domain "${patDomain}" in allowed sender patterns is not registered under your organization`
          );
        }
        if (!ownerDom.ownershipVerifiedAt) {
          throw new AppError(
            403,
            'DOMAIN_UNVERIFIED',
            `Verify ownership of ${ownerDom.domainName} before creating SMTP credentials for it`
          );
        }
        if (!ownerDom.sendingEnabled || ownerDom.isSuspended) {
          throw new AppError(
            403,
            'DOMAIN_SENDING_DISABLED',
            `Outbound sending is disabled or suspended for ${ownerDom.domainName}`
          );
        }
        matchedDomainIds.add(ownerDom.id);
      }

      if (!resolvedDomainId && matchedDomainIds.size === 1) {
        resolvedDomainId = [...matchedDomainIds][0] ?? null;
      }
    }

    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      throw new AppError(400, 'INVALID_EXPIRATION', 'Expiration timestamp must be in the future');
    }

    const created = await deps.store.createSmtpCredential({
      organizationId: orgId,
      domainId: resolvedDomainId,
      ...(parsed.name ? { name: parsed.name } : {}),
      environment: parsed.environment,
      allowedSenderPatterns: patterns,
      maxRatePerMin: parsed.maxRatePerMin,
      expiresAt: parsed.expiresAt ?? null,
    });

    await emitAudit(req, {
      organizationId: orgId,
      action: 'smtp_credential.created',
      resourceType: 'smtp_credential',
      resourceId: created.credential.id,
      afterState: {
        name: created.credential.name,
        username: created.credential.username,
        domainId: created.credential.domainId,
        environment: created.credential.environment,
        allowedSenderPatterns: created.credential.allowedSenderPatterns,
        maxRatePerMin: created.credential.maxRatePerMin,
        expiresAt: created.credential.expiresAt,
      },
    });

    res.status(201).json(created);
  });

  router.post('/smtp-credentials/:id/rotate', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    const rotated = await deps.store.rotateSmtpCredential(orgId, id);
    if (!rotated) throw new AppError(404, 'NOT_FOUND', 'Active SMTP credential not found');

    await emitAudit(req, {
      organizationId: orgId,
      action: 'smtp_credential.rotated',
      resourceType: 'smtp_credential',
      resourceId: id,
      afterState: { username: rotated.credential.username },
    });

    res.json(rotated);
  });

  router.post('/smtp-credentials/:id/revoke', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    if (!(await deps.store.revokeSmtpCredential(orgId, id))) {
      throw new AppError(404, 'NOT_FOUND', 'Active SMTP credential not found');
    }
    await emitAudit(req, {
      organizationId: orgId,
      action: 'smtp_credential.revoked',
      resourceType: 'smtp_credential',
      resourceId: id,
    });
    res.json({ credential: await deps.store.getSmtpCredential(orgId, id) });
  });

  router.post('/smtp-credentials/:id/test-connection', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    const cred = await deps.store.getSmtpCredential(orgId, id);
    if (!cred) {
      throw new AppError(404, 'NOT_FOUND', 'SMTP credential not found');
    }
    if (cred.revokedAt) {
      throw new AppError(409, 'CREDENTIAL_REVOKED', 'Revoked SMTP credentials cannot be tested');
    }
    if (cred.expiresAt && Date.parse(cred.expiresAt) <= Date.now()) {
      throw new AppError(409, 'CREDENTIAL_EXPIRED', 'Expired SMTP credentials cannot be tested');
    }

    const parsed = testSmtpConnectionRequestSchema.parse(req.body);
    if (parsed.sendTestEmail && !parsed.testRecipientEmail) {
      throw new AppError(400, 'TEST_RECIPIENT_REQUIRED', 'Enter a recipient address to send a live SMTP verification email');
    }
    if (parsed.sendTestEmail && !parsed.fromEmail) {
      throw new AppError(400, 'FROM_EMAIL_REQUIRED', 'Select or enter an authorized From address to test sending');
    }
    if (parsed.fromEmail && !smtpPatternMatchesEmail(parsed.fromEmail, cred.allowedSenderPatterns)) {
      throw new AppError(
        403,
        'SENDER_PATTERN_MISMATCH',
        `Address ${parsed.fromEmail} is outside allowed sender patterns (${cred.allowedSenderPatterns.join(', ')})`
      );
    }

    const runtimeCfg = (deps.smtpConfigResolver ?? resolveDefaultSmtpRuntimeConfig)();
    const displayPort =
      parsed.port ??
      (parsed.encryption === 'tls'
        ? runtimeCfg.connectionInfo.implicitTlsPort
        : runtimeCfg.connectionInfo.starttlsPort);
    const connectPort =
      parsed.port ??
      (parsed.encryption === 'tls' ? runtimeCfg.connectTlsPort : runtimeCfg.connectStarttlsPort);

    const result: SmtpTestConnectionResult = await smtpTester({
      host: runtimeCfg.connectionInfo.host,
      connectHost: runtimeCfg.connectHost,
      port: connectPort,
      displayPort,
      encryption: parsed.encryption,
      rejectUnauthorized: runtimeCfg.rejectUnauthorized,
      username: cred.username,
      password: parsed.password,
      serverName: runtimeCfg.connectionInfo.host,
      ...(parsed.fromEmail ? { fromEmail: parsed.fromEmail } : {}),
      ...(parsed.testRecipientEmail ? { testRecipientEmail: parsed.testRecipientEmail } : {}),
      sendTestEmail: parsed.sendTestEmail,
    });

    await emitAudit(req, {
      organizationId: orgId,
      action: 'smtp_credential.tested',
      resourceType: 'smtp_credential',
      resourceId: id,
      afterState: {
        ok: result.ok,
        encryption: result.encryption,
        port: result.port,
        authVerified: result.authVerified,
        deliveryQueued: result.deliveryQueued,
      },
    });

    res.json({ result });
  });

  router.delete('/smtp-credentials/:id', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization required');
    const id = String(req.params.id ?? '');
    const permanent = req.query.permanent === 'true';
    if (permanent) {
      const deleted = await deps.store.deleteSmtpCredential(orgId, id);
      if (!deleted) throw new AppError(404, 'NOT_FOUND', 'SMTP credential not found');
      await emitAudit(req, {
        organizationId: orgId,
        action: 'smtp_credential.deleted',
        resourceType: 'smtp_credential',
        resourceId: id,
      });
      res.status(204).send();
      return;
    }
    if (!(await deps.store.revokeSmtpCredential(orgId, id))) {
      throw new AppError(404, 'NOT_FOUND', 'SMTP credential not found');
    }
    await emitAudit(req, {
      organizationId: orgId,
      action: 'smtp_credential.revoked',
      resourceType: 'smtp_credential',
      resourceId: id,
    });
    res.status(204).send();
  });

  return router;
}
