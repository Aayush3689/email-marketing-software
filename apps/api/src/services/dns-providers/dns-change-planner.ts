import type {
  DnsChangePlan,
  DnsChangePlanItem,
  DnsProviderConnectionSummary,
  DnsProviderZone,
  DnsRecordDescriptor,
} from '@mail/shared-types';
import { type DomainRecord, type StoredDkimKeyRecord, buildRequiredDnsRecords } from '../../routes/domains.js';
import { extractNormalizedDkimPublicKeyBase64 } from '../dkim-service.js';
import {
  type InfraDnsConfig,
  buildMergedSpfRecord,
  evaluateSpfRecords,
  getInfraDnsConfig,
} from '../dns-verifier.js';
import { DNS_PROVIDER_REGISTRY } from './registry.js';
import {
  DnsProviderApiError,
  type ProviderDnsRecord,
  normalizeProviderFqdn,
  toRelativeHost,
} from './types.js';

export interface GenerateChangePlanInput {
  domain: DomainRecord;
  dkimKeys: StoredDkimKeyRecord[];
  connection: Pick<DnsProviderConnectionSummary, 'providerId' | 'environment'>;
  zone: DnsProviderZone;
  existingZoneRecords: ProviderDnsRecord[];
  autoApplyEnabled: boolean;
  infra?: InfraDnsConfig;
  resolvedHeloIps?: string[];
  /** Optional explicit user override to replace conflicting MX records; false by default for safety. */
  allowMxReplacement?: boolean;
}

