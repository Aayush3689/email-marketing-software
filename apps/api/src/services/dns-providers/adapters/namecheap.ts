import net from 'node:net';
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
import { providerFetchWithRetry } from './http-helper.js';

const NC_CAPS = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === 'namecheap')!.supportedCapabilities;

const TWO_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'me.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.in',
  'in.net',
  'co.nz',
  'co.za',
  'com.br',
  'com.mx',
  'com.tr',
  'co.jp',
]);

function splitNamecheapSldTld(domain: string): { sld: string; tld: string } {
  const clean = normalizeProviderFqdn(domain);
  const parts = clean.split('.').filter(Boolean);
  if (parts.length < 2) {
    throw new DnsProviderApiError({
      providerId: 'namecheap',
      code: 'INVALID_DOMAIN',
      statusCode: 400,
      message: `Invalid domain "${domain}" for Namecheap zone resolution.`,
    });
  }
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (parts.length === 3 && TWO_LABEL_PUBLIC_SUFFIXES.has(lastTwo)) {
    return { sld: parts[0]!, tld: lastTwo };
  }
  if (parts.length === 2) {
    return { sld: parts[0]!, tld: parts[1]! };
  }
  throw new DnsProviderApiError({
    providerId: 'namecheap',
    code: 'SUBDOMAIN_ZONE_UNSUPPORTED',
    statusCode: 400,
    message: `Namecheap requires an apex registered domain for SLD/TLD mapping (got "${domain}").`,
  });
}

function getNamecheapEndpoint(ctx: ProviderConnectionContext): string {
  return ctx.environment === 'sandbox'
    ? 'https://api.sandbox.namecheap.com/xml.response'
    : 'https://api.namecheap.com/xml.response';
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseXmlAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrString)) !== null) {
    attrs[match[1]!] = decodeXmlEntities(match[2]!);
  }
  return attrs;
}

function assertNamecheapOk(xml: string): void {
  const statusMatch = /<ApiResponse\b[^>]*Status="([^"]+)"/i.exec(xml);
  const status = statusMatch?.[1]?.toUpperCase() ?? 'ERROR';
  if (status === 'OK') return;

  const errMatch = /<Error\b[^>]*Number="([^"]*)"[^>]*>([\s\S]*?)<\/Error>/i.exec(xml);
  const errNum = errMatch?.[1] ?? 'UNKNOWN';
  const errMsg = decodeXmlEntities(errMatch?.[2]?.trim() || 'Namecheap API returned an error.');

  if (errNum === '1011150' || /invalid request ip/i.test(errMsg)) {
    throw new DnsProviderApiError({
      providerId: 'namecheap',
      code: 'IP_NOT_WHITELISTED',
      statusCode: 403,
      message: `${errMsg} Add FastConnect outbound IP to Profile -> Tools -> Namecheap API Whitelisted IPs.`,
    });
  }

  throw new DnsProviderApiError({
    providerId: 'namecheap',
    code: `NC_${errNum}`,
    statusCode: 400,
    message: errMsg,
  });
}

function getRequiredCreds(ctx: ProviderConnectionContext): {
  apiUser: string;
  apiKey: string;
  username: string;
  clientIp: string;
} {
  const apiUser = ctx.credentials.apiUser?.trim();
  const apiKey = ctx.credentials.apiKey?.trim();
  const username = ctx.credentials.username?.trim() || apiUser;
  const clientIp = ctx.credentials.clientIp?.trim();

  if (!apiUser || !apiKey || !username || !clientIp) {
    throw new DnsProviderApiError({
      providerId: 'namecheap',
      code: 'MISSING_CREDENTIALS',
      statusCode: 400,
      message: 'Namecheap requires API User, API Key, and a whitelisted Client IPv4 address.',
    });
  }
  if (!net.isIPv4(clientIp)) {
    throw new DnsProviderApiError({
      providerId: 'namecheap',
      code: 'INVALID_CLIENT_IP',
      statusCode: 400,
      message: 'Namecheap ClientIp must be a valid IPv4 address.',
    });
  }
  return { apiUser, apiKey, username, clientIp };
}

