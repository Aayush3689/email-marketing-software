import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app.js';
import { StructuredLogger } from '../logger.js';
import { InMemoryAnalyticsStore } from './analytics.js';
import { InMemoryAuthStore } from './auth.js';
import { InMemoryMarketingStore } from './campaigns.js';
import { InMemoryCredentialsStore } from './credentials.js';
import { InMemoryDomainStore } from './domains.js';
import { InMemoryMailboxStore } from './mailboxes.js';
import { InMemoryWebhookStore } from './webhooks.js';
import type { DnsLookupAdapter, MxRecordValue } from '../services/dns-verifier.js';
import type { ProviderFetchFn } from '../services/dns-providers/types.js';
import { InMemoryDnsProviderStore } from '../stores/dns-provider-store.js';

interface SimZone {
  cfRecords: Array<{ id: string; type: string; name: string; content: string; ttl: number; proxied?: boolean }>;
  publicTxt: Map<string, string[]>;
  publicNs: Map<string, string[]>;
  publicMx: Map<string, MxRecordValue[]>;
  publicA: Map<string, string[]>;
}

describe('Automatic DNS Provider API & Safety Gate Routes', () => {
  const logger = new StructuredLogger('dns-providers-test');
  const domainStore = new InMemoryDomainStore();
  const dnsProviderStore = new InMemoryDnsProviderStore();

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
      const payload = JSON.parse(String(init.body)) as { type: string; name: string; content: string; ttl: number; proxied?: boolean };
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
      const payload = JSON.parse(String(init.body)) as { type: string; name: string; content: string; ttl: number; proxied?: boolean };
      sim.cfRecords = sim.cfRecords.map((r) => (r.id === recId ? { id: recId, ...payload } : r));
      if (payload.type === 'TXT') {
        sim.publicTxt.set(payload.name.toLowerCase(), [payload.content]);
      }
      return new Response(JSON.stringify({ success: true, result: { id: recId, ...payload } }), { status: 200 });
    }
    return new Response(JSON.stringify({ success: false, errors: [{ code: 404, message: 'not found' }], result: null }), {
      status: 404,
    });
  };

  // Strict server safety gate enabled: production writes blocked unless DNS_AUTO_APPLY_ENABLED=true; sandbox allowed!
  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    logger,
    jwtSecret: 'test_secret_with_at_least_32_characters_here',
    authStore: new InMemoryAuthStore(),
    domainStore,
    dnsProviderStore,
    dnsAutoApplyEnabled: false,
    dnsProviderHttpFetch: mockProviderFetch,
    dnsAdapter: mockDnsAdapter,
    mailboxStore: new InMemoryMailboxStore(),
    credentialsStore: new InMemoryCredentialsStore(),
    marketingStore: new InMemoryMarketingStore(),
    webhookStore: new InMemoryWebhookStore(),
    analyticsStore: new InMemoryAnalyticsStore(),
    readiness: { checkPostgres: async () => true },
  });

  let server: Server;
  let baseUrl = '';
  let orgAToken = '';
  let orgBToken = '';
  let domainId = '';
  let prodConnId = '';
  let sandboxConnId = '';

  before(async () => {
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected port');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const regA = await fetch(`${baseUrl}/v1/auth/register`, {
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

    const regB = await fetch(`${baseUrl}/v1/auth/register`, {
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

    const domRes = await fetch(`${baseUrl}/v1/domains`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ domainName: 'autoflow.example', sendingEnabled: true, hostingEnabled: false }),
    });
    const domJson = (await domRes.json()) as { domain: { id: string } };
    domainId = domJson.domain.id;

    // Fetch domain detail once so DKIM key is initialized cleanly
    await fetch(`${baseUrl}/v1/domains/${domainId}`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves centralized registry, creates encrypted connections without returning secrets, and enforces tenant isolation', async () => {
    const regRes = await fetch(`${baseUrl}/v1/dns-providers`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(regRes.status, 200);
    const regBody = (await regRes.json()) as { autoApplyEnabled: boolean; providers: Array<{ providerId: string }> };
    assert.equal(regBody.autoApplyEnabled, false);
    assert.ok(regBody.providers.some((p) => p.providerId === 'cloudflare'));
    assert.ok(regBody.providers.some((p) => p.providerId === 'spaceship'));

    // Production connection
    const connRes = await fetch(`${baseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        providerId: 'cloudflare',
        label: 'Prod Cloudflare',
        environment: 'production',
        credentials: { apiToken: 'cf_prod_secret_9876' },
      }),
    });
    assert.equal(connRes.status, 201);
    const connText = await connRes.text();
    assert.ok(!connText.includes('cf_prod_secret_9876'), 'Raw API token must never be returned in HTTP response');
    const connJson = JSON.parse(connText) as { connection: { id: string } };
    prodConnId = connJson.connection.id;

    // Sandbox connection
    const sbRes = await fetch(`${baseUrl}/v1/dns-connections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        providerId: 'cloudflare',
        label: 'Sandbox Cloudflare',
        environment: 'sandbox',
        credentials: { apiToken: 'cf_sandbox_secret_1111' },
      }),
    });
    assert.equal(sbRes.status, 201);
    sandboxConnId = ((await sbRes.json()) as { connection: { id: string } }).connection.id;

    // Cross-tenant isolation check: Org B must not access Org A connection or domain
    const crossConn = await fetch(`${baseUrl}/v1/dns-connections/${prodConnId}/zones`, {
      headers: { authorization: `Bearer ${orgBToken}` },
    });
    assert.equal(crossConn.status, 404);

    const crossDetect = await fetch(`${baseUrl}/v1/domains/${domainId}/provider-detection`, {
      headers: { authorization: `Bearer ${orgBToken}` },
    });
    assert.equal(crossDetect.status, 404);
  });

  it('detects NS provider, blocks mismatched zone binding, enforces production gate, and executes approved sandbox auto-setup end-to-end', async () => {
    const detRes = await fetch(`${baseUrl}/v1/domains/${domainId}/provider-detection`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(detRes.status, 200);
    const detBody = (await detRes.json()) as { detection: { detectedProviderId: string; confidence: string } };
    assert.equal(detBody.detection.detectedProviderId, 'cloudflare');
    assert.equal(detBody.detection.confidence, 'high');

    // Zone mismatch rejection
    const badBind = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-binding`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        connectionId: prodConnId,
        zoneId: 'cf-zone-other',
        zoneName: 'wrong-domain.example',
      }),
    });
    assert.equal(badBind.status, 409);

    // Preview plan works safely even with production gate off
    const planRes = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ connectionId: prodConnId, zoneId: 'cf-zone-1', zoneName: 'autoflow.example' }),
    });
    assert.equal(planRes.status, 200);
    const planJson = (await planRes.json()) as { plan: { autoApplyAllowed: boolean; items: Array<{ recordId: string; action: string }> } };
    assert.equal(planJson.plan.autoApplyAllowed, false);
    assert.equal(planJson.plan.items.find((i) => i.recordId === 'spf')?.action, 'update');

    // Unapproved apply returns 400
    const unapproved = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ connectionId: sandboxConnId, approved: false }),
    });
    assert.equal(unapproved.status, 400);

    // Production apply blocked when DNS_AUTO_APPLY_ENABLED=false
    const blockedProd = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({ connectionId: prodConnId, approved: true }),
    });
    assert.equal(blockedProd.status, 403);

    // Approved sandbox apply executes, verifies public DNS, records audit logs cleanly, and enforces idempotency
    const idemKey = 'idem-autoflow-12345';
    const applyRes = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-apply`, {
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

    // Idempotent replay returns same operation without duplicating writes
    const replayRes = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` },
      body: JSON.stringify({
        connectionId: sandboxConnId,
        approved: true,
        idempotencyKey: idemKey,
      }),
    });
    assert.equal(replayRes.status, 200);
    const replayBody = (await replayRes.json()) as { idempotentReplay?: boolean; operation: { id: string } };
    assert.equal(replayBody.idempotentReplay, true);
    assert.equal(replayBody.operation.id, applyBody.operation.id);

    // Credential-free audit trail recorded
    const auditRes = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-audit`, {
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    const auditText = await auditRes.text();
    assert.ok(!auditText.includes('cf_sandbox_secret_1111'));
    const auditJson = JSON.parse(auditText) as { logs: Array<{ action: string; recordType: string }> };
    assert.ok(auditJson.logs.length >= 2);
  });

  it('detects external DNS drift and supports ignoring drift cleanly', async () => {
    // Simulate external deletion of SPF in public DNS
    sim.publicTxt.set('autoflow.example', []);
    sim.cfRecords = sim.cfRecords.filter((r) => !(r.type === 'TXT' && r.name === 'autoflow.example'));

    const driftRes = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-drift/check`, {
      method: 'POST',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(driftRes.status, 200);
    const driftBody = (await driftRes.json()) as {
      binding: { driftStatus: string; driftItems: Array<{ recordId: string }> };
    };
    assert.equal(driftBody.binding.driftStatus, 'drifted');
    assert.ok(driftBody.binding.driftItems.some((d) => d.recordId === 'spf'));

    const ignoreRes = await fetch(`${baseUrl}/v1/domains/${domainId}/dns-drift/ignore`, {
      method: 'POST',
      headers: { authorization: `Bearer ${orgAToken}` },
    });
    assert.equal(ignoreRes.status, 200);
    const ignoreBody = (await ignoreRes.json()) as { binding: { driftStatus: string } };
    assert.equal(ignoreBody.binding.driftStatus, 'ignored');
  });
});
