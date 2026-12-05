import { cloudflareAdapter } from './adapters/cloudflare.js';
import { godaddyAdapter } from './adapters/godaddy.js';
import { namecheapAdapter } from './adapters/namecheap.js';
import { porkbunAdapter } from './adapters/porkbun.js';
import { route53Adapter } from './adapters/route53.js';
import { spaceshipAdapter } from './adapters/spaceship.js';
import { DnsProviderApiError, type DnsProviderAdapter } from './types.js';
import { getDnsProviderById } from './registry.js';

const IMPLEMENTED_ADAPTERS: ReadonlyMap<string, DnsProviderAdapter> = new Map([
  ['cloudflare', cloudflareAdapter],
  ['route53', route53Adapter],
  ['godaddy', godaddyAdapter],
  ['spaceship', spaceshipAdapter],
  ['namecheap', namecheapAdapter],
  ['porkbun', porkbunAdapter],
]);

export function resolveDnsProviderAdapter(
  providerId: string,
  customAdapters?: ReadonlyMap<string, DnsProviderAdapter>
): DnsProviderAdapter {
  const norm = providerId.trim().toLowerCase();
  const custom = customAdapters?.get(norm);
  if (custom) return custom;

  const adapter = IMPLEMENTED_ADAPTERS.get(norm);
  if (adapter) return adapter;

  const entry = getDnsProviderById(norm);
  if (entry && entry.implementationStatus === 'planned') {
    throw new DnsProviderApiError({
      providerId: norm,
      code: 'PROVIDER_PLANNED',
      statusCode: 501,
      message: `${entry.displayName} is listed on our roadmap (${entry.implementationStatus}) and does not yet have an active automated adapter. Please use Manual DNS Setup or an integrated Tier 1 DNS host.`,
    });
  }

  throw new DnsProviderApiError({
    providerId: norm,
    code: 'UNSUPPORTED_PROVIDER',
    statusCode: 400,
    message: `Unsupported DNS provider "${providerId}".`,
  });
}

export * from './types.js';
export * from './registry.js';
export * from './credential-vault.js';
export * from './ns-detector.js';
export * from './adapters/domain-connect.js';