async function ncCall(
  ctx: ProviderConnectionContext,
  command: string,
  extraParams: Record<string, string> = {},
  method: 'GET' | 'POST' = 'GET'
): Promise<string> {
  const creds = getRequiredCreds(ctx);
  const params = new URLSearchParams({
    ApiUser: creds.apiUser,
    ApiKey: creds.apiKey,
    UserName: creds.username,
    ClientIp: creds.clientIp,
    Command: command,
    ...extraParams,
  });

  const endpoint = getNamecheapEndpoint(ctx);
  const res = await providerFetchWithRetry({
    providerId: 'namecheap',
    url: method === 'GET' ? `${endpoint}?${params.toString()}` : endpoint,
    method,
    ...(method === 'POST'
      ? {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params.toString(),
        }
      : {}),
    ...(ctx.httpFetch ? { httpFetch: ctx.httpFetch } : {}),
  });

  if (res.status >= 400) {
    throw new DnsProviderApiError({
      providerId: 'namecheap',
      code: `HTTP_${res.status}`,
      statusCode: res.status,
      message: `Namecheap HTTP ${res.status} response`,
    });
  }

  assertNamecheapOk(res.text);
  return res.text;
}

interface ParsedNamecheapHosts {
  emailType: string;
  isUsingOurDns: boolean;
  records: ProviderDnsRecord[];
}

async function fetchNamecheapHosts(
  ctx: ProviderConnectionContext,
  zoneName: string
): Promise<ParsedNamecheapHosts> {
  const { sld, tld } = splitNamecheapSldTld(zoneName);
  const xml = await ncCall(ctx, 'namecheap.domains.dns.getHosts', { SLD: sld, TLD: tld }, 'GET');

  const resultTag = /<DomainDNSGetHostsResult\b([^>]*)>/i.exec(xml);
  const resultAttrs = parseXmlAttributes(resultTag?.[1] ?? '');
  const isUsingOurDns = (resultAttrs.IsUsingOurDNS ?? 'true').toLowerCase() === 'true';
  const emailType = resultAttrs.EmailType || 'NONE';

  const records: ProviderDnsRecord[] = [];
  const hostRe = /<host\b([^>]*)\/?>/gi;
  let hostMatch: RegExpExecArray | null;
  let idx = 0;

  while ((hostMatch = hostRe.exec(xml)) !== null) {
    const attrs = parseXmlAttributes(hostMatch[1] ?? '');
    const hostId = attrs.HostId || String(idx);
    const rel = !attrs.Name || attrs.Name === '@' ? '@' : normalizeProviderFqdn(attrs.Name);
    const fqdn = toFqdnHost(rel, zoneName);
    const type = (attrs.Type ?? '').toUpperCase();
    const content = type === 'CNAME' || type === 'MX' ? normalizeProviderFqdn(attrs.Address ?? '') : attrs.Address ?? '';
    const ttl = Number(attrs.TTL || 1800) || 1800;
    const mxPref = attrs.MXPref ? Number(attrs.MXPref) : undefined;

    records.push({
      id: hostId,
      type,
      name: fqdn,
      relativeName: toRelativeHost(fqdn, zoneName),
      content,
      ttl,
      ...(mxPref !== undefined && Number.isFinite(mxPref) && type === 'MX' ? { priority: mxPref } : {}),
      raw: attrs,
    });
    idx += 1;
  }

  return { emailType, isUsingOurDns, records };
}

async function submitNamecheapFullZone(
  ctx: ProviderConnectionContext,
  zoneName: string,
  emailType: string,
  records: Array<{ relativeName: string; type: string; content: string; ttl: number; priority?: number }>
): Promise<void> {
  const { sld, tld } = splitNamecheapSldTld(zoneName);
  const payload: Record<string, string> = {
    SLD: sld,
    TLD: tld,
    ...(emailType ? { EmailType: emailType } : {}),
  };

  records.forEach((rec, i) => {
    const n = i + 1;
    payload[`HostName${n}`] = rec.relativeName || '@';
    payload[`RecordType${n}`] = rec.type;
    payload[`Address${n}`] = rec.content;
    payload[`TTL${n}`] = String(Math.max(60, Math.min(60_000, rec.ttl || 1800)));
    if (rec.type === 'MX') {
      payload[`MXPref${n}`] = String(rec.priority ?? 10);
    }
  });

  await ncCall(ctx, 'namecheap.domains.dns.setHosts', payload, 'POST');
}

