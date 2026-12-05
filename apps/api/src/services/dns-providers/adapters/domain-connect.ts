import type { DnsRecordDescriptor } from '@mail/shared-types';
import type { DnsLookupAdapter } from '../../dns-verifier.js';
import { discoverDomainConnect } from '../ns-detector.js';

export interface DomainConnectTemplateFlow {
  supported: boolean;
  providerDomain: string | null;
  consentApplyUrl: string | null;
  notice: string;
}

/**
 * Generates a standardized Domain Connect template consent URL when a customer's DNS host
 * publishes `_domainconnect.<domain>` (for example GoDaddy, IONOS, Cloudflare/Domain Connect).
 * FastConnect never assumes Domain Connect availability; provider API adapters remain primary.
 */
export async function buildDomainConnectConsentFlow(params: {
  domainName: string;
  requiredRecords: DnsRecordDescriptor[];
  redirectUri?: string;
  dnsAdapter: DnsLookupAdapter;
}): Promise<DomainConnectTemplateFlow> {
  const discovery = await discoverDomainConnect(params.domainName, params.dnsAdapter);
  if (!discovery.supported || !discovery.providerDomain) {
    return {
      supported: false,
      providerDomain: null,
      consentApplyUrl: null,
      notice:
        'This domain does not advertise a _domainconnect discovery endpoint. Connect a provider API adapter directly or apply records manually.',
    };
  }

  const spf = params.requiredRecords.find((r) => r.id === 'spf');
  const dkim = params.requiredRecords.find((r) => r.id.startsWith('dkim'));
  const verify = params.requiredRecords.find((r) => r.id === 'ownership');

  const query = new URLSearchParams({
    domain: params.domainName,
    ...(verify ? { verifyToken: verify.value } : {}),
    ...(spf ? { spfInclude: spf.value } : {}),
    ...(dkim ? { dkimHost: dkim.relativeHost, dkimValue: dkim.value } : {}),
    ...(params.redirectUri ? { redirect_uri: params.redirectUri } : {}),
  });

  const baseApplyUrl = `https://${discovery.providerDomain}/v2/domainTemplates/providers/fastconnect.in/services/email-auth/apply`;

  return {
    supported: true,
    providerDomain: discovery.providerDomain,
    consentApplyUrl: `${baseApplyUrl}?${query.toString()}`,
    notice:
      'Review the proposed DNS changes in your provider consent screen. After approving, click Verify Public DNS in FastConnect.',
  };
}
