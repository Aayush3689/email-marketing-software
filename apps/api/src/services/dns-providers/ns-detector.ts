import type { DnsProviderDetectionResult } from '@mail/shared-types';
import type { DnsLookupAdapter } from '../dns-verifier.js';
import { DNS_PROVIDER_REGISTRY } from './registry.js';
import { normalizeProviderFqdn } from './types.js';

interface ExternalNsHint {
  providerId: string | null;
  providerName: string;
  patterns: string[];
  registrarOnlyHint?: string;
}

const EXTERNAL_NS_HINTS: readonly ExternalNsHint[] = [
  {
    providerId: null,
    providerName: 'Squarespace Domains DNS',
    patterns: ['*.squarespacedns.com', 'dns*.p*.nsone.net'],
  },
  {
    providerId: null,
    providerName: 'Wix DNS',
    patterns: ['*.wixdns.net'],
  },
  {
    providerId: null,
    providerName: 'Shopify DNS',
    patterns: ['*.shopifydns.com'],
  },
  {
    providerId: null,
    providerName: 'Hover DNS',
    patterns: ['ns1.hover.com', 'ns2.hover.com', '*.hover.com'],
  },
  {
    providerId: null,
    providerName: 'Name.com DNS',
    patterns: ['ns*.name.com'],
  },
  {
    providerId: null,
    providerName: 'Bluehost / Newfold DNS',
    patterns: ['ns1.bluehost.com', 'ns2.bluehost.com'],
  },
];

function wildcardPatternToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .toLowerCase()
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\\\*/g, '.*')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function matchesAnyPattern(hostname: string, patterns: readonly string[]): boolean {
  const norm = normalizeProviderFqdn(hostname);
  return patterns.some((pat) => wildcardPatternToRegex(pat).test(norm));
}

export interface DomainConnectDiscovery {
  supported: boolean;
  discoveryUrl: string | null;
  providerDomain: string | null;
}

/**
 * Inspects `_domainconnect.<domain>` TXT record per the open Domain Connect discovery spec.
 */
export async function discoverDomainConnect(
  domainName: string,
  dnsAdapter: DnsLookupAdapter
): Promise<DomainConnectDiscovery> {
  const domain = normalizeProviderFqdn(domainName);
  const txtRes = await dnsAdapter.resolveTxt(`_domainconnect.${domain}`, { bypassCache: true }).catch(() => null);
  const raw = txtRes?.records.find((r) => /^[a-z0-9._-]+$/i.test(r.trim()))?.trim();
  if (!raw) {
    return { supported: false, discoveryUrl: null, providerDomain: null };
  }
  const cleanHost = normalizeProviderFqdn(raw);
  return {
    supported: true,
    providerDomain: cleanHost,
    discoveryUrl: `https://${cleanHost}/v2/${encodeURIComponent(domain)}/settings`,
  };
}

/**
 * Identifies the authoritative DNS provider from live NS records (never assuming registrar === DNS host).
 */
export async function detectAuthoritativeDnsProvider(
  domainName: string,
  dnsAdapter: DnsLookupAdapter
): Promise<DnsProviderDetectionResult> {
  const domain = normalizeProviderFqdn(domainName);
  const nsResult = dnsAdapter.resolveNs
    ? await dnsAdapter.resolveNs(domain, { bypassCache: true }).catch(() => ({ records: [] as string[], error: null }))
    : { records: [] as string[], error: null };

  const authoritativeNameservers = nsResult.records
    .map((ns) => normalizeProviderFqdn(ns))
    .filter(Boolean);

  const dc = await discoverDomainConnect(domain, dnsAdapter);

  if (authoritativeNameservers.length === 0) {
    return {
      domainName: domain,
      authoritativeNameservers: [],
      detectedProviderId: null,
      detectedProviderName: null,
      confidence: 'unknown',
      registrarHint: null,
      distinctionNote:
        'Could not resolve authoritative NS records right now. Please verify which provider hosts your active DNS zone before connecting.',
      domainConnectSupported: dc.supported,
      domainConnectDiscoveryUrl: dc.discoveryUrl,
    };
  }

  let matchedRegistryId: string | null = null;
  let matchedRegistryName: string | null = null;
  let matchCount = 0;

  for (const entry of DNS_PROVIDER_REGISTRY) {
    const count = authoritativeNameservers.filter((ns) =>
      matchesAnyPattern(ns, entry.nameserverPatterns)
    ).length;
    if (count > matchCount) {
      matchCount = count;
      matchedRegistryId = entry.providerId;
      matchedRegistryName = entry.displayName;
    }
  }

  if (matchedRegistryId && matchedRegistryName) {
    const confidence =
      matchCount === authoritativeNameservers.length && authoritativeNameservers.length >= 2
        ? 'high'
        : 'medium';
    const isEdgeOrCloud = matchedRegistryId === 'cloudflare' || matchedRegistryId === 'route53';
    const distinctionNote = isEdgeOrCloud
      ? `Authoritative nameservers point to ${matchedRegistryName} (${authoritativeNameservers.slice(0, 2).join(', ')}). Even if this domain was registered elsewhere (e.g. Spaceship, GoDaddy, Namecheap, or Porkbun), DNS changes must be applied in ${matchedRegistryName}.`
      : `Authoritative nameservers point to ${matchedRegistryName} (${authoritativeNameservers.slice(0, 2).join(', ')}). FastConnect verified this from live NS records rather than guessing from your registrar.`;

    return {
      domainName: domain,
      authoritativeNameservers,
      detectedProviderId: matchedRegistryId,
      detectedProviderName: matchedRegistryName,
      confidence,
      registrarHint: null,
      distinctionNote,
      domainConnectSupported: dc.supported,
      domainConnectDiscoveryUrl: dc.discoveryUrl,
    };
  }

  for (const ext of EXTERNAL_NS_HINTS) {
    if (authoritativeNameservers.some((ns) => matchesAnyPattern(ns, ext.patterns))) {
      return {
        domainName: domain,
        authoritativeNameservers,
        detectedProviderId: ext.providerId,
        detectedProviderName: ext.providerName,
        confidence: 'medium',
        registrarHint: null,
        distinctionNote: `Authoritative nameservers point to ${ext.providerName}. Automated integration is not yet available for this host — please use Manual DNS Setup or select your DNS host manually if using custom vanity nameservers.`,
        domainConnectSupported: dc.supported,
        domainConnectDiscoveryUrl: dc.discoveryUrl,
      };
    }
  }

  return {
    domainName: domain,
    authoritativeNameservers,
    detectedProviderId: null,
    detectedProviderName: null,
    confidence: 'low',
    registrarHint: null,
    distinctionNote: `Detected custom/unrecognized nameservers (${authoritativeNameservers.slice(0, 2).join(', ')}). FastConnect will never guess a provider from NS alone — select your authoritative DNS host manually or use Manual DNS Setup.`,
    domainConnectSupported: dc.supported,
    domainConnectDiscoveryUrl: dc.discoveryUrl,
  };
}