export const namecheapAdapter: DnsProviderAdapter = {
  providerId: 'namecheap',
  capabilities: NC_CAPS,

  async authenticate(ctx) {
    const res = await this.validateCredentials(ctx);
    if (!res.valid) {
      throw new DnsProviderApiError({
        providerId: 'namecheap',
        code: 'AUTH_FAILED',
        statusCode: 401,
        message: res.error ?? 'Namecheap credential validation failed.',
      });
    }
    return {
      authenticated: true,
      ...(res.accountLabel ? { accountLabel: res.accountLabel } : {}),
      ...(res.metadata ? { metadata: res.metadata } : {}),
      message: 'Namecheap API credentials verified.',
    };
  },

  async validateCredentials(ctx) {
    try {
      const zones = await this.listZones(ctx);
      return {
        valid: true,
        accountLabel: `Namecheap (${ctx.credentials.apiUser?.trim()}, ${zones.length} domains)`,
        permissionsChecked: ['domains.getList'],
        metadata: {
          accessibleZones: String(zones.length),
          environment: ctx.environment,
        },
      };
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Namecheap credential check failed',
      };
    }
  },

  async listZones(ctx) {
    const xml = await ncCall(ctx, 'namecheap.domains.getList', { PageSize: '100', Page: '1' }, 'GET');
    const zones: DnsProviderZone[] = [];
    const domRe = /<Domain\b([^>]*)\/?>/gi;
    let m: RegExpExecArray | null;
    while ((m = domRe.exec(xml)) !== null) {
      const attrs = parseXmlAttributes(m[1] ?? '');
      if (!attrs.Name) continue;
      zones.push({
        zoneId: normalizeProviderFqdn(attrs.Name),
        zoneName: normalizeProviderFqdn(attrs.Name),
        providerId: 'namecheap',
        status: attrs.IsOurDNS === 'true' ? 'active' : 'external_ns',
      });
    }
    return zones;
  },

  async getZone(ctx, zoneIdOrDomain) {
    const domain = normalizeProviderFqdn(zoneIdOrDomain);
    try {
      const hosts = await fetchNamecheapHosts(ctx, domain);
      return {
        zoneId: domain,
        zoneName: domain,
        providerId: 'namecheap',
        status: hosts.isUsingOurDns ? 'active' : 'external_ns',
      };
    } catch (err) {
      if (err instanceof DnsProviderApiError && err.code === 'NC_2019166') {
        return null;
      }
      throw err;
    }
  },

  async listRecords(ctx, zone) {
    const parsed = await fetchNamecheapHosts(ctx, zone.zoneName);
    if (!parsed.isUsingOurDns) {
      throw new DnsProviderApiError({
        providerId: 'namecheap',
        code: 'NOT_USING_NAMECHEAP_DNS',
        statusCode: 409,
        message: `${zone.zoneName} is not using Namecheap authoritative nameservers (IsUsingOurDNS=false). Connect the actual DNS host shown in NS detection.`,
      });
    }
    return parsed.records;
  },

  async createRecord(ctx, zone, input): Promise<DnsRecordMutationResult> {
    const parsed = await fetchNamecheapHosts(ctx, zone.zoneName);
    if (!parsed.isUsingOurDns) {
      throw new DnsProviderApiError({
        providerId: 'namecheap',
        code: 'NOT_USING_NAMECHEAP_DNS',
        statusCode: 409,
        message: `Refusing Namecheap setHosts because ${zone.zoneName} does not use Namecheap BasicDNS.`,
      });
    }

    const rel = toRelativeHost(input.hostname, zone.zoneName);
    const merged = parsed.records.map((r) => ({
      relativeName: r.relativeName,
      type: r.type,
      content: r.content,
      ttl: r.ttl,
      ...(r.priority !== undefined ? { priority: r.priority } : {}),
    }));

    merged.push({
      relativeName: rel,
      type: input.type,
      content: input.type === 'CNAME' || input.type === 'MX' ? normalizeProviderFqdn(input.content) : input.content,
      ttl: Math.max(60, input.ttl || 1800),
      ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
    });

    const emailType = input.type === 'MX' ? 'MX' : parsed.emailType;
    await submitNamecheapFullZone(ctx, zone.zoneName, emailType, merged);

    return {
      recordId: `${input.type}:${rel}:${merged.length - 1}`,
      status: 'applied',
      rawStatus: 'created',
    };
  },

  async updateRecord(ctx, zone, existingRecordId, input): Promise<DnsRecordMutationResult> {
    const parsed = await fetchNamecheapHosts(ctx, zone.zoneName);
    if (!parsed.isUsingOurDns) {
      throw new DnsProviderApiError({
        providerId: 'namecheap',
        code: 'NOT_USING_NAMECHEAP_DNS',
        statusCode: 409,
        message: `Refusing Namecheap setHosts because ${zone.zoneName} does not use Namecheap BasicDNS.`,
      });
    }

    const rel = toRelativeHost(input.hostname, zone.zoneName);
    let replaced = false;
    const nextRecords = parsed.records.map((r) => {
      const isMatch =
        (existingRecordId && r.id === existingRecordId) ||
        (!existingRecordId &&
          r.relativeName === rel &&
          r.type.toUpperCase() === input.type &&
          input.type === 'TXT' &&
          /^v=spf1\b/i.test(input.content) &&
          /^v=spf1\b/i.test(r.content));

      if (isMatch && !replaced) {
        replaced = true;
        return {
          relativeName: rel,
          type: input.type,
          content: input.type === 'CNAME' || input.type === 'MX' ? normalizeProviderFqdn(input.content) : input.content,
          ttl: Math.max(60, input.ttl || 1800),
          ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
        };
      }
      return {
        relativeName: r.relativeName,
        type: r.type,
        content: r.content,
        ttl: r.ttl,
        ...(r.priority !== undefined ? { priority: r.priority } : {}),
      };
    });

    if (!replaced) {
      nextRecords.push({
        relativeName: rel,
        type: input.type,
        content: input.type === 'CNAME' || input.type === 'MX' ? normalizeProviderFqdn(input.content) : input.content,
        ttl: Math.max(60, input.ttl || 1800),
        ...(input.type === 'MX' ? { priority: input.priority ?? 10 } : {}),
      });
    }

    const emailType = input.type === 'MX' ? 'MX' : parsed.emailType;
    await submitNamecheapFullZone(ctx, zone.zoneName, emailType, nextRecords);

    return {
      recordId: existingRecordId ?? `${input.type}:${rel}`,
      status: 'applied',
      rawStatus: 'updated',
    };
  },

  async deleteRecord(ctx, zone, existingRecordId) {
    const parsed = await fetchNamecheapHosts(ctx, zone.zoneName);
    if (!parsed.isUsingOurDns) {
      throw new DnsProviderApiError({
        providerId: 'namecheap',
        code: 'NOT_USING_NAMECHEAP_DNS',
        statusCode: 409,
        message: `Refusing Namecheap setHosts because ${zone.zoneName} does not use Namecheap BasicDNS.`,
      });
    }
    const remaining = parsed.records
      .filter((r) => r.id !== existingRecordId)
      .map((r) => ({
        relativeName: r.relativeName,
        type: r.type,
        content: r.content,
        ttl: r.ttl,
        ...(r.priority !== undefined ? { priority: r.priority } : {}),
      }));
    await submitNamecheapFullZone(ctx, zone.zoneName, parsed.emailType, remaining);
    return { deleted: true };
  },

  async getChangeStatus(_ctx, _zone, changeId): Promise<DnsChangeStatusResult> {
    return { changeId, status: 'insync' };
  },

  async disconnect() {
    return { disconnected: true };
  },
};
