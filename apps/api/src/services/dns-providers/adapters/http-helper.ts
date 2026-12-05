import { redactProviderSecrets } from '../credential-vault.js';
import { DnsProviderApiError, type ProviderFetchFn } from '../types.js';

export interface ProviderRequestOptions {
  providerId: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  httpFetch?: ProviderFetchFn;
  timeoutMs?: number;
  maxRetries?: number;
}

export async function providerFetchWithRetry(
  opts: ProviderRequestOptions
): Promise<{ status: number; headers: Headers; text: string }> {
  const fetchImpl = opts.httpFetch ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const maxRetries = opts.maxRetries ?? 2;
  const method = opts.method ?? 'GET';

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(opts.url, {
        method,
        ...(opts.headers ? { headers: opts.headers } : {}),
        ...(opts.body !== undefined ? { body: opts.body } : {}),
        signal: controller.signal,
      });
      const text = await response.text();

      if (response.status === 429 || response.status === 502 || response.status === 503) {
        const retryHeader = response.headers.get('retry-after');
        const retrySec = retryHeader ? Math.min(30, Math.max(1, Number(retryHeader) || 1)) : Math.pow(2, attempt);
        if (attempt < maxRetries && (method === 'GET' || response.status === 429)) {
          await new Promise((r) => setTimeout(r, retrySec * 250));
          continue;
        }
        throw new DnsProviderApiError({
          providerId: opts.providerId,
          code: response.status === 429 ? 'RATE_LIMITED' : 'PROVIDER_UNAVAILABLE',
          statusCode: response.status,
          retryAfterSeconds: retrySec,
          message: redactProviderSecrets(`${opts.providerId} rate limited or temporarily unavailable (HTTP ${response.status})`),
        });
      }

      return { status: response.status, headers: response.headers, text };
    } catch (err) {
      if (err instanceof DnsProviderApiError) {
        throw err;
      }
      if (attempt < maxRetries && method === 'GET') {
        await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempt)));
        continue;
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new DnsProviderApiError({
        providerId: opts.providerId,
        code: 'NETWORK_ERROR',
        statusCode: 502,
        message: redactProviderSecrets(`${opts.providerId} API request failed: ${msg}`),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  throw new DnsProviderApiError({
    providerId: opts.providerId,
    code: 'RETRY_EXHAUSTED',
    statusCode: 502,
    message: `${opts.providerId} request failed after retries`,
  });
}

export function safeJsonParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function unquoteDnsTxt(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('"')) return trimmed;
  // Rejoin multi-string TXT chunks separated by quotes/whitespace like `"part1" "part2"`
  const parts = [...trimmed.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!.replace(/\\"/g, '"'));
  if (parts.length > 0) {
    return parts.join('');
  }
  return trimmed.replace(/^"+|"+$/g, '');
}
