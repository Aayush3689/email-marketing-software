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
  toRelativeHost,
} from '../types.js';
import { providerFetchWithRetry, safeJsonParse, unquoteDnsTxt } from './http-helper.js';

const CF_BASE = 'https://api.cloudflare.com/client/v4';
const CF_CAPS = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === 'cloudflare')!.supportedCapabilities;

interface CfEnvelope<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result: T;
  result_info?: {
    page: number;
    per_page: number;
    total_pages: number;
    count: number;
  };
}

interface CfZone {
  id: string;
  name: string;
  status: string;
  name_servers?: string[];
  permissions?: string[];
}

interface CfDnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  ttl: number;
  priority?: number;
  proxied?: boolean;
}

function getBearerToken(ctx: ProviderConnectionContext): string {
  const token =
    (ctx.authType === 'oauth' ? ctx.credentials.accessToken : ctx.credentials.apiToken) ??
    ctx.credentials.apiToken ??
    ctx.credentials.accessToken;
  if (!token?.trim()) {
    throw new DnsProviderApiError({
      providerId: 'cloudflare',
      code: 'MISSING_CREDENTIALS',
      statusCode: 400,
      message: 'Cloudflare requires a scoped API Token (Zone:Read, DNS:Edit) or OAuth access token.',
    });
  }
  return token.trim();
}

async function cfRequest<T>(
  ctx: ProviderConnectionContext,
  path: string,
  method = 'GET',
  body?: unknown
): Promise<CfEnvelope<T>> {
  const token = getBearerToken(ctx);
  const res = await providerFetchWithRetry({
    providerId: 'cloudflare',
    url: `${CF_BASE}${path}`,
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(ctx.httpFetch ? { httpFetch: ctx.httpFetch } : {}),
  });

  const parsed = safeJsonParse<CfEnvelope<T>>(res.text);
  if (!parsed || !parsed.success || res.status >= 400) {
    const firstErr = parsed?.errors?.[0];
    throw new DnsProviderApiError({
      providerId: 'cloudflare',
      code: firstErr?.code ? `CF_${firstErr.code}` : `HTTP_${res.status}`,
      statusCode: res.status >= 400 ? res.status : 400,
      message: firstErr?.message ?? `Cloudflare API error (HTTP ${res.status})`,
    });
  }
  return parsed;
}

async function probeCloudflareAccess(
  ctx: ProviderConnectionContext,
  listZones: (ctx: ProviderConnectionContext) => Promise<DnsProviderZone[]>
): Promise<{
  accountLabel: string;
  tokenStatus: string;
  metadata: Record<string, string>;
}> {
  const zones = await listZones(ctx);
  let tokenStatus = 'active';
  try {
    const verify = await cfRequest<{ id: string; status: string }>(ctx, '/user/tokens/verify');
    tokenStatus = verify.result?.status ?? 'active';
  } catch {
    // OAuth tokens (`cfoat_*`) may not support /user/tokens/verify even when zone access succeeds.
  }
  return {
    accountLabel: `Cloudflare (${zones.length} accessible zone${zones.length === 1 ? '' : 's'})`,
    tokenStatus,
    metadata: {
      accessibleZones: String(zones.length),
      tokenStatus,
    },
  };
}

