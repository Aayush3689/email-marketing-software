import { DNS_PROVIDER_REGISTRY } from '../registry.js';
import {
  DnsProviderApiError,
  type DnsChangeStatusResult,
  type DnsProviderAdapter,
  type DnsRecordMutationResult,
  type ProviderConnectionContext,
  type ProviderDnsRecord,
  normalizeProviderFqdn,
  toFqdnHost,
  toRelativeHost,
} from '../types.js';
import { providerFetchWithRetry, safeJsonParse } from './http-helper.js';

const PORKBUN_BASE = 'https://api.porkbun.com/api/json/v3';
const PB_CAPS = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === 'porkbun')!.supportedCapabilities;

interface PorkbunBaseResp {
  status: 'SUCCESS' | 'ERROR';
  message?: string;
}

interface PorkbunDomain {
  domain: string;
  status?: string;
}

interface PorkbunRecord {
  id: string;
  name: string;
  type: string;
  content: string;
  ttl: string;
  prio?: string | null;
}

function getPorkbunAuthBody(ctx: ProviderConnectionContext): { apikey: string; secretapikey: string } {
  const apikey = ctx.credentials.apiKey?.trim();
  const secretapikey = ctx.credentials.secretApiKey?.trim() || ctx.credentials.apiSecret?.trim();
  if (!apikey || !secretapikey) {
    throw new DnsProviderApiError({
      providerId: 'porkbun',
      code: 'MISSING_CREDENTIALS',
      statusCode: 400,
      message: 'Porkbun requires API Key and Secret API Key.',
    });
  }
  return { apikey, secretapikey };
}

async function pbPost<T extends PorkbunBaseResp>(
  ctx: ProviderConnectionContext,
  path: string,
  extraBody: Record<string, unknown> = {}
): Promise<T> {
  const auth = getPorkbunAuthBody(ctx);
  const res = await providerFetchWithRetry({
    providerId: 'porkbun',
    url: `${PORKBUN_BASE}${path}`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ ...auth, ...extraBody }),
    ...(ctx.httpFetch ? { httpFetch: ctx.httpFetch } : {}),
  });

  const parsed = safeJsonParse<T>(res.text);
  if (!parsed || parsed.status !== 'SUCCESS' || res.status >= 400) {
    const rawMsg = parsed?.message || `Porkbun API error (HTTP ${res.status})`;
    const isOptInErr = /not opted in/i.test(rawMsg);
    throw new DnsProviderApiError({
      providerId: 'porkbun',
      code: isOptInErr ? 'DOMAIN_API_NOT_ENABLED' : `HTTP_${res.status}`,
      statusCode: isOptInErr ? 403 : res.status >= 400 ? res.status : 400,
      message: isOptInErr
        ? `${rawMsg} Enable "API Access" for this domain inside your Porkbun Domain Management dashboard.`
        : rawMsg,
    });
  }
  return parsed;
}

