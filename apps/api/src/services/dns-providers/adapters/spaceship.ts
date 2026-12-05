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

const SPACESHIP_BASE = 'https://spaceship.dev/api/v1';
const SPACESHIP_CAPS = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === 'spaceship')!.supportedCapabilities;

interface SpaceshipDomainItem {
  name: string;
  lifecycleStatus?: string;
  nameservers?: {
    provider?: string;
    hosts?: string[];
  };
}

interface SpaceshipDnsRecordItem {
  type: string;
  name: string;
  ttl?: number;
  value?: string;
  exchange?: string;
  preference?: number;
  cname?: string;
  address?: string;
}

function getSpaceshipHeaders(ctx: ProviderConnectionContext): Record<string, string> {
  const apiKey = ctx.credentials.apiKey?.trim();
  const apiSecret = ctx.credentials.apiSecret?.trim();
  if (!apiKey || !apiSecret) {
    throw new DnsProviderApiError({
      providerId: 'spaceship',
      code: 'MISSING_CREDENTIALS',
      statusCode: 400,
      message: 'Spaceship requires X-API-Key and X-API-Secret with dnsrecords:read and dnsrecords:write scopes.',
    });
  }
  return {
    'X-API-Key': apiKey,
    'X-API-Secret': apiSecret,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function ssRequest<T>(
  ctx: ProviderConnectionContext,
  path: string,
  method = 'GET',
  body?: unknown
): Promise<T> {
  const res = await providerFetchWithRetry({
    providerId: 'spaceship',
    url: `${SPACESHIP_BASE}${path}`,
    method,
    headers: getSpaceshipHeaders(ctx),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(ctx.httpFetch ? { httpFetch: ctx.httpFetch } : {}),
  });

  if (res.status >= 400) {
    const parsedErr = safeJsonParse<{ detail?: string; message?: string; data?: Array<{ details?: string }> }>(
      res.text
    );
    const detail =
      parsedErr?.detail ||
      parsedErr?.message ||
      parsedErr?.data?.[0]?.details ||
      `Spaceship API error (HTTP ${res.status})`;
    throw new DnsProviderApiError({
      providerId: 'spaceship',
      code: `HTTP_${res.status}`,
      statusCode: res.status,
      message: detail,
    });
  }

  if (!res.text.trim()) return undefined as T;
  return (safeJsonParse<T>(res.text) ?? {}) as T;
}

function toSpaceshipPayloadItem(zoneName: string, input: DnsRecordMutationInput): Record<string, unknown> {
  const rel = toRelativeHost(input.hostname, zoneName);
  const ttl = Math.min(3600, Math.max(60, input.ttl || 3600));
  switch (input.type) {
    case 'TXT':
      return { type: 'TXT', name: rel, value: input.content, ttl };
    case 'MX':
      return {
        type: 'MX',
        name: rel,
        exchange: normalizeProviderFqdn(input.content),
        preference: input.priority ?? 10,
        ttl,
      };
    case 'CNAME':
      return {
        type: 'CNAME',
        name: rel,
        cname: normalizeProviderFqdn(input.content),
        ttl,
      };
    case 'A':
    case 'AAAA':
      return {
        type: input.type,
        name: rel,
        address: input.content.trim(),
        ttl,
      };
  }
}

function extractSpaceshipRecordContent(item: SpaceshipDnsRecordItem): {
  content: string;
  priority?: number;
} {
  const type = item.type.toUpperCase();
  if (type === 'TXT') {
    return { content: item.value ?? '' };
  }
  if (type === 'MX') {
    return {
      content: normalizeProviderFqdn(item.exchange ?? item.value ?? ''),
      ...(item.preference !== undefined ? { priority: item.preference } : {}),
    };
  }
  if (type === 'CNAME') {
    return { content: normalizeProviderFqdn(item.cname ?? item.value ?? '') };
  }
  return { content: (item.address ?? item.value ?? '').trim() };
}

function toSpaceshipDeleteItem(record: ProviderDnsRecord): Record<string, unknown> {
  const type = record.type.toUpperCase();
  if (type === 'TXT') {
    // Spaceship TXT value matching is case-sensitive; preserve exact observed content.
    return { type: 'TXT', name: record.relativeName, value: record.content };
  }
  if (type === 'MX') {
    return {
      type: 'MX',
      name: record.relativeName,
      exchange: record.content,
      ...(record.priority !== undefined ? { preference: record.priority } : {}),
    };
  }
  if (type === 'CNAME') {
    return { type: 'CNAME', name: record.relativeName, cname: record.content };
  }
  return { type, name: record.relativeName, address: record.content };
}

export const spaceshipAdapter: DnsProviderAdapter = {
  providerId: 'spaceship',
  capabilities: SPACESHIP_CAPS,

  async authenticate(ctx) {
    const res = await this.validateCredentials(ctx);
    if (!res.valid) {
      throw new DnsProviderApiError({
        providerId: 'spaceship',
        code: 'AUTH_FAILED',
        statusCode: 401,
        message: res.error ?? 'Spaceship API credential check failed.',
      });
    }
    return {
      authenticated: true,
      ...(res.accountLabel ? { accountLabel: res.accountLabel } : {}),
      ...(res.metadata ? { metadata: res.metadata } : {}),
      message: 'Spaceship API credentials verified.',
    };
  },

  async validateCredentials(ctx) {
    try {
      const zones = await this.listZones(ctx);
      return {
        valid: true,
        accountLabel: `Spaceship (${zones.length} domains)`,
        permissionsChecked: ['domains:read', 'dnsrecords:read'],
        metadata: { accessibleZones: String(zones.length) },
      };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Spaceship credential validation failed',
      };
    }
  },

  async listZones(ctx) {
    const zones: DnsProviderZone[] = [];
    let skip = 0;
    const take = 100;

    for (let page = 0; page < 10; page += 1) {
      const res = await ssRequest<{ items?: SpaceshipDomainItem[]; total?: number }>(
        ctx,
        `/domains?take=${take}&skip=${skip}`
      );
      const items = res.items ?? [];
      for (const d of items) {
        zones.push({
          zoneId: normalizeProviderFqdn(d.name),
          zoneName: normalizeProviderFqdn(d.name),
          providerId: 'spaceship',
          status: (d.lifecycleStatus ?? 'registered').toLowerCase(),
          ...(d.nameservers?.hosts ? { nameservers: d.nameservers.hosts.map(normalizeProviderFqdn) } : {}),
        });
      }
      if (items.length < take || (res.total !== undefined && skip + items.length >= res.total)) {
        break;
      }
      skip += items.length;
    }

    return zones;
  },

  async getZone(ctx, zoneIdOrDomain) {
    const domain = normalizeProviderFqdn(zoneIdOrDomain);
    try {
      const d = await ssRequest<SpaceshipDomainItem>(ctx, `/domains/${encodeURIComponent(domain)}`);
      return {
        zoneId: normalizeProviderFqdn(d.name || domain),
        zoneName: normalizeProviderFqdn(d.name || domain),
        providerId: 'spaceship',
        status: (d.lifecycleStatus ?? 'active').toLowerCase(),
        ...(d.nameservers?.hosts ? { nameservers: d.nameservers.hosts.map(normalizeProviderFqdn) } : {}),
      };
    } catch (err) {
      if (err instanceof DnsProviderApiError && err.statusCode === 404) {
        return null;
      }
      // If token lacks domain-info scope but has dnsrecords:read, verify via records endpoint
      if (err instanceof DnsProviderApiError && err.statusCode === 403) {
        try {
          await ssRequest<{ items?: SpaceshipDnsRecordItem[] }>(
            ctx,
            `/dns/records/${encodeURIComponent(domain)}?take=1&skip=0`
          );
          return {
            zoneId: domain,
            zoneName: domain,
            providerId: 'spaceship',
            status: 'active',
          };
        } catch {
          return null;
        }
      }
      throw err;
    }
  },

  async listRecords(ctx, zone) {
    const records: ProviderDnsRecord[] = [];
    let skip = 0;
    const take = 500;

    for (let page = 0; page < 10; page += 1) {
      const res = await ssRequest<{ items?: SpaceshipDnsRecordItem[]; total?: number }>(
        ctx,
        `/dns/records/${encodeURIComponent(zone.zoneName)}?take=${take}&skip=${skip}`
      );
      const items = res.items ?? [];
      items.forEach((item, idx) => {
        const rel = !item.name || item.name === '@' ? '@' : normalizeProviderFqdn(item.name);
        const fqdn = toFqdnHost(rel, zone.zoneName);
        const extracted = extractSpaceshipRecordContent(item);
        records.push({
          id: `${item.type.toUpperCase()}:${rel}:${skip + idx}`,
          type: item.type.toUpperCase(),
          name: fqdn,
          relativeName: toRelativeHost(fqdn, zone.zoneName),
          content: extracted.content,
          ttl: item.ttl ?? 3600,
          ...(extracted.priority !== undefined ? { priority: extracted.priority } : {}),
        });
      });

      if (items.length < take || (res.total !== undefined && skip + items.length >= res.total)) {
        break;
      }
      skip += items.length;
    }

    return records;
  },

  async createRecord(ctx, zone, input): Promise<DnsRecordMutationResult> {
    const payloadItem = toSpaceshipPayloadItem(zone.zoneName, input);
    await ssRequest<void>(ctx, `/dns/records/${encodeURIComponent(zone.zoneName)}`, 'PUT', {
      force: false,
      items: [payloadItem],
    });
    return {
      recordId: `${input.type}:${toRelativeHost(input.hostname, zone.zoneName)}`,
      status: 'applied',
      rawStatus: 'created',
    };
  },

  async updateRecord(ctx, zone, existingRecordId, input, allZoneRecords): Promise<DnsRecordMutationResult> {
    const existingList = allZoneRecords ?? (await this.listRecords(ctx, zone));
    const existingTarget = existingRecordId
      ? existingList.find((r) => r.id === existingRecordId)
      : existingList.find(
          (r) =>
            r.type.toUpperCase() === input.type &&
            r.name === normalizeProviderFqdn(input.hostname) &&
            input.type === 'TXT' &&
            /^v=spf1\b/i.test(input.content) &&
            /^v=spf1\b/i.test(r.content)
        );

    if (existingTarget) {
      await ssRequest<void>(ctx, `/dns/records/${encodeURIComponent(zone.zoneName)}`, 'DELETE', [
        toSpaceshipDeleteItem(existingTarget),
      ]);
    }

    return this.createRecord(ctx, zone, input, existingList);
  },

  async deleteRecord(ctx, zone, _existingRecordId, recordMeta) {
    if (!recordMeta) {
      throw new DnsProviderApiError({
        providerId: 'spaceship',
        code: 'RECORD_META_REQUIRED',
        statusCode: 400,
        message: 'Spaceship delete requires exact record metadata (including exact case-sensitive TXT value).',
      });
    }
    await ssRequest<void>(ctx, `/dns/records/${encodeURIComponent(zone.zoneName)}`, 'DELETE', [
      toSpaceshipDeleteItem(recordMeta),
    ]);
    return { deleted: true };
  },

  async getChangeStatus(_ctx, _zone, changeId): Promise<DnsChangeStatusResult> {
    return { changeId, status: 'insync' };
  },

  async disconnect() {
    return { disconnected: true };
  },
};
