import type {
  DnsChangePlan,
  DnsChangePlanItem,
  DnsProviderAuthType,
  DnsProviderCapabilities,
  DnsProviderConnectionSummary,
  DnsProviderDetectionResult,
  DnsProviderRegistryEntry,
  DnsProviderZone,
} from '@mail/shared-types';

export type {
  DnsChangePlan,
  DnsChangePlanItem,
  DnsProviderAuthType,
  DnsProviderCapabilities,
  DnsProviderConnectionSummary,
  DnsProviderDetectionResult,
  DnsProviderRegistryEntry,
  DnsProviderZone,
};

export interface ProviderDnsRecord {
  id?: string;
  type: 'TXT' | 'MX' | 'CNAME' | 'A' | 'AAAA' | 'NS' | 'CAA' | 'SRV' | string;
  name: string;
  relativeName: string;
  content: string;
  ttl: number;
  priority?: number;
  proxied?: boolean;
  raw?: Record<string, unknown>;
}

export interface ProviderCredentialsPayload {
  apiToken?: string;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: string;
  oauthScope?: string;
  apiKey?: string;
  apiSecret?: string;
  secretApiKey?: string;
  apiUser?: string;
  username?: string;
  clientIp?: string;
  accountId?: string;
  shopperId?: string;
  roleArn?: string;
  externalId?: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  [key: string]: string | undefined;
}

export type ProviderFetchFn = typeof fetch;

export interface ProviderConnectionContext {
  environment: 'sandbox' | 'production';
  authType: DnsProviderAuthType;
  credentials: ProviderCredentialsPayload;
  httpFetch?: ProviderFetchFn;
}

export interface DnsRecordMutationInput {
  type: 'TXT' | 'MX' | 'CNAME' | 'A' | 'AAAA';
  hostname: string;
  relativeHost: string;
  content: string;
  ttl: number;
  priority?: number;
  proxied?: boolean;
}

export interface DnsRecordMutationResult {
  recordId?: string;
  changeId?: string;
  status: 'applied' | 'pending';
  rawStatus?: string;
  message?: string;
}

export interface DnsChangeStatusResult {
  changeId: string;
  status: 'pending' | 'insync' | 'failed';
  detail?: string;
}

export interface DnsProviderAdapter {
  readonly providerId: string;
  readonly capabilities: DnsProviderCapabilities;

  authenticate(ctx: ProviderConnectionContext): Promise<{
    authenticated: boolean;
    accountLabel?: string;
    metadata?: Record<string, string>;
    message?: string;
  }>;

  validateCredentials(ctx: ProviderConnectionContext): Promise<{
    valid: boolean;
    accountLabel?: string;
    permissionsChecked?: string[];
    metadata?: Record<string, string>;
    error?: string;
  }>;

  listZones(ctx: ProviderConnectionContext): Promise<DnsProviderZone[]>;

  getZone(ctx: ProviderConnectionContext, zoneIdOrDomain: string): Promise<DnsProviderZone | null>;

  listRecords(ctx: ProviderConnectionContext, zone: DnsProviderZone): Promise<ProviderDnsRecord[]>;

  createRecord(
    ctx: ProviderConnectionContext,
    zone: DnsProviderZone,
    input: DnsRecordMutationInput,
    allZoneRecords?: ProviderDnsRecord[]
  ): Promise<DnsRecordMutationResult>;

  updateRecord(
    ctx: ProviderConnectionContext,
    zone: DnsProviderZone,
    existingRecordId: string | undefined,
    input: DnsRecordMutationInput,
    allZoneRecords?: ProviderDnsRecord[]
  ): Promise<DnsRecordMutationResult>;

  deleteRecord(
    ctx: ProviderConnectionContext,
    zone: DnsProviderZone,
    existingRecordId: string,
    recordMeta?: ProviderDnsRecord
  ): Promise<{ deleted: boolean; changeId?: string; message?: string }>;

  getChangeStatus(
    ctx: ProviderConnectionContext,
    zone: DnsProviderZone,
    changeId: string
  ): Promise<DnsChangeStatusResult>;

  disconnect(ctx: ProviderConnectionContext): Promise<{ disconnected: boolean }>;
}

export class DnsProviderApiError extends Error {
  readonly statusCode: number;
  readonly providerId: string;
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    providerId: string;
    code: string;
    message: string;
    statusCode?: number;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = 'DnsProviderApiError';
    this.providerId = params.providerId;
    this.code = params.code;
    this.statusCode = params.statusCode ?? 502;
    if (params.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = params.retryAfterSeconds;
    }
  }
}

export function normalizeProviderFqdn(host: string): string {
  return host.trim().toLowerCase().replace(/\.+$/, '');
}

export function toRelativeHost(fqdn: string, zoneName: string): string {
  const cleanHost = normalizeProviderFqdn(fqdn);
  const cleanZone = normalizeProviderFqdn(zoneName);
  if (cleanHost === cleanZone || cleanHost === '@') return '@';
  const suffix = `.${cleanZone}`;
  if (cleanHost.endsWith(suffix)) {
    return cleanHost.slice(0, -suffix.length) || '@';
  }
  return cleanHost;
}

export function toFqdnHost(relativeOrFqdn: string, zoneName: string): string {
  const clean = normalizeProviderFqdn(relativeOrFqdn);
  const cleanZone = normalizeProviderFqdn(zoneName);
  if (!clean || clean === '@') return cleanZone;
  if (clean === cleanZone || clean.endsWith(`.${cleanZone}`)) return clean;
  return `${clean}.${cleanZone}`;
}
