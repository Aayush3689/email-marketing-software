import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app.js';
import { StructuredLogger } from '../logger.js';
import { hashOAuthState } from '../services/dns-providers/oauth-service.js';
import type { ProviderFetchFn } from '../services/dns-providers/types.js';
import type { DnsLookupAdapter, MxRecordValue } from '../services/dns-verifier.js';
import { InMemoryDnsProviderStore } from '../stores/dns-provider-store.js';
import { InMemoryAnalyticsStore } from './analytics.js';
import { InMemoryAuthStore } from './auth.js';
import { InMemoryMarketingStore } from './campaigns.js';
import { InMemoryCredentialsStore } from './credentials.js';
import { InMemoryDomainStore } from './domains.js';
import { InMemoryMailboxStore } from './mailboxes.js';
import { InMemoryWebhookStore } from './webhooks.js';

interface SimZone {
  cfRecords: Array<{ id: string; type: string; name: string; content: string; ttl: number; proxied?: boolean }>;
  publicTxt: Map<string, string[]>;
  publicNs: Map<string, string[]>;
  publicMx: Map<string, MxRecordValue[]>;
  publicA: Map<string, string[]>;
  capturedOAuthBodies: string[];
}

describe('Automatic DNS Provider API, OAuth PKCE & Security Controls', () => {
  const logger = new StructuredLogger('dns-providers-test');
  const authStore = new InMemoryAuthStore();
  const domainStore = new InMemoryDomainStore();
  const dnsProviderStore = new InMemoryDnsProviderStore();
  const prevCfClientId = process.env.CLOUDFLARE_OAUTH_CLIENT_ID;
  const prevCfClientSecret = process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET;

  const sim: SimZone = {
    cfRecords: [
      {
        id: 'cf-spf-1',
        type: 'TXT',
        name: 'autoflow.example',
        content: 'v=spf1 include:_spf.existing.example ~all',
        ttl: 300,
      },
    ],
    publicTxt: new Map(),
    publicNs: new Map([['autoflow.example', ['anna.ns.cloudflare.com', 'josh.ns.cloudflare.com']]]),
    publicMx: new Map(),
    publicA: new Map([['mx1.mailplat.local', ['198.51.100.10']]]),
    capturedOAuthBodies: [],
  };

  const mockDnsAdapter: DnsLookupAdapter = {
    resolveTxt: async (fqdn) => ({ records: sim.publicTxt.get(fqdn.toLowerCase()) ?? [], error: null }),
    resolveTxtAt: async (_ip, fqdn) => ({ records: sim.publicTxt.get(fqdn.toLowerCase()) ?? [], error: null }),
    resolveMx: async (fqdn) => ({ records: sim.publicMx.get(fqdn.toLowerCase()) ?? [], error: null }),
    resolve4: async (fqdn) => ({ records: sim.publicA.get(fqdn.toLowerCase()) ?? [], error: null }),
    resolve6: async () => ({ records: [], error: null }),
    resolveCname: async () => ({ records: [], error: null }),
    reverse: async () => ({ records: [], error: null }),
    resolveNs: async (fqdn) => ({ records: sim.publicNs.get(fqdn.toLowerCase()) ?? [], error: null }),
  };

  const mockProviderFetch: ProviderFetchFn = async (url, init) => {
    const u = String(url);
    const authHeader = String((init?.headers as Record<string, string> | undefined)?.Authorization ?? '');

    if (u === 'https://dash.cloudflare.com/oauth2/token') {
      const bodyStr = String(init?.body ?? '');
      sim.capturedOAuthBodies.push(bodyStr);
      const form = new URLSearchParams(bodyStr);
      if (form.get('grant_type') === 'refresh_token') {
        return new Response(
          JSON.stringify({
            access_token: 'cf_oauth_refreshed_access_token_888',
            refresh_token: 'cf_oauth_refreshed_refresh_token_999',
            expires_in: 3600,
            scope: 'zone:read dns_records:edit offline_access',
          }),
          { status: 200 }
        );
      }
      if (form.get('code') === 'good-oauth-code' && form.get('code_verifier')) {
        return new Response(
          JSON.stringify({
            access_token: 'cf_oauth_initial_access_token_777',
            refresh_token: 'cf_oauth_initial_refresh_token_666',
            expires_in: 3600,
            scope: 'zone:read dns_records:edit offline_access',
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid code' }), {
        status: 400,
      });
    }

    if (authHeader.includes('cf_bad_secret')) {
      return new Response(
        JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Invalid API Token' }], result: null }),
        { status: 401 }
      );
    }
    if (authHeader.includes('cf_insufficient_perms')) {
      return new Response(
        JSON.stringify({ success: false, errors: [{ code: 9109, message: 'Unauthorized to access requested resource' }], result: null }),
        { status: 403 }
      );
    }

    if (u.endsWith('/user/tokens/verify')) {
      return new Response(JSON.stringify({ success: true, result: { id: 'tok', status: 'active' } }), { status: 200 });
    }
    if (u.includes('/zones?page=') || u.includes('/zones?name=')) {
      return new Response(
        JSON.stringify({
          success: true,
          result: [{ id: 'cf-zone-1', name: 'autoflow.example', status: 'active' }],
          result_info: { page: 1, per_page: 50, total_pages: 1, count: 1 },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/zones/cf-zone-1/dns_records') && (!init?.method || init.method === 'GET')) {
      return new Response(
        JSON.stringify({
          success: true,
          result: sim.cfRecords,
          result_info: { page: 1, per_page: 100, total_pages: 1, count: sim.cfRecords.length },
        }),
        { status: 200 }
      );
    }
    if (u.includes('/zones/cf-zone-1/dns_records') && init?.method === 'POST') {
      const payload = JSON.parse(String(init.body)) as {
        type: string;
        name: string;
        content: string;
        ttl: number;
        proxied?: boolean;
      };
      const created = { id: `cf-rec-${sim.cfRecords.length + 1}`, ...payload };
      sim.cfRecords.push(created);
      if (payload.type === 'TXT') {
        const cur = sim.publicTxt.get(payload.name.toLowerCase()) ?? [];
        sim.publicTxt.set(payload.name.toLowerCase(), [...cur, payload.content]);
      }
      return new Response(JSON.stringify({ success: true, result: created }), { status: 200 });
    }
    if (u.includes('/zones/cf-zone-1/dns_records/') && init?.method === 'PATCH') {
      const recId = u.split('/').pop()!;
      const payload = JSON.parse(String(init.body)) as {
        type: string;
        name: string;
        content: string;
        ttl: number;
        proxied?: boolean;
      };
      sim.cfRecords = sim.cfRecords.map((r) => (r.id === recId ? { id: recId, ...payload } : r));
      if (payload.type === 'TXT') {
        sim.publicTxt.set(payload.name.toLowerCase(), [payload.content]);
      }
      return new Response(JSON.stringify({ success: true, result: { id: recId, ...payload } }), { status: 200 });
    }
    return new Response(
      JSON.stringify({ success: false, errors: [{ code: 404, message: 'not found' }], result: null }),
      { status: 404 }
    );
  };

  // Production server instance (autoApply disabled, serverEnvironment locked to 'production')
  const prodApp = createApp({
    corsOrigins: ['http://localhost:5173'],
    logger,
    jwtSecret: 'test_secret_with_at_least_32_characters_here',
    authStore,
    domainStore,
    dnsProviderStore,
    dnsAutoApplyEnabled: false,
    dnsServerEnvironment: 'production',
    dnsRoute53TrustedAccountId: '123456789012',
    dnsProviderHttpFetch: mockProviderFetch,
    dnsAdapter: mockDnsAdapter,
    mailboxStore: new InMemoryMailboxStore(),
    credentialsStore: new InMemoryCredentialsStore(),
    marketingStore: new InMemoryMarketingStore(),
    webhookStore: new InMemoryWebhookStore(),
    analyticsStore: new InMemoryAnalyticsStore(),
    readiness: { checkPostgres: async () => true },
  });

  // Separate Sandbox server instance sharing stores to test strict sandbox/production isolation
  const sandboxApp = createApp({
    corsOrigins: ['http://localhost:5173'],
    logger,
    jwtSecret: 'test_secret_with_at_least_32_characters_here',
    authStore,
    domainStore,
    dnsProviderStore,
    dnsAutoApplyEnabled: false,
    dnsServerEnvironment: 'sandbox',
    dnsProviderHttpFetch: mockProviderFetch,
    dnsAdapter: mockDnsAdapter,
    readiness: { checkPostgres: async () => true },
  });

  let prodServer: Server;
  let sandboxServer: Server;
  let prodBaseUrl = '';
  let sandboxBaseUrl = '';
  let orgAToken = '';
  let orgBToken = '';
  let domainId = '';
  let prodConnId = '';
  let sandboxConnId = '';

  before(async () => {
    process.env.CLOUDFLARE_OAUTH_CLIENT_ID = 'cf-oauth-test-client';
    process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET = 'cf-oauth-test-secret';

    prodServer = prodApp.listen(0);
    await new Promise<void>((resolve) => prodServer.once('listening', resolve));
    const prodAddr = prodServer.address();
    if (!prodAddr || typeof prodAddr === 'string') throw new Error('Expected prod port');
    prodBaseUrl = `http://127.0.0.1:${prodAddr.port}`;

    sandboxServer = sandboxApp.listen(0);
    await new Promise<void>((resolve) => sandboxServer.once('listening', resolve));
    const sbAddr = sandboxServer.address();
    if (!sbAddr || typeof sbAddr === 'string') throw new Error('Expected sandbox port');
    sandboxBaseUrl = `http://127.0.0.1:${sbAddr.port}`;

    const regA = await fetch(`${prodBaseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@autoflow-a.example',
        password: 'StrongPassword123!',
        fullName: 'Owner A',
        organizationName: 'Org A',
      }),
    });
    orgAToken = ((await regA.json()) as { accessToken: string }).accessToken;

    const regB = await fetch(`${prodBaseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@autoflow-b.example',
        password: 'StrongPassword123!',
        fullName: 'Owner B',
        organizationName: 'Org B',
      }),
    });
    orgBToken = ((await regB.json()) as { accessToken: string }).accessToken;

    const domRes = await fetch(`${prodBaseUrl}/v1/domains`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ domainName: 'autoflow.example', sendingEnabled: true, hostingEnabled: false }),
    });
    const domJson = (await domRes.json()) as { domain: { id: string } };
    domainId = domJson.domain.id;

    await fetch(`${prodBaseUrl}/v1/domains/${domainId}`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
  });

  after(async () => {
    if (prevCfClientId === undefined) delete process.env.CLOUDFLARE_OAUTH_CLIENT_ID;
    else process.env.CLOUDFLARE_OAUTH_CLIENT_ID = prevCfClientId;
    if (prevCfClientSecret === undefined) delete process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET;
    else process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET = prevCfClientSecret;

    await Promise.all([
      new Promise<void>((resolve) => prodServer.close(() => resolve())),
      new Promise<void>((resolve) => sandboxServer.close(() => resolve())),
    ]);
  });

  it('serves UX registry, blocks planned connections, validates credentials, and prevents client sandbox bypass', async () => {
    const regRes = await fetch(`${prodBaseUrl}/v1/dns-providers`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(regRes.status, 200);
    const regBody = (await regRes.json()) as {
      autoApplyEnabled: boolean;
      serverEnvironment: string;
      providers: Array<{
        providerId: string;
        uiStatusLabel: string;
        oauthConfigured?: boolean;
        credentialFields: Array<{ placeholder: string }>;
      }>;
    };
    assert.equal(regBody.autoApplyEnabled, false);
    assert.equal(regBody.serverEnvironment, 'production');
    const cf = regBody.providers.find((p) => p.providerId === 'cloudflare')!;
    assert.equal(cf.uiStatusLabel, 'Beta');
    assert.equal(cf.oauthConfigured, true);
    assert.ok(cf.credentialFields.every((f) => f.placeholder === ''));

    // Planned provider must not be connectable
    const plannedConn = await fetch(`${prodBaseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ providerId: 'vercel', credentials: { apiToken: 'tok' } }),
    });
    assert.equal(plannedConn.status, 501);

    // Invalid API credentials & insufficient permissions rejected without persistence
    const badCreds = await fetch(`${prodBaseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ providerId: 'cloudflare', credentials: { apiToken: 'cf_bad_secret' } }),
    });
    assert.equal(badCreds.status, 401);

    const noPerms = await fetch(`${prodBaseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ providerId: 'cloudflare', credentials: { apiToken: 'cf_insufficient_perms' } }),
    });
    assert.equal(noPerms.status, 403);

    // Client attempting to forge `environment: "sandbox"` against production server is overridden to "production"
    const connRes = await fetch(`${prodBaseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        providerId: 'cloudflare',
        label: 'Prod Cloudflare',
        environment: 'sandbox',
        credentials: { apiToken: 'cf_prod_secret_9876' },
      }),
    });
    assert.equal(connRes.status, 201);
    const connText = await connRes.text();
    assert.ok(!connText.includes('cf_prod_secret_9876'));
    const connJson = JSON.parse(connText) as { connection: { id: string; environment: string } };
    assert.equal(connJson.connection.environment, 'production');
    prodConnId = connJson.connection.id;

    // Sandbox server assigns 'sandbox' cleanly
    const sbRes = await fetch(`${sandboxBaseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        providerId: 'cloudflare',
        label: 'Sandbox Cloudflare',
        credentials: { apiToken: 'cf_sandbox_secret_1111' },
      }),
    });
    assert.equal(sbRes.status, 201);
    const sbJson = (await sbRes.json()) as { connection: { id: string; environment: string } };
    assert.equal(sbJson.connection.environment, 'sandbox');
    sandboxConnId = sbJson.connection.id;

    // Cross-tenant isolation check
    const crossConn = await fetch(`${prodBaseUrl}/v1/dns-connections/${prodConnId}/zones`, {
      headers: { authorization: `Bearer ${orgBToken}` },
    });
    assert.equal(crossConn.status, 404);
  });

  it('implements Cloudflare OAuth 2.0 PKCE success, cancellation, invalid/expired state, replay protection, and token refresh', async () => {
    // 1. Start OAuth -> verify PKCE S256 & least-privilege scopes
    const start1 = await fetch(`${prodBaseUrl}/v1/dns-oauth/cloudflare/authorize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ domainId, returnTo: '/domains' }),
    });
    assert.equal(start1.status, 200);
    const start1Json = (await start1.json()) as { authorizeUrl: string; state: string };
    const authUrl = new URL(start1Json.authorizeUrl);
    assert.equal(authUrl.origin, 'https://dash.cloudflare.com');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(authUrl.searchParams.get('code_challenge'));
    assert.equal(authUrl.searchParams.get('scope'), 'zone:read dns_records:edit offline_access');

    // 2. OAuth callback success (zero tokens leaked in JSON summary)
    const cbOk = await fetch(
      `${prodBaseUrl}/v1/dns-oauth/cloudflare/callback?code=good-oauth-code&state=${encodeURIComponent(start1Json.state)}&format=json`,
      { headers: { accept: 'application/json' } }
    );
    assert.equal(cbOk.status, 201);
    const cbOkText = await cbOk.text();
    assert.ok(!cbOkText.includes('cf_oauth_initial_access_token_777'));
    assert.ok(!cbOkText.includes('cf_oauth_initial_refresh_token_666'));
    const cbOkJson = JSON.parse(cbOkText) as { dns_oauth: string; connection: { id: string; authType: string } };
    assert.equal(cbOkJson.dns_oauth, 'connected');
    assert.equal(cbOkJson.connection.authType, 'oauth');
    const oauthConnId = cbOkJson.connection.id;

    // 3. Anti-replay: reusing exact same state fails
    const replayCb = await fetch(
      `${prodBaseUrl}/v1/dns-oauth/cloudflare/callback?code=good-oauth-code&state=${encodeURIComponent(start1Json.state)}&format=json`,
      { headers: { accept: 'application/json' } }
    );
    assert.equal(replayCb.status, 400);

    // 4. Forged / invalid state fails
    const badState = await fetch(
      `${prodBaseUrl}/v1/dns-oauth/cloudflare/callback?code=good-oauth-code&state=forged_state_value&format=json`,
      { headers: { accept: 'application/json' } }
    );
    assert.equal(badState.status, 400);

    // 5. Expired authorization state rejected cleanly
    const expiredRaw = 'expired_raw_state_123';
    await dnsProviderStore.createOAuthState({
      stateHash: hashOAuthState(expiredRaw),
      organizationId: '00000000-0000-0000-0000-000000000001',
      userId: '00000000-0000-0000-0000-000000000001',
      providerId: 'cloudflare',
      codeVerifier: 'ver',
      redirectUri: `${prodBaseUrl}/v1/dns-oauth/cloudflare/callback`,
      returnTo: '/domains',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const expCb = await fetch(
      `${prodBaseUrl}/v1/dns-oauth/cloudflare/callback?code=good-oauth-code&state=${expiredRaw}&format=json`,
      { headers: { accept: 'application/json' } }
    );
    assert.equal(expCb.status, 400);

    // 6. OAuth cancellation at provider
    const start2 = await fetch(`${prodBaseUrl}/v1/dns-oauth/cloudflare/authorize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({}),
    });
    const start2Json = (await start2.json()) as { state: string };
    const cancelCb = await fetch(
      `${prodBaseUrl}/v1/dns-oauth/cloudflare/callback?error=access_denied&error_description=User%20cancelled&state=${encodeURIComponent(start2Json.state)}&format=json`,
      { headers: { accept: 'application/json' } }
    );
    assert.equal(cancelCb.status, 400);
    const cancelJson = (await cancelCb.json()) as { dns_oauth: string };
    assert.equal(cancelJson.dns_oauth, 'cancelled');

    // 7. Reauthorize OAuth connection refreshes token cleanly without exposing new tokens
    const reauthRes = await fetch(`${prodBaseUrl}/v1/dns-connections/${oauthConnId}/reauthorize`, {
      method: 'POST',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(reauthRes.status, 200);
    const reauthText = await reauthRes.text();
    assert.ok(!reauthText.includes('cf_oauth_refreshed_access_token_888'));
    assert.equal((JSON.parse(reauthText) as { reauthorized: boolean }).reauthorized, true);

    // 8. Credential rotation + Disconnect revocation + Cross-org guard
    const rotateRes = await fetch(`${prodBaseUrl}/v1/dns-connections/${oauthConnId}/rotate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ label: 'Cloudflare OAuth Rotated' }),
    });
    assert.equal(rotateRes.status, 200);

    const crossDel = await fetch(`${prodBaseUrl}/v1/dns-connections/${oauthConnId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${orgBToken}` },
    });
    assert.equal(crossDel.status, 404);

    const delRes = await fetch(`${prodBaseUrl}/v1/dns-connections/${oauthConnId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(delRes.status, 200);
  });

  it('generates least-privilege AWS Route 53 IAM role delegation policy with ExternalId', async () => {
    const res = await fetch(`${prodBaseUrl}/v1/dns-providers/route53/delegation-template`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(res.status, 200);
    const { template } = (await res.json()) as {
      template: {
        trustedAccountId: string;
        externalId: string;
        trustPolicyJson: string;
        permissionsPolicyJson: string;
      };
    };
    assert.equal(template.trustedAccountId, '123456789012');
    assert.ok(template.externalId.startsWith('fc-'));
    assert.ok(template.trustPolicyJson.includes('sts:ExternalId'));
    assert.ok(template.permissionsPolicyJson.includes('route53:ChangeResourceRecordSets'));
    assert.ok(!template.permissionsPolicyJson.includes('*:*'));
  });

  it('enforces zone ownership, production gate, sandbox execution, audit trail, and drift detection', async () => {
    const detRes = await fetch(`${prodBaseUrl}/v1/domains/${domainId}/provider-detection`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(detRes.status, 200);
    assert.equal(((await detRes.json()) as { detection: { detectedProviderId: string } }).detection.detectedProviderId, 'cloudflare');

    const badBind = await fetch(`${prodBaseUrl}/v1/domains/${domainId}/dns-binding`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ connectionId: prodConnId, zoneId: 'cf-zone-other', zoneName: 'wrong-domain.example' }),
    });
    assert.equal(badBind.status, 409);

    // Production apply strictly blocked
    const blockedProd = await fetch(`${prodBaseUrl}/v1/domains/${domainId}/dns-apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ connectionId: prodConnId, approved: true }),
    });
    assert.equal(blockedProd.status, 403);

    // Sandbox server approved apply succeeds end-to-end
    const idemKey = 'idem-autoflow-12345';
    const applyRes = await fetch(`${sandboxBaseUrl}/v1/domains/${domainId}/dns-apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        connectionId: sandboxConnId,
        zoneId: 'cf-zone-1',
        zoneName: 'autoflow.example',
        approved: true,
        idempotencyKey: idemKey,
        verifyImmediately: true,
      }),
    });
    assert.ok(applyRes.status === 200 || applyRes.status === 202);
    const applyBody = (await applyRes.json()) as { operation: { id: string; status: string } };
    assert.equal(applyBody.operation.status, 'verified');

    // Audit trail never contains secrets
    const auditRes = await fetch(`${sandboxBaseUrl}/v1/domains/${domainId}/dns-audit`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    const auditText = await auditRes.text();
    assert.ok(!auditText.includes('cf_sandbox_secret_1111'));
    assert.ok((JSON.parse(auditText) as { logs: unknown[] }).logs.length >= 2);

    // Drift detection & ignore
    sim.publicTxt.set('autoflow.example', []);
    sim.cfRecords = sim.cfRecords.filter((r) => !(r.type === 'TXT' && r.name === 'autoflow.example'));

    const driftRes = await fetch(`${sandboxBaseUrl}/v1/domains/${domainId}/dns-drift/check`, {
      method: 'POST',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(driftRes.status, 200);
    assert.equal(((await driftRes.json()) as { binding: { driftStatus: string } }).binding.driftStatus, 'drifted');

    const ignoreRes = await fetch(`${sandboxBaseUrl}/v1/domains/${domainId}/dns-drift/ignore`, {
      method: 'POST',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(ignoreRes.status, 200);
    assert.equal(((await ignoreRes.json()) as { binding: { driftStatus: string } }).binding.driftStatus, 'ignored');
  });
});
