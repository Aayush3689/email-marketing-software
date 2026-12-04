import { Resolver } from 'node:dns/promises';
import net from 'node:net';
import type {
  DnsCheckState,
  DnsErrorCode,
  DnsRecordEvaluation,
  DomainHealthStatus,
  DomainIndependentStatus,
  DomainNotification,
} from '@mail/shared-types';
import { normalizeDomainName } from '@mail/validation';
import { extractNormalizedDkimPublicKeyBase64 } from './dkim-service.js';

export interface MxRecordValue {
  priority: number;
  exchange: string;
}

export interface DnsQueryResult<T> {
  records: T[];
  error: string | null;
  errorCode?: DnsErrorCode | null;
  ttl?: number | null;
  cached?: boolean;
  latencyMs?: number;
}

export interface DnsLookupOptions {
  bypassCache?: boolean;
}

export interface DnsLookupAdapter {
  resolveTxt(fqdn: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<string>>;
  resolveMx(fqdn: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<MxRecordValue>>;
  resolve4(fqdn: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<string>>;
  resolve6(fqdn: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<string>>;
  resolveCname(fqdn: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<string>>;
  reverse(ip: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<string>>;
  resolveTxtAt?(resolverIp: string, fqdn: string, opts?: DnsLookupOptions): Promise<DnsQueryResult<string>>;
  fetchMtaStsPolicy?(domain: string): Promise<{ ok: boolean; status: number | null; body: string | null; error: string | null }>;
}

const MAX_TXT_RECORDS = 50;
const MAX_TXT_TOTAL_BYTES = 65_536;
const MAX_CNAME_CHAIN_DEPTH = 5;
const MAX_SPF_DNS_LOOKUPS = 10;
const MAX_SPF_RECURSION_DEPTH = 5;
const DEFAULT_CONCURRENCY_LIMIT = 6;
const POSITIVE_CACHE_MAX_TTL_MS = 120_000;
const NEGATIVE_CACHE_TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 2000;

/**
 * Bounded semaphore for controlling concurrent DNS lookups and preventing lookup storms.
 */
class ConcurrencyLimiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`${label} timed out after ${ms}ms`) as Error & { code?: string };
          err.code = 'ETIMEOUT';
          reject(err);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function classifyDnsError(err: unknown): { code: DnsErrorCode; message: string; transient: boolean } {
  const e = err as { code?: string; message?: string };
  const rawCode = (e?.code ?? '').toUpperCase();
  const msg = e?.message ?? String(err);
  const lowMsg = msg.toLowerCase();

  if (rawCode === 'ENOTFOUND' || rawCode === 'NXDOMAIN') {
    return { code: 'NXDOMAIN', message: 'Domain or record host does not exist (NXDOMAIN)', transient: false };
  }
  if (rawCode === 'ENODATA') {
    return { code: 'NODATA', message: 'Host exists but has no records of this type (NODATA)', transient: false };
  }
  if (rawCode === 'EREFUSED') {
    return { code: 'REFUSED', message: 'DNS server refused query (REFUSED)', transient: true };
  }
  if (rawCode === 'ETIMEOUT' || lowMsg.includes('timed out')) {
    return { code: 'TIMEOUT', message: msg, transient: true };
  }
  if (lowMsg.includes('dnssec') || rawCode === 'EBADRESP') {
    return { code: 'DNSSEC_FAILED', message: `DNSSEC or malformed DNS response (${rawCode || msg})`, transient: false };
  }
  if (rawCode === 'ESERVFAIL' || rawCode === 'ECONNREFUSED' || rawCode === 'ECONNRESET' || rawCode === 'EAI_AGAIN') {
    return { code: 'SERVFAIL', message: `DNS resolver failure (${rawCode}: ${msg})`, transient: true };
  }
  return { code: 'SERVFAIL', message: msg, transient: true };
}

/**
 * Normalizes a DNS hostname (lowercase, strip trailing dots, Punycode ASCII).
 */
export function normalizeDnsHost(host: string): string {
  return normalizeDomainName(host);
}

/**
 * Normalizes a TXT record value: trims surrounding whitespace, strips balanced outer quotes,
 * and normalizes CRLF/tabs while preserving meaningful payload characters (e.g. DKIM base64).
 */
export function normalizeTxtValue(raw: string): string {
  let s = raw.replace(/\r?\n/g, '').trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const a = parts[0] ?? 0;
    const b = parts[1] ?? 0;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === '::' || low === '::1') return true;
    if (
      low.startsWith('fc') ||
      low.startsWith('fd') ||
      low.startsWith('fe8') ||
      low.startsWith('fe9') ||
      low.startsWith('fea') ||
      low.startsWith('feb')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

/**
 * Checks whether `ip` matches an IPv4 address or CIDR block (e.g. `198.51.100.0/24`).
 */
export function ipv4InCidr(ip: string, cidr: string): boolean {
  if (!net.isIPv4(ip)) return false;
  const [netStr, prefixStr] = cidr.split('/');
  if (!netStr || !net.isIPv4(netStr)) return false;
  const prefix = prefixStr !== undefined ? Number(prefixStr) : 32;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  if (prefix === 0) return true;

  const toInt = (addr: string) =>
    addr
      .split('.')
      .reduce((acc, octet) => ((acc << 8) | (Number(octet) & 0xff)) >>> 0, 0);

  const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
  return (toInt(ip) & mask) === (toInt(netStr) & mask);
}

function sanitizeTxtChunks(chunks: string[][]): string[] {
  const limited = chunks.slice(0, MAX_TXT_RECORDS);
  const out: string[] = [];
  let totalBytes = 0;
  for (const parts of limited) {
    const joined = normalizeTxtValue(parts.join(''));
    totalBytes += Buffer.byteLength(joined, 'utf8');
    if (totalBytes > MAX_TXT_TOTAL_BYTES) break;
    out.push(joined);
  }
  return out;
}

interface DnsCacheEntry<T> {
  result: DnsQueryResult<T>;
  expiresAt: number;
}

export interface NodeDnsAdapterOptions {
  timeoutMs?: number;
  maxRetries?: number;
  concurrency?: number;
  positiveCacheTtlMs?: number;
  negativeCacheTtlMs?: number;
}

export function createNodeDnsAdapter(
  timeoutMs = 3500,
  options: NodeDnsAdapterOptions = {}
): DnsLookupAdapter {
  const sys = new Resolver();
  const customResolvers = new Map<string, Resolver>();
  const limiter = new ConcurrencyLimiter(options.concurrency ?? DEFAULT_CONCURRENCY_LIMIT);
  const maxRetries = options.maxRetries ?? 2;
  const positiveTtlMs = Math.min(options.positiveCacheTtlMs ?? 45_000, POSITIVE_CACHE_MAX_TTL_MS);
  const negativeTtlMs = options.negativeCacheTtlMs ?? NEGATIVE_CACHE_TTL_MS;
  const cache = new Map<string, DnsCacheEntry<unknown>>();

  const getCustomResolver = (ip: string): Resolver => {
    let r = customResolvers.get(ip);
    if (!r) {
      r = new Resolver();
      r.setServers([ip]);
      customResolvers.set(ip, r);
    }
    return r;
  };

  const setCache = <T>(key: string, result: DnsQueryResult<T>, ttlMs: number) => {
    if (ttlMs <= 0) return;
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    cache.set(key, { result, expiresAt: Date.now() + ttlMs });
  };

  async function executeWithRetry<T>(
    cacheKey: string,
    label: string,
    bypassCache: boolean | undefined,
    fn: () => Promise<{ records: T[]; ttl?: number | null }>
  ): Promise<DnsQueryResult<T>> {
    if (!bypassCache) {
      const cached = cache.get(cacheKey) as DnsCacheEntry<T> | undefined;
      if (cached && cached.expiresAt > Date.now()) {
        return { ...cached.result, cached: true };
      }
      if (cached) cache.delete(cacheKey);
    }

    const start = Date.now();
    let lastErr: ReturnType<typeof classifyDnsError> | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const res = await limiter.run(() => withTimeout(fn(), timeoutMs, label));
        const ttlSec = res.ttl ?? null;
        const result: DnsQueryResult<T> = {
          records: res.records,
          error: null,
          errorCode: res.records.length > 0 ? 'OK' : 'NODATA',
          ttl: ttlSec,
          cached: false,
          latencyMs: Date.now() - start,
        };
        const cacheDuration =
          res.records.length > 0
            ? ttlSec !== null && ttlSec > 0
              ? Math.min(ttlSec * 1000, POSITIVE_CACHE_MAX_TTL_MS)
              : positiveTtlMs
            : negativeTtlMs;
        setCache(cacheKey, result, cacheDuration);
        return result;
      } catch (err) {
        const classified = classifyDnsError(err);
        lastErr = classified;
        if (!classified.transient || attempt === maxRetries) {
          break;
        }
        const backoff = 120 * Math.pow(2, attempt) + Math.floor(Math.random() * 60);
        await new Promise((r) => setTimeout(r, backoff));
      }
    }

    const finalCode = lastErr?.code ?? 'SERVFAIL';
    const isEmptyNonError = finalCode === 'NXDOMAIN' || finalCode === 'NODATA';
    const result: DnsQueryResult<T> = {
      records: [],
      error: isEmptyNonError ? null : (lastErr?.message ?? 'DNS lookup failed'),
      errorCode: finalCode,
      ttl: null,
      cached: false,
      latencyMs: Date.now() - start,
    };

    // Negative cache only deterministic NXDOMAIN/NODATA; never cache transient SERVFAIL/TIMEOUT
    if (isEmptyNonError) {
      setCache(cacheKey, result, negativeTtlMs);
    }
    return result;
  }

  const runTxt = (resolver: Resolver, resolverLabel: string, fqdn: string, opts?: DnsLookupOptions) => {
    const norm = normalizeDnsHost(fqdn);
    return executeWithRetry<string>(
      `TXT:${resolverLabel}:${norm}`,
      `TXT ${norm}`,
      opts?.bypassCache,
      async () => {
        const chunks = await resolver.resolveTxt(norm);
        return { records: sanitizeTxtChunks(chunks) };
      }
    );
  };

  return {
    resolveTxt: (fqdn, opts) => runTxt(sys, 'sys', fqdn, opts),
    resolveTxtAt: (resolverIp, fqdn, opts) =>
      runTxt(getCustomResolver(resolverIp), resolverIp, fqdn, opts),
    resolveMx: (fqdn, opts) => {
      const norm = normalizeDnsHost(fqdn);
      return executeWithRetry<MxRecordValue>(
        `MX:sys:${norm}`,
        `MX ${norm}`,
        opts?.bypassCache,
        async () => {
          const res = await sys.resolveMx(norm);
          return {
            records: res
              .slice(0, 30)
              .map((r) => ({ priority: r.priority, exchange: normalizeDnsHost(r.exchange) }))
              .sort((a, b) => a.priority - b.priority),
          };
        }
      );
    },
    resolve4: (fqdn, opts) => {
      const norm = normalizeDnsHost(fqdn);
      return executeWithRetry<string>(
        `A:sys:${norm}`,
        `A ${norm}`,
        opts?.bypassCache,
        async () => {
          const res = await sys.resolve4(norm, { ttl: true });
          const minTtl = res.reduce((min, r) => (r.ttl < min ? r.ttl : min), Number.MAX_SAFE_INTEGER);
          return {
            records: res.map((r) => r.address),
            ttl: Number.isFinite(minTtl) && minTtl < Number.MAX_SAFE_INTEGER ? minTtl : null,
          };
        }
      );
    },
    resolve6: (fqdn, opts) => {
      const norm = normalizeDnsHost(fqdn);
      return executeWithRetry<string>(
        `AAAA:sys:${norm}`,
        `AAAA ${norm}`,
        opts?.bypassCache,
        async () => {
          const res = await sys.resolve6(norm, { ttl: true });
          const minTtl = res.reduce((min, r) => (r.ttl < min ? r.ttl : min), Number.MAX_SAFE_INTEGER);
          return {
            records: res.map((r) => r.address),
            ttl: Number.isFinite(minTtl) && minTtl < Number.MAX_SAFE_INTEGER ? minTtl : null,
          };
        }
      );
    },
    resolveCname: (fqdn, opts) => {
      const norm = normalizeDnsHost(fqdn);
      return executeWithRetry<string>(
        `CNAME:sys:${norm}`,
        `CNAME ${norm}`,
        opts?.bypassCache,
        async () => {
          const visited = new Set<string>([norm]);
          let current = norm;
          const chain: string[] = [];
          for (let depth = 0; depth < MAX_CNAME_CHAIN_DEPTH; depth += 1) {
            try {
              const res = await sys.resolveCname(current);
              const first = res[0] ? normalizeDnsHost(res[0]) : null;
              if (!first) break;
              if (visited.has(first)) {
                throw new Error(`CNAME loop detected at ${first}`);
              }
              visited.add(first);
              chain.push(first);
              current = first;
            } catch (err) {
              if (depth === 0) throw err;
              break;
            }
          }
          return { records: chain };
        }
      );
    },
    reverse: (ip, opts) =>
      executeWithRetry<string>(
        `PTR:sys:${ip}`,
        `PTR ${ip}`,
        opts?.bypassCache,
        async () => {
          const res = await sys.reverse(ip);
          return { records: res.map((h) => normalizeDnsHost(h)) };
        }
      ),
    fetchMtaStsPolicy: async (domain) => {
      const host = `mta-sts.${normalizeDnsHost(domain)}`;
      try {
        const ips = await withTimeout(sys.resolve4(host), timeoutMs, `A ${host}`).catch(() => []);
        if (ips.length === 0 || ips.some((ip) => isPrivateOrReservedIp(ip))) {
          return { ok: false, status: null, body: null, error: 'mta-sts host does not resolve to a public IPv4 address' };
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(`https://${host}/.well-known/mta-sts.txt`, {
            method: 'GET',
            redirect: 'error',
            signal: controller.signal,
          });
          const body = await res.text();
          return { ok: res.ok, status: res.status, body: body.slice(0, 4096), error: res.ok ? null : `HTTP ${res.status}` };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        return { ok: false, status: null, body: null, error: err instanceof Error ? err.message : String(err) };
      }
    },
  };
}

export interface InfraDnsConfig {
  heloDomain: string;
  publicIp?: string | undefined;
  spfIncludeDomain?: string | undefined;
  trackingCnameTarget?: string | undefined;
}

export function getInfraDnsConfig(): InfraDnsConfig {
  return {
    heloDomain: (process.env.MAIL_HELO_DOMAIN || 'mx1.fastconnect.in').trim().toLowerCase(),
    publicIp: process.env.MAIL_PUBLIC_IP?.trim() || undefined,
    spfIncludeDomain: process.env.SPF_INCLUDE_DOMAIN?.trim().toLowerCase() || undefined,
    trackingCnameTarget:
      process.env.TRACKING_CNAME_TARGET?.trim().toLowerCase() ||
      (process.env.PRIMARY_DOMAIN ? `api.${process.env.PRIMARY_DOMAIN.trim().toLowerCase()}` : undefined),
  };
}

export interface SpfEvaluation {
  status: DnsCheckState;
  records: string[];
  lookupCount: number;
  authorizesInfra: boolean;
  duplicateFound: boolean;
  errorCode: DnsErrorCode;
  remediation: string;
}

const VALID_SPF_MECHANISM_RX =
  /^(?:v=spf1|[+\-~?]?(?:all|ip4:[0-9./]+|ip6:[0-9a-fA-F:/]+|include:[^\s]+|a(?::[^\s/]+)?(?:\/\d+)?|mx(?::[^\s/]+)?(?:\/\d+)?|ptr(?::[^\s]+)?|exists:[^\s]+)|redirect=[^\s]+|exp=[^\s]+)$/i;

function isLookupToken(cleanToken: string): boolean {
  return (
    cleanToken === 'a' ||
    cleanToken.startsWith('a:') ||
    cleanToken.startsWith('a/') ||
    cleanToken === 'mx' ||
    cleanToken.startsWith('mx:') ||
    cleanToken.startsWith('mx/') ||
    cleanToken.startsWith('include:') ||
    cleanToken === 'ptr' ||
    cleanToken.startsWith('ptr:') ||
    cleanToken.startsWith('exists:') ||
    cleanToken.startsWith('redirect=')
  );
}

/**
 * Pure synchronous SPF record evaluator (kept for deterministic unit tests and base evaluation).
 */
export function evaluateSpfRecords(
  domain: string,
  txtRecords: string[],
  infra: InfraDnsConfig,
  resolvedHeloIps: string[] = []
): SpfEvaluation {
  const spfRecords = txtRecords.map(normalizeTxtValue).filter((r) => /^v=spf1(?:\s|$)/i.test(r));
  const expectedToken = infra.spfIncludeDomain
    ? `include:${infra.spfIncludeDomain}`
    : infra.publicIp
      ? `ip4:${infra.publicIp}`
      : `a:${infra.heloDomain}`;

  if (spfRecords.length === 0) {
    return {
      status: 'fail',
      records: [],
      lookupCount: 0,
      authorizesInfra: false,
      duplicateFound: false,
      errorCode: 'NODATA',
      remediation: `No SPF record found. Publish TXT on ${domain}: "v=spf1 ${expectedToken} -all"`,
    };
  }

  if (spfRecords.length > 1) {
    return {
      status: 'fail',
      records: spfRecords,
      lookupCount: 0,
      authorizesInfra: false,
      duplicateFound: true,
      errorCode: 'INVALID_FORMAT',
      remediation: `Multiple SPF records detected (${spfRecords.length}). RFC 7208 permits only one v=spf1 record — merge them into a single TXT record.`,
    };
  }

  const raw = spfRecords[0]!;
  const tokens = raw.trim().split(/\s+/);
  const invalidTokens = tokens.filter((t) => !VALID_SPF_MECHANISM_RX.test(t));
  if (invalidTokens.length > 0) {
    return {
      status: 'fail',
      records: spfRecords,
      lookupCount: 0,
      authorizesInfra: false,
      duplicateFound: false,
      errorCode: 'INVALID_FORMAT',
      remediation: `Invalid SPF syntax token(s): ${invalidTokens.join(', ')}. Fix malformed mechanisms in your TXT record.`,
    };
  }

  let lookupCount = 0;
  for (const tok of tokens.slice(1)) {
    const clean = tok.replace(/^[+\-~?]/, '').toLowerCase();
    if (isLookupToken(clean)) lookupCount += 1;
  }

  const candidateIps = new Set<string>([
    ...(infra.publicIp ? [infra.publicIp] : []),
    ...resolvedHeloIps,
  ]);

  let authorizesInfra = false;
  for (const tok of tokens.slice(1)) {
    const qualifier = /^[+\-~?]/.test(tok) ? tok[0] : '+';
    if (qualifier === '-' || qualifier === '~') continue;
    const low = tok.replace(/^[+\-~?]/, '').toLowerCase();
    if (infra.spfIncludeDomain && low === `include:${infra.spfIncludeDomain}`) {
      authorizesInfra = true;
    }
    if (low === `include:${infra.heloDomain}` || low === `a:${infra.heloDomain}`) {
      authorizesInfra = true;
    }
    if (low.startsWith('ip4:')) {
      const cidr = low.slice(4);
      for (const ip of candidateIps) {
        if (ipv4InCidr(ip, cidr)) authorizesInfra = true;
      }
    }
    if (low.startsWith('ip6:')) {
      const baseIp = (low.slice(4).split('/')[0] ?? '').toLowerCase();
      if (candidateIps.has(baseIp)) authorizesInfra = true;
    }
  }

  if (lookupCount > MAX_SPF_DNS_LOOKUPS) {
    return {
      status: 'fail',
      records: spfRecords,
      lookupCount,
      authorizesInfra,
      duplicateFound: false,
      errorCode: 'LIMIT_EXCEEDED',
      remediation: `SPF exceeds the RFC 7208 limit of 10 DNS lookups (${lookupCount} found). Flatten or remove unused include/mx/a mechanisms.`,
    };
  }

  if (!authorizesInfra) {
    return {
      status: 'fail',
      records: spfRecords,
      lookupCount,
      authorizesInfra: false,
      duplicateFound: false,
      errorCode: 'MISMATCH',
      remediation: `SPF record does not authorize FastConnect sending infrastructure (${expectedToken}). Add "${expectedToken}" to your SPF record.`,
    };
  }

  if (tokens.some((t) => t.toLowerCase() === '+all')) {
    return {
      status: 'warn',
      records: spfRecords,
      lookupCount,
      authorizesInfra,
      duplicateFound: false,
      errorCode: 'OK',
      remediation: 'SPF uses "+all", which allows any server to spoof your domain. Replace with "~all" or "-all".',
    };
  }

  if (lookupCount >= 8) {
    return {
      status: 'warn',
      records: spfRecords,
      lookupCount,
      authorizesInfra,
      duplicateFound: false,
      errorCode: 'OK',
      remediation: `SPF uses ${lookupCount}/10 DNS lookups (approaching the RFC 7208 limit). Avoid adding more include statements.`,
    };
  }

  return {
    status: 'pass',
    records: spfRecords,
    lookupCount,
    authorizesInfra: true,
    duplicateFound: false,
    errorCode: 'OK',
    remediation: '',
  };
}

/**
 * Full async SPF evaluator that recursively follows `include:` / `redirect=` chains,
 * resolves `a` / `mx` mechanisms, checks CIDR authorization for sending IPs, and tracks RFC 7208 lookup limits.
 */
export async function resolveSpfPolicy(
  domain: string,
  txtRecords: string[],
  adapter: DnsLookupAdapter,
  infra: InfraDnsConfig,
  candidateIps: string[],
  opts?: DnsLookupOptions
): Promise<SpfEvaluation> {
  const baseEval = evaluateSpfRecords(domain, txtRecords, infra, candidateIps);
  if (baseEval.records.length !== 1 || baseEval.duplicateFound || baseEval.errorCode === 'INVALID_FORMAT') {
    return baseEval;
  }
  if (baseEval.lookupCount > MAX_SPF_DNS_LOOKUPS) {
    return baseEval;
  }

  // Recursively walk include:/redirect=/a/mx mechanisms to count nested lookups and check IP authorization
  const visited = new Set<string>([normalizeDnsHost(domain)]);
  let totalLookups = 0;
  let authorizesInfra = baseEval.authorizesInfra;
  const candidateSet = new Set(candidateIps);
  const expectedToken = infra.spfIncludeDomain
    ? `include:${infra.spfIncludeDomain}`
    : infra.publicIp
      ? `ip4:${infra.publicIp}`
      : `a:${infra.heloDomain}`;

  async function walk(targetDomain: string, recordsForDomain: string[], depth: number): Promise<void> {
    if (depth > MAX_SPF_RECURSION_DEPTH || totalLookups > MAX_SPF_DNS_LOOKUPS + 2) return;
    const spfs = recordsForDomain.map(normalizeTxtValue).filter((r) => /^v=spf1(?:\s|$)/i.test(r));
    if (spfs.length !== 1) return;

    const tokens = spfs[0]!.trim().split(/\s+/).slice(1);
    for (const tok of tokens) {
      const qualifier = /^[+\-~?]/.test(tok) ? tok[0] : '+';
      if (qualifier === '-' || qualifier === '~') continue;
      const clean = tok.replace(/^[+\-~?]/, '').toLowerCase();

      if (isLookupToken(clean)) {
        totalLookups += 1;
        if (totalLookups > MAX_SPF_DNS_LOOKUPS) return;
      }

      if (infra.spfIncludeDomain && clean === `include:${infra.spfIncludeDomain}`) {
        authorizesInfra = true;
      }
      if (clean === `include:${infra.heloDomain}` || clean === `a:${infra.heloDomain}`) {
        authorizesInfra = true;
      }
      if (clean.startsWith('ip4:')) {
        const cidr = clean.slice(4);
        for (const ip of candidateSet) {
          if (ipv4InCidr(ip, cidr)) authorizesInfra = true;
        }
      } else if (clean.startsWith('a:') || clean === 'a') {
        const host = clean === 'a' ? targetDomain : normalizeDnsHost(clean.slice(2).split('/')[0] ?? targetDomain);
        if (host === infra.heloDomain) authorizesInfra = true;
        const aRes = await adapter.resolve4(host, opts);
        if (aRes.records.some((ip) => candidateSet.has(ip))) authorizesInfra = true;
      } else if (clean.startsWith('mx:') || clean === 'mx') {
        const host = clean === 'mx' ? targetDomain : normalizeDnsHost(clean.slice(3).split('/')[0] ?? targetDomain);
        const mxRes = await adapter.resolveMx(host, opts);
        if (mxRes.records.some((m) => m.exchange === infra.heloDomain)) {
          authorizesInfra = true;
        }
      } else if (clean.startsWith('include:') || clean.startsWith('redirect=')) {
        const nextDomain = normalizeDnsHost(
          clean.startsWith('include:') ? clean.slice(8) : clean.slice(9)
        );
        if (nextDomain && !visited.has(nextDomain)) {
          visited.add(nextDomain);
          const subTxt = await adapter.resolveTxt(nextDomain, opts);
          await walk(nextDomain, subTxt.records, depth + 1);
        }
      }
    }
  }

  await walk(domain, baseEval.records, 0);

  if (totalLookups > MAX_SPF_DNS_LOOKUPS) {
    return {
      status: 'fail',
      records: baseEval.records,
      lookupCount: totalLookups,
      authorizesInfra,
      duplicateFound: false,
      errorCode: 'LIMIT_EXCEEDED',
      remediation: `SPF exceeds the RFC 7208 limit of 10 DNS lookups across includes (${totalLookups} found). Flatten or remove unused include/mx/a mechanisms.`,
    };
  }

  if (!authorizesInfra) {
    return {
      status: 'fail',
      records: baseEval.records,
      lookupCount: totalLookups,
      authorizesInfra: false,
      duplicateFound: false,
      errorCode: 'MISMATCH',
      remediation: `SPF record does not authorize FastConnect sending infrastructure (${expectedToken}). Add "${expectedToken}" to your SPF record.`,
    };
  }

  if (baseEval.status === 'warn') {
    return { ...baseEval, lookupCount: totalLookups, authorizesInfra: true };
  }

  if (totalLookups >= 8) {
    return {
      status: 'warn',
      records: baseEval.records,
      lookupCount: totalLookups,
      authorizesInfra: true,
      duplicateFound: false,
      errorCode: 'OK',
      remediation: `SPF uses ${totalLookups}/10 DNS lookups (approaching the RFC 7208 limit). Avoid adding more include statements.`,
    };
  }

  return {
    status: 'pass',
    records: baseEval.records,
    lookupCount: totalLookups,
    authorizesInfra: true,
    duplicateFound: false,
    errorCode: 'OK',
    remediation: '',
  };
}

export interface DmarcEvaluation {
  status: DnsCheckState;
  records: string[];
  policy: string | null;
  subdomainPolicy: string | null;
  pct: number;
  aspf: 'r' | 's';
  adkim: 'r' | 's';
  rua: string | null;
  ruf: string | null;
  errorCode: DnsErrorCode;
  remediation: string;
}

export function evaluateDmarcRecords(
  domain: string,
  txtRecords: string[],
  authReady: { spfPass: boolean; dkimPass: boolean }
): DmarcEvaluation {
  const dmarcRecords = txtRecords.map(normalizeTxtValue).filter((r) => /^v=dmarc1(?:\s|;|$)/i.test(r));
  if (dmarcRecords.length === 0) {
    return {
      status: 'warn',
      records: [],
      policy: null,
      subdomainPolicy: null,
      pct: 100,
      aspf: 'r',
      adkim: 'r',
      rua: null,
      ruf: null,
      errorCode: 'NODATA',
      remediation: `No DMARC record found at _dmarc.${domain}. Publish: "v=DMARC1; p=none; rua=mailto:dmarc@${domain}"`,
    };
  }

  if (dmarcRecords.length > 1) {
    return {
      status: 'fail',
      records: dmarcRecords,
      policy: null,
      subdomainPolicy: null,
      pct: 100,
      aspf: 'r',
      adkim: 'r',
      rua: null,
      ruf: null,
      errorCode: 'INVALID_FORMAT',
      remediation: `Multiple DMARC records found at _dmarc.${domain} (${dmarcRecords.length}). RFC 7489 requires exactly one DMARC TXT record.`,
    };
  }

  const tags = new Map<string, string>();
  for (const part of dmarcRecords[0]!.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    tags.set(part.slice(0, eq).trim().toLowerCase(), part.slice(eq + 1).trim());
  }

  const policy = (tags.get('p') ?? '').toLowerCase();
  if (!['none', 'quarantine', 'reject'].includes(policy)) {
    return {
      status: 'fail',
      records: dmarcRecords,
      policy: policy || null,
      subdomainPolicy: null,
      pct: 100,
      aspf: 'r',
      adkim: 'r',
      rua: tags.get('rua') ?? null,
      ruf: tags.get('ruf') ?? null,
      errorCode: 'INVALID_FORMAT',
      remediation: 'DMARC record is missing a valid p= tag (none, quarantine, or reject).',
    };
  }

  const spRaw = tags.get('sp')?.toLowerCase() ?? null;
  if (spRaw && !['none', 'quarantine', 'reject'].includes(spRaw)) {
    return {
      status: 'fail',
      records: dmarcRecords,
      policy,
      subdomainPolicy: spRaw,
      pct: 100,
      aspf: 'r',
      adkim: 'r',
      rua: tags.get('rua') ?? null,
      ruf: tags.get('ruf') ?? null,
      errorCode: 'INVALID_FORMAT',
      remediation: `Invalid DMARC sp=${spRaw} tag. Valid values are none, quarantine, or reject.`,
    };
  }

  const pct = tags.has('pct') ? Number(tags.get('pct')) : 100;
  if (tags.has('pct') && (!Number.isFinite(pct) || pct < 0 || pct > 100)) {
    return {
      status: 'fail',
      records: dmarcRecords,
      policy,
      subdomainPolicy: spRaw,
      pct: 100,
      aspf: 'r',
      adkim: 'r',
      rua: tags.get('rua') ?? null,
      ruf: tags.get('ruf') ?? null,
      errorCode: 'INVALID_FORMAT',
      remediation: `Invalid DMARC pct=${tags.get('pct')}. Value must be an integer between 0 and 100.`,
    };
  }

  const aspf = (tags.get('aspf')?.toLowerCase() === 's' ? 's' : 'r') as 'r' | 's';
  const adkim = (tags.get('adkim')?.toLowerCase() === 's' ? 's' : 'r') as 'r' | 's';
  const rua = tags.get('rua') ?? null;
  const ruf = tags.get('ruf') ?? null;

  if ((policy === 'quarantine' || policy === 'reject') && (!authReady.spfPass || !authReady.dkimPass)) {
    return {
      status: 'warn',
      records: dmarcRecords,
      policy,
      subdomainPolicy: spRaw,
      pct,
      aspf,
      adkim,
      rua,
      ruf,
      errorCode: 'OK',
      remediation: `DMARC is enforcing p=${policy} while ${!authReady.dkimPass && !authReady.spfPass ? 'SPF and DKIM are' : !authReady.dkimPass ? 'DKIM is' : 'SPF is'} failing. Legitimate mail may be quarantined/rejected until alignment passes.`,
    };
  }

  if (policy === 'none') {
    return {
      status: 'warn',
      records: dmarcRecords,
      policy,
      subdomainPolicy: spRaw,
      pct,
      aspf,
      adkim,
      rua,
      ruf,
      errorCode: 'OK',
      remediation: 'DMARC is in monitoring mode (p=none). Advance to p=quarantine or p=reject once SPF & DKIM pass consistently.',
    };
  }

  return {
    status: 'pass',
    records: dmarcRecords,
    policy,
    subdomainPolicy: spRaw,
    pct,
    aspf,
    adkim,
    rua,
    ruf,
    errorCode: 'OK',
    remediation: '',
  };
}

export interface DomainAuditInput {
  domainName: string;
  verificationToken: string;
  verificationTokenExpiresAt?: string | null;
  ownershipVerifiedAt: string | null;
  sendingEnabled: boolean;
  hostingEnabled: boolean;
  isSuspended: boolean;
  activeDkimSelector: string | null;
  dkimKeys: Array<{
    id: string;
    selector: string;
    algorithm: 'rsa2048' | 'ed25519';
    dnsRecordName: string;
    publicKeyDnsTxt: string;
    status: 'active' | 'retiring' | 'revoked';
  }>;
  customReturnPathDomain: string | null;
  customTrackingDomain: string | null;
  dmarcPolicy: 'none' | 'quarantine' | 'reject';
  dmarcRua: string | null;
  dmarcRuf: string | null;
  dmarcPct: number;
  dmarcAspf: 'r' | 's';
  dmarcAdkim: 'r' | 's';
  mtaStsMode: 'none' | 'testing' | 'enforce';
  mtaStsMaxAge: number;
  tlsRptRua: string | null;
  bimiSelector: string;
  bimiLogoUrl: string | null;
  bimiVmcUrl: string | null;
  mtaLoadedSelectors?: string[] | undefined;
}

export interface FullDomainDnsDiagnostics {
  checkedAt: string;
  ownershipMatched: boolean;
  ownershipExpired: boolean;
  healthStatus: DomainHealthStatus;
  independentStatus: DomainIndependentStatus;
  spfStatus: DnsCheckState;
  dkimStatus: DnsCheckState;
  dmarcStatus: DnsCheckState;
  mxStatus: DnsCheckState;
  ptrStatus: DnsCheckState;
  records: DnsRecordEvaluation[];
  verifiedDkimSelectors: string[];
  notifications: DomainNotification[];
}

export function buildExpectedDmarcValue(input: {
  domainName: string;
  dmarcPolicy: 'none' | 'quarantine' | 'reject';
  dmarcRua: string | null;
  dmarcRuf: string | null;
  dmarcPct: number;
  dmarcAspf: 'r' | 's';
  dmarcAdkim: 'r' | 's';
}): string {
  const parts = [`v=DMARC1`, `p=${input.dmarcPolicy}`];
  if (input.dmarcPct < 100) parts.push(`pct=${input.dmarcPct}`);
  if (input.dmarcAdkim === 's') parts.push('adkim=s');
  if (input.dmarcAspf === 's') parts.push('aspf=s');
  parts.push(`rua=${input.dmarcRua || `mailto:dmarc@${input.domainName}`}`);
  if (input.dmarcRuf) parts.push(`ruf=${input.dmarcRuf}`);
  return parts.join('; ');
}

export function matchesOwnershipToken(txtRecord: string, expectedToken: string): boolean {
  const normTxt = normalizeTxtValue(txtRecord);
  const normExpected = normalizeTxtValue(expectedToken);
  if (!normTxt || !normExpected) return false;
  if (normTxt === normExpected) return true;
  if (!normExpected.startsWith('mailplat-verify=') && normTxt === `mailplat-verify=${normExpected}`) {
    return true;
  }
  return false;
}

export function computeDomainIndependentStatus(params: {
  isSuspended: boolean;
  ownershipVerifiedAt: string | null;
  ownershipMatched: boolean;
  ownershipExpired: boolean;
  sendingEnabled: boolean;
  hostingEnabled: boolean;
  spfStatus: DnsCheckState;
  dkimStatus: DnsCheckState;
  dmarcStatus: DnsCheckState;
  mxStatus: DnsCheckState;
  ptrStatus: DnsCheckState;
  mtaStsStatus?: DnsCheckState;
  tlsRptStatus?: DnsCheckState;
}): DomainIndependentStatus {
  const ownershipStatus: DomainIndependentStatus['ownershipStatus'] = params.ownershipExpired
    ? 'expired'
    : params.ownershipMatched || Boolean(params.ownershipVerifiedAt)
      ? params.ownershipMatched
        ? 'verified'
        : 'warning'
      : 'pending';

  const dnsVerificationStatus: DnsCheckState =
    params.spfStatus === 'fail' || params.dkimStatus === 'fail' || (params.hostingEnabled && params.mxStatus === 'fail')
      ? 'fail'
      : params.spfStatus === 'unchecked' && params.dkimStatus === 'unchecked'
        ? 'unchecked'
        : params.spfStatus === 'warn' || params.dkimStatus === 'warn' || params.dmarcStatus === 'warn' || params.ptrStatus === 'fail'
          ? 'warn'
          : 'pass';

  let authHealthStatus: DomainIndependentStatus['authHealthStatus'] = 'unknown';
  if (params.spfStatus === 'fail' || params.dkimStatus === 'fail' || params.dmarcStatus === 'fail') {
    authHealthStatus = 'failed';
  } else if (params.spfStatus === 'pass' && params.dkimStatus === 'pass') {
    authHealthStatus = params.dmarcStatus === 'pass' ? 'verified' : 'warning';
  } else if (params.spfStatus !== 'unchecked' || params.dkimStatus !== 'unchecked') {
    authHealthStatus = 'warning';
  }

  let sendingReadiness: DomainIndependentStatus['sendingReadiness'];
  if (params.isSuspended || (!params.ownershipVerifiedAt && !params.ownershipMatched)) {
    sendingReadiness = 'blocked';
  } else if (!params.sendingEnabled) {
    sendingReadiness = 'not_configured';
  } else if (params.spfStatus === 'fail' || params.dkimStatus === 'fail') {
    sendingReadiness = 'blocked';
  } else if (params.spfStatus === 'pass' && params.dkimStatus === 'pass') {
    sendingReadiness = params.dmarcStatus === 'warn' || params.ptrStatus === 'fail' ? 'warning' : 'ready';
  } else {
    sendingReadiness = 'not_ready';
  }

  let inboundReadiness: DomainIndependentStatus['inboundReadiness'];
  if (params.isSuspended) {
    inboundReadiness = 'blocked';
  } else if (!params.hostingEnabled) {
    inboundReadiness = 'not_configured';
  } else if (params.mxStatus === 'pass') {
    inboundReadiness = 'ready';
  } else if (params.mxStatus === 'fail') {
    inboundReadiness = 'blocked';
  } else {
    inboundReadiness = 'warning';
  }

  const securityPosture: DomainIndependentStatus['securityPosture'] =
    params.dmarcStatus === 'pass' && (params.mtaStsStatus === 'pass' || params.tlsRptStatus === 'pass')
      ? 'strong'
      : params.spfStatus === 'pass' && params.dkimStatus === 'pass'
        ? 'standard'
        : 'advisory';

  return {
    ownershipStatus,
    dnsVerificationStatus,
    authHealthStatus,
    sendingReadiness,
    inboundReadiness,
    securityPosture,
  };
}

export async function runFullDomainDiagnostics(
  input: DomainAuditInput,
  adapter: DnsLookupAdapter = createNodeDnsAdapter(Number(process.env.DNS_CHECK_TIMEOUT_MS || 3500)),
  infra: InfraDnsConfig = getInfraDnsConfig(),
  opts: DnsLookupOptions = {}
): Promise<FullDomainDnsDiagnostics> {
  const checkedAt = new Date().toISOString();
  const domain = normalizeDnsHost(input.domainName);
  const verifyHost = `_mailplat-verify.${domain}`;
  const activeSel = input.activeDkimSelector || 'mp1';
  const ownershipExpired =
    !input.ownershipVerifiedAt &&
    Boolean(input.verificationTokenExpiresAt) &&
    Date.parse(input.verificationTokenExpiresAt!) < Date.now();

  const [
    verifyTxtRes,
    apexTxtRes,
    mxRes,
    aRes,
    aaaaRes,
    heloARes,
    dmarcTxtRes,
    publicVerifyTxtRes,
    mtaStsTxtRes,
    tlsRptTxtRes,
    bimiTxtRes,
  ] = await Promise.all([
    adapter.resolveTxt(verifyHost, opts),
    adapter.resolveTxt(domain, opts),
    adapter.resolveMx(domain, opts),
    adapter.resolve4(domain, opts),
    adapter.resolve6(domain, opts),
    adapter.resolve4(infra.heloDomain, opts),
    adapter.resolveTxt(`_dmarc.${domain}`, opts),
    adapter.resolveTxtAt ? adapter.resolveTxtAt('8.8.8.8', verifyHost, opts).catch(() => null) : Promise.resolve(null),
    adapter.resolveTxt(`_mta-sts.${domain}`, opts),
    adapter.resolveTxt(`_smtp._tls.${domain}`, opts),
    adapter.resolveTxt(`${input.bimiSelector || 'default'}._bimi.${domain}`, opts),
  ]);

  // 1. Exact Ownership Verification (never substring match)
  const sysVerifyMatched =
    !ownershipExpired &&
    (verifyTxtRes.records.some((r) => matchesOwnershipToken(r, input.verificationToken)) ||
      apexTxtRes.records.some((r) => matchesOwnershipToken(r, input.verificationToken)));
  const pubVerifyMatched =
    !ownershipExpired &&
    (publicVerifyTxtRes?.records.some((r) => matchesOwnershipToken(r, input.verificationToken)) ?? sysVerifyMatched);

  // Confirm ownership if exact token matched via system resolver OR trusted public resolver (when system resolver has stale negative cache)
  const ownershipMatched = sysVerifyMatched || pubVerifyMatched;
  const ownershipStatus: DnsCheckState = ownershipExpired
    ? 'fail'
    : ownershipMatched
      ? 'pass'
      : input.ownershipVerifiedAt
        ? 'warn'
        : 'fail';
  const ownershipPropagation: DnsRecordEvaluation['propagationStatus'] = ownershipMatched
    ? sysVerifyMatched && pubVerifyMatched
      ? 'propagated'
      : 'partial'
    : verifyTxtRes.error
      ? 'error'
      : 'not_found';

  const records: DnsRecordEvaluation[] = [
    {
      id: 'ownership',
      category: 'ownership',
      type: 'TXT',
      host: verifyHost,
      expected: input.verificationToken,
      detected: verifyTxtRes.records.length > 0 ? verifyTxtRes.records : (publicVerifyTxtRes?.records ?? []),
      status: ownershipStatus,
      required: true,
      purpose: 'Domain ownership verification',
      propagationStatus: ownershipPropagation,
      resolver: publicVerifyTxtRes ? 'system + 8.8.8.8' : 'system',
      error: verifyTxtRes.error,
      errorCode: ownershipExpired
        ? 'INVALID_FORMAT'
        : ownershipMatched
          ? 'OK'
          : (verifyTxtRes.errorCode ?? 'NODATA'),
      ttl: verifyTxtRes.ttl ?? null,
      cached: Boolean(verifyTxtRes.cached),
      ...(verifyTxtRes.latencyMs !== undefined ? { latencyMs: verifyTxtRes.latencyMs } : {}),
      remediation: ownershipExpired
        ? 'Verification token has expired. Click "Regenerate Verification Token" to issue a fresh token.'
        : ownershipMatched
          ? ''
          : `Publish exact TXT record at ${verifyHost} with value "${input.verificationToken}" and allow DNS propagation.`,
      checkedAt,
    },
  ];

  // 2. SPF (recursive include + CIDR + lookup count check)
  const spfTargetHost = input.customReturnPathDomain ? normalizeDnsHost(input.customReturnPathDomain) : domain;
  const spfRes = spfTargetHost === domain ? apexTxtRes : await adapter.resolveTxt(spfTargetHost, opts);
  const candidateIps = [...(infra.publicIp ? [infra.publicIp] : []), ...heloARes.records];
  const spfEval = await resolveSpfPolicy(spfTargetHost, spfRes.records, adapter, infra, candidateIps, opts);
  const expectedSpfToken = infra.spfIncludeDomain
    ? `include:${infra.spfIncludeDomain}`
    : infra.publicIp
      ? `ip4:${infra.publicIp}`
      : `a:${infra.heloDomain}`;

  records.push({
    id: 'spf',
    category: 'spf',
    type: 'TXT',
    host: spfTargetHost,
    expected: `v=spf1 ${expectedSpfToken} -all`,
    detected: spfEval.records.length > 0 ? spfEval.records : spfRes.records.filter((r) => r.toLowerCase().includes('spf')),
    status: spfRes.error ? 'fail' : spfEval.status,
    required: input.sendingEnabled,
    purpose: 'SPF sender authorization',
    propagationStatus: spfEval.records.length > 0 ? 'propagated' : spfRes.error ? 'error' : 'not_found',
    resolver: 'system',
    error: spfRes.error,
    errorCode: spfRes.error ? (spfRes.errorCode ?? 'SERVFAIL') : spfEval.errorCode,
    ttl: spfRes.ttl ?? null,
    cached: Boolean(spfRes.cached),
    ...(spfRes.latencyMs !== undefined ? { latencyMs: spfRes.latencyMs } : {}),
    remediation: spfRes.error ? `DNS lookup error for ${spfTargetHost}: ${spfRes.error}` : spfEval.remediation,
    checkedAt,
  });

  // 3. DKIM (check active + retiring keys; never generate/fabricate placeholder keys during verification)
  const nonRevokedKeys = input.dkimKeys.filter((k) => k.status !== 'revoked');
  const verifiedDkimSelectors: string[] = [];
  let activeDkimStatus: DnsCheckState = nonRevokedKeys.some((k) => k.status === 'active') ? 'fail' : 'warn';

  if (nonRevokedKeys.length === 0) {
    records.push({
      id: `dkim-${activeSel}`,
      category: 'dkim',
      type: 'TXT',
      host: `${activeSel}._domainkey.${domain}`,
      expected: 'Provision DKIM keypair via DKIM rotation before publishing DNS TXT',
      detected: [],
      status: 'warn',
      required: input.sendingEnabled,
      purpose: 'DKIM cryptographic signing key',
      propagationStatus: 'unchecked',
      resolver: 'none',
      error: null,
      errorCode: 'NODATA',
      remediation: 'No active DKIM signing key is stored for this domain. Generate or rotate a DKIM key first.',
      checkedAt,
    });
  } else {
    const dkimLookups = await Promise.all(
      nonRevokedKeys.map(async (k) => ({ key: k, txt: await adapter.resolveTxt(k.dnsRecordName, opts) }))
    );

    for (const { key, txt } of dkimLookups) {
      const expectedNorm = extractNormalizedDkimPublicKeyBase64(key.publicKeyDnsTxt);
      const parsedRecords = txt.records.map((raw) => ({
        raw,
        parsed: extractNormalizedDkimPublicKeyBase64(raw),
      }));
      const validParsed = parsedRecords.filter((p) => p.parsed.validSyntax && p.parsed.canonicalPkcs1Base64);
      const distinctKeys = new Set(validParsed.map((p) => p.parsed.canonicalPkcs1Base64!));

      let matched = false;
      let errorDetail = txt.error;
      let errorCode: DnsErrorCode = txt.errorCode ?? 'OK';
      let remediation = '';

      if (txt.error) {
        const isTimeout = txt.errorCode === 'TIMEOUT' || txt.error.toLowerCase().includes('timed out');
        errorDetail = isTimeout ? `DNS lookup timeout: ${txt.error}` : `DNS resolver failure: ${txt.error}`;
        errorCode = txt.errorCode ?? 'SERVFAIL';
        remediation = isTimeout
          ? `DNS query timed out for ${key.dnsRecordName}. Retry verification or inspect authoritative nameservers.`
          : `DNS resolver error checking ${key.dnsRecordName}: ${txt.error}`;
      } else if (txt.records.length === 0) {
        errorCode = txt.errorCode ?? 'NODATA';
        remediation = `Missing record: publish TXT record at ${key.dnsRecordName} with value "${key.publicKeyDnsTxt}".`;
      } else if (validParsed.length === 0) {
        errorCode = 'INVALID_FORMAT';
        remediation = `Invalid DKIM TXT format or unsupported key algorithm at ${key.dnsRecordName}. Expected v=DKIM1; k=${key.algorithm === 'ed25519' ? 'ed25519' : 'rsa'}; p=...`;
      } else if (distinctKeys.size > 1 || (validParsed.length > 0 && validParsed.length < parsedRecords.length)) {
        errorCode = 'INVALID_FORMAT';
        remediation = `Multiple conflicting DKIM TXT records found at ${key.dnsRecordName}. Remove stale records so only one matching key remains.`;
      } else {
        const onlyKey = validParsed[0]!;
        const detectedCanonical = onlyKey.parsed.canonicalPkcs1Base64;
        if (expectedNorm.canonicalPkcs1Base64 && detectedCanonical === expectedNorm.canonicalPkcs1Base64) {
          matched = true;
          errorCode = 'OK';
        } else if (
          txt.records.length === 1 &&
          txt.records[0]!.replace(/\s+/g, '') === key.publicKeyDnsTxt.replace(/\s+/g, '')
        ) {
          matched = true;
          errorCode = 'OK';
        } else {
          errorCode = 'MISMATCH';
          const expFp = expectedNorm.sha256Fingerprint ? expectedNorm.sha256Fingerprint.slice(0, 16) : 'unknown';
          const detFp = onlyKey.parsed.sha256Fingerprint ? onlyKey.parsed.sha256Fingerprint.slice(0, 16) : 'unknown';
          remediation = `Wrong public key at ${key.dnsRecordName}: DNS key sha256:${detFp}... does not match active DB key sha256:${expFp}.... Update DNS TXT to match the active key.`;
        }
      }

      if (matched) verifiedDkimSelectors.push(key.selector);

      const status: DnsCheckState = matched ? 'pass' : key.status === 'active' ? 'fail' : 'warn';
      if (key.status === 'active') activeDkimStatus = status;

      records.push({
        id: `dkim-${key.selector}`,
        category: 'dkim',
        type: 'TXT',
        host: key.dnsRecordName,
        expected: key.publicKeyDnsTxt,
        detected: txt.records,
        status,
        required: key.status === 'active' && input.sendingEnabled,
        purpose: `DKIM signing key (selector: ${key.selector})`,
        propagationStatus: txt.records.length > 0 ? 'propagated' : txt.error ? 'error' : 'not_found',
        resolver: 'system',
        error: errorDetail,
        errorCode,
        ttl: txt.ttl ?? null,
        cached: Boolean(txt.cached),
        ...(txt.latencyMs !== undefined ? { latencyMs: txt.latencyMs } : {}),
        remediation,
        checkedAt,
      });
    }
  }

  // 4. DMARC
  const dmarcEval = evaluateDmarcRecords(domain, dmarcTxtRes.records, {
    spfPass: spfEval.status === 'pass',
    dkimPass: activeDkimStatus === 'pass',
  });
  records.push({
    id: 'dmarc',
    category: 'dmarc',
    type: 'TXT',
    host: `_dmarc.${domain}`,
    expected: buildExpectedDmarcValue(input),
    detected: dmarcEval.records,
    status: dmarcTxtRes.error ? 'fail' : dmarcEval.status,
    required: false,
    purpose: 'DMARC policy & alignment reporting',
    propagationStatus: dmarcEval.records.length > 0 ? 'propagated' : dmarcTxtRes.error ? 'error' : 'not_found',
    resolver: 'system',
    error: dmarcTxtRes.error,
    errorCode: dmarcTxtRes.error ? (dmarcTxtRes.errorCode ?? 'SERVFAIL') : dmarcEval.errorCode,
    ttl: dmarcTxtRes.ttl ?? null,
    cached: Boolean(dmarcTxtRes.cached),
    ...(dmarcTxtRes.latencyMs !== undefined ? { latencyMs: dmarcTxtRes.latencyMs } : {}),
    remediation: dmarcTxtRes.error ? `DNS lookup error for _dmarc.${domain}: ${dmarcTxtRes.error}` : dmarcEval.remediation,
    checkedAt,
  });

  // 5. MX + Target A/AAAA resolution
  const mxExpected = `10 ${infra.heloDomain}`;
  const mxTargets = mxRes.records.map((r) => `${r.priority} ${r.exchange}`);
  const matchedMx = mxRes.records.find((r) => r.exchange === infra.heloDomain) ?? mxRes.records[0];
  const [mxTargetA, mxTargetAAAA] = matchedMx
    ? await Promise.all([adapter.resolve4(matchedMx.exchange, opts), adapter.resolve6(matchedMx.exchange, opts)])
    : [{ records: [], error: null }, { records: [], error: null }];

  let mxStatus: DnsCheckState;
  let mxErrorCode: DnsErrorCode = 'OK';
  let mxRemediation = '';

  if (mxRes.error) {
    mxStatus = input.hostingEnabled ? 'fail' : 'warn';
    mxErrorCode = mxRes.errorCode ?? 'SERVFAIL';
    mxRemediation = `DNS error resolving MX for ${domain}: ${mxRes.error}`;
  } else if (mxRes.records.length === 0) {
    mxStatus = input.hostingEnabled ? 'fail' : 'warn';
    mxErrorCode = mxRes.errorCode ?? 'NODATA';
    mxRemediation = input.hostingEnabled
      ? `Inbound hosting is enabled, but no MX records were found for ${domain}. Publish MX "${mxExpected}".`
      : `No MX record found for ${domain}. Required only if you enable inbound mailbox hosting.`;
  } else if (!mxRes.records.some((r) => r.exchange === infra.heloDomain)) {
    mxStatus = input.hostingEnabled ? 'fail' : 'warn';
    mxErrorCode = 'MISMATCH';
    mxRemediation = `MX points to ${mxTargets.join(', ')} instead of ${infra.heloDomain}. Update MX to "${mxExpected}" to route inbound mail to FastConnect.`;
  } else if (mxTargetA.records.length === 0 && mxTargetAAAA.records.length === 0) {
    mxStatus = 'fail';
    mxErrorCode = 'NXDOMAIN';
    mxRemediation = `MX target ${infra.heloDomain} has no A or AAAA record in DNS.`;
  } else {
    mxStatus = 'pass';
  }

  records.push({
    id: 'mx',
    category: 'mx',
    type: 'MX',
    host: domain,
    expected: mxExpected,
    detected: mxTargets,
    status: mxStatus,
    required: input.hostingEnabled,
    purpose: 'Inbound mail delivery routing (MX)',
    priority: 10,
    propagationStatus: mxRes.records.length > 0 ? 'propagated' : mxRes.error ? 'error' : 'not_found',
    resolver: 'system',
    error: mxRes.error,
    errorCode: mxErrorCode,
    cached: Boolean(mxRes.cached),
    ...(mxRes.latencyMs !== undefined ? { latencyMs: mxRes.latencyMs } : {}),
    remediation: mxRemediation,
    checkedAt,
  });

  // 6. Sending Host A & Forward-Confirmed Reverse DNS (FCrDNS / PTR)
  const ptrTargetIp = infra.publicIp || heloARes.records[0];
  const ptrRes = ptrTargetIp ? await adapter.reverse(ptrTargetIp, opts) : { records: [], error: null };
  const ptrMatched = ptrRes.records.some((h) => h === infra.heloDomain);
  let fcrdnsValid = false;
  if (ptrMatched && ptrTargetIp) {
    const ptrForwardA = await adapter.resolve4(infra.heloDomain, opts);
    fcrdnsValid = ptrForwardA.records.includes(ptrTargetIp);
  }
  const ptrStatus: DnsCheckState = !ptrTargetIp
    ? 'warn'
    : ptrMatched && fcrdnsValid
      ? 'pass'
      : ptrMatched
        ? 'warn'
        : 'fail';

  records.push({
    id: 'a',
    category: 'a',
    type: 'A',
    host: infra.heloDomain,
    expected: infra.publicIp ?? 'Valid IPv4 address for mail host',
    detected: heloARes.records,
    status: heloARes.records.length > 0 && (!infra.publicIp || heloARes.records.includes(infra.publicIp)) ? 'pass' : 'fail',
    required: true,
    purpose: 'Mail server forward DNS (A record)',
    propagationStatus: heloARes.records.length > 0 ? 'propagated' : 'not_found',
    resolver: 'system',
    error: heloARes.error,
    errorCode: heloARes.records.length > 0 ? 'OK' : (heloARes.errorCode ?? 'NXDOMAIN'),
    ttl: heloARes.ttl ?? null,
    remediation: heloARes.records.length > 0 ? '' : `Publish an A record for ${infra.heloDomain} pointing to your MTA public IP.`,
    checkedAt,
  });

  records.push({
    id: 'domain-a',
    category: 'a',
    type: 'A',
    host: domain,
    expected: 'IPv4 A record (optional for mail-only subdomains)',
    detected: aRes.records,
    status: aRes.records.length > 0 ? 'pass' : 'warn',
    required: false,
    purpose: 'Domain root IPv4 record (optional)',
    propagationStatus: aRes.records.length > 0 ? 'propagated' : 'not_found',
    resolver: 'system',
    error: aRes.error,
    ttl: aRes.ttl ?? null,
    remediation: aRes.records.length > 0 ? '' : `No A record found on ${domain} (optional unless hosting web/root services).`,
    checkedAt,
  });

  records.push({
    id: 'aaaa',
    category: 'aaaa',
    type: 'AAAA',
    host: domain,
    expected: 'IPv6 AAAA record (optional)',
    detected: aaaaRes.records,
    status: 'pass',
    required: false,
    purpose: 'Domain IPv6 record (optional)',
    propagationStatus: aaaaRes.records.length > 0 ? 'propagated' : 'not_found',
    resolver: 'system',
    error: aaaaRes.error,
    ttl: aaaaRes.ttl ?? null,
    remediation: '',
    checkedAt,
  });

  records.push({
    id: 'ptr',
    category: 'ptr',
    type: 'PTR',
    host: ptrTargetIp ?? infra.heloDomain,
    expected: infra.heloDomain,
    detected: ptrRes.records,
    status: ptrStatus,
    required: false,
    purpose: 'Forward-confirmed reverse DNS (FCrDNS / PTR)',
    propagationStatus: ptrRes.records.length > 0 ? 'propagated' : ptrRes.error ? 'error' : 'not_found',
    resolver: 'system',
    error: ptrRes.error,
    errorCode: ptrMatched && fcrdnsValid ? 'OK' : (ptrRes.errorCode ?? 'MISMATCH'),
    remediation: ptrMatched && fcrdnsValid
      ? ''
      : !ptrMatched
        ? `Reverse DNS (PTR) is controlled by your cloud/IP provider (e.g., AWS EC2 Elastic IP), not your domain registrar DNS zone. Configure PTR for ${ptrTargetIp ?? 'your sending IP'} to resolve to ${infra.heloDomain}.`
        : `PTR resolves to ${infra.heloDomain}, but forward A lookup for ${infra.heloDomain} does not match ${ptrTargetIp} (FCrDNS mismatch).`,
    checkedAt,
  });

  // 7. Custom Return-Path MX (when configured)
  if (input.customReturnPathDomain) {
    const rpHost = normalizeDnsHost(input.customReturnPathDomain);
    const rpMx = await adapter.resolveMx(rpHost, opts);
    const rpOk = rpMx.records.some((r) => r.exchange === infra.heloDomain);
    records.push({
      id: 'return-path-mx',
      category: 'return_path',
      type: 'MX',
      host: rpHost,
      expected: `10 ${infra.heloDomain}`,
      detected: rpMx.records.map((r) => `${r.priority} ${r.exchange}`),
      status: rpOk ? 'pass' : 'fail',
      required: true,
      purpose: 'Custom Return-Path bounce reception',
      priority: 10,
      propagationStatus: rpMx.records.length > 0 ? 'propagated' : 'not_found',
      resolver: 'system',
      error: rpMx.error,
      remediation: rpOk
        ? ''
        : `Publish MX "10 ${infra.heloDomain}" on custom Return-Path domain ${rpHost} to receive DSN bounces.`,
      checkedAt,
    });
  }

  // 8. Custom Tracking Domain CNAME (when configured)
  if (input.customTrackingDomain) {
    const trkHost = normalizeDnsHost(input.customTrackingDomain);
    const cnameRes = await adapter.resolveCname(trkHost, opts);
    const expectedCname = infra.trackingCnameTarget || infra.heloDomain;
    const cnameOk = cnameRes.records.includes(expectedCname);
    records.push({
      id: 'tracking-cname',
      category: 'cname',
      type: 'CNAME',
      host: trkHost,
      expected: expectedCname,
      detected: cnameRes.records,
      status: cnameOk ? 'pass' : 'fail',
      required: false,
      purpose: 'Custom open/click tracking CNAME',
      propagationStatus: cnameRes.records.length > 0 ? 'propagated' : 'not_found',
      resolver: 'system',
      error: cnameRes.error,
      remediation: cnameOk ? '' : `Create CNAME ${trkHost} -> ${expectedCname}.`,
      checkedAt,
    });
  }

  // 9. MTA-STS
  let mtaStsStatus: DnsCheckState | undefined;
  if (input.mtaStsMode !== 'none' || mtaStsTxtRes.records.length > 0) {
    const hasStsTxt = mtaStsTxtRes.records.some((r) => /^v=STSv1;/i.test(r.trim()));
    const policyFetch = adapter.fetchMtaStsPolicy
      ? await adapter.fetchMtaStsPolicy(domain)
      : { ok: false, status: null, body: null, error: 'HTTP probe disabled' };
    const policyValid = Boolean(
      hasStsTxt &&
        policyFetch.ok &&
        policyFetch.body &&
        /version:\s*STSv1/i.test(policyFetch.body) &&
        new RegExp(`mode:\\s*${input.mtaStsMode === 'none' ? '(testing|enforce|none)' : input.mtaStsMode}`, 'i').test(policyFetch.body)
    );
    mtaStsStatus = policyValid ? 'pass' : hasStsTxt ? 'warn' : 'fail';
    records.push({
      id: 'mta-sts',
      category: 'mta_sts',
      type: 'TXT',
      host: `_mta-sts.${domain}`,
      expected: `v=STSv1; id=${checkedAt.slice(0, 10).replaceAll('-', '')}01`,
      detected: [
        ...mtaStsTxtRes.records,
        ...(policyFetch.body ? [`https://mta-sts.${domain}/.well-known/mta-sts.txt (${policyFetch.status})`] : []),
      ],
      status: mtaStsStatus,
      required: false,
      purpose: 'MTA-STS strict transport policy',
      propagationStatus: hasStsTxt ? 'propagated' : 'not_found',
      resolver: 'system + https',
      error: mtaStsTxtRes.error ?? policyFetch.error,
      remediation: policyValid
        ? ''
        : `Publish _mta-sts.${domain} TXT ("v=STSv1; id=...") and serve HTTPS policy at https://mta-sts.${domain}/.well-known/mta-sts.txt.`,
      checkedAt,
    });
  }

  // 10. TLS-RPT
  let tlsRptStatus: DnsCheckState | undefined;
  if (input.tlsRptRua || tlsRptTxtRes.records.length > 0) {
    const tlsRptOk = tlsRptTxtRes.records.some((r) => /^v=TLSRPTv1;\s*rua=/i.test(r.trim()));
    tlsRptStatus = tlsRptOk ? 'pass' : 'warn';
    records.push({
      id: 'tls-rpt',
      category: 'tls_rpt',
      type: 'TXT',
      host: `_smtp._tls.${domain}`,
      expected: `v=TLSRPTv1; rua=${input.tlsRptRua || `mailto:tlsrpt@${domain}`}`,
      detected: tlsRptTxtRes.records,
      status: tlsRptStatus,
      required: false,
      purpose: 'SMTP TLS Reporting (TLSRPT)',
      propagationStatus: tlsRptTxtRes.records.length > 0 ? 'propagated' : 'not_found',
      resolver: 'system',
      error: tlsRptTxtRes.error,
      remediation: tlsRptOk ? '' : `Publish TXT at _smtp._tls.${domain} with "v=TLSRPTv1; rua=${input.tlsRptRua || `mailto:tlsrpt@${domain}`}".`,
      checkedAt,
    });
  }

  // 11. BIMI
  if (input.bimiLogoUrl || bimiTxtRes.records.length > 0) {
    const bimiSel = input.bimiSelector || 'default';
    const bimiHost = `${bimiSel}._bimi.${domain}`;
    const bimiExpected = `v=BIMI1; l=${input.bimiLogoUrl ?? ''}${input.bimiVmcUrl ? `; a=${input.bimiVmcUrl}` : ''}`;
    const hasBimiTxt = bimiTxtRes.records.some((r) => /^v=BIMI1;\s*l=https:\/\//i.test(r.trim()));
    const dmarcEnforcedForBimi =
      (dmarcEval.policy === 'quarantine' || dmarcEval.policy === 'reject') && dmarcEval.pct === 100;

    records.push({
      id: 'bimi',
      category: 'bimi',
      type: 'TXT',
      host: bimiHost,
      expected: bimiExpected,
      detected: bimiTxtRes.records,
      status: hasBimiTxt && dmarcEnforcedForBimi ? 'pass' : 'warn',
      required: false,
      purpose: 'BIMI brand indicator (optional)',
      propagationStatus: bimiTxtRes.records.length > 0 ? 'propagated' : 'not_found',
      resolver: 'system',
      error: bimiTxtRes.error,
      remediation: !dmarcEnforcedForBimi
        ? 'BIMI requires DMARC p=quarantine or p=reject at pct=100 before mailbox providers display your SVG logo.'
        : hasBimiTxt
          ? ''
          : `Publish TXT at ${bimiHost} with "${bimiExpected}".`,
      checkedAt,
    });
  }

  const independentStatus = computeDomainIndependentStatus({
    isSuspended: input.isSuspended,
    ownershipVerifiedAt: input.ownershipVerifiedAt,
    ownershipMatched,
    ownershipExpired,
    sendingEnabled: input.sendingEnabled,
    hostingEnabled: input.hostingEnabled,
    spfStatus: spfEval.status,
    dkimStatus: activeDkimStatus,
    dmarcStatus: dmarcEval.status,
    mxStatus,
    ptrStatus,
    ...(mtaStsStatus ? { mtaStsStatus } : {}),
    ...(tlsRptStatus ? { tlsRptStatus } : {}),
  });

  // Overall health status (preserving p=none monitoring as valid when SPF & DKIM pass)
  let healthStatus: DomainHealthStatus;
  if (input.isSuspended) {
    healthStatus = 'suspended';
  } else if (!input.sendingEnabled && !input.hostingEnabled) {
    healthStatus = 'disabled';
  } else if (!input.ownershipVerifiedAt && !ownershipMatched) {
    healthStatus = 'pending_verification';
  } else if (
    (input.sendingEnabled && (spfEval.status === 'fail' || activeDkimStatus === 'fail')) ||
    (input.hostingEnabled && mxStatus === 'fail') ||
    dmarcEval.status === 'fail'
  ) {
    healthStatus = 'dns_misconfigured';
  } else if (
    (input.sendingEnabled && (spfEval.status !== 'pass' || activeDkimStatus !== 'pass')) ||
    (input.hostingEnabled && mxStatus !== 'pass') ||
    ptrStatus === 'fail' ||
    (!ownershipMatched && Boolean(input.ownershipVerifiedAt))
  ) {
    healthStatus = 'auth_incomplete';
  } else {
    healthStatus = 'verified';
  }

  // Actionable notifications
  const notifications: DomainNotification[] = [];
  if (input.isSuspended) {
    notifications.push({
      id: 'notif-suspended',
      severity: 'error',
      code: 'DOMAIN_SUSPENDED',
      title: 'Domain is suspended',
      message: 'Platform administrators have suspended sending and inbound hosting for this domain.',
      recommendedAction: 'Contact platform operations in Admin Console to review and clear suspension.',
      targetTab: 'overview',
    });
  }
  if (!ownershipMatched && !input.ownershipVerifiedAt) {
    notifications.push({
      id: 'notif-ownership',
      severity: 'warning',
      code: ownershipExpired ? 'OWNERSHIP_TOKEN_EXPIRED' : 'OWNERSHIP_PENDING',
      title: ownershipExpired ? 'Ownership verification token expired' : 'Domain ownership verification pending',
      message: ownershipExpired
        ? 'Your verification token has expired before ownership was verified.'
        : `TXT record ${verifyHost} has not been verified in live DNS yet.`,
      recommendedAction: ownershipExpired
        ? 'Regenerate a new verification token and publish it in DNS.'
        : `Add TXT ${verifyHost} = "${input.verificationToken}" and click Verify Ownership.`,
      targetTab: 'dns',
    });
  }
  if (spfEval.duplicateFound) {
    notifications.push({
      id: 'notif-spf-dup',
      severity: 'error',
      code: 'SPF_DUPLICATE',
      title: 'Multiple SPF records detected',
      message: `${spfEval.records.length} v=spf1 records exist on ${spfTargetHost}, causing RFC 7208 PermError.`,
      recommendedAction: 'Merge all mechanisms into a single v=spf1 TXT record.',
      targetTab: 'dns',
    });
  } else if (spfEval.status === 'fail') {
    notifications.push({
      id: 'notif-spf-fail',
      severity: 'error',
      code: 'SPF_INVALID_OR_MISSING',
      title: spfEval.records.length === 0 ? 'SPF record is missing' : 'SPF record does not authorize FastConnect',
      message: spfEval.remediation,
      recommendedAction: `Update ${spfTargetHost} TXT to include ${expectedSpfToken}.`,
      targetTab: 'dns',
    });
  }
  if (activeDkimStatus === 'fail') {
    notifications.push({
      id: 'notif-dkim-mismatch',
      severity: 'error',
      code: 'DKIM_DNS_MISMATCH',
      title: 'Published DKIM record missing or does not match active selector',
      message: `Selector "${activeSel}" is not matched at ${activeSel}._domainkey.${domain}.`,
      recommendedAction: `Publish the exact public key TXT at ${activeSel}._domainkey.${domain}.`,
      targetTab: 'dns',
    });
  }
  if (
    input.mtaLoadedSelectors &&
    input.sendingEnabled &&
    !input.mtaLoadedSelectors.includes(activeSel)
  ) {
    notifications.push({
      id: 'notif-mta-desync',
      severity: 'warning',
      code: 'MTA_SELECTOR_DESYNC',
      title: 'Rust MTA does not have the active DKIM selector loaded',
      message: `Expected active selector "${activeSel}" in Rust mail-engine, currently loaded: ${input.mtaLoadedSelectors.join(', ') || 'none'}.`,
      recommendedAction: 'Trigger DKIM selector sync or rotate DKIM key to reload the MTA keyring.',
      targetTab: 'deliverability',
    });
  }
  if (dmarcEval.records.length === 0) {
    notifications.push({
      id: 'notif-dmarc-missing',
      severity: 'warning',
      code: 'DMARC_MISSING',
      title: 'DMARC record is missing',
      message: `No DMARC policy published at _dmarc.${domain}. Mailbox providers increasingly require DMARC.`,
      recommendedAction: `Publish _dmarc.${domain} starting with p=none and rua reporting.`,
      targetTab: 'dns',
    });
  } else if (dmarcEval.status === 'warn') {
    notifications.push({
      id: 'notif-dmarc-warn',
      severity: 'warning',
      code: 'DMARC_ADVISORY',
      title: `DMARC policy notice (p=${dmarcEval.policy ?? 'unknown'})`,
      message: dmarcEval.remediation,
      recommendedAction: 'Review SPF & DKIM alignment before advancing DMARC enforcement.',
      targetTab: 'dns',
    });
  }
  if (input.hostingEnabled && mxStatus === 'fail') {
    notifications.push({
      id: 'notif-mx-fail',
      severity: 'error',
      code: 'MX_MISCONFIGURED',
      title: 'Inbound MX record points to an unexpected destination',
      message: mxRemediation,
      recommendedAction: `Set MX on ${domain} to "${mxExpected}".`,
      targetTab: 'hosting',
    });
  }
  if (ptrStatus === 'fail') {
    notifications.push({
      id: 'notif-ptr-fail',
      severity: 'warning',
      code: 'PTR_MISMATCH',
      title: 'Reverse DNS (PTR) mismatch',
      message: `Sending IP ${ptrTargetIp} resolves to "${ptrRes.records.join(', ') || 'none'}" instead of "${infra.heloDomain}".`,
      recommendedAction: `Update Elastic IP / server reverse DNS with your cloud provider to ${infra.heloDomain}.`,
      targetTab: 'deliverability',
    });
  }

  return {
    checkedAt,
    ownershipMatched,
    ownershipExpired,
    healthStatus,
    independentStatus,
    spfStatus: spfEval.status,
    dkimStatus: activeDkimStatus,
    dmarcStatus: dmarcEval.status,
    mxStatus,
    ptrStatus,
    records,
    verifiedDkimSelectors,
    notifications,
  };
}

export function diffDnsSnapshots(
  prev: DnsRecordEvaluation[] | undefined,
  next: DnsRecordEvaluation[]
): string[] {
  if (!prev || prev.length === 0) {
    return ['Initial DNS snapshot recorded'];
  }
  const prevMap = new Map(prev.map((r) => [r.id, r]));
  const changes: string[] = [];
  for (const r of next) {
    const old = prevMap.get(r.id);
    if (!old) {
      changes.push(`Added check ${r.type} ${r.host} (${r.status})`);
      continue;
    }
    if (old.status !== r.status) {
      changes.push(`${r.type} ${r.host} status: ${old.status} -> ${r.status}`);
    }
    const oldDet = [...old.detected].sort().join('|');
    const newDet = [...r.detected].sort().join('|');
    if (oldDet !== newDet) {
      changes.push(`${r.type} ${r.host} records updated (${r.detected.length} value(s))`);
    }
  }
  return changes.length > 0 ? changes : ['No DNS record changes detected'];
}
