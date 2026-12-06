import { randomUUID } from 'node:crypto';
import type {
  ActivityDisplayStatus,
  CredentialEnvironment,
  CredentialUsageSummary,
  DeliveryState,
  DeveloperOverviewResponse,
  EmailActivityDetail,
  EmailActivityRow,
  EmailEventType,
  MessageDirection,
  MessageSourceType,
  OrganizationQuotaSummary,
  SmtpConnectionConfigInfo,
} from '@mail/shared-types';
import { Router, type Request } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { type ApiKeyAuthenticator, requireAuthOrApiKey } from '../auth/security.js';
import { AppError } from '../middleware/error-handler.js';
import {
  type CredentialsStore,
  type CredentialUsageBucketRecord,
  resolveDefaultSmtpRuntimeConfig,
  type SmtpRuntimeEndpointConfig,
} from './credentials.js';

const activityStatusSchema = z.enum([
  'queued',
  'processing',
  'accepted_mta',
  'remote_accepted',
  'deferred',
  'bounced',
  'rejected',
  'failed',
]);

const activityQuerySchema = z.object({
  search: z.string().trim().max(255).optional(),
  status: activityStatusSchema.optional(),
  domainId: z.string().trim().max(128).optional(),
  apiKeyId: z.string().trim().max(128).optional(),
  smtpCredentialId: z.string().trim().max(128).optional(),
  environment: z.enum(['production', 'test']).optional(),
  sourceType: z.enum(['api', 'smtp', 'campaign', 'webmail', 'inbound']).optional(),
  from: z.string().trim().max(64).optional(),
  to: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const usageQuerySchema = z.object({
  range: z.enum(['1h', '24h', '7d', '30d', 'custom']).default('24h'),
  from: z.string().trim().max(64).optional(),
  to: z.string().trim().max(64).optional(),
});

export interface DeveloperActivityFilter {
  search?: string | undefined;
  status?: ActivityDisplayStatus | undefined;
  domainId?: string | undefined;
  apiKeyId?: string | undefined;
  smtpCredentialId?: string | undefined;
  environment?: CredentialEnvironment | undefined;
  sourceType?: MessageSourceType | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
  pageSize: number;
}

export interface DeveloperActivityPage {
  items: EmailActivityRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type UsageRangePreset = '1h' | '24h' | '7d' | '30d' | 'custom';

export function mapDeliveryStateToDisplayStatus(
  state: DeliveryState,
  hasAcceptedEvent: boolean
): ActivityDisplayStatus {
  switch (state) {
    case 'accepted_remote':
      return 'remote_accepted';
    case 'deferred':
      return 'deferred';
    case 'bounced':
      return 'bounced';
    case 'rejected':
      return 'rejected';
    case 'cancelled':
      return 'failed';
    case 'processing':
      return 'processing';
    case 'created':
    case 'queued':
    default:
      return hasAcceptedEvent ? 'accepted_mta' : 'queued';
  }
}

export function resolveUsageWindow(
  range: UsageRangePreset,
  from?: string,
  to?: string
): { startMs: number; endMs: number } {
  const endMs = Date.now();
  switch (range) {
    case '1h':
      return { startMs: endMs - 3_600_000, endMs };
    case '24h':
      return { startMs: endMs - 24 * 3_600_000, endMs };
    case '7d':
      return { startMs: endMs - 7 * 86_400_000, endMs };
    case '30d':
      return { startMs: endMs - 30 * 86_400_000, endMs };
    case 'custom': {
      const startMs = from ? Date.parse(from) : NaN;
      const customEndMs = to ? Date.parse(to) : NaN;
      if (Number.isNaN(startMs) || Number.isNaN(customEndMs) || startMs > customEndMs) {
        throw new AppError(
          400,
          'INVALID_DATE_RANGE',
          'Custom range requires valid ISO timestamps in from and to'
        );
      }
      return { startMs, endMs: customEndMs };
    }
  }
}

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function isoOrNull(v: Date | string | null | undefined): string | null {
  return v ? iso(v) : null;
}

function isCredentialActive(cred: { revokedAt: string | null; expiresAt: string | null }, nowMs: number): boolean {
  if (cred.revokedAt) return false;
  if (cred.expiresAt && Date.parse(cred.expiresAt) <= nowMs) return false;
  return true;
}

async function aggregateCredentialUsageSummary(input: {
  orgId: string;
  range: UsageRangePreset;
  startMs: number;
  endMs: number;
  credentialsStore: CredentialsStore;
}): Promise<CredentialUsageSummary> {
  const [apiKeys, smtpCreds, buckets] = await Promise.all([
    input.credentialsStore.listApiKeys(input.orgId),
    input.credentialsStore.listSmtpCredentials(input.orgId),
    input.credentialsStore.queryUsageBuckets(input.orgId, input.startMs, input.endMs),
  ]);

  const apiByCredMap = new Map<
    string,
    {
      requestsTotal: number;
      requestsSuccess: number;
      requestsFailed: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
      rateLimitHits: number;
      emailsSubmitted: number;
    }
  >();
  const apiSeriesMap = new Map<
    string,
    {
      bucketHour: string;
      requestsTotal: number;
      requestsSuccess: number;
      requestsFailed: number;
      rateLimitHits: number;
      emailsSubmitted: number;
    }
  >();
  const smtpByCredMap = new Map<
    string,
    {
      authAttempts: number;
      authSuccess: number;
      authFailure: number;
      smtpSessions: number;
      messagesAccepted: number;
      rateLimitHits: number;
    }
  >();
  const smtpSeriesMap = new Map<
    string,
    {
      bucketHour: string;
      authSuccess: number;
      authFailure: number;
      messagesAccepted: number;
      rateLimitHits: number;
    }
  >();

  const apiTotals = {
    requestsTotal: 0,
    requestsPerMin: 0,
    requestsSuccess: 0,
    requestsFailed: 0,
    status2xx: 0,
    status4xx: 0,
    status5xx: 0,
    rateLimitHits: 0,
    emailsSubmitted: 0,
  };
  const smtpTotals = {
    authAttempts: 0,
    authSuccess: 0,
    authFailure: 0,
    smtpSessions: 0,
    messagesAccepted: 0,
    rateLimitHits: 0,
  };

  for (const b of buckets as CredentialUsageBucketRecord[]) {
    if (b.credentialType === 'api_key') {
      apiTotals.requestsTotal += b.requestsTotal;
      apiTotals.requestsSuccess += b.requestsSuccess;
      apiTotals.requestsFailed += b.requestsFailed;
      apiTotals.status2xx += b.status2xx;
      apiTotals.status4xx += b.status4xx;
      apiTotals.status5xx += b.status5xx;
      apiTotals.rateLimitHits += b.rateLimitHits;
      apiTotals.emailsSubmitted += b.emailsSubmitted;

      const cur = apiByCredMap.get(b.credentialId) ?? {
        requestsTotal: 0,
        requestsSuccess: 0,
        requestsFailed: 0,
        status2xx: 0,
        status4xx: 0,
        status5xx: 0,
        rateLimitHits: 0,
        emailsSubmitted: 0,
      };
      cur.requestsTotal += b.requestsTotal;
      cur.requestsSuccess += b.requestsSuccess;
      cur.requestsFailed += b.requestsFailed;
      cur.status2xx += b.status2xx;
      cur.status4xx += b.status4xx;
      cur.status5xx += b.status5xx;
      cur.rateLimitHits += b.rateLimitHits;
      cur.emailsSubmitted += b.emailsSubmitted;
      apiByCredMap.set(b.credentialId, cur);

      const s = apiSeriesMap.get(b.bucketHour) ?? {
        bucketHour: b.bucketHour,
        requestsTotal: 0,
        requestsSuccess: 0,
        requestsFailed: 0,
        rateLimitHits: 0,
        emailsSubmitted: 0,
      };
      s.requestsTotal += b.requestsTotal;
      s.requestsSuccess += b.requestsSuccess;
      s.requestsFailed += b.requestsFailed;
      s.rateLimitHits += b.rateLimitHits;
      s.emailsSubmitted += b.emailsSubmitted;
      apiSeriesMap.set(b.bucketHour, s);
    } else {
      smtpTotals.authAttempts += b.authAttempts;
      smtpTotals.authSuccess += b.authSuccess;
      smtpTotals.authFailure += b.authFailure;
      smtpTotals.smtpSessions += b.smtpSessions;
      smtpTotals.messagesAccepted += b.messagesAccepted;
      smtpTotals.rateLimitHits += b.rateLimitHits;

      const cur = smtpByCredMap.get(b.credentialId) ?? {
        authAttempts: 0,
        authSuccess: 0,
        authFailure: 0,
        smtpSessions: 0,
        messagesAccepted: 0,
        rateLimitHits: 0,
      };
      cur.authAttempts += b.authAttempts;
      cur.authSuccess += b.authSuccess;
      cur.authFailure += b.authFailure;
      cur.smtpSessions += b.smtpSessions;
      cur.messagesAccepted += b.messagesAccepted;
      cur.rateLimitHits += b.rateLimitHits;
      smtpByCredMap.set(b.credentialId, cur);

      const s = smtpSeriesMap.get(b.bucketHour) ?? {
        bucketHour: b.bucketHour,
        authSuccess: 0,
        authFailure: 0,
        messagesAccepted: 0,
        rateLimitHits: 0,
      };
      s.authSuccess += b.authSuccess;
      s.authFailure += b.authFailure;
      s.messagesAccepted += b.messagesAccepted;
      s.rateLimitHits += b.rateLimitHits;
      smtpSeriesMap.set(b.bucketHour, s);
    }
  }

  const windowMinutes = Math.max(1, (input.endMs - input.startMs) / 60_000);
  apiTotals.requestsPerMin = Number((apiTotals.requestsTotal / windowMinutes).toFixed(2));

  return {
    range: input.range,
    from: new Date(input.startMs).toISOString(),
    to: new Date(input.endMs).toISOString(),
    apiKeys: {
      totals: apiTotals,
      byCredential: apiKeys.map((k) => {
        const stats = apiByCredMap.get(k.id);
        return {
          credentialId: k.id,
          name: k.name,
          keyPrefix: k.keyPrefix,
          environment: k.environment,
          requestsTotal: stats?.requestsTotal ?? 0,
          requestsSuccess: stats?.requestsSuccess ?? 0,
          requestsFailed: stats?.requestsFailed ?? 0,
          status2xx: stats?.status2xx ?? 0,
          status4xx: stats?.status4xx ?? 0,
          status5xx: stats?.status5xx ?? 0,
          rateLimitHits: stats?.rateLimitHits ?? 0,
          emailsSubmitted: stats?.emailsSubmitted ?? 0,
          lastUsedAt: k.lastUsedAt,
        };
      }),
      series: [...apiSeriesMap.values()].sort((a, b) => a.bucketHour.localeCompare(b.bucketHour)),
    },
    smtp: {
      totals: smtpTotals,
      byCredential: smtpCreds.map((c) => {
        const stats = smtpByCredMap.get(c.id);
        return {
          credentialId: c.id,
          name: c.name,
          username: c.username,
          environment: c.environment,
          authAttempts: stats?.authAttempts ?? 0,
          authSuccess: stats?.authSuccess ?? 0,
          authFailure: stats?.authFailure ?? 0,
          smtpSessions: stats?.smtpSessions ?? 0,
          messagesAccepted: stats?.messagesAccepted ?? 0,
          rateLimitHits: stats?.rateLimitHits ?? 0,
          failedAuthCountTotal: c.failedAuthCount,
          lastUsedAt: c.lastUsedAt,
        };
      }),
      series: [...smtpSeriesMap.values()].sort((a, b) => a.bucketHour.localeCompare(b.bucketHour)),
    },
  };
}

interface StoredInMemoryMessage {
  id: string;
  organizationId: string;
  domainId: string | null;
  domainName: string | null;
  sourceType: MessageSourceType;
  direction: MessageDirection;
  senderEmail: string;
  envelopeFrom: string;
  subject: string;
  messageIdHeader: string;
  idempotencyKey: string | null;
  state: DeliveryState;
  apiKeyId: string | null;
  smtpCredentialId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredInMemoryRecipient {
  id: string;
  messageId: string;
  organizationId: string;
  recipientEmail: string;
  recipientDomain: string;
  recipientType: string;
  state: DeliveryState;
  attemptCount: number;
  nextRetryAt: string | null;
  lastSmtpCode: number | null;
  lastEnhancedCode: string | null;
  lastSmtpResponse: string | null;
  remoteMxHost: string | null;
  completedAt: string | null;
  createdAt: string;
}

interface StoredInMemoryAttempt {
  id: string;
  messageId: string;
  recipientId: string;
  organizationId: string;
  mtaNodeId: string;
  remoteMxHost: string | null;
  tlsUsed: boolean;
  tlsVerified: boolean;
  attemptNo: number;
  smtpCode: number | null;
  enhancedCode: string | null;
  smtpResponse: string | null;
  outcome: string;
  durationMs: number;
  attemptedAt: string;
}

interface StoredInMemoryEvent {
  id: string;
  messageId: string;
  recipientId: string | null;
  organizationId: string;
  eventType: EmailEventType;
  recipientEmail: string;
  detail: string | null;
  metadata: Record<string, unknown>;
  occurredAt: string;
}

export class InMemoryDeveloperStore {
  private readonly messages = new Map<string, StoredInMemoryMessage>();
  private readonly recipients: StoredInMemoryRecipient[] = [];
  private readonly attempts: StoredInMemoryAttempt[] = [];
  private readonly events: StoredInMemoryEvent[] = [];
  private readonly orgQuotas = new Map<
    string,
    { orgStatus: 'active' | 'suspended' | 'pending_review'; sendingMode: 'sandbox' | 'live'; dailyLimit: number; monthlyLimit: number }
  >();

  constructor(private readonly credentialsStore: CredentialsStore) {}

  setOrgQuotaConfig(
    orgId: string,
    cfg: {
      orgStatus?: 'active' | 'suspended' | 'pending_review';
      sendingMode?: 'sandbox' | 'live';
      dailyLimit?: number;
      monthlyLimit?: number;
    }
  ): void {
    const existing = this.orgQuotas.get(orgId) ?? {
      orgStatus: 'active' as const,
      sendingMode: 'live' as const,
      dailyLimit: 500,
      monthlyLimit: 10000,
    };
    this.orgQuotas.set(orgId, {
      orgStatus: cfg.orgStatus ?? existing.orgStatus,
      sendingMode: cfg.sendingMode ?? existing.sendingMode,
      dailyLimit: cfg.dailyLimit ?? existing.dailyLimit,
      monthlyLimit: cfg.monthlyLimit ?? existing.monthlyLimit,
    });
  }

  recordSubmission(entry: {
    messageId: string;
    organizationId: string;
    domainId: string | null;
    domainName: string | null;
    sourceType: MessageSourceType;
    direction?: MessageDirection;
    from: string;
    envelopeFrom?: string;
    recipients: string[];
    subject: string;
    idempotencyKey?: string | null;
    apiKeyId?: string | null;
    smtpCredentialId?: string | null;
    acceptedByMta?: boolean;
    state?: DeliveryState;
    createdAt?: string;
  }): void {
    if (this.messages.has(entry.messageId)) return;
    const now = entry.createdAt ?? new Date().toISOString();
    const senderDom = entry.from.split('@')[1]?.toLowerCase() ?? 'mail.platform.local';
    const initialState: DeliveryState = entry.state ?? 'queued';
    const msg: StoredInMemoryMessage = {
      id: entry.messageId,
      organizationId: entry.organizationId,
      domainId: entry.domainId,
      domainName: entry.domainName,
      sourceType: entry.sourceType,
      direction: entry.direction ?? 'outbound',
      senderEmail: entry.from,
      envelopeFrom: entry.envelopeFrom ?? entry.from,
      subject: entry.subject,
      messageIdHeader: `<${entry.messageId}@${senderDom}>`,
      idempotencyKey: entry.idempotencyKey ?? null,
      state: initialState,
      apiKeyId: entry.apiKeyId ?? null,
      smtpCredentialId: entry.smtpCredentialId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.messages.set(msg.id, msg);

    for (const rcpt of entry.recipients) {
      const recId = randomUUID();
      const rcptDomain = rcpt.split('@')[1]?.toLowerCase() ?? '';
      this.recipients.push({
        id: recId,
        messageId: msg.id,
        organizationId: entry.organizationId,
        recipientEmail: rcpt,
        recipientDomain: rcptDomain,
        recipientType: 'to',
        state: initialState,
        attemptCount: 0,
        nextRetryAt: null,
        lastSmtpCode: null,
        lastEnhancedCode: null,
        lastSmtpResponse: null,
        remoteMxHost: null,
        completedAt: null,
        createdAt: now,
      });

      if (entry.acceptedByMta !== false) {
        this.events.push({
          id: randomUUID(),
          messageId: msg.id,
          recipientId: recId,
          organizationId: entry.organizationId,
          eventType: 'accepted',
          recipientEmail: rcpt,
          detail: `Accepted by FastConnect ${entry.sourceType.toUpperCase()} pipeline`,
          metadata: { sourceType: entry.sourceType },
          occurredAt: now,
        });
      }
    }
  }

  recordDeliveryOutcome(entry: {
    messageId: string;
    organizationId: string;
    recipientEmail: string;
    state: DeliveryState;
    outcome: 'accepted' | 'deferred' | 'bounced' | 'rejected' | 'network_error';
    smtpCode?: number | null;
    enhancedCode?: string | null;
    smtpResponse?: string | null;
    remoteMxHost?: string | null;
    tlsUsed?: boolean;
    tlsVerified?: boolean;
    mtaNodeId?: string;
    durationMs?: number;
  }): void {
    const msg = this.messages.get(entry.messageId);
    if (!msg || msg.organizationId !== entry.organizationId) return;
    const rcpt = this.recipients.find(
      (r) =>
        r.messageId === entry.messageId &&
        r.organizationId === entry.organizationId &&
        r.recipientEmail.toLowerCase() === entry.recipientEmail.toLowerCase()
    );
    if (!rcpt) return;
    const now = new Date().toISOString();
    rcpt.state = entry.state;
    rcpt.attemptCount += 1;
    rcpt.lastSmtpCode = entry.smtpCode ?? null;
    rcpt.lastEnhancedCode = entry.enhancedCode ?? null;
    rcpt.lastSmtpResponse = entry.smtpResponse ?? null;
    rcpt.remoteMxHost = entry.remoteMxHost ?? null;
    if (entry.state === 'accepted_remote' || entry.state === 'bounced' || entry.state === 'rejected') {
      rcpt.completedAt = now;
    }
    msg.state = entry.state;
    msg.updatedAt = now;

    this.attempts.push({
      id: randomUUID(),
      messageId: msg.id,
      recipientId: rcpt.id,
      organizationId: msg.organizationId,
      mtaNodeId: entry.mtaNodeId ?? 'mta-primary-1',
      remoteMxHost: entry.remoteMxHost ?? null,
      tlsUsed: entry.tlsUsed ?? true,
      tlsVerified: entry.tlsVerified ?? true,
      attemptNo: rcpt.attemptCount,
      smtpCode: entry.smtpCode ?? null,
      enhancedCode: entry.enhancedCode ?? null,
      smtpResponse: entry.smtpResponse ?? null,
      outcome: entry.outcome,
      durationMs: entry.durationMs ?? 42,
      attemptedAt: now,
    });

    const eventType: EmailEventType =
      entry.outcome === 'accepted'
        ? 'delivered'
        : entry.outcome === 'deferred'
          ? 'deferred'
          : entry.outcome === 'rejected'
            ? 'rejected'
            : 'bounced';

    this.events.push({
      id: randomUUID(),
      messageId: msg.id,
      recipientId: rcpt.id,
      organizationId: msg.organizationId,
      eventType,
      recipientEmail: rcpt.recipientEmail,
      detail: entry.smtpResponse ?? null,
      metadata: {
        ...(entry.smtpCode !== undefined && entry.smtpCode !== null ? { smtpCode: entry.smtpCode } : {}),
        ...(entry.enhancedCode ? { enhancedCode: entry.enhancedCode } : {}),
        ...(entry.remoteMxHost ? { remoteMxHost: entry.remoteMxHost } : {}),
      },
      occurredAt: now,
    });
  }

  async getOverview(
    orgId: string,
    ctx: { smtpConfig: SmtpConnectionConfigInfo; apiBaseUrl: string }
  ): Promise<DeveloperOverviewResponse> {
    const now = new Date();
    const dayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const monthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const nowMs = now.getTime();

    const [apiKeys, smtpCreds] = await Promise.all([
      this.credentialsStore.listApiKeys(orgId),
      this.credentialsStore.listSmtpCredentials(orgId),
    ]);

    const activeApiKeys = apiKeys.filter((k) => isCredentialActive(k, nowMs)).length;
    const activeSmtpCredentials = smtpCreds.filter((c) => isCredentialActive(c, nowMs)).length;

    const orgRecipients = this.recipients.filter((r) => r.organizationId === orgId);
    const todayRecipients = orgRecipients.filter((r) => Date.parse(r.createdAt) >= dayStartMs);
    const monthRecipients = orgRecipients.filter((r) => Date.parse(r.createdAt) >= monthStartMs);

    const acceptedKeys = new Set<string>();
    for (const ev of this.events) {
      if (
        ev.organizationId === orgId &&
        ev.eventType === 'accepted' &&
        Date.parse(ev.occurredAt) >= dayStartMs
      ) {
        acceptedKeys.add(ev.recipientId ?? ev.messageId);
      }
    }

    const bounced = todayRecipients.filter((r) => r.state === 'bounced').length;
    const rejected = todayRecipients.filter(
      (r) => r.state === 'rejected' || r.state === 'cancelled'
    ).length;

    const quotaCfg = this.orgQuotas.get(orgId) ?? {
      orgStatus: 'active' as const,
      sendingMode: 'live' as const,
      dailyLimit: 500,
      monthlyLimit: 10000,
    };

    const quotas: OrganizationQuotaSummary = {
      organizationId: orgId,
      orgStatus: quotaCfg.orgStatus,
      sendingMode: quotaCfg.sendingMode,
      dailyLimit: quotaCfg.dailyLimit,
      dailyUsed: todayRecipients.length,
      dailyRemaining: quotaCfg.dailyLimit > 0 ? Math.max(0, quotaCfg.dailyLimit - todayRecipients.length) : null,
      monthlyLimit: quotaCfg.monthlyLimit,
      monthlyUsed: monthRecipients.length,
      monthlyRemaining: quotaCfg.monthlyLimit > 0 ? Math.max(0, quotaCfg.monthlyLimit - monthRecipients.length) : null,
      defaultApiRateLimitRpm: 600,
      maxApiRateLimitRpm: 60000,
      defaultSmtpRateLimitPerMin: 300,
      maxSmtpRateLimitPerMin: 10000,
    };

    return {
      activeApiKeys,
      activeSmtpCredentials,
      today: {
        submitted: todayRecipients.length,
        acceptedByMta: acceptedKeys.size,
        remoteAccepted: todayRecipients.filter((r) => r.state === 'accepted_remote').length,
        bounced,
        deferred: todayRecipients.filter((r) => r.state === 'deferred').length,
        failed: bounced + rejected,
      },
      quotas,
      smtpConfig: ctx.smtpConfig,
      apiBaseUrl: ctx.apiBaseUrl,
    };
  }

  async queryActivity(orgId: string, filter: DeveloperActivityFilter): Promise<DeveloperActivityPage> {
    const [apiKeys, smtpCreds] = await Promise.all([
      this.credentialsStore.listApiKeys(orgId),
      this.credentialsStore.listSmtpCredentials(orgId),
    ]);
    const keyMap = new Map(apiKeys.map((k) => [k.id, k]));
    const smtpMap = new Map(smtpCreds.map((c) => [c.id, c]));

    const searchLower = filter.search?.trim().toLowerCase() ?? '';
    const fromMs = filter.from ? Date.parse(filter.from) : null;
    const toMs = filter.to ? Date.parse(filter.to) : null;

    const rows: EmailActivityRow[] = [];
    for (const rcpt of this.recipients) {
      if (rcpt.organizationId !== orgId) continue;
      const msg = this.messages.get(rcpt.messageId);
      if (!msg || msg.organizationId !== orgId) continue;

      const apiKey = msg.apiKeyId ? keyMap.get(msg.apiKeyId) : undefined;
      const smtpCred = msg.smtpCredentialId ? smtpMap.get(msg.smtpCredentialId) : undefined;
      const environment: CredentialEnvironment | null =
        apiKey?.environment ?? smtpCred?.environment ?? null;

      const rcptEvents = this.events
        .filter(
          (e) =>
            e.organizationId === orgId &&
            e.messageId === msg.id &&
            (e.recipientId === rcpt.id || e.recipientId === null)
        )
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

      const hasAccepted = rcptEvents.some((e) => e.eventType === 'accepted');
      const status = mapDeliveryStateToDisplayStatus(rcpt.state, hasAccepted);
      const latestEv = rcptEvents[0] ?? null;

      if (filter.status && status !== filter.status) continue;
      if (filter.domainId && msg.domainId !== filter.domainId) continue;
      if (filter.apiKeyId && msg.apiKeyId !== filter.apiKeyId) continue;
      if (filter.smtpCredentialId && msg.smtpCredentialId !== filter.smtpCredentialId) continue;
      if (filter.environment && environment !== filter.environment) continue;
      if (filter.sourceType && msg.sourceType !== filter.sourceType) continue;

      const createdMs = Date.parse(rcpt.createdAt);
      if (fromMs !== null && !Number.isNaN(fromMs) && createdMs < fromMs) continue;
      if (toMs !== null && !Number.isNaN(toMs) && createdMs > toMs) continue;

      if (searchLower) {
        const hay = `${rcpt.recipientEmail} ${msg.senderEmail} ${msg.subject} ${msg.id}`.toLowerCase();
        if (!hay.includes(searchLower)) continue;
      }

      rows.push({
        messageId: msg.id,
        recipientId: rcpt.id,
        recipientEmail: rcpt.recipientEmail,
        senderEmail: msg.senderEmail,
        subject: msg.subject,
        domainId: msg.domainId,
        domainName: msg.domainName,
        sourceType: msg.sourceType,
        environment,
        apiKeyId: msg.apiKeyId,
        apiKeyName: apiKey?.name ?? null,
        smtpCredentialId: msg.smtpCredentialId,
        smtpCredentialName: smtpCred ? (smtpCred.name || smtpCred.username) : null,
        status,
        rawState: rcpt.state,
        lastSmtpCode: rcpt.lastSmtpCode,
        lastEnhancedCode: rcpt.lastEnhancedCode,
        lastSmtpResponse: rcpt.lastSmtpResponse,
        remoteMxHost: rcpt.remoteMxHost,
        attemptCount: rcpt.attemptCount,
        createdAt: rcpt.createdAt,
        lastEventAt: latestEv?.occurredAt ?? rcpt.createdAt,
        lastEventType: latestEv?.eventType ?? null,
      });
    }

    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));
    const safePage = Math.min(filter.page, totalPages);
    const start = (safePage - 1) * filter.pageSize;

    return {
      items: rows.slice(start, start + filter.pageSize),
      total,
      page: safePage,
      pageSize: filter.pageSize,
      totalPages,
    };
  }

  async getActivityDetail(orgId: string, messageId: string): Promise<EmailActivityDetail | null> {
    const msg = this.messages.get(messageId);
    if (!msg || msg.organizationId !== orgId) return null;

    const [apiKeys, smtpCreds] = await Promise.all([
      this.credentialsStore.listApiKeys(orgId),
      this.credentialsStore.listSmtpCredentials(orgId),
    ]);
    const apiKey = msg.apiKeyId ? apiKeys.find((k) => k.id === msg.apiKeyId) : undefined;
    const smtpCred = msg.smtpCredentialId
      ? smtpCreds.find((c) => c.id === msg.smtpCredentialId)
      : undefined;

    const rcpts = this.recipients.filter(
      (r) => r.messageId === msg.id && r.organizationId === orgId
    );
    const msgEvents = this.events
      .filter((e) => e.messageId === msg.id && e.organizationId === orgId)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const msgAttempts = this.attempts
      .filter((a) => a.messageId === msg.id && a.organizationId === orgId)
      .sort((a, b) => a.attemptedAt.localeCompare(b.attemptedAt) || a.attemptNo - b.attemptNo);

    return {
      message: {
        id: msg.id,
        organizationId: msg.organizationId,
        domainId: msg.domainId,
        domainName: msg.domainName,
        sourceType: msg.sourceType,
        direction: msg.direction,
        senderEmail: msg.senderEmail,
        envelopeFrom: msg.envelopeFrom,
        subject: msg.subject,
        messageIdHeader: msg.messageIdHeader,
        idempotencyKey: msg.idempotencyKey,
        state: msg.state,
        apiKeyId: msg.apiKeyId,
        apiKeyName: apiKey?.name ?? null,
        smtpCredentialId: msg.smtpCredentialId,
        smtpCredentialUsername: smtpCred?.username ?? null,
        createdAt: msg.createdAt,
        updatedAt: msg.updatedAt,
      },
      recipients: rcpts.map((r) => {
        const hasAccepted = msgEvents.some(
          (e) => e.eventType === 'accepted' && (e.recipientId === r.id || e.recipientId === null)
        );
        return {
          id: r.id,
          recipientEmail: r.recipientEmail,
          recipientDomain: r.recipientDomain,
          recipientType: r.recipientType,
          state: r.state,
          statusLabel: mapDeliveryStateToDisplayStatus(r.state, hasAccepted),
          attemptCount: r.attemptCount,
          nextRetryAt: r.nextRetryAt,
          lastSmtpCode: r.lastSmtpCode,
          lastEnhancedCode: r.lastEnhancedCode,
          lastSmtpResponse: r.lastSmtpResponse,
          remoteMxHost: r.remoteMxHost,
          completedAt: r.completedAt,
          createdAt: r.createdAt,
        };
      }),
      attempts: msgAttempts.map((a) => ({
        id: a.id,
        recipientId: a.recipientId,
        mtaNodeId: a.mtaNodeId,
        remoteMxHost: a.remoteMxHost,
        tlsUsed: a.tlsUsed,
        tlsVerified: a.tlsVerified,
        attemptNo: a.attemptNo,
        smtpCode: a.smtpCode,
        enhancedCode: a.enhancedCode,
        smtpResponse: a.smtpResponse,
        outcome: a.outcome,
        durationMs: a.durationMs,
        attemptedAt: a.attemptedAt,
      })),
      events: msgEvents.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        recipientEmail: e.recipientEmail,
        detail: e.detail,
        metadata: e.metadata,
        occurredAt: e.occurredAt,
      })),
    };
  }

  async getUsage(
    orgId: string,
    params: { range: UsageRangePreset; from?: string | undefined; to?: string | undefined }
  ): Promise<CredentialUsageSummary> {
    const { startMs, endMs } = resolveUsageWindow(params.range, params.from, params.to);
    return aggregateCredentialUsageSummary({
      orgId,
      range: params.range,
      startMs,
      endMs,
      credentialsStore: this.credentialsStore,
    });
  }
}

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PgDeveloperStore {
  constructor(
    private readonly pool: Pool,
    private readonly credentialsStore: CredentialsStore
  ) {}

  async getOverview(
    orgId: string,
    ctx: { smtpConfig: SmtpConnectionConfigInfo; apiBaseUrl: string }
  ): Promise<DeveloperOverviewResponse> {
    const nowMs = Date.now();
    const [apiKeys, smtpCreds, orgRes, rcptStatsRes, acceptedRes] = await Promise.all([
      this.credentialsStore.listApiKeys(orgId),
      this.credentialsStore.listSmtpCredentials(orgId),
      this.pool.query(
        `SELECT status, sending_mode, daily_send_limit, monthly_send_limit
           FROM organizations
          WHERE id = $1
          LIMIT 1`,
        [orgId]
      ),
      this.pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC'))::int AS daily_used,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC'))::int AS monthly_used,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AND state = 'accepted_remote')::int AS remote_accepted,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AND state = 'deferred')::int AS deferred,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AND state = 'bounced')::int AS bounced,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AND state IN ('rejected', 'cancelled'))::int AS rejected
         FROM message_recipients
         WHERE organization_id = $1
           AND created_at >= date_trunc('month', NOW() AT TIME ZONE 'UTC')`,
        [orgId]
      ),
      this.pool.query(
        `SELECT COUNT(DISTINCT COALESCE(message_recipient_id::text, message_id::text))::int AS accepted_today
           FROM email_events
          WHERE organization_id = $1
            AND event_type = 'accepted'
            AND occurred_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC')`,
        [orgId]
      ),
    ]);

    const activeApiKeys = apiKeys.filter((k) => isCredentialActive(k, nowMs)).length;
    const activeSmtpCredentials = smtpCreds.filter((c) => isCredentialActive(c, nowMs)).length;

    const orgRow = orgRes.rows[0] as
      | {
          status?: string;
          sending_mode?: string;
          daily_send_limit?: number;
          monthly_send_limit?: number;
        }
      | undefined;
    const statsRow = rcptStatsRes.rows[0] as
      | {
          daily_used?: number;
          monthly_used?: number;
          remote_accepted?: number;
          deferred?: number;
          bounced?: number;
          rejected?: number;
        }
      | undefined;

    const dailyLimit = Number(orgRow?.daily_send_limit ?? 0);
    const monthlyLimit = Number(orgRow?.monthly_send_limit ?? 0);
    const dailyUsed = Number(statsRow?.daily_used ?? 0);
    const monthlyUsed = Number(statsRow?.monthly_used ?? 0);
    const bounced = Number(statsRow?.bounced ?? 0);
    const rejected = Number(statsRow?.rejected ?? 0);
    const acceptedByMta = Number(acceptedRes.rows[0]?.accepted_today ?? 0);

    return {
      activeApiKeys,
      activeSmtpCredentials,
      today: {
        submitted: dailyUsed,
        acceptedByMta,
        remoteAccepted: Number(statsRow?.remote_accepted ?? 0),
        bounced,
        deferred: Number(statsRow?.deferred ?? 0),
        failed: bounced + rejected,
      },
      quotas: {
        organizationId: orgId,
        orgStatus:
          orgRow?.status === 'suspended' || orgRow?.status === 'pending_review'
            ? orgRow.status
            : 'active',
        sendingMode: orgRow?.sending_mode === 'live' ? 'live' : 'sandbox',
        dailyLimit,
        dailyUsed,
        dailyRemaining: dailyLimit > 0 ? Math.max(0, dailyLimit - dailyUsed) : null,
        monthlyLimit,
        monthlyUsed,
        monthlyRemaining: monthlyLimit > 0 ? Math.max(0, monthlyLimit - monthlyUsed) : null,
        defaultApiRateLimitRpm: 600,
        maxApiRateLimitRpm: 60000,
        defaultSmtpRateLimitPerMin: 300,
        maxSmtpRateLimitPerMin: 10000,
      },
      smtpConfig: ctx.smtpConfig,
      apiBaseUrl: ctx.apiBaseUrl,
    };
  }

  async queryActivity(orgId: string, filter: DeveloperActivityFilter): Promise<DeveloperActivityPage> {
    const params: unknown[] = [orgId];
    const conditions: string[] = ['m.organization_id = $1', 'mr.organization_id = $1'];

    if (filter.search) {
      params.push(`%${filter.search}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(mr.recipient_email::text ILIKE ${p} OR m.header_from ILIKE ${p} OR m.subject ILIKE ${p} OR m.id::text ILIKE ${p})`
      );
    }
    if (filter.domainId) {
      if (!UUID_RX.test(filter.domainId)) {
        return { items: [], total: 0, page: 1, pageSize: filter.pageSize, totalPages: 1 };
      }
      params.push(filter.domainId);
      conditions.push(`m.domain_id = $${params.length}`);
    }
    if (filter.apiKeyId) {
      if (!UUID_RX.test(filter.apiKeyId)) {
        return { items: [], total: 0, page: 1, pageSize: filter.pageSize, totalPages: 1 };
      }
      params.push(filter.apiKeyId);
      conditions.push(`m.api_key_id = $${params.length}`);
    }
    if (filter.smtpCredentialId) {
      if (!UUID_RX.test(filter.smtpCredentialId)) {
        return { items: [], total: 0, page: 1, pageSize: filter.pageSize, totalPages: 1 };
      }
      params.push(filter.smtpCredentialId);
      conditions.push(`m.smtp_credential_id = $${params.length}`);
    }
    if (filter.environment) {
      params.push(filter.environment);
      conditions.push(`COALESCE(ak.environment, sc.environment) = $${params.length}`);
    }
    if (filter.sourceType) {
      params.push(filter.sourceType);
      conditions.push(`m.source_type = $${params.length}`);
    }
    if (filter.from) {
      const d = new Date(filter.from);
      if (Number.isNaN(d.getTime())) {
        throw new AppError(400, 'INVALID_DATE_RANGE', 'Invalid from timestamp');
      }
      params.push(d);
      conditions.push(`mr.created_at >= $${params.length}`);
    }
    if (filter.to) {
      const d = new Date(filter.to);
      if (Number.isNaN(d.getTime())) {
        throw new AppError(400, 'INVALID_DATE_RANGE', 'Invalid to timestamp');
      }
      params.push(d);
      conditions.push(`mr.created_at <= $${params.length}`);
    }
    if (filter.status) {
      switch (filter.status) {
        case 'remote_accepted':
          conditions.push(`mr.state = 'accepted_remote'`);
          break;
        case 'deferred':
          conditions.push(`mr.state = 'deferred'`);
          break;
        case 'bounced':
          conditions.push(`mr.state = 'bounced'`);
          break;
        case 'rejected':
          conditions.push(`mr.state = 'rejected'`);
          break;
        case 'failed':
          conditions.push(`mr.state = 'cancelled'`);
          break;
        case 'processing':
          conditions.push(`mr.state = 'processing'`);
          break;
        case 'accepted_mta':
          conditions.push(`mr.state IN ('created', 'queued') AND ac.has_accepted IS NOT NULL`);
          break;
        case 'queued':
          conditions.push(`mr.state IN ('created', 'queued') AND ac.has_accepted IS NULL`);
          break;
      }
    }

    const fromClause = `
      FROM message_recipients mr
      JOIN messages m ON m.id = mr.message_id
      LEFT JOIN domains d ON d.id = m.domain_id
      LEFT JOIN api_keys ak ON ak.id = m.api_key_id
      LEFT JOIN smtp_credentials sc ON sc.id = m.smtp_credential_id
      LEFT JOIN LATERAL (
        SELECT 1 AS has_accepted
          FROM email_events ee
         WHERE ee.organization_id = $1
           AND ee.event_type = 'accepted'
           AND (ee.message_recipient_id = mr.id OR (ee.message_recipient_id IS NULL AND ee.message_id = m.id))
         LIMIT 1
      ) ac ON TRUE
    `;
    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const countRes = await this.pool.query(`SELECT COUNT(*)::int AS total ${fromClause} ${whereClause}`, params);
    const total = Number(countRes.rows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / filter.pageSize));
    const safePage = Math.min(filter.page, totalPages);
    const offset = (safePage - 1) * filter.pageSize;

    const dataParams = [...params, filter.pageSize, offset];
    const limitParam = `$${dataParams.length - 1}`;
    const offsetParam = `$${dataParams.length}`;

    const rowsRes = await this.pool.query(
      `SELECT m.id::text AS message_id,
              mr.id::text AS recipient_id,
              mr.recipient_email::text AS recipient_email,
              m.header_from AS sender_email,
              m.subject,
              m.domain_id::text AS domain_id,
              d.domain_name::text AS domain_name,
              m.source_type,
              COALESCE(ak.environment, sc.environment) AS environment,
              m.api_key_id::text AS api_key_id,
              ak.name AS api_key_name,
              m.smtp_credential_id::text AS smtp_credential_id,
              COALESCE(NULLIF(sc.name, ''), sc.username) AS smtp_credential_name,
              mr.state AS raw_state,
              (ac.has_accepted IS NOT NULL) AS has_accepted,
              mr.last_smtp_code,
              mr.last_enhanced_code,
              mr.last_smtp_response,
              mr.remote_mx_host,
              mr.attempt_count,
              mr.created_at,
              le.event_type AS last_event_type,
              COALESCE(le.occurred_at, mr.created_at) AS last_event_at
         ${fromClause}
         LEFT JOIN LATERAL (
           SELECT ee.event_type, ee.occurred_at
             FROM email_events ee
            WHERE ee.organization_id = $1
              AND (ee.message_recipient_id = mr.id OR (ee.message_recipient_id IS NULL AND ee.message_id = m.id))
            ORDER BY ee.occurred_at DESC
            LIMIT 1
         ) le ON TRUE
         ${whereClause}
         ORDER BY mr.created_at DESC
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
      dataParams
    );

    const items: EmailActivityRow[] = rowsRes.rows.map((r) => {
      const rawState = String(r.raw_state) as DeliveryState;
      return {
        messageId: String(r.message_id),
        recipientId: String(r.recipient_id),
        recipientEmail: String(r.recipient_email),
        senderEmail: String(r.sender_email),
        subject: String(r.subject ?? ''),
        domainId: r.domain_id ? String(r.domain_id) : null,
        domainName: r.domain_name ? String(r.domain_name) : null,
        sourceType: String(r.source_type) as MessageSourceType,
        environment:
          r.environment === 'production' || r.environment === 'test' ? r.environment : null,
        apiKeyId: r.api_key_id ? String(r.api_key_id) : null,
        apiKeyName: r.api_key_name ? String(r.api_key_name) : null,
        smtpCredentialId: r.smtp_credential_id ? String(r.smtp_credential_id) : null,
        smtpCredentialName: r.smtp_credential_name ? String(r.smtp_credential_name) : null,
        status: mapDeliveryStateToDisplayStatus(rawState, Boolean(r.has_accepted)),
        rawState,
        lastSmtpCode: r.last_smtp_code !== null && r.last_smtp_code !== undefined ? Number(r.last_smtp_code) : null,
        lastEnhancedCode: r.last_enhanced_code ? String(r.last_enhanced_code) : null,
        lastSmtpResponse: r.last_smtp_response ? String(r.last_smtp_response) : null,
        remoteMxHost: r.remote_mx_host ? String(r.remote_mx_host) : null,
        attemptCount: Number(r.attempt_count ?? 0),
        createdAt: iso(r.created_at as Date | string),
        lastEventAt: iso(r.last_event_at as Date | string),
        lastEventType: r.last_event_type ? (String(r.last_event_type) as EmailEventType) : null,
      };
    });

    return {
      items,
      total,
      page: safePage,
      pageSize: filter.pageSize,
      totalPages,
    };
  }

  async getActivityDetail(orgId: string, messageId: string): Promise<EmailActivityDetail | null> {
    if (!UUID_RX.test(messageId)) return null;

    const msgRes = await this.pool.query(
      `SELECT m.id::text, m.organization_id::text, m.domain_id::text, d.domain_name::text,
              m.source_type, m.direction, m.header_from, m.envelope_from::text,
              m.subject, m.message_id_header, m.idempotency_key, m.state,
              m.api_key_id::text, ak.name AS api_key_name,
              m.smtp_credential_id::text, sc.username AS smtp_credential_username,
              m.created_at, m.updated_at
         FROM messages m
         LEFT JOIN domains d ON d.id = m.domain_id
         LEFT JOIN api_keys ak ON ak.id = m.api_key_id
         LEFT JOIN smtp_credentials sc ON sc.id = m.smtp_credential_id
        WHERE m.organization_id = $1 AND m.id = $2
        LIMIT 1`,
      [orgId, messageId]
    );
    const m = msgRes.rows[0];
    if (!m) return null;

    const [rcptsRes, attemptsRes, eventsRes] = await Promise.all([
      this.pool.query(
        `SELECT id::text, recipient_email::text, recipient_domain, recipient_type,
                state, attempt_count, next_retry_at, last_smtp_code, last_enhanced_code,
                last_smtp_response, remote_mx_host, completed_at, created_at
           FROM message_recipients
          WHERE organization_id = $1 AND message_id = $2
          ORDER BY created_at ASC`,
        [orgId, messageId]
      ),
      this.pool.query(
        `SELECT id::text, message_recipient_id::text AS recipient_id, mta_node_id, remote_mx_host,
                tls_used, tls_verified, attempt_no, smtp_code, enhanced_code, smtp_response,
                outcome, duration_ms, attempted_at
           FROM delivery_attempts
          WHERE organization_id = $1 AND message_id = $2
          ORDER BY attempted_at ASC, attempt_no ASC`,
        [orgId, messageId]
      ),
      this.pool.query(
        `SELECT ee.id::text, ee.event_type, ee.message_recipient_id::text,
                mr.recipient_email::text, ee.metadata, ee.occurred_at
           FROM email_events ee
           LEFT JOIN message_recipients mr ON mr.id = ee.message_recipient_id
          WHERE ee.organization_id = $1 AND ee.message_id = $2
          ORDER BY ee.occurred_at ASC`,
        [orgId, messageId]
      ),
    ]);

    const acceptedRecipients = new Set<string>();
    let messageWideAccepted = false;
    for (const ev of eventsRes.rows) {
      if (ev.event_type === 'accepted') {
        if (ev.message_recipient_id) acceptedRecipients.add(String(ev.message_recipient_id));
        else messageWideAccepted = true;
      }
    }

    return {
      message: {
        id: String(m.id),
        organizationId: String(m.organization_id),
        domainId: m.domain_id ? String(m.domain_id) : null,
        domainName: m.domain_name ? String(m.domain_name) : null,
        sourceType: String(m.source_type) as MessageSourceType,
        direction: String(m.direction) as MessageDirection,
        senderEmail: String(m.header_from),
        envelopeFrom: String(m.envelope_from),
        subject: String(m.subject ?? ''),
        messageIdHeader: String(m.message_id_header),
        idempotencyKey: m.idempotency_key ? String(m.idempotency_key) : null,
        state: String(m.state) as DeliveryState,
        apiKeyId: m.api_key_id ? String(m.api_key_id) : null,
        apiKeyName: m.api_key_name ? String(m.api_key_name) : null,
        smtpCredentialId: m.smtp_credential_id ? String(m.smtp_credential_id) : null,
        smtpCredentialUsername: m.smtp_credential_username ? String(m.smtp_credential_username) : null,
        createdAt: iso(m.created_at as Date | string),
        updatedAt: iso(m.updated_at as Date | string),
      },
      recipients: rcptsRes.rows.map((r) => {
        const rawState = String(r.state) as DeliveryState;
        const rid = String(r.id);
        return {
          id: rid,
          recipientEmail: String(r.recipient_email),
          recipientDomain: String(r.recipient_domain),
          recipientType: String(r.recipient_type),
          state: rawState,
          statusLabel: mapDeliveryStateToDisplayStatus(
            rawState,
            messageWideAccepted || acceptedRecipients.has(rid)
          ),
          attemptCount: Number(r.attempt_count ?? 0),
          nextRetryAt: isoOrNull(r.next_retry_at as Date | string | null),
          lastSmtpCode: r.last_smtp_code !== null && r.last_smtp_code !== undefined ? Number(r.last_smtp_code) : null,
          lastEnhancedCode: r.last_enhanced_code ? String(r.last_enhanced_code) : null,
          lastSmtpResponse: r.last_smtp_response ? String(r.last_smtp_response) : null,
          remoteMxHost: r.remote_mx_host ? String(r.remote_mx_host) : null,
          completedAt: isoOrNull(r.completed_at as Date | string | null),
          createdAt: iso(r.created_at as Date | string),
        };
      }),
      attempts: attemptsRes.rows.map((a) => ({
        id: String(a.id),
        recipientId: String(a.recipient_id),
        mtaNodeId: String(a.mta_node_id),
        remoteMxHost: a.remote_mx_host ? String(a.remote_mx_host) : null,
        tlsUsed: Boolean(a.tls_used),
        tlsVerified: Boolean(a.tls_verified),
        attemptNo: Number(a.attempt_no),
        smtpCode: a.smtp_code !== null && a.smtp_code !== undefined ? Number(a.smtp_code) : null,
        enhancedCode: a.enhanced_code ? String(a.enhanced_code) : null,
        smtpResponse: a.smtp_response ? String(a.smtp_response) : null,
        outcome: String(a.outcome),
        durationMs: Number(a.duration_ms ?? 0),
        attemptedAt: iso(a.attempted_at as Date | string),
      })),
      events: eventsRes.rows.map((e) => {
        const meta = (e.metadata ?? {}) as Record<string, unknown>;
        return {
          id: String(e.id),
          eventType: String(e.event_type) as EmailEventType,
          recipientEmail:
            (e.recipient_email ? String(e.recipient_email) : '') ||
            (typeof meta.recipientEmail === 'string' ? meta.recipientEmail : ''),
          detail: typeof meta.detail === 'string' ? meta.detail : null,
          metadata: meta,
          occurredAt: iso(e.occurred_at as Date | string),
        };
      }),
    };
  }

  async getUsage(
    orgId: string,
    params: { range: UsageRangePreset; from?: string | undefined; to?: string | undefined }
  ): Promise<CredentialUsageSummary> {
    const { startMs, endMs } = resolveUsageWindow(params.range, params.from, params.to);
    return aggregateCredentialUsageSummary({
      orgId,
      range: params.range,
      startMs,
      endMs,
      credentialsStore: this.credentialsStore,
    });
  }
}

export interface DeveloperStore {
  getOverview(
    orgId: string,
    ctx: { smtpConfig: SmtpConnectionConfigInfo; apiBaseUrl: string }
  ): Promise<DeveloperOverviewResponse> | DeveloperOverviewResponse;
  queryActivity(
    orgId: string,
    filter: DeveloperActivityFilter
  ): Promise<DeveloperActivityPage> | DeveloperActivityPage;
  getActivityDetail(
    orgId: string,
    messageId: string
  ): Promise<EmailActivityDetail | null> | EmailActivityDetail | null;
  getUsage(
    orgId: string,
    params: { range: UsageRangePreset; from?: string | undefined; to?: string | undefined }
  ): Promise<CredentialUsageSummary> | CredentialUsageSummary;
}

function resolveApiBaseUrlFromRequest(req: Request): string {
  const configured = process.env.PUBLIC_API_BASE_URL?.trim() || process.env.PUBLIC_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const host = req.get('host');
  if (host) return `${req.protocol}://${host}`;
  if (process.env.PRIMARY_DOMAIN?.trim()) {
    return `https://api.${process.env.PRIMARY_DOMAIN.trim()}`;
  }
  return 'http://localhost:4000';
}

