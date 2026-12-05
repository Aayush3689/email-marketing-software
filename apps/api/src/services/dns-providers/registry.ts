import type { DnsProviderCapabilities, DnsProviderRegistryEntry } from '@mail/shared-types';
import { resolveOAuthProviderConfig } from './oauth-service.js';

type RawDnsProviderEntry = Omit<
  DnsProviderRegistryEntry,
  | 'shortDescription'
  | 'authBadgeLabel'
  | 'oauthConfigured'
  | 'credentialSetupUrl'
  | 'requiredPermissions'
  | 'forbiddenPermissions'
  | 'uiStatusLabel'
>;

const FULL_CRUD_CAPS: Omit<
  DnsProviderCapabilities,
  'supportsOAuth' | 'supportsBulkUpdates' | 'supportsChangeStatusPolling' | 'supportsProxyControl' | 'supportsDomainConnect'
> = {
  supportsZoneListing: true,
  supportsRecordList: true,
  supportsTxtCreate: true,
  supportsTxtUpdate: true,
  supportsMxManage: true,
  supportsCnameAAaaa: true,
};

const PLANNED_DEFAULT_CAPS: DnsProviderCapabilities = {
  supportsZoneListing: false,
  supportsRecordList: false,
  supportsTxtCreate: false,
  supportsTxtUpdate: false,
  supportsMxManage: false,
  supportsCnameAAaaa: false,
  supportsOAuth: false,
  supportsBulkUpdates: false,
  supportsChangeStatusPolling: false,
  supportsProxyControl: false,
  supportsDomainConnect: false,
};

/**
 * Single authoritative centralized DNS Provider Registry.
 * Only mark `implementationStatus: 'supported'` after real sandbox integration tests have passed.
 */
