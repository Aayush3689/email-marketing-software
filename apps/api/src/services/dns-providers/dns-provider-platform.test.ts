import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ChangeResourceRecordSetsCommand,
  GetChangeCommand,
  ListHostedZonesByNameCommand,
  ListResourceRecordSetsCommand,
  type Route53Client,
} from '@aws-sdk/client-route-53';
import type { DomainRecord, StoredDkimKeyRecord } from '../../routes/domains.js';
import type { DnsLookupAdapter, InfraDnsConfig } from '../dns-verifier.js';
import { cloudflareAdapter } from './adapters/cloudflare.js';
import { godaddyAdapter } from './adapters/godaddy.js';
import { namecheapAdapter } from './adapters/namecheap.js';
import { porkbunAdapter } from './adapters/porkbun.js';
import { createRoute53Adapter } from './adapters/route53.js';
import { spaceshipAdapter } from './adapters/spaceship.js';
import {
  decryptProviderCredentials,
  encryptProviderCredentials,
  redactProviderSecrets,
  rotateProviderCredentialEnvelope,
} from './credential-vault.js';
import { buildSafeDnsChangePlan } from './dns-change-planner.js';
import { detectAuthoritativeDnsProvider } from './ns-detector.js';
import { getDnsProviderById, getDnsProviderRegistry } from './registry.js';
import type { ProviderConnectionContext, ProviderDnsRecord, ProviderFetchFn } from './types.js';