function normalizeTxtForCompare(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function normalizeHostValue(raw: string): string {
  return normalizeProviderFqdn(raw);
}

/**
 * Generates an idempotent, non-destructive DNS Change Plan directly from FastConnect's
 * authoritative `buildRequiredDnsRecords()` output without hardcoding SPF/DKIM/DMARC/MX rules.
 */
export function buildSafeDnsChangePlan(input: GenerateChangePlanInput): DnsChangePlan {
  const domainFqdn = normalizeProviderFqdn(input.domain.domainName);
  const zoneFqdn = normalizeProviderFqdn(input.zone.zoneName);

  if (domainFqdn !== zoneFqdn) {
    throw new DnsProviderApiError({
      providerId: input.connection.providerId,
      code: 'ZONE_DOMAIN_MISMATCH',
      statusCode: 409,
      message: `Selected DNS zone "${input.zone.zoneName}" does not match domain "${input.domain.domainName}". Refusing to generate changes against a mismatched zone.`,
    });
  }

  const infra = input.infra ?? getInfraDnsConfig();
  const resolvedHeloIps = input.resolvedHeloIps ?? [];
  const requiredRecords: DnsRecordDescriptor[] = buildRequiredDnsRecords(
    input.domain,
    input.dkimKeys,
    infra,
    resolvedHeloIps
  );

  const providerEntry = DNS_PROVIDER_REGISTRY.find((p) => p.providerId === input.connection.providerId);
  const isCloudflare = input.connection.providerId === 'cloudflare';
  const autoApplyAllowed =
    input.connection.environment === 'sandbox' || input.autoApplyEnabled;

  let autoApplyBlockedReason: string | undefined;
  if (!autoApplyAllowed) {
    autoApplyBlockedReason =
      'Live provider writes are disabled by server safety gate (DNS_AUTO_APPLY_ENABLED=false). You can inspect the DNS plan and run manual setup or connect a sandbox account; enable DNS_AUTO_APPLY_ENABLED=true after sandbox verification.';
  } else if (providerEntry?.implementationStatus === 'planned') {
    autoApplyBlockedReason = `${providerEntry.displayName} adapter is planned and cannot apply live changes yet.`;
  }

  const items: DnsChangePlanItem[] = [];

  for (const reqRec of requiredRecords) {
    // 1. Skip platform-managed / infrastructure-level records (PTR, HTTPS web endpoint checks, etc.)
    if (
      reqRec.type === 'PTR' ||
      reqRec.type === 'HTTPS' ||
      reqRec.managedBy === 'platform' ||
      reqRec.section === 'sending_ip'
    ) {
      items.push({
        recordId: reqRec.id,
        recordType: 'TXT',
        hostname: reqRec.host,
        relativeHost: reqRec.relativeHost,
        currentValue: null,
        proposedValue: reqRec.value,
        ttl: reqRec.ttl,
        action: 'skip',
        reason: `${reqRec.purpose}: managed at infrastructure/platform level outside customer DNS zone.`,
      });
      continue;
    }

    const hostFqdn = normalizeProviderFqdn(reqRec.host);
    const relHost = toRelativeHost(hostFqdn, zoneFqdn);
    const recordType = reqRec.type;

    // Protect apex web hosting records (never write/alter apex A, AAAA, or CNAME).
    if (relHost === '@' && (recordType === 'A' || recordType === 'AAAA' || recordType === 'CNAME')) {
      items.push({
        recordId: reqRec.id,
        recordType,
        hostname: hostFqdn,
        relativeHost: relHost,
        currentValue: null,
        proposedValue: reqRec.value,
        ttl: reqRec.ttl,
        action: 'skip',
        reason: 'FastConnect never modifies apex web hosting A, AAAA, or CNAME records.',
      });
      continue;
    }

    const sameHostType = input.existingZoneRecords.filter(
      (r) => r.name === hostFqdn && r.type.toUpperCase() === recordType
    );

    // 2. Ownership Verification TXT
    if (reqRec.id === 'ownership') {
      const exactMatch = sameHostType.find(
        (r) => normalizeTxtForCompare(r.content) === normalizeTxtForCompare(reqRec.value)
      );
      if (exactMatch) {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: exactMatch.content,
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(exactMatch.id ? { existingRecordId: exactMatch.id } : {}),
          action: 'no_change',
          reason: 'Domain ownership verification token is already present.',
        });
      } else {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: sameHostType[0]?.content ?? null,
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          action: 'create',
          reason: 'Create FastConnect ownership verification TXT record without touching existing TXT records.',
        });
      }
      continue;
    }

    // 3. SPF (RFC 7208: max 1 SPF record per host, <= 10 DNS lookups, non-destructive merge)
    if (reqRec.id === 'spf') {
      const spfRecords = sameHostType.filter((r) => /^v=spf1(?:\s|$)/i.test(r.content.trim()));

      if (spfRecords.length > 1) {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: spfRecords.map((r) => r.content).join(' | '),
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          action: 'manual_required',
          reason: `Detected ${spfRecords.length} separate v=spf1 records on ${hostFqdn}. RFC 7208 forbids multiple SPF records; consolidate them manually before auto-updating.`,
          safetyNote: 'Multiple SPF records present — FastConnect refuses to delete customer TXT records automatically.',
        });
        continue;
      }

      if (spfRecords.length === 1) {
        const currentSpf = spfRecords[0]!;
        const spfEval = evaluateSpfRecords(domainFqdn, [currentSpf.content], infra, resolvedHeloIps);

        if (spfEval.errorCode === 'LIMIT_EXCEEDED' || spfEval.lookupCount > 10) {
          items.push({
            recordId: reqRec.id,
            recordType: 'TXT',
            hostname: hostFqdn,
            relativeHost: relHost,
            currentValue: currentSpf.content,
            proposedValue: currentSpf.content,
            ttl: reqRec.ttl,
            ...(currentSpf.id ? { existingRecordId: currentSpf.id } : {}),
            action: 'manual_required',
            reason: `Existing SPF already uses ${spfEval.lookupCount}/10 DNS lookups. Flatten unused includes manually to avoid RFC 7208 PermError.`,
          });
          continue;
        }

        if (spfEval.authorizesInfra) {
          items.push({
            recordId: reqRec.id,
            recordType: 'TXT',
            hostname: hostFqdn,
            relativeHost: relHost,
            currentValue: currentSpf.content,
            proposedValue: currentSpf.content,
            ttl: reqRec.ttl,
            ...(isCloudflare ? { proxied: false } : {}),
            ...(currentSpf.id ? { existingRecordId: currentSpf.id } : {}),
            action: 'no_change',
            reason: 'Existing SPF record already authorizes FastConnect sending infrastructure.',
          });
          continue;
        }

        const expectedToken = reqRec.value.replace(/^v=spf1\s+/i, '').replace(/\s+[~?-]all$/i, '').trim();
        const mergedSpf = spfEval.mergeSuggestion ?? buildMergedSpfRecord(currentSpf.content, expectedToken);
        const postMergeEval = evaluateSpfRecords(domainFqdn, [mergedSpf], infra, resolvedHeloIps);

        if (postMergeEval.lookupCount > 10) {
          items.push({
            recordId: reqRec.id,
            recordType: 'TXT',
            hostname: hostFqdn,
            relativeHost: relHost,
            currentValue: currentSpf.content,
            proposedValue: mergedSpf,
            ttl: reqRec.ttl,
            ...(currentSpf.id ? { existingRecordId: currentSpf.id } : {}),
            action: 'manual_required',
            reason: `Merging FastConnect SPF would reach ${postMergeEval.lookupCount} DNS lookups (exceeding RFC 7208 limit of 10). Consolidate existing SPF includes manually.`,
          });
          continue;
        }

        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: currentSpf.content,
          proposedValue: mergedSpf,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(currentSpf.id ? { existingRecordId: currentSpf.id } : {}),
          action: 'update',
          reason: 'Safely merge FastConnect SPF authorization into existing SPF record without overwriting other senders.',
          safetyNote: `Preserves existing SPF mechanisms (${postMergeEval.lookupCount}/10 lookups after merge).`,
        });
        continue;
      }

      items.push({
        recordId: reqRec.id,
        recordType: 'TXT',
        hostname: hostFqdn,
        relativeHost: relHost,
        currentValue: null,
        proposedValue: reqRec.value,
        ttl: reqRec.ttl,
        ...(isCloudflare ? { proxied: false } : {}),
        action: 'create',
        reason: 'Publish SPF TXT record for FastConnect outbound authorization.',
      });
      continue;
    }

    // 4. DKIM (touches ONLY FastConnect selector hostname; preserves all unrelated selectors)
    if (reqRec.id.startsWith('dkim')) {
      const expectedKey = extractNormalizedDkimPublicKeyBase64(reqRec.value);
      const matchingExisting = sameHostType.find((r) => {
        if (normalizeTxtForCompare(r.content) === normalizeTxtForCompare(reqRec.value)) return true;
        if (!expectedKey) return false;
        const obsKey = extractNormalizedDkimPublicKeyBase64(r.content);
        return Boolean(obsKey && obsKey === expectedKey);
      });

      if (matchingExisting) {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: matchingExisting.content,
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(matchingExisting.id ? { existingRecordId: matchingExisting.id } : {}),
          action: 'no_change',
          reason: 'DKIM public key at this selector is already present and matches FastConnect.',
        });
      } else if (sameHostType.length === 1) {
        const existing = sameHostType[0]!;
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: existing.content,
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(existing.id ? { existingRecordId: existing.id } : {}),
          action: 'update',
          reason: `Update existing TXT value on selector ${relHost} to match active FastConnect DKIM key.`,
          safetyNote: 'Only modifies this FastConnect selector; any unrelated DKIM selectors remain untouched.',
        });
      } else if (sameHostType.length > 1) {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: sameHostType.map((r) => r.content).join(' | '),
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          action: 'manual_required',
          reason: `Multiple TXT records exist at ${hostFqdn}; resolve duplicate DKIM selector records manually.`,
        });
      } else {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: null,
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          action: 'create',
          reason: `Publish FastConnect DKIM public key record (${relHost}).`,
        });
      }
      continue;
    }

    // 5. DMARC (never silently downgrade/overwrite existing DMARC policy)
    if (reqRec.id === 'dmarc') {
      const existingDmarcs = sameHostType.filter((r) => /^v=DMARC1\b/i.test(r.content.trim()));
      if (existingDmarcs.length > 1) {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: existingDmarcs.map((r) => r.content).join(' | '),
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          action: 'manual_required',
          reason: 'Multiple DMARC TXT records detected at _dmarc; consolidate into a single record manually.',
        });
      } else if (existingDmarcs.length === 1) {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: existingDmarcs[0]!.content,
          proposedValue: existingDmarcs[0]!.content,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(existingDmarcs[0]!.id ? { existingRecordId: existingDmarcs[0]!.id } : {}),
          action: 'no_change',
          reason: 'Existing DMARC policy found; FastConnect preserves customer DMARC policy rather than silently changing enforcement.',
          safetyNote: 'Preserving existing DMARC record.',
        });
      } else {
        items.push({
          recordId: reqRec.id,
          recordType: 'TXT',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: null,
          proposedValue: reqRec.value,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          action: 'create',
          reason: 'Publish baseline DMARC policy record.',
        });
      }
      continue;
    }

    // 6. MX (Inbound hosting — block automatic replacement if conflicting external MX exists unless approved)
    if (reqRec.id === 'mx') {
      const targetMxHost = normalizeHostValue(reqRec.value.replace(/^\d+\s+/, ''));
      const priorityMatch = /^(\d+)\s+/.exec(reqRec.value.trim());
      const priority = reqRec.priority ?? (priorityMatch ? Number(priorityMatch[1]) : 10);

      const hasFastConnectMx = sameHostType.some((r) => normalizeHostValue(r.content) === targetMxHost);
      const externalMx = sameHostType.filter((r) => normalizeHostValue(r.content) !== targetMxHost);

      if (hasFastConnectMx && externalMx.length === 0) {
        items.push({
          recordId: reqRec.id,
          recordType: 'MX',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: sameHostType.map((r) => `${r.priority ?? 10} ${r.content}`).join(', '),
          proposedValue: targetMxHost,
          priority,
          ttl: reqRec.ttl,
          ...(sameHostType[0]?.id ? { existingRecordId: sameHostType[0].id } : {}),
          action: 'no_change',
          reason: 'Inbound MX record already points to FastConnect mail server.',
        });
      } else if (externalMx.length > 0 && !input.allowMxReplacement) {
        items.push({
          recordId: reqRec.id,
          recordType: 'MX',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: sameHostType.map((r) => `${r.priority ?? 10} ${r.content}`).join(', '),
          proposedValue: targetMxHost,
          priority,
          ttl: reqRec.ttl,
          action: 'manual_required',
          reason: `Conflicting active MX records exist (${externalMx.map((m) => m.content).join(', ')}). Replacing MX automatically could disrupt existing inbound mailboxes.`,
          safetyNote: 'Blocked conflicting MX overwrite; switch MX manually or confirm explicit MX replacement.',
        });
      } else {
        items.push({
          recordId: reqRec.id,
          recordType: 'MX',
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: sameHostType[0] ? `${sameHostType[0].priority ?? 10} ${sameHostType[0].content}` : null,
          proposedValue: targetMxHost,
          priority,
          ttl: reqRec.ttl,
          action: 'create',
          reason: 'Configure FastConnect MX record for hosted inbound email delivery.',
        });
      }
      continue;
    }

    // 7. Generic Subdomain Records (Custom Return-Path CNAME, Custom Tracking CNAME, MTA-STS, TLS-RPT, BIMI)
    if (recordType === 'CNAME' || recordType === 'TXT' || recordType === 'A' || recordType === 'AAAA' || recordType === 'MX') {
      const normalizedProposed =
        recordType === 'CNAME' || recordType === 'MX'
          ? normalizeHostValue(reqRec.value)
          : normalizeTxtForCompare(reqRec.value);

      const exactMatch = sameHostType.find((r) => {
        const obs =
          recordType === 'CNAME' || recordType === 'MX'
            ? normalizeHostValue(r.content)
            : normalizeTxtForCompare(r.content);
        const cfProxyMismatch = isCloudflare && r.proxied === true;
        return obs === normalizedProposed && !cfProxyMismatch;
      });

      if (exactMatch) {
        items.push({
          recordId: reqRec.id,
          recordType,
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: exactMatch.content,
          proposedValue: normalizedProposed,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(exactMatch.id ? { existingRecordId: exactMatch.id } : {}),
          action: 'no_change',
          reason: `${reqRec.purpose} matches expected DNS configuration.`,
        });
      } else if (sameHostType.length === 1) {
        const existing = sameHostType[0]!;
        const proxyFixOnly =
          isCloudflare &&
          existing.proxied === true &&
          (recordType === 'CNAME'
            ? normalizeHostValue(existing.content) === normalizedProposed
            : normalizeTxtForCompare(existing.content) === normalizedProposed);

        items.push({
          recordId: reqRec.id,
          recordType,
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: existing.content,
          proposedValue: normalizedProposed,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          ...(existing.id ? { existingRecordId: existing.id } : {}),
          action: 'update',
          reason: proxyFixOnly
            ? `Disable Cloudflare proxy (DNS-only required) on ${hostFqdn}.`
            : `Update ${recordType} record at ${hostFqdn} for ${reqRec.purpose}.`,
        });
      } else {
        items.push({
          recordId: reqRec.id,
          recordType,
          hostname: hostFqdn,
          relativeHost: relHost,
          currentValue: null,
          proposedValue: normalizedProposed,
          ttl: reqRec.ttl,
          ...(isCloudflare ? { proxied: false } : {}),
          action: 'create',
          reason: `Create ${recordType} record at ${hostFqdn} (${reqRec.purpose}).`,
        });
      }
    }
  }

  return {
    domainId: input.domain.id,
    domainName: input.domain.domainName,
    providerId: input.connection.providerId,
    zoneId: input.zone.zoneId,
    zoneName: input.zone.zoneName,
    generatedAt: new Date().toISOString(),
    autoApplyAllowed: autoApplyAllowed && providerEntry?.implementationStatus !== 'planned',
    ...(autoApplyBlockedReason ? { autoApplyBlockedReason } : {}),
    items,
  };
}