export function createDeveloperRouter(deps: {
  store: DeveloperStore;
  jwtSecret?: string | undefined;
  apiKeys?: ApiKeyAuthenticator | undefined;
  smtpConfigResolver?: (() => SmtpRuntimeEndpointConfig) | undefined;
}): Router {
  const router = Router();
  const readAuth = requireAuthOrApiKey({
    jwtSecret: deps.jwtSecret,
    apiKeys: deps.apiKeys,
    requiredScope: ['activity:read', 'analytics:read'],
    allowedOrgRoles: ['owner', 'admin', 'developer', 'read_only_analyst'],
  });
  const usageAuth = requireAuthOrApiKey({
    jwtSecret: deps.jwtSecret,
    apiKeys: deps.apiKeys,
    requiredScope: 'analytics:read',
    allowedOrgRoles: ['owner', 'admin', 'developer', 'read_only_analyst'],
  });

  router.get('/developer/overview', readAuth, async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(403, 'NO_ORG', 'Organization context required');
    const smtpCfg = (deps.smtpConfigResolver ?? resolveDefaultSmtpRuntimeConfig)();
    const overview = await deps.store.getOverview(orgId, {
      smtpConfig: smtpCfg.connectionInfo,
      apiBaseUrl: resolveApiBaseUrlFromRequest(req),
    });
    res.json({ overview });
  });

  router.get('/developer/activity', readAuth, async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(403, 'NO_ORG', 'Organization context required');
    const parsed = activityQuerySchema.parse(req.query);
    const result = await deps.store.queryActivity(orgId, {
      ...(parsed.search !== undefined ? { search: parsed.search } : {}),
      ...(parsed.status !== undefined ? { status: parsed.status } : {}),
      ...(parsed.domainId !== undefined ? { domainId: parsed.domainId } : {}),
      ...(parsed.apiKeyId !== undefined ? { apiKeyId: parsed.apiKeyId } : {}),
      ...(parsed.smtpCredentialId !== undefined ? { smtpCredentialId: parsed.smtpCredentialId } : {}),
      ...(parsed.environment !== undefined ? { environment: parsed.environment } : {}),
      ...(parsed.sourceType !== undefined ? { sourceType: parsed.sourceType } : {}),
      ...(parsed.from !== undefined ? { from: parsed.from } : {}),
      ...(parsed.to !== undefined ? { to: parsed.to } : {}),
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
    res.json(result);
  });

  router.get('/developer/activity/:messageId', readAuth, async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(403, 'NO_ORG', 'Organization context required');
    const messageId = String(req.params.messageId ?? '');
    const detail = await deps.store.getActivityDetail(orgId, messageId);
    if (!detail) throw new AppError(404, 'NOT_FOUND', 'Message activity not found');
    res.json({ detail });
  });

  router.get('/developer/usage', usageAuth, async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(403, 'NO_ORG', 'Organization context required');
    const parsed = usageQuerySchema.parse(req.query);
    const usage = await deps.store.getUsage(orgId, {
      range: parsed.range,
      ...(parsed.from !== undefined ? { from: parsed.from } : {}),
      ...(parsed.to !== undefined ? { to: parsed.to } : {}),
    });
    res.json({ usage });
  });

  return router;
}