const RAW_PROVIDER_REGISTRY: readonly RawDnsProviderEntry[] = [
  // =========================================================================
  // TIER 1 — Implemented Beta Adapters (Sandbox Verified Required Before Live Promotion)
  // =========================================================================
  {
    providerId: 'cloudflare',
    displayName: 'Cloudflare',
    tier: 1,
    category: 'edge_cdn',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token', 'oauth'],
    supportedCapabilities: {
      ...FULL_CRUD_CAPS,
      supportsOAuth: Boolean(process.env.CLOUDFLARE_OAUTH_CLIENT_ID),
      supportsBulkUpdates: false,
      supportsChangeStatusPolling: false,
      supportsProxyControl: true,
      supportsDomainConnect: true,
    },
    documentationUrl: 'https://developers.cloudflare.com/api/resources/dns/subresources/records/',
    connectionInstructions: [
      'Open Cloudflare Dashboard -> My Profile -> API Tokens -> Create Token.',
      'Use custom permissions scoped ONLY to Zone:Read and DNS:Edit for the intended zone(s).',
      'FastConnect strictly sets proxied=false (DNS-only) on all mail, MX, CNAME tracking, and verification records.',
    ],
    limitations: [
      'Rate limit: 1,200 API requests per 5 minutes per user/token.',
      'Requires explicit Zone:Read + DNS:Edit permissions; Global API Keys are discouraged.',
    ],
    implementationStatus: 'beta',
    availabilityStatus: 'sandbox_required',
    credentialFields: [
      {
        key: 'apiToken',
        label: 'Scoped API Token',
        inputType: 'password',
        required: true,
        placeholder: 'cf_...',
        helpText: 'Minimum scope: Zone:Read + DNS:Edit restricted to target zone.',
      },
      {
        key: 'accountId',
        label: 'Cloudflare Account ID (Optional)',
        inputType: 'text',
        required: false,
        placeholder: '32-char hex account ID',
      },
    ],
    nameserverPatterns: ['*.ns.cloudflare.com', 'ns.cloudflare.com'],
  },
  {
    providerId: 'route53',
    displayName: 'Amazon Route 53',
    tier: 1,
    category: 'cloud',
    authenticationType: 'iam_role',
    supportedAuthTypes: ['iam_role'],
    supportedCapabilities: {
      ...FULL_CRUD_CAPS,
      supportsOAuth: false,
      supportsBulkUpdates: true,
      supportsChangeStatusPolling: true,
      supportsProxyControl: false,
      supportsDomainConnect: false,
    },
    documentationUrl: 'https://docs.aws.amazon.com/Route53/latest/APIReference/Welcome.html',
    connectionInstructions: [
      'Create a dedicated least-privilege IAM Role allowing route53:ListHostedZonesByName, route53:GetHostedZone, route53:ListResourceRecordSets, route53:ChangeResourceRecordSets, and route53:GetChange.',
      'Restrict ChangeResourceRecordSets to the specific Hosted Zone ARN and specify an ExternalId.',
      'Never use AWS root credentials or long-lived Administrator keys.',
    ],
    limitations: [
      'Batch changes are asynchronous; FastConnect polls GetChange until INSYNC.',
      'Route 53 returns all TXT strings for the same hostname as one RRset; FastConnect merges values safely.',
    ],
    implementationStatus: 'beta',
    availabilityStatus: 'sandbox_required',
    credentialFields: [
      {
        key: 'roleArn',
        label: 'IAM Role ARN',
        inputType: 'text',
        required: true,
        placeholder: 'arn:aws:iam::123456789012:role/FastConnectDnsRole',
      },
      {
        key: 'externalId',
        label: 'STS External ID',
        inputType: 'text',
        required: false,
        placeholder: 'fastconnect-external-id',
      },
      {
        key: 'region',
        label: 'AWS Region',
        inputType: 'text',
        required: false,
        placeholder: 'us-east-1',
      },
    ],
    nameserverPatterns: ['ns-*.awsdns-*.com', 'ns-*.awsdns-*.net', 'ns-*.awsdns-*.org', 'ns-*.awsdns-*.co.uk'],
  },
  {
    providerId: 'godaddy',
    displayName: 'GoDaddy',
    tier: 1,
    category: 'registrar',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret', 'scoped_token', 'domain_connect'],
    supportedCapabilities: {
      ...FULL_CRUD_CAPS,
      supportsOAuth: false,
      supportsBulkUpdates: true,
      supportsChangeStatusPolling: false,
      supportsProxyControl: false,
      supportsDomainConnect: true,
    },
    documentationUrl: 'https://developer.godaddy.com/doc/endpoint/domains',
    connectionInstructions: [
      'Create a GoDaddy Production (or OTE Sandbox) API Key and Secret at developer.godaddy.com.',
      'Or provide a scoped GoDaddy v3 Personal Access Token if enabled for your account.',
      'GoDaddy only hosts DNS when domain nameservers point to *.domaincontrol.com.',
    ],
    limitations: [
      'Rate limit: ~60 requests per minute.',
      'Account eligibility requirements apply; accounts blocked by GoDaddy API policy return HTTP 403 ACCESS_DENIED.',
      'GoDaddy PUT /records/TXT/@ replaces all apex TXT records — FastConnect reads and preserves unrelated TXT records.',
    ],
    implementationStatus: 'beta',
    availabilityStatus: 'sandbox_required',
    credentialFields: [
      {
        key: 'apiKey',
        label: 'API Key',
        inputType: 'text',
        required: true,
        placeholder: 'GoDaddy API key',
      },
      {
        key: 'apiSecret',
        label: 'API Secret',
        inputType: 'password',
        required: true,
        placeholder: 'GoDaddy API secret',
      },
    ],
    nameserverPatterns: ['*.domaincontrol.com', 'domaincontrol.com'],
  },
  {
    providerId: 'spaceship',
    displayName: 'Spaceship',
    tier: 1,
    category: 'registrar',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret'],
    supportedCapabilities: {
      ...FULL_CRUD_CAPS,
      supportsOAuth: false,
      supportsBulkUpdates: true,
      supportsChangeStatusPolling: false,
      supportsProxyControl: false,
      supportsDomainConnect: false,
    },
    documentationUrl: 'https://docs.spaceship.dev/',
    connectionInstructions: [
      'Open Spaceship API Manager and create an API Key + API Secret.',
      'Grant the dnsrecords:read and dnsrecords:write scopes (do not grant unrelated billing/transfer scopes).',
      'Ensure your domain uses Spaceship authoritative nameservers (*.spaceship.net / *.spaceshipdns.com). If you use external DNS (such as Cloudflare), connect that DNS provider instead.',
    ],
    limitations: [
      'Rate limit: 300 requests per 300 seconds per user per domain.',
      'TXT record comparisons on PUT/DELETE are case-sensitive.',
      'Zone listing relies on domain ownership API or explicit domain confirmation; GET /dns/records/{domain} reads up to 500 records per page.',
    ],
    implementationStatus: 'beta',
    availabilityStatus: 'sandbox_required',
    credentialFields: [
      {
        key: 'apiKey',
        label: 'Spaceship API Key',
        inputType: 'text',
        required: true,
        placeholder: 'X-API-Key',
      },
      {
        key: 'apiSecret',
        label: 'Spaceship API Secret',
        inputType: 'password',
        required: true,
        placeholder: 'X-API-Secret',
      },
    ],
    nameserverPatterns: ['launch1.spaceship.net', 'launch2.spaceship.net', '*.spaceship.net', '*.spaceshipdns.com'],
  },
  {
    providerId: 'namecheap',
    displayName: 'Namecheap',
    tier: 1,
    category: 'registrar',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret', 'domain_connect'],
    supportedCapabilities: {
      ...FULL_CRUD_CAPS,
      supportsOAuth: false,
      supportsBulkUpdates: false,
      supportsChangeStatusPolling: false,
      supportsProxyControl: false,
      supportsDomainConnect: true,
      requiresIpWhitelisting: true,
      fullZoneReplacementWarning: true,
    },
    documentationUrl: 'https://www.namecheap.com/support/api/methods/domains-dns/set-hosts/',
    connectionInstructions: [
      'Enable Namecheap API access under Profile -> Tools -> Namecheap API Access.',
      'Whitelist FastConnect outbound server IP in Namecheap Whitelisted IPs.',
      'Only applies when domain uses Namecheap BasicDNS (*.registrar-servers.com / namecheaphosting.com).',
    ],
    limitations: [
      'Namecheap XML API setHosts replaces ALL host records at once — FastConnect always reads existing records first and preserves every non-mail record.',
      'API access requires IP whitelisting and account eligibility.',
      'Uses XML request/response API; OAuth is not supported.',
    ],
    implementationStatus: 'beta',
    availabilityStatus: 'sandbox_required',
    credentialFields: [
      {
        key: 'apiUser',
        label: 'Namecheap API User',
        inputType: 'text',
        required: true,
        placeholder: 'your-namecheap-username',
      },
      {
        key: 'apiKey',
        label: 'Namecheap API Key',
        inputType: 'password',
        required: true,
        placeholder: '32-char API key',
      },
      {
        key: 'clientIp',
        label: 'Whitelisted Client IPv4',
        inputType: 'text',
        required: true,
        placeholder: '203.0.113.10',
        helpText: 'Must match an IPv4 address whitelisted in your Namecheap API settings.',
      },
    ],
    nameserverPatterns: [
      'dns1.registrar-servers.com',
      'dns2.registrar-servers.com',
      '*.registrar-servers.com',
      '*.namecheaphosting.com',
    ],
  },
  {
    providerId: 'porkbun',
    displayName: 'Porkbun',
    tier: 1,
    category: 'registrar',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret', 'domain_connect'],
    supportedCapabilities: {
      ...FULL_CRUD_CAPS,
      supportsOAuth: false,
      supportsBulkUpdates: false,
      supportsChangeStatusPolling: false,
      supportsProxyControl: false,
      supportsDomainConnect: true,
    },
    documentationUrl: 'https://porkbun.com/api/json/v3/documentation',
    connectionInstructions: [
      'Create an API Key + Secret Key under Porkbun Account -> API Access.',
      'IMPORTANT: Enable "API Access" individually on the target domain inside Porkbun Domain Management.',
      'Ensure the domain uses Porkbun nameservers (*.ns.porkbun.com).',
    ],
    limitations: [
      'API access is disabled per domain by default until toggled on in Porkbun domain details.',
      'OAuth is not supported; uses apikey + secretapikey JSON POST bodies.',
    ],
    implementationStatus: 'beta',
    availabilityStatus: 'sandbox_required',
    credentialFields: [
      {
        key: 'apiKey',
        label: 'Porkbun API Key',
        inputType: 'text',
        required: true,
        placeholder: 'pk1_...',
      },
      {
        key: 'secretApiKey',
        label: 'Porkbun Secret API Key',
        inputType: 'password',
        required: true,
        placeholder: 'sk1_...',
      },
    ],
    nameserverPatterns: [
      'curitiba.ns.porkbun.com',
      'fortaleza.ns.porkbun.com',
      'maceio.ns.porkbun.com',
      'salvador.ns.porkbun.com',
      '*.ns.porkbun.com',
    ],
  },

  // =========================================================================
  // TIER 2 — Official API Researched, Planned Adapters
  // =========================================================================
  {
    providerId: 'google_cloud_dns',
    displayName: 'Google Cloud DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'oauth',
    supportedAuthTypes: ['oauth', 'iam_role'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsOAuth: true, supportsChangeStatusPolling: true },
    documentationUrl: 'https://cloud.google.com/dns/docs/reference/v1',
    connectionInstructions: ['Requires Cloud DNS Admin / DNS Resource Record Manager IAM permissions on target project.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned). Use Manual Setup or export BIND records in the meantime.'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns-cloud-*.googledomains.com', '*.googledomains.com'],
  },
  {
    providerId: 'azure_dns',
    displayName: 'Microsoft Azure DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'oauth',
    supportedAuthTypes: ['oauth', 'iam_role'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsOAuth: true },
    documentationUrl: 'https://learn.microsoft.com/en-us/rest/api/dns/',
    connectionInstructions: ['Uses Microsoft Entra ID / DNS Zone Contributor RBAC role scoped to zone resource group.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns*.azure-dns.com', 'ns*.azure-dns.net', 'ns*.azure-dns.org', 'ns*.azure-dns.info'],
  },
  {
    providerId: 'digitalocean',
    displayName: 'DigitalOcean DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token', 'oauth'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsOAuth: true },
    documentationUrl: 'https://docs.digitalocean.com/reference/api/api-reference/#tag/Domain-Records',
    connectionInstructions: ['Uses DigitalOcean Personal Access Token or OAuth2 with domain:read and domain:write scopes.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns1.digitalocean.com', 'ns2.digitalocean.com', 'ns3.digitalocean.com'],
  },
  {
    providerId: 'hetzner',
    displayName: 'Hetzner DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://docs.hetzner.cloud/reference/cloud#zones',
    connectionInstructions: ['Uses Hetzner Cloud API Bearer token on migrated Hetzner Cloud Zones / legacy Auth-API-Token.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['*.ns.hetzner.com', '*.ns.hetzner.de', '*.second-ns.de', '*.your-server.de'],
  },
  {
    providerId: 'vultr',
    displayName: 'Vultr DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://www.vultr.com/api/#tag/dns',
    connectionInstructions: ['Uses Vultr API v2 Bearer token scoped to DNS management.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns1.vultr.com', 'ns2.vultr.com'],
  },
  {
    providerId: 'linode',
    displayName: 'Linode / Akamai Cloud DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token', 'oauth'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsOAuth: true },
    documentationUrl: 'https://techdocs.akamai.com/linode-api/reference/get-domain-records',
    connectionInstructions: ['Uses Linode Personal Access Token with domains:read_write scope.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns1.linode.com', 'ns2.linode.com', 'ns3.linode.com', 'ns4.linode.com', 'ns5.linode.com'],
  },
  {
    providerId: 'akamai_edge_dns',
    displayName: 'Akamai Edge DNS',
    tier: 2,
    category: 'edge_cdn',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsBulkUpdates: true },
    documentationUrl: 'https://techdocs.akamai.com/edge-dns/reference/api',
    connectionInstructions: ['Uses Akamai EdgeGrid HMAC credentials scoped to Edge DNS Zone Management.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['*.akam.net', '*.akamaiedge.net'],
  },
  {
    providerId: 'ovhcloud',
    displayName: 'OVHcloud DNS',
    tier: 2,
    category: 'cloud',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://eu.api.ovh.com/console/?section=%2Fdomain&branch=v1',
    connectionInstructions: ['Uses OVH App Key, App Secret, and Consumer Key with POST /domain/zone/{zone}/refresh support.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['dns*.ovh.net', 'ns*.ovh.net', '*.anycast.me'],
  },
  {
    providerId: 'gandi',
    displayName: 'Gandi LiveDNS',
    tier: 2,
    category: 'registrar',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://api.gandi.net/docs/livedns/',
    connectionInstructions: ['Uses Gandi v5 Personal Access Token (PAT) with LiveDNS domain management scope.'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['*.dns.gandi.net'],
  },
  {
    providerId: 'dnsimple',
    displayName: 'DNSimple',
    tier: 2,
    category: 'managed_dns',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token', 'oauth'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsOAuth: true },
    documentationUrl: 'https://developer.dnsimple.com/v2/zones/records/',
    connectionInstructions: ['Uses DNSimple v2 Account Token or OAuth2 (sandbox supported at api.sandbox.dnsimple.com).'],
    limitations: ['Adapter queued in Tier 2 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns*.dnsimple.com', 'ns*.dnsimple-edge.net', 'ns*.dnsimple-edge.org'],
  },

  // =========================================================================
  // TIER 3 — Researched Provider Roadmap (Planned)
  // =========================================================================
  {
    providerId: 'hostinger',
    displayName: 'Hostinger DNS',
    tier: 3,
    category: 'platform',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://developers.hostinger.com/',
    connectionInstructions: ['Uses Hostinger API Bearer token (`developers.hostinger.com/api/dns/v1`).'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns1.dns-parking.com', 'ns2.dns-parking.com', '*.hostinger.com'],
  },
  {
    providerId: 'bunny_dns',
    displayName: 'Bunny DNS',
    tier: 3,
    category: 'edge_cdn',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://docs.bunny.net/reference/dnszonepublic_index',
    connectionInstructions: ['Uses Bunny Account AccessKey header for `/dnszone` management.'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['kiki.bunny.net', 'coco.bunny.net', '*.bunny.net'],
  },
  {
    providerId: 'desec',
    displayName: 'deSEC',
    tier: 3,
    category: 'managed_dns',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://desec.readthedocs.io/en/latest/dns/rrsets.html',
    connectionInstructions: ['Uses deSEC API Token for RRset management at `https://desec.io/api/v1/domains/`.'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns1.desec.io', 'ns2.desec.org'],
  },
  {
    providerId: 'vercel',
    displayName: 'Vercel DNS',
    tier: 3,
    category: 'platform',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://vercel.com/docs/rest-api/endpoints/dns',
    connectionInstructions: ['Uses Vercel Scoped Access Token targeting `/v2/domains/{domain}/records`.'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns1.vercel-dns.com', 'ns2.vercel-dns.com', '*.vercel-dns.com'],
  },
  {
    providerId: 'netlify',
    displayName: 'Netlify DNS',
    tier: 3,
    category: 'platform',
    authenticationType: 'scoped_token',
    supportedAuthTypes: ['scoped_token', 'oauth'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS, supportsOAuth: true },
    documentationUrl: 'https://open-api.netlify.com/#tag/dnsZones',
    connectionInstructions: ['Uses Netlify Personal Access Token or OAuth2 for `/api/v1/dns_zones`.'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['dns*.p0*.nsone.net', '*.netlify.com'],
  },
  {
    providerId: 'cloudns',
    displayName: 'ClouDNS',
    tier: 3,
    category: 'managed_dns',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://www.cloudns.net/wiki/article/41/',
    connectionInstructions: ['Uses ClouDNS sub-auth-id / auth-password over HTTPS query API.'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns*.cloudns.net', 'ns*.cloudns.com', 'pns*.cloudns.net'],
  },
  {
    providerId: 'dns_made_easy',
    displayName: 'DNS Made Easy',
    tier: 3,
    category: 'managed_dns',
    authenticationType: 'api_key_secret',
    supportedAuthTypes: ['api_key_secret'],
    supportedCapabilities: { ...PLANNED_DEFAULT_CAPS },
    documentationUrl: 'https://api-docs.dnsmadeeasy.com/',
    connectionInstructions: ['Uses HMAC-SHA1 `x-dnsme-apiKey` + `x-dnsme-hmac` headers (sandbox supported).'],
    limitations: ['Adapter queued in Tier 3 roadmap (Planned).'],
    implementationStatus: 'planned',
    availabilityStatus: 'coming_soon',
    credentialFields: [],
    nameserverPatterns: ['ns*.dnsmadeeasy.com', 'ns*.domain-dns.com'],
  },
];

interface ProviderUxMeta {
  shortDescription: string;
  authBadgeLabel: string;
  credentialSetupUrl?: string;
  requiredPermissions: string[];
  forbiddenPermissions: string[];
}

const DEFAULT_UX_META: ProviderUxMeta = {
  shortDescription: 'DNS zone management integration queued on the FastConnect roadmap.',
  authBadgeLabel: 'Planned API Integration',
  requiredPermissions: ['DNS Zone Read', 'DNS Record Write'],
  forbiddenPermissions: ['Billing / Payments', 'Domain Transfers', 'Account Deletion'],
};

const PROVIDER_UX_META: Record<string, ProviderUxMeta> = {
  cloudflare: {
    shortDescription: 'Automatic DNS & DNS-only mail protection via Cloudflare OAuth or scoped API token.',
    authBadgeLabel: 'OAuth 2.0 (PKCE) / Scoped Token',
    credentialSetupUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    requiredPermissions: ['Zone:Read', 'DNS:Edit (restricted to your target domain zone)'],
    forbiddenPermissions: ['Account Billing', 'Domain Registrar / Transfer', 'Workers / Firewall Admin'],
  },
  route53: {
    shortDescription: 'Cross-account AWS Route 53 IAM role delegation with External ID and INSYNC tracking.',
    authBadgeLabel: 'AWS IAM Role Delegation',
    credentialSetupUrl: 'https://us-east-1.console.aws.amazon.com/iam/home#/roles',
    requiredPermissions: [
      'route53:ListHostedZonesByName & GetHostedZone',
      'route53:ListResourceRecordSets & ChangeResourceRecordSets',
      'route53:GetChange',
    ],
    forbiddenPermissions: ['AWS Root Credentials', 'IAM User Access Keys', 'Billing / EC2 / S3 Permissions'],
  },
  godaddy: {
    shortDescription: 'Automatic GoDaddy DNS configuration with safe apex TXT merge & Domain Connect support.',
    authBadgeLabel: 'Domain Connect / Restricted API Key',
    credentialSetupUrl: 'https://developer.godaddy.com/keys',
    requiredPermissions: ['Domain DNS Read & Record Management'],
    forbiddenPermissions: ['Domain Transfers / Purchases', 'Payment Methods', 'GoDaddy Account Password'],
  },
  spaceship: {
    shortDescription: 'Restricted Spaceship API Manager integration scoped exclusively to DNS records.',
    authBadgeLabel: 'Restricted API Key & Secret',
    credentialSetupUrl: 'https://www.spaceship.com/application/api-manager/',
    requiredPermissions: ['dnsrecords:read', 'dnsrecords:write'],
    forbiddenPermissions: ['Domain Transfers / Renewals', 'Account Billing', 'Contact / Whois Mutation'],
  },
  namecheap: {
    shortDescription: 'IP-whitelisted Namecheap BasicDNS synchronization preserving existing web host records.',
    authBadgeLabel: 'IP-Whitelisted API Key',
    credentialSetupUrl: 'https://ap.www.namecheap.com/settings/tools/apiaccess/',
    requiredPermissions: ['domains.dns.getHosts', 'domains.dns.setHosts'],
    forbiddenPermissions: ['Account Password', 'Funds / Domain Registration', 'Transfer Locks'],
  },
  porkbun: {
    shortDescription: 'Porkbun DNS API v3 automation for domains opted into Porkbun API access.',
    authBadgeLabel: 'Restricted API Key & Secret',
    credentialSetupUrl: 'https://porkbun.com/account/api',
    requiredPermissions: ['DNS Retrieve / Create / Edit (with per-domain API Access enabled)'],
    forbiddenPermissions: ['Account Login Credentials', 'Billing / Registration Credits', 'Domain Transfers'],
  },
  google_cloud_dns: {
    shortDescription: 'Google Cloud DNS Managed Zones integration via OAuth / Service Account.',
    authBadgeLabel: 'Google OAuth / IAM (Planned)',
    requiredPermissions: ['DNS Administrator on target managed zone'],
    forbiddenPermissions: ['Project Billing', 'Organization Admin'],
  },
  azure_dns: {
    shortDescription: 'Azure DNS Zone management via Microsoft Entra ID delegation.',
    authBadgeLabel: 'Entra OAuth / RBAC (Planned)',
    requiredPermissions: ['DNS Zone Contributor on target resource group'],
    forbiddenPermissions: ['Subscription Owner', 'Billing Admin'],
  },
  digitalocean: {
    shortDescription: 'DigitalOcean Networking Domains integration.',
    authBadgeLabel: 'OAuth 2.0 / Scoped PAT (Planned)',
    requiredPermissions: ['domain:read', 'domain:write'],
    forbiddenPermissions: ['droplet:delete', 'billing'],
  },
  hetzner: {
    shortDescription: 'Hetzner Cloud DNS Zone automation.',
    authBadgeLabel: 'Scoped API Token (Planned)',
    requiredPermissions: ['DNS Zone Read & Write'],
    forbiddenPermissions: ['Server / Billing Admin'],
  },
  vercel: {
    shortDescription: 'Vercel Domains DNS automation for Vercel nameservers.',
    authBadgeLabel: 'OAuth / Scoped Token (Planned)',
    requiredPermissions: ['DNS Record Read & Write'],
    forbiddenPermissions: ['Team Billing', 'Project Secrets'],
  },
  netlify: {
    shortDescription: 'Netlify Managed DNS Zones automation.',
    authBadgeLabel: 'OAuth 2.0 (Planned)',
    requiredPermissions: ['dns_zones read/write'],
    forbiddenPermissions: ['Billing / Site Env Vars'],
  },
};

function toUiStatusLabel(
  impl: DnsProviderRegistryEntry['implementationStatus']
): DnsProviderRegistryEntry['uiStatusLabel'] {
  switch (impl) {
    case 'supported':
      return 'Available';
    case 'beta':
      return 'Beta';
    case 'planned':
      return 'Coming soon';
    default:
      return 'Unsupported';
  }
}

function sanitizeCredentialFields(
  fields: DnsProviderRegistryEntry['credentialFields']
): DnsProviderRegistryEntry['credentialFields'] {
  return fields.map((f) => ({
    ...f,
    // Keep inputs blank without leading dummy tokens or email-like placeholders
    placeholder: '',
  }));
}

function enrichEntry(raw: RawDnsProviderEntry, env: NodeJS.ProcessEnv = process.env): DnsProviderRegistryEntry {
  const ux = PROVIDER_UX_META[raw.providerId] ?? DEFAULT_UX_META;
  const oauthConfigured = Boolean(resolveOAuthProviderConfig(raw.providerId, env));
  const useOAuthPrimary = raw.providerId === 'cloudflare' && oauthConfigured;

  return {
    ...raw,
    authenticationType: useOAuthPrimary ? 'oauth' : raw.authenticationType,
    supportedCapabilities: {
      ...raw.supportedCapabilities,
      ...(raw.providerId === 'cloudflare' ? { supportsOAuth: oauthConfigured } : {}),
    },
    shortDescription: ux.shortDescription,
    authBadgeLabel: ux.authBadgeLabel,
    oauthConfigured,
    ...(ux.credentialSetupUrl ? { credentialSetupUrl: ux.credentialSetupUrl } : {}),
    requiredPermissions: ux.requiredPermissions,
    forbiddenPermissions: ux.forbiddenPermissions,
    uiStatusLabel: toUiStatusLabel(raw.implementationStatus),
    credentialFields: sanitizeCredentialFields(raw.credentialFields),
  };
}

export const DNS_PROVIDER_REGISTRY: readonly DnsProviderRegistryEntry[] = RAW_PROVIDER_REGISTRY.map(
  (raw) => enrichEntry(raw)
);

export function getDnsProviderRegistry(env: NodeJS.ProcessEnv = process.env): DnsProviderRegistryEntry[] {
  return RAW_PROVIDER_REGISTRY.map((raw) => enrichEntry(raw, env));
}

export function getDnsProviderById(
  providerId: string,
  env: NodeJS.ProcessEnv = process.env
): DnsProviderRegistryEntry | undefined {
  const norm = providerId.trim().toLowerCase();
  const raw = RAW_PROVIDER_REGISTRY.find((entry) => entry.providerId === norm);
  return raw ? enrichEntry(raw, env) : undefined;
}
