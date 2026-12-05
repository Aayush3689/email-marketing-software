import { DNS_PROVIDER_REGISTRY } from '../registry.js';
import {
  DnsProviderApiError,
  type DnsChangeStatusResult,
  type DnsProviderAdapter,
  type DnsProviderZone,
  type DnsRecordMutationInput,
  type DnsRecordMutationResult,
  type ProviderConnectionContext,
  type ProviderDnsRecord,
  normalizeProviderFqdn,
  toFqdnHost,
  toRelativeHost,
} from '../types.js';
import { providerFetchWithRetry, safeJsonParse } from './http-helper.js';

const GD_CAPS = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === 'godaddy')!.supportedCapabilities;

interface GoDaddyDomainSummary {
  domain: string;
  domainId?: number;
  status?: string;
}

interface GoDaddyDnsRecord {
  type: string;
  name: string;
  data: string;
  ttl?: number;
  priority?: number;
}

function getGoDaddyBaseUrl(ctx: ProviderConnectionContext): string {
  return ctx.environment === 'sandbox' ? 'https://api.ote-godaddy.com' : 'https://api.godaddy.com';
}

function getGoDaddyAuthHeader(ctx: ProviderConnectionContext): Record<string, string> {
  if (ctx.authType === 'scoped_token' && ctx.credentials.apiToken?.trim()) {
    return { Authorization: `Bearer ${ctx.credentials.apiToken.trim()}` };
  }
  const key = ctx.credentials.apiKey?.trim();
  const secret = ctx.credentials.apiSecret?.trim();
  if (!key || !secret) {
    throw new DnsProviderApiError({
      providerId: 'godaddy',
      code: 'MISSING_CREDENTIALS',
      statusCode: 400,
      message: 'GoDaddy requires an API Key and API Secret (or scoped Personal Access Token).',
    });
  }
  return {
    Authorization: `sso-key ${key}:${secret}`,
    ...(ctx.credentials.shopperId?.trim() ? { 'X-Shopper-Id': ctx.credentials.shopperId.trim() } : {}),
  };
}