export const cloudflareAdapter: DnsProviderAdapter = {
  providerId: 'cloudflare',
  capabilities: CF_CAPS,

  async authenticate(ctx) {
    const probe = await probeCloudflareAccess(ctx, (c) => this.listZones(c));
    if (probe.tokenStatus !== 'active') {
      throw new DnsProviderApiError({
        providerId: 'cloudflare',
        code: 'TOKEN_INACTIVE',
        statusCode: 401,
        message: 'Cloudflare API token is not active.',
      });
    }
    return {
      authenticated: true,
      accountLabel: probe.accountLabel,
      metadata: probe.metadata,
      message: 'Cloudflare credential verified.',
    };
  },

  async validateCredentials(ctx) {
    try {
      const probe = await probeCloudflareAccess(ctx, (c) => this.listZones(c));
      return {
        valid: probe.tokenStatus === 'active',
        accountLabel: probe.accountLabel,
        permissionsChecked: ['Zone:Read', 'DNS:Read'],
        metadata: probe.metadata,
      };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Cloudflare verification failed',
      };
    }
  },

  async listZones(ctx) {
    const zones: DnsProviderZone[] = [];
    let page = 1;
    let totalPages = 1;

    do {
      const accountFilter = ctx.credentials.accountId?.trim()
        ? `&account.id=${encodeURIComponent(ctx.credentials.accountId.trim())}`
        : '';
      const envelope = await cfRequest<CfZone[]>(ctx, `/zones?page=${page}&per_page=50${accountFilter}`);
      for (const z of envelope.result ?? []) {
        zones.push({
          zoneId: z.id,
          zoneName: normalizeProviderFqdn(z.name),
          providerId: 'cloudflare',
          status: z.status,
          ...(z.name_servers ? { nameservers: z.name_servers.map(normalizeProviderFqdn) } : {}),
        });
      }
      totalPages = Math.max(1, envelope.result_info?.total_pages ?? 1);
      page += 1;
    } while (page <= totalPages && page <= 20);

    return zones;
  },

  async getZone(ctx, zoneIdOrDomain) {
    const clean = normalizeProviderFqdn(zoneIdOrDomain);
    if (/^[a-f0-9]{32}$/i.test(clean)) {
      try {
        const res = await cfRequest<CfZone>(ctx, `/zones/${clean}`);
        const z = res.result;
        return {
          zoneId: z.id,
          zoneName: normalizeProviderFqdn(z.name),
          providerId: 'cloudflare',
          status: z.status,
          ...(z.name_servers ? { nameservers: z.name_servers.map(normalizeProviderFqdn) } : {}),
        };
      } catch {
        return null;
      }
    }
    const res = await cfRequest<CfZone[]>(ctx, `/zones?name=${encodeURIComponent(clean)}`);
    const z = res.result?.[0];
    if (!z) return null;
    return {
      zoneId: z.id,
      zoneName: normalizeProviderFqdn(z.name),
      providerId: 'cloudflare',
      status: z.status,
      ...(z.name_servers ? { nameservers: z.name_servers.map(normalizeProviderFqdn) } : {}),
    };
  },

  async listRecords(ctx, zone) {
    const records: ProviderDnsRecord[] = [];
    let page = 1;
    let totalPages = 1;

    do {
      const res = await cfRequest<CfDnsRecord[]>(
        ctx,
        `/zones/${encodeURIComponent(zone.zoneId)}/dns_records?page=${page}&per_page=100`
      );
      for (const r of res.result ?? []) {
        const name = normalizeProviderFqdn(r.name);
        const rawContent = r.type.toUpperCase() === 'TXT' ? unquoteDnsTxt(r.content) : r.content.trim();
        records.push({
          id: r.id,
          type: r.type.toUpperCase(),
          name,
          relativeName: toRelativeHost(name, zone.zoneName),
          content: rawContent,
          ttl: r.ttl === 1 ? 3600 : r.ttl,
          ...(r.priority !== undefined ? { priority: r.priority } : {}),
          ...(r.proxied !== undefined ? { proxied: r.proxied } : {}),
        });
      }
      totalPages = Math.max(1, res.result_info?.total_pages ?? 1);
      page += 1;
    } while (page <= totalPages && page <= 25);

    return records;
  },

  async createRecord(ctx, zone, input): Promise<DnsRecordMutationResult> {
    // Strictly disable Cloudflare proxy on all mail, verification, MX, SPF, DKIM, DMARC, and tracking DNS records
    const payload: Record<string, unknown> = {
      type: input.type,
      name: normalizeProviderFqdn(input.hostname),
      content: input.content,
      ttl: input.ttl >= 60 ? input.ttl : 1,
      proxied: false,
    };
    if (input.type === 'MX') {
      payload.priority = input.priority ?? 10;
    }

    const res = await cfRequest<CfDnsRecord>(
      ctx,
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records`,
      'POST',
      payload
    );
    return {
      recordId: res.result.id,
      status: 'applied',
      rawStatus: 'created',
    };
  },

  async updateRecord(ctx, zone, existingRecordId, input): Promise<DnsRecordMutationResult> {
    if (!existingRecordId) {
      return this.createRecord(ctx, zone, input);
    }
    const payload: Record<string, unknown> = {
      type: input.type,
      name: normalizeProviderFqdn(input.hostname),
      content: input.content,
      ttl: input.ttl >= 60 ? input.ttl : 1,
      proxied: false,
    };
    if (input.type === 'MX') {
      payload.priority = input.priority ?? 10;
    }

    const res = await cfRequest<CfDnsRecord>(
      ctx,
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(existingRecordId)}`,
      'PATCH',
      payload
    );
    return {
      recordId: res.result.id,
      status: 'applied',
      rawStatus: 'updated',
    };
  },

  async deleteRecord(ctx, zone, existingRecordId) {
    await cfRequest<{ id: string }>(
      ctx,
      `/zones/${encodeURIComponent(zone.zoneId)}/dns_records/${encodeURIComponent(existingRecordId)}`,
      'DELETE'
    );
    return { deleted: true };
  },

  async getChangeStatus(_ctx, _zone, changeId): Promise<DnsChangeStatusResult> {
    return { changeId, status: 'insync' };
  },

  async disconnect() {
    return { disconnected: true };
  },
};