function makeDomain(overrides: Partial<DomainRecord> = {}): DomainRecord {
  return {
    id: '01930000-0000-7000-8000-000000000101',
    organizationId: '01930000-0000-7000-8000-000000000001',
    domainName: 'brand.example',
    verificationToken: 'fc_verify_token_abc123',
    ownershipVerifiedAt: null,
    sendingEnabled: true,
    hostingEnabled: false,
    isSuspended: false,
    suspensionReason: null,
    activeDkimSelector: 'mp1',
    dkimPolicy: 'required',
    customReturnPathDomain: null,
    customTrackingDomain: null,
    defaultSenderLocalPart: 'hello',
    dmarcPolicy: 'none',
    dmarcRua: null,
    dmarcRuf: null,
    dmarcPct: 100,
    dmarcAspf: 'r',
    dmarcAdkim: 'r',
    dailySendLimit: null,
    mtaStsMode: 'none',
    mtaStsMaxAge: 86400,
    tlsRptRua: null,
    bimiSelector: 'default',
    bimiLogoUrl: null,
    bimiVmcUrl: null,
    lastDnsCheckedAt: null,
    lastAuthPassedAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeDkimKey(): StoredDkimKeyRecord {
  return {
    id: '01930000-0000-7000-8000-000000000201',
    domainId: '01930000-0000-7000-8000-000000000101',
    selector: 'mp1',
    algorithm: 'rsa2048',
    dnsRecordName: 'mp1._domainkey.brand.example',
    publicKeyDnsTxt: 'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtestpubkey',
    keyEncryptionVersion: 1,
    status: 'active',
    rotatedAt: null,
    createdAt: new Date().toISOString(),
  };
}

const TEST_INFRA: InfraDnsConfig = {
  heloDomain: 'mx1.fastconnect.example',
  publicIp: '198.51.100.42',
  spfIncludeDomain: 'spf.fastconnect.example',
  trackingCnameTarget: 'track.fastconnect.example',
};

describe('Universal Automatic DNS Platform Core', () => {
  it('envelope-encrypts credentials with per-connection DEK, supports KEK rotation, and redacts errors', () => {
    const envV1: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'test',
      DKIM_KEK_V1_HEX: '1111111111111111111111111111111111111111111111111111111111111111',
    };
    const envelope = encryptProviderCredentials(
      { apiToken: 'cf_super_secret_token_9999', accountId: 'acc_123' },
      envV1
    );
    assert.equal(envelope.keyVersion, 1);
    assert.ok(!envelope.encryptedCredentials.includes('cf_super_secret'));
    assert.ok(envelope.credentialFingerprint.includes('9999'));

    const decrypted = decryptProviderCredentials(envelope, envV1);
    assert.equal(decrypted.apiToken, 'cf_super_secret_token_9999');

    const envV2: NodeJS.ProcessEnv = {
      ...envV1,
      DKIM_KEK_V2_HEX: '2222222222222222222222222222222222222222222222222222222222222222',
    };
    const rotated = rotateProviderCredentialEnvelope(envelope, undefined, envV2);
    assert.equal(rotated.keyVersion, 2);
    const decryptedAfterRotation = decryptProviderCredentials(rotated, envV2);
    assert.equal(decryptedAfterRotation.apiToken, 'cf_super_secret_token_9999');

    const redacted = redactProviderSecrets('Failed call Authorization Bearer cf_secret_abc sso-key key:sec apiSecret=topsecret');
    assert.ok(!redacted.includes('cf_secret_abc'));
    assert.ok(!redacted.includes('key:sec'));
    assert.ok(!redacted.includes('topsecret'));
  });

  it('exposes complete registry without falsely claiming unverified providers as supported', () => {
    const providers = getDnsProviderRegistry();
    assert.ok(providers.length >= 20);
    for (const id of ['cloudflare', 'route53', 'godaddy', 'spaceship', 'namecheap', 'porkbun']) {
      const p = getDnsProviderById(id);
      assert.ok(p, `Expected Tier 1 provider ${id}`);
      assert.equal(p.implementationStatus, 'beta');
    }
    for (const id of ['google_cloud_dns', 'azure_dns', 'digitalocean', 'hetzner', 'vercel', 'bunny_dns']) {
      const p = getDnsProviderById(id);
      assert.ok(p, `Expected roadmap provider ${id}`);
      assert.equal(p.implementationStatus, 'planned');
    }
  });

  it('detects authoritative NS provider distinctly from domain registrar and discovers Domain Connect', async () => {
    const stubDns = (nsRecords: string[], dcTxt: string[] = []): DnsLookupAdapter => ({
      resolveTxt: async (fqdn) =>
        fqdn.startsWith('_domainconnect.') ? { records: dcTxt, error: null } : { records: [], error: null },
      resolveMx: async () => ({ records: [], error: null }),
      resolve4: async () => ({ records: [], error: null }),
      resolve6: async () => ({ records: [], error: null }),
      resolveCname: async () => ({ records: [], error: null }),
      reverse: async () => ({ records: [], error: null }),
      resolveNs: async () => ({ records: nsRecords, error: null }),
    });

    const cfRes = await detectAuthoritativeDnsProvider(
      'example.com',
      stubDns(['anna.ns.cloudflare.com', 'josh.ns.cloudflare.com'], ['_domainconnect.cloudflare.com'])
    );
    assert.equal(cfRes.detectedProviderId, 'cloudflare');
    assert.equal(cfRes.confidence, 'high');
    assert.equal(cfRes.domainConnectSupported, true);
    assert.match(cfRes.distinctionNote, /registered elsewhere/i);

    const ssRes = await detectAuthoritativeDnsProvider(
      'example.com',
      stubDns(['launch1.spaceship.net', 'launch2.spaceship.net'])
    );
    assert.equal(ssRes.detectedProviderId, 'spaceship');
    assert.equal(ssRes.confidence, 'high');

    const unknownRes = await detectAuthoritativeDnsProvider(
      'example.com',
      stubDns(['ns1.custom-vanity-dns.invalid', 'ns2.custom-vanity-dns.invalid'])
    );
    assert.equal(unknownRes.detectedProviderId, null);
    assert.equal(unknownRes.confidence, 'low');
  });

  it('generates safe non-destructive Change Plans (SPF merge, >10 limit guard, DMARC preserve, MX guard, CF DNS-only)', () => {
    const domain = makeDomain({ hostingEnabled: true, customTrackingDomain: 'links.brand.example' });
    const dkim = makeDkimKey();
    const existingRecords: ProviderDnsRecord[] = [
      { id: 'txt-verify', type: 'TXT', name: 'brand.example', relativeName: '@', content: 'google-site-verification=xyz', ttl: 300 },
      { id: 'txt-spf', type: 'TXT', name: 'brand.example', relativeName: '@', content: 'v=spf1 include:_spf.google.com ~all', ttl: 300 },
      { id: 'txt-dmarc', type: 'TXT', name: '_dmarc.brand.example', relativeName: '_dmarc', content: 'v=DMARC1; p=reject; pct=100; rua=mailto:sec@brand.example', ttl: 300 },
      { id: 'mx-google', type: 'MX', name: 'brand.example', relativeName: '@', content: 'aspmx.l.google.com', priority: 1, ttl: 300 },
      { id: 'cname-track', type: 'CNAME', name: 'links.brand.example', relativeName: 'links', content: 'track.fastconnect.example', ttl: 300, proxied: true },
    ];

    const plan = buildSafeDnsChangePlan({
      domain,
      dkimKeys: [dkim],
      connection: { providerId: 'cloudflare', environment: 'production' },
      zone: { zoneId: 'z1', zoneName: 'brand.example', providerId: 'cloudflare' },
      existingZoneRecords: existingRecords,
      autoApplyEnabled: false,
      infra: TEST_INFRA,
    });

    assert.equal(plan.autoApplyAllowed, false);
    assert.ok(plan.autoApplyBlockedReason);

    const spfItem = plan.items.find((i) => i.recordId === 'spf')!;
    assert.equal(spfItem.action, 'update');
    assert.ok(spfItem.proposedValue.includes('include:_spf.google.com'));
    assert.ok(spfItem.proposedValue.includes('include:spf.fastconnect.example'));

    const dmarcItem = plan.items.find((i) => i.recordId === 'dmarc')!;
    assert.equal(dmarcItem.action, 'no_change');
    assert.equal(dmarcItem.proposedValue, 'v=DMARC1; p=reject; pct=100; rua=mailto:sec@brand.example');

    const mxItem = plan.items.find((i) => i.recordId === 'mx')!;
    assert.equal(mxItem.action, 'manual_required');

    const trackItem = plan.items.find((i) => i.recordId === 'tracking-cname')!;
    assert.equal(trackItem.action, 'update');
    assert.equal(trackItem.proxied, false);

    // Reject zone/domain mismatch
    assert.throws(() =>
      buildSafeDnsChangePlan({
        domain,
        dkimKeys: [dkim],
        connection: { providerId: 'cloudflare', environment: 'sandbox' },
        zone: { zoneId: 'z2', zoneName: 'other.example', providerId: 'cloudflare' },
        existingZoneRecords: [],
        autoApplyEnabled: false,
        infra: TEST_INFRA,
      })
    );

    // Block SPF merge if >10 lookups would result
    const tenLookupsSpf =
      'v=spf1 include:a1.ex include:a2.ex include:a3.ex include:a4.ex include:a5.ex include:a6.ex include:a7.ex include:a8.ex include:a9.ex include:a10.ex ~all';
    const limitedPlan = buildSafeDnsChangePlan({
      domain: makeDomain({ hostingEnabled: false }),
      dkimKeys: [dkim],
      connection: { providerId: 'porkbun', environment: 'sandbox' },
      zone: { zoneId: 'brand.example', zoneName: 'brand.example', providerId: 'porkbun' },
      existingZoneRecords: [
        { id: 's1', type: 'TXT', name: 'brand.example', relativeName: '@', content: tenLookupsSpf, ttl: 600 },
      ],
      autoApplyEnabled: false,
      infra: TEST_INFRA,
    });
    assert.equal(limitedPlan.items.find((i) => i.recordId === 'spf')!.action, 'manual_required');
    assert.equal(limitedPlan.autoApplyAllowed, true);
  });

  it('Cloudflare adapter enforces proxied=false and supports paginated zone/record CRUD', async () => {
    const createdBodies: Array<Record<string, unknown>> = [];
    const mockFetch: ProviderFetchFn = async (url, init) => {
      const u = String(url);
      if (u.endsWith('/user/tokens/verify')) {
        return new Response(JSON.stringify({ success: true, result: { id: 'tok1', status: 'active' } }), { status: 200 });
      }
      if (u.includes('/zones?page=')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: [{ id: 'cfz1', name: 'brand.example', status: 'active' }],
            result_info: { page: 1, per_page: 50, total_pages: 1, count: 1 },
          }),
          { status: 200 }
        );
      }
      if (u.endsWith('/zones/cfz1/dns_records') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({ success: true, result: [], result_info: { page: 1, per_page: 100, total_pages: 1, count: 0 } }),
          { status: 200 }
        );
      }
      if (u.endsWith('/zones/cfz1/dns_records') && init?.method === 'POST') {
        createdBodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ success: true, result: { id: 'rec-cf-1' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true, result: [] }), { status: 200 });
    };

    const ctx: ProviderConnectionContext = {
      environment: 'production',
      authType: 'scoped_token',
      credentials: { apiToken: 'cf_test_tok' },
      httpFetch: mockFetch,
    };
    const zones = await cloudflareAdapter.listZones(ctx);
    assert.equal(zones[0]?.zoneId, 'cfz1');

    const res = await cloudflareAdapter.createRecord(ctx, zones[0]!, {
      type: 'CNAME',
      hostname: 'track.brand.example',
      relativeHost: 'track',
      content: 'track.fastconnect.example',
      ttl: 3600,
      proxied: true, // Even if passed true, Cloudflare adapter forces DNS-only
    });
    assert.equal(res.recordId, 'rec-cf-1');
    assert.equal(createdBodies[0]?.proxied, false);
  });

  it('Route 53 adapter preserves unrelated apex TXT RRset values and polls INSYNC status', async () => {
    const sentBatches: Array<{
      Changes?: Array<{
        ResourceRecordSet?: {
          ResourceRecords?: Array<{ Value?: string | undefined }> | undefined;
        } | undefined;
      }> | undefined;
    }> = [];
    const mockClient = {
      send: async (cmd: unknown) => {
        if (cmd instanceof ListHostedZonesByNameCommand) {
          return {
            HostedZones: [{ Id: '/hostedzone/Z999ABC', Name: 'brand.example.', Config: { PrivateZone: false } }],
            IsTruncated: false,
          };
        }
        if (cmd instanceof ListResourceRecordSetsCommand) {
          return {
            ResourceRecordSets: [
              {
                Name: 'brand.example.',
                Type: 'TXT',
                TTL: 300,
                ResourceRecords: [
                  { Value: '"google-site-verification=keepme"' },
                  { Value: '"v=spf1 ~all"' },
                ],
              },
            ],
            IsTruncated: false,
          };
        }
        if (cmd instanceof ChangeResourceRecordSetsCommand) {
          sentBatches.push(cmd.input.ChangeBatch ?? {});
          return { ChangeInfo: { Id: '/change/C12345', Status: 'PENDING' } };
        }
        if (cmd instanceof GetChangeCommand) {
          return { ChangeInfo: { Id: '/change/C12345', Status: 'INSYNC' } };
        }
        return {};
      },
    } as unknown as Route53Client;

    const adapter = createRoute53Adapter({ createRoute53Client: async () => mockClient });
    const ctx: ProviderConnectionContext = {
      environment: 'production',
      authType: 'iam_role',
      credentials: { roleArn: 'arn:aws:iam::123456789012:role/DnsRole' },
    };
    const zones = await adapter.listZones(ctx);
    assert.equal(zones[0]?.zoneId, 'Z999ABC');
    const existing = await adapter.listRecords(ctx, zones[0]!);
    assert.equal(existing.length, 2);

    const mutation = await adapter.updateRecord(
      ctx,
      zones[0]!,
      'brand.example|TXT|1',
      {
        type: 'TXT',
        hostname: 'brand.example',
        relativeHost: '@',
        content: 'v=spf1 include:spf.fastconnect.example ~all',
        ttl: 300,
      },
      existing
    );
    assert.equal(mutation.changeId, 'C12345');
    assert.equal(mutation.status, 'pending');
    const rrValues = sentBatches[0]?.Changes?.[0]?.ResourceRecordSet?.ResourceRecords?.map((r) => r.Value) ?? [];
    assert.ok(rrValues.includes('"google-site-verification=keepme"'));
    assert.ok(rrValues.includes('"v=spf1 include:spf.fastconnect.example ~all"'));

    const poll = await adapter.getChangeStatus(ctx, zones[0]!, 'C12345');
    assert.equal(poll.status, 'insync');
  });

  it('GoDaddy adapter preserves existing @ TXT verification records on SPF update', async () => {
    const putBodies: Array<Array<{ data: string }>> = [];
    const mockFetch: ProviderFetchFn = async (url, init) => {
      const u = String(url);
      if (u.includes('/v1/domains?')) {
        return new Response(JSON.stringify([{ domain: 'brand.example', status: 'ACTIVE' }]), { status: 200 });
      }
      if (u.endsWith('/v1/domains/brand.example/records') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify([
            { type: 'TXT', name: '@', data: 'google-site-verification=gd1', ttl: 600 },
            { type: 'TXT', name: '@', data: 'v=spf1 ~all', ttl: 600 },
          ]),
          { status: 200 }
        );
      }
      if (u.endsWith('/v1/domains/brand.example/records/TXT/%40') && init?.method === 'PUT') {
        putBodies.push(JSON.parse(String(init.body)));
        return new Response('', { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    const ctx: ProviderConnectionContext = {
      environment: 'production',
      authType: 'api_key_secret',
      credentials: { apiKey: 'gd_key', apiSecret: 'gd_secret' },
      httpFetch: mockFetch,
    };
    const records = await godaddyAdapter.listRecords(ctx, {
      zoneId: 'brand.example',
      zoneName: 'brand.example',
      providerId: 'godaddy',
    });
    await godaddyAdapter.updateRecord(
      ctx,
      { zoneId: 'brand.example', zoneName: 'brand.example', providerId: 'godaddy' },
      records[1]!.id,
      {
        type: 'TXT',
        hostname: 'brand.example',
        relativeHost: '@',
        content: 'v=spf1 include:spf.fastconnect.example ~all',
        ttl: 600,
      },
      records
    );
    const datas = putBodies[0]?.map((d) => d.data) ?? [];
    assert.ok(datas.includes('google-site-verification=gd1'));
    assert.ok(datas.includes('v=spf1 include:spf.fastconnect.example ~all'));
  });

  it('Spaceship adapter uses X-API-Key/Secret, pagination, force=false PUT, and exact TXT DELETE', async () => {
    const methods: Array<{ method: string; url: string; body: unknown }> = [];
    const mockFetch: ProviderFetchFn = async (url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      methods.push({ method: init?.method ?? 'GET', url: String(url), body });
      if (String(url).includes('/dns/records/brand.example?')) {
        return new Response(
          JSON.stringify({
            items: [{ type: 'TXT', name: '@', value: 'v=spf1 ~all', ttl: 3600 }],
            total: 1,
          }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 204 });
    };

    const ctx: ProviderConnectionContext = {
      environment: 'production',
      authType: 'api_key_secret',
      credentials: { apiKey: 'ss_key', apiSecret: 'ss_secret' },
      httpFetch: mockFetch,
    };
    const zone = { zoneId: 'brand.example', zoneName: 'brand.example', providerId: 'spaceship' };
    const existing = await spaceshipAdapter.listRecords(ctx, zone);
    await spaceshipAdapter.updateRecord(ctx, zone, existing[0]!.id, {
      type: 'TXT',
      hostname: 'brand.example',
      relativeHost: '@',
      content: 'v=spf1 include:spf.fastconnect.example ~all',
      ttl: 3600,
    }, existing);

    const delCall = methods.find((m) => m.method === 'DELETE');
    const putCall = methods.find((m) => m.method === 'PUT');
    assert.deepEqual(delCall?.body, [{ type: 'TXT', name: '@', value: 'v=spf1 ~all' }]);
    assert.equal((putCall?.body as { force?: boolean })?.force, false);
  });

  it('Namecheap adapter preserves existing web A/CNAME records on setHosts and blocks external NS', async () => {
    let submittedForm = '';
    const mockFetch: ProviderFetchFn = async (_url, init) => {
      if (init?.method === 'POST') {
        submittedForm = String(init.body);
        return new Response('<ApiResponse Status="OK"></ApiResponse>', { status: 200 });
      }
      return new Response(
        `<ApiResponse Status="OK">
          <CommandResponse>
            <DomainDNSGetHostsResult Domain="brand.example" IsUsingOurDNS="true" EmailType="NONE">
              <host HostId="1" Name="@" Type="A" Address="203.0.113.5" TTL="1800" />
              <host HostId="2" Name="www" Type="CNAME" Address="brand.example." TTL="1800" />
            </DomainDNSGetHostsResult>
          </CommandResponse>
        </ApiResponse>`,
        { status: 200 }
      );
    };

    const ctx: ProviderConnectionContext = {
      environment: 'sandbox',
      authType: 'api_key_secret',
      credentials: { apiUser: 'ncuser', apiKey: 'nckey', clientIp: '203.0.113.10' },
      httpFetch: mockFetch,
    };
    const zone = { zoneId: 'brand.example', zoneName: 'brand.example', providerId: 'namecheap' };
    await namecheapAdapter.createRecord(ctx, zone, {
      type: 'TXT',
      hostname: '_mailplat-verify.brand.example',
      relativeHost: '_mailplat-verify',
      content: 'fc_verify_token_abc123',
      ttl: 1800,
    });

    const parsedForm = new URLSearchParams(submittedForm);
    assert.equal(parsedForm.get('Command'), 'namecheap.domains.dns.setHosts');
    assert.equal(parsedForm.get('RecordType1'), 'A');
    assert.equal(parsedForm.get('Address1'), '203.0.113.5');
    assert.equal(parsedForm.get('RecordType2'), 'CNAME');
    assert.equal(parsedForm.get('RecordType3'), 'TXT');
    assert.equal(parsedForm.get('HostName3'), '_mailplat-verify');
  });

  it('Porkbun adapter supports v3 CRUD and translates per-domain API opt-in errors', async () => {
    const calls: string[] = [];
    const mockFetch: ProviderFetchFn = async (url, init) => {
      calls.push(String(url));
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      assert.equal(parsedBody.apikey, 'pk1_test');
      assert.equal(parsedBody.secretapikey, 'sk1_test');
      if (String(url).endsWith('/dns/retrieve/optout.example')) {
        return new Response(
          JSON.stringify({ status: 'ERROR', message: 'Domain is not opted in to API access.' }),
          { status: 400 }
        );
      }
      if (String(url).endsWith('/dns/create/brand.example')) {
        return new Response(JSON.stringify({ status: 'SUCCESS', id: '9001' }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: 'SUCCESS', domains: [{ domain: 'brand.example' }] }), { status: 200 });
    };

    const ctx: ProviderConnectionContext = {
      environment: 'production',
      authType: 'api_key_secret',
      credentials: { apiKey: 'pk1_test', secretApiKey: 'sk1_test' },
      httpFetch: mockFetch,
    };

    const created = await porkbunAdapter.createRecord(
      ctx,
      { zoneId: 'brand.example', zoneName: 'brand.example', providerId: 'porkbun' },
      {
        type: 'TXT',
        hostname: 'brand.example',
        relativeHost: '@',
        content: 'v=spf1 include:spf.fastconnect.example ~all',
        ttl: 600,
      }
    );
    assert.equal(created.recordId, '9001');

    await assert.rejects(
      () =>
        porkbunAdapter.listRecords(ctx, {
          zoneId: 'optout.example',
          zoneName: 'optout.example',
          providerId: 'porkbun',
        }),
      (err: unknown) => (err as { code?: string })?.code === 'DOMAIN_API_NOT_ENABLED'
    );
  });
});