async function gdRequest<T>(
  ctx: ProviderConnectionContext,
  path: string,
  method = 'GET',
  body?: unknown
): Promise<T> {
  const res = await providerFetchWithRetry({
    providerId: 'godaddy',
    url: `${getGoDaddyBaseUrl(ctx)}${path}`,
    method,
    headers: {
      ...getGoDaddyAuthHeader(ctx),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(ctx.httpFetch ? { httpFetch: ctx.httpFetch } : {}),
  });

  if (res.status >= 400) {
    const errBody = safeJsonParse<{ code?: string; message?: string }>(res.text);
    const code = errBody?.code || `HTTP_${res.status}`;
    const hint =
      res.status === 403 && code === 'ACCESS_DENIED'
        ? ' GoDaddy API access may require eligible account tier or active domain status.'
        : '';
    throw new DnsProviderApiError({
      providerId: 'godaddy',
      code,
      statusCode: res.status,
      message: `${errBody?.message ?? `GoDaddy API error (HTTP ${res.status})`}${hint}`,
    });
  }

  if (!res.text.trim()) return undefined as T;
  return (safeJsonParse<T>(res.text) ?? []) as T;
}

export const godaddyAdapter: DnsProviderAdapter = {
  providerId: 'godaddy',
  capabilities: GD_CAPS,

  async authenticate(ctx) {
    const res = await this.validateCredentials(ctx);
    if (!res.valid) {
      throw new DnsProviderApiError({
        providerId: 'godaddy',
        code: 'AUTH_FAILED',
        statusCode: 401,
        message: res.error ?? 'GoDaddy credential check failed.',
      });
    }
    return {
      authenticated: true,
      ...(res.accountLabel ? { accountLabel: res.accountLabel } : {}),
      ...(res.metadata ? { metadata: res.metadata } : {}),
      message: 'GoDaddy credentials validated.',
    };
  },

  async validateCredentials(ctx) {
    try {
      const zones = await this.listZones(ctx);
      return {
        valid: true,
        accountLabel: `GoDaddy ${ctx.environment === 'sandbox' ? 'OTE' : 'Production'} (${zones.length} domains)`,
        permissionsChecked: ['domains:read'],
        metadata: {
          accessibleZones: String(zones.length),
          environment: ctx.environment,
        },
      };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'GoDaddy credential check failed',
      };
    }
  },

  async listZones(ctx) {
    const domains = await gdRequest<GoDaddyDomainSummary[]>(
      ctx,
      '/v1/domains?statuses=ACTIVE&limit=100'
    );
    return (domains ?? []).map((d) => ({
      zoneId: normalizeProviderFqdn(d.domain),
      zoneName: normalizeProviderFqdn(d.domain),
      providerId: 'godaddy',
      status: (d.status ?? 'ACTIVE').toLowerCase(),
    }));
  },

  async getZone(ctx, zoneIdOrDomain) {
    const domain = normalizeProviderFqdn(zoneIdOrDomain);
    try {
      const d = await gdRequest<GoDaddyDomainSummary & { nameServers?: string[] }>(
        ctx,
        `/v1/domains/${encodeURIComponent(domain)}`
      );
      if (!d?.domain) return null;
      return {
        zoneId: normalizeProviderFqdn(d.domain),
        zoneName: normalizeProviderFqdn(d.domain),
        providerId: 'godaddy',
        status: (d.status ?? 'ACTIVE').toLowerCase(),
        ...(d.nameServers ? { nameservers: d.nameServers.map(normalizeProviderFqdn) } : {}),
      };
    } catch (err) {
      if (err instanceof DnsProviderApiError && err.statusCode === 404) return null;
      throw err;
    }
  },

  async listRecords(ctx, zone) {
    const raw = await gdRequest<GoDaddyDnsRecord[]>(
      ctx,
      `/v1/domains/${encodeURIComponent(zone.zoneName)}/records`
    );
    return (raw ?? []).map((r, idx) => {
      const rel = r.name === '@' || !r.name ? '@' : normalizeProviderFqdn(r.name);
      const fqdn = toFqdnHost(rel, zone.zoneName);
      const type = r.type.toUpperCase();
      return {
        id: `${type}:${rel}:${idx}`,
        type,
        name: fqdn,
        relativeName: toRelativeHost(fqdn, zone.zoneName),
        content: type === 'CNAME' || type === 'MX' ? normalizeProviderFqdn(r.data) : r.data,
        ttl: r.ttl ?? 600,
        ...(r.priority !== undefined ? { priority: r.priority } : {}),
      };
    });
  },

  async createRecord(ctx, zone, input, allZoneRecords): Promise<DnsRecordMutationResult> {
    const rel = toRelativeHost(input.hostname, zone.zoneName);
    const existingList = allZoneRecords ?? (await this.listRecords(ctx, zone));
    const sameKeyRecords = existingList.filter(
      (r) => r.type.toUpperCase() === input.type && r.relativeName === rel
    );

    if (sameKeyRecords.length === 0) {
      await gdRequest<void>(ctx, `/v1/domains/${encodeURIComponent(zone.zoneName)}/records`, 'PATCH', [
        {
          type: input.type,
          name: rel,
          data: input.content,
          ttl: Math.max(600, input.ttl || 600),
          ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
        },
      ]);
    } else {
      // GoDaddy PUT /records/{type}/{name} replaces the entire (type, name) set.
      // Preserve every existing value at that host/type (e.g. site verification TXT at @).
      const mergedPayload = sameKeyRecords.map((r) => ({
        data: r.content,
        ttl: Math.max(600, r.ttl || 600),
        ...(r.type === 'MX' ? { priority: r.priority ?? 10 } : {}),
      }));
      if (!mergedPayload.some((m) => m.data === input.content)) {
        mergedPayload.push({
          data: input.content,
          ttl: Math.max(600, input.ttl || 600),
          ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
        });
      }
      await gdRequest<void>(
        ctx,
        `/v1/domains/${encodeURIComponent(zone.zoneName)}/records/${encodeURIComponent(input.type)}/${encodeURIComponent(rel)}`,
        'PUT',
        mergedPayload
      );
    }

    return {
      recordId: `${input.type}:${rel}:${sameKeyRecords.length}`,
      status: 'applied',
      rawStatus: 'created',
    };
  },

  async updateRecord(ctx, zone, existingRecordId, input, allZoneRecords): Promise<DnsRecordMutationResult> {
    const rel = toRelativeHost(input.hostname, zone.zoneName);
    const existingList = allZoneRecords ?? (await this.listRecords(ctx, zone));
    const sameKeyRecords = existingList.filter(
      (r) => r.type.toUpperCase() === input.type && r.relativeName === rel
    );

    if (sameKeyRecords.length === 0) {
      return this.createRecord(ctx, zone, input, existingList);
    }

    const updatedSet = sameKeyRecords
      .filter((r) => {
        if (existingRecordId && r.id === existingRecordId) return false;
        if (input.type === 'TXT' && /^v=spf1\b/i.test(input.content) && /^v=spf1\b/i.test(r.content)) {
          return false;
        }
        return true;
      })
      .map((r) => ({
        data: r.content,
        ttl: Math.max(600, r.ttl || 600),
        ...(r.type === 'MX' ? { priority: r.priority ?? 10 } : {}),
      }));

    updatedSet.push({
      data: input.content,
      ttl: Math.max(600, input.ttl || 600),
      ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
    });

    await gdRequest<void>(
      ctx,
      `/v1/domains/${encodeURIComponent(zone.zoneName)}/records/${encodeURIComponent(input.type)}/${encodeURIComponent(rel)}`,
      'PUT',
      updatedSet
    );

    return {
      recordId: existingRecordId ?? `${input.type}:${rel}:0`,
      status: 'applied',
      rawStatus: 'updated',
    };
  },

  async deleteRecord(ctx, zone, existingRecordId, recordMeta) {
    if (!recordMeta) {
      throw new DnsProviderApiError({
        providerId: 'godaddy',
        code: 'RECORD_META_REQUIRED',
        statusCode: 400,
        message: 'GoDaddy delete requires record metadata so sibling records at the same host/type are preserved.',
      });
    }
    const rel = recordMeta.relativeName || '@';
    const existingList = await this.listRecords(ctx, zone);
    const remaining = existingList.filter(
      (r) => r.type === recordMeta.type && r.relativeName === rel && r.id !== existingRecordId
    );
    if (remaining.length === 0) {
      await gdRequest<void>(
        ctx,
        `/v1/domains/${encodeURIComponent(zone.zoneName)}/records/${encodeURIComponent(recordMeta.type)}/${encodeURIComponent(rel)}`,
        'DELETE'
      );
    } else {
      await gdRequest<void>(
        ctx,
        `/v1/domains/${encodeURIComponent(zone.zoneName)}/records/${encodeURIComponent(recordMeta.type)}/${encodeURIComponent(rel)}`,
        'PUT',
        remaining.map((r) => ({
          data: r.content,
          ttl: Math.max(600, r.ttl || 600),
          ...(r.type === 'MX' ? { priority: r.priority ?? 10 } : {}),
        }))
      );
    }
    return { deleted: true };
  },

  async getChangeStatus(_ctx, _zone, changeId): Promise<DnsChangeStatusResult> {
    return { changeId, status: 'insync' };
  },

  async disconnect() {
    return { disconnected: true };
  },
};