export const porkbunAdapter: DnsProviderAdapter = {
  providerId: 'porkbun',
  capabilities: PB_CAPS,

  async authenticate(ctx) {
    const res = await this.validateCredentials(ctx);
    if (!res.valid) {
      throw new DnsProviderApiError({
        providerId: 'porkbun',
        code: 'AUTH_FAILED',
        statusCode: 401,
        message: res.error ?? 'Porkbun authentication failed.',
      });
    }
    return {
      authenticated: true,
      ...(res.accountLabel ? { accountLabel: res.accountLabel } : {}),
      ...(res.metadata ? { metadata: res.metadata } : {}),
      message: 'Porkbun API keys validated.',
    };
  },

  async validateCredentials(ctx) {
    try {
      const ping = await pbPost<PorkbunBaseResp & { yourIp?: string }>(ctx, '/ping');
      const zones = await this.listZones(ctx).catch(() => []);
      return {
        valid: true,
        accountLabel: `Porkbun (${zones.length} domains)`,
        permissionsChecked: ['ping', 'domain:listAll'],
        metadata: {
          accessibleZones: String(zones.length),
          ...(ping.yourIp ? { callerIp: ping.yourIp } : {}),
        },
      };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Porkbun credential check failed',
      };
    }
  },

  async listZones(ctx) {
    const out = await pbPost<PorkbunBaseResp & { domains?: PorkbunDomain[] }>(ctx, '/domain/listAll', {
      start: '0',
    });
    return (out.domains ?? []).map((d) => ({
      zoneId: normalizeProviderFqdn(d.domain),
      zoneName: normalizeProviderFqdn(d.domain),
      providerId: 'porkbun',
      status: (d.status ?? 'ACTIVE').toLowerCase(),
    }));
  },

  async getZone(ctx, zoneIdOrDomain) {
    const domain = normalizeProviderFqdn(zoneIdOrDomain);
    const zones = await this.listZones(ctx);
    return zones.find((z) => z.zoneName === domain) ?? null;
  },

  async listRecords(ctx, zone) {
    const out = await pbPost<PorkbunBaseResp & { records?: PorkbunRecord[] }>(
      ctx,
      `/dns/retrieve/${encodeURIComponent(zone.zoneName)}`
    );
    return (out.records ?? []).map((r): ProviderDnsRecord => {
      const fqdn = normalizeProviderFqdn(r.name || zone.zoneName);
      const type = r.type.toUpperCase();
      const prio = r.prio !== undefined && r.prio !== null && r.prio !== '' ? Number(r.prio) : undefined;
      return {
        id: r.id,
        type,
        name: toFqdnHost(fqdn, zone.zoneName),
        relativeName: toRelativeHost(fqdn, zone.zoneName),
        content: type === 'CNAME' || type === 'MX' ? normalizeProviderFqdn(r.content) : r.content,
        ttl: Number(r.ttl || 600) || 600,
        ...(prio !== undefined && Number.isFinite(prio) && type === 'MX' ? { priority: prio } : {}),
      };
    });
  },

  async createRecord(ctx, zone, input): Promise<DnsRecordMutationResult> {
    const rel = toRelativeHost(input.hostname, zone.zoneName);
    const res = await pbPost<PorkbunBaseResp & { id?: number | string }>(
      ctx,
      `/dns/create/${encodeURIComponent(zone.zoneName)}`,
      {
        name: rel === '@' ? '' : rel,
        type: input.type,
        content: input.content,
        ttl: String(Math.max(600, input.ttl || 600)),
        ...(input.type === 'MX' ? { prio: String(input.priority ?? 10) } : {}),
      }
    );
    return {
      ...(res.id !== undefined ? { recordId: String(res.id) } : {}),
      status: 'applied',
      rawStatus: 'created',
    };
  },

  async updateRecord(ctx, zone, existingRecordId, input): Promise<DnsRecordMutationResult> {
    if (!existingRecordId) {
      return this.createRecord(ctx, zone, input);
    }
    const rel = toRelativeHost(input.hostname, zone.zoneName);
    await pbPost<PorkbunBaseResp>(
      ctx,
      `/dns/edit/${encodeURIComponent(zone.zoneName)}/${encodeURIComponent(existingRecordId)}`,
      {
        name: rel === '@' ? '' : rel,
        type: input.type,
        content: input.content,
        ttl: String(Math.max(600, input.ttl || 600)),
        ...(input.type === 'MX' ? { prio: String(input.priority ?? 10) } : {}),
      }
    );
    return {
      recordId: existingRecordId,
      status: 'applied',
      rawStatus: 'updated',
    };
  },

  async deleteRecord(ctx, zone, existingRecordId) {
    await pbPost<PorkbunBaseResp>(
      ctx,
      `/dns/delete/${encodeURIComponent(zone.zoneName)}/${encodeURIComponent(existingRecordId)}`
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
