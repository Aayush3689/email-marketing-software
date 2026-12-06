import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import tls from 'node:tls';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app.js';
import { StructuredLogger } from '../logger.js';
import { InMemoryAnalyticsStore } from './analytics.js';
import { InMemoryAuthStore } from './auth.js';
import { InMemoryMarketingStore } from './campaigns.js';
import { InMemoryCredentialsStore } from './credentials.js';
import { InMemoryDeveloperStore } from './developer.js';
import { InMemoryDomainStore } from './domains.js';
import { InMemoryMailboxStore } from './mailboxes.js';
import { InMemorySenderIdentityStore } from './sender-identities.js';
import { InMemoryWebhookStore, signWebhookPayload } from './webhooks.js';

function derLen(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derInt(val: number | Buffer): Buffer {
  const buf = typeof val === 'number' ? Buffer.from([val]) : val;
  const padded = (buf[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0x00]), buf]) : buf;
  return derTlv(0x02, padded);
}

function generateSelfSignedCert(): { key: string; cert: string } {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const algId = derTlv(
    0x30,
    Buffer.concat([
      // sha256WithRSAEncryption: 1.2.840.113549.1.1.11
      Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]),
      Buffer.from([0x05, 0x00]),
    ])
  );
  // CN=localhost
  const name = derTlv(
    0x30,
    derTlv(
      0x31,
      derTlv(
        0x30,
        Buffer.concat([
          Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]),
          derTlv(0x0c, Buffer.from('localhost', 'utf8')),
        ])
      )
    )
  );
  const validity = derTlv(
    0x30,
    Buffer.concat([
      derTlv(0x17, Buffer.from('250101000000Z', 'ascii')),
      derTlv(0x17, Buffer.from('350101000000Z', 'ascii')),
    ])
  );
  const tbs = derTlv(
    0x30,
    Buffer.concat([
      derTlv(0xa0, derInt(2)), // v3
      derInt(1),
      algId,
      name,
      validity,
      name,
      spki,
    ])
  );
  const signer = createSign('RSA-SHA256');
  signer.update(tbs);
  const sig = signer.sign(privateKey);
  const certDer = derTlv(
    0x30,
    Buffer.concat([tbs, algId, derTlv(0x03, Buffer.concat([Buffer.from([0x00]), sig]))])
  );
  const b64 = certDer.toString('base64').match(/.{1,64}/g)?.join('\n') ?? '';
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`,
  };
}

interface MockSmtpServerHandle {
  starttlsPort: number;
  implicitTlsPort: number;
  receivedAuths: Array<{ user: string; pass: string }>;
  receivedMailFroms: string[];
  close(): Promise<void>;
}

async function startMockSmtpServers(
  credsRef: { username: string; password: string }
): Promise<MockSmtpServerHandle> {
  const { key, cert } = generateSelfSignedCert();
  const secureContext = tls.createSecureContext({ key, cert });
  const receivedAuths: Array<{ user: string; pass: string }> = [];
  const receivedMailFroms: string[] = [];

  const handleSession = (rawSocket: net.Socket | tls.TLSSocket, alreadyTls: boolean) => {
    let socket: net.Socket | tls.TLSSocket = rawSocket;
    let isTls = alreadyTls;
    let inData = false;
    let buf = '';

    const write = (line: string) => {
      if (!socket.destroyed) socket.write(`${line}\r\n`);
    };

    const attach = (s: net.Socket | tls.TLSSocket) => {
      s.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        let idx: number;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).replace(/\r$/, '');
          buf = buf.slice(idx + 1);

          if (inData) {
            if (line === '.') {
              inData = false;
              write('250 2.0.0 Queued test-msg-01');
            }
            continue;
          }

          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO ') || upper.startsWith('HELO ')) {
            write('250-mx1.fastconnect.test');
            if (!isTls) {
              write('250-STARTTLS');
            } else {
              write('250-AUTH PLAIN LOGIN');
            }
            write('250 OK');
          } else if (upper === 'STARTTLS') {
            write('220 2.0.0 Ready to start TLS');
            socket.removeAllListeners('data');
            const tlsSock = new tls.TLSSocket(socket, {
              isServer: true,
              secureContext,
            });
            socket = tlsSock;
            isTls = true;
            buf = '';
            attach(tlsSock);
          } else if (upper.startsWith('AUTH PLAIN ')) {
            const b64 = line.slice(11).trim();
            const parts = Buffer.from(b64, 'base64').toString('utf8').split('\0');
            const user = parts[1] ?? '';
            const pass = parts[2] ?? '';
            receivedAuths.push({ user, pass });
            if (user === credsRef.username && pass === credsRef.password) {
              write('235 2.7.0 Authentication successful');
            } else {
              write('535 5.7.8 Authentication credentials invalid');
            }
          } else if (upper.startsWith('MAIL FROM:')) {
            receivedMailFroms.push(line.slice(10).trim());
            write('250 2.1.0 Originator ok');
          } else if (upper.startsWith('RCPT TO:')) {
            write('250 2.1.5 Recipient ok');
          } else if (upper === 'DATA') {
            inData = true;
            write('354 Start mail input; end with <CRLF>.<CRLF>');
          } else if (upper === 'QUIT') {
            write('221 2.0.0 Bye');
            socket.end();
          } else {
            write('250 OK');
          }
        }
      });
    };

    attach(socket);
    write('220 mx1.fastconnect.test ESMTP FastConnect Mock');
  };

  const sockets = new Set<net.Socket>();
  const starttlsServer = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    handleSession(sock, false);
  });
  const implicitServer = tls.createServer({ key, cert }, (sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    handleSession(sock, true);
  });

  await new Promise<void>((res) => starttlsServer.listen(0, '127.0.0.1', () => res()));
  await new Promise<void>((res) => implicitServer.listen(0, '127.0.0.1', () => res()));

  return {
    starttlsPort: (starttlsServer.address() as AddressInfo).port,
    implicitTlsPort: (implicitServer.address() as AddressInfo).port,
    receivedAuths,
    receivedMailFroms,
    async close() {
      for (const s of sockets) s.destroy();
      await Promise.all([
        new Promise<void>((res) => starttlsServer.close(() => res())),
        new Promise<void>((res) => implicitServer.close(() => res())),
      ]);
    },
  };
}

describe('Developer Integration Center backend workflows', () => {
  const logger = new StructuredLogger('dev-center-test');
  const authStore = new InMemoryAuthStore();
  const domainStore = new InMemoryDomainStore();
  const credentialsStore = new InMemoryCredentialsStore(async (orgId, domId) => {
    const dom = await domainStore.getDomain(orgId, domId);
    return dom?.domainName ?? null;
  });
  const developerStore = new InMemoryDeveloperStore(credentialsStore);
  const webhookStore = new InMemoryWebhookStore();
  const marketingStore = new InMemoryMarketingStore();
  const analyticsStore = new InMemoryAnalyticsStore();
  const senderIdentityStore = new InMemorySenderIdentityStore(domainStore);
  const mockTxtRecords = new Map<string, string[]>();

  let smtpPorts = { starttls: 2587, tls: 2465 };
  let webhookTargetPort = 0;
  const submittedRecords: Array<{
    messageId: string;
    organizationId: string;
    domainId: string;
    from: string;
    recipients: string[];
    subject: string;
    apiKeyId?: string | undefined;
  }> = [];

  let server: Server;
  let baseUrl: string;

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    logger,
    jwtSecret: 'developer_integration_center_test_secret_32_chars',
    authStore,
    domainStore,
    dnsAdapter: {
      resolveTxt: async (fqdn) => ({ records: mockTxtRecords.get(fqdn.toLowerCase()) ?? [], error: null }),
      resolveTxtAt: async (_ip, fqdn) => ({ records: mockTxtRecords.get(fqdn.toLowerCase()) ?? [], error: null }),
      resolveMx: async () => ({ records: [], error: null }),
      resolve4: async () => ({ records: ['203.0.113.10'], error: null }),
      resolve6: async () => ({ records: [], error: null }),
      resolveCname: async () => ({ records: [], error: null }),
      reverse: async () => ({ records: ['mx1.fastconnect.test'], error: null }),
      fetchMtaStsPolicy: async () => ({ ok: false, status: null, body: null, error: 'none' }),
    },
    mailboxStore: new InMemoryMailboxStore(),
    credentialsStore,
    developerStore,
    smtpConfigResolver: () => ({
      connectionInfo: {
        host: 'mx1.fastconnect.test',
        starttlsPort: smtpPorts.starttls,
        implicitTlsPort: smtpPorts.tls,
        authRequired: true,
        authMethods: ['PLAIN', 'LOGIN'],
        tlsRequired: true,
        starttlsSupported: true,
        implicitTlsSupported: true,
        notes: ['STARTTLS on 587', 'Implicit TLS on 465'],
      },
      connectHost: '127.0.0.1',
      connectStarttlsPort: smtpPorts.starttls,
      connectTlsPort: smtpPorts.tls,
      rejectUnauthorized: false,
    }),
    deliverWebhook: async (endpoint, payload) => {
      const incoming = new URL(endpoint.url);
      const target =
        incoming.hostname === 'hooks.example.com' && webhookTargetPort > 0
          ? new URL(`http://127.0.0.1:${webhookTargetPort}${incoming.pathname}`)
          : incoming;
      const body = JSON.stringify(payload);
      const ts = Math.floor(Date.now() / 1000);
      const sig = signWebhookPayload(endpoint.signingSecret, ts, body);
      return new Promise((resolve, reject) => {
        const req = http.request(
          target,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
              'X-MailForge-Signature': sig,
            },
          },
          (res) => {
            res.resume();
            const status = res.statusCode ?? 0;
            resolve({ status, ok: status >= 200 && status < 300 });
          }
        );
        req.on('error', reject);
        req.write(body);
        req.end();
      });
    },
    marketingStore,
    senderIdentityStore,
    webhookStore,
    analyticsStore,
    readiness: { checkPostgres: async () => true },
    emails: {
      store: {
        submitTransactionalEmail: async (params) => {
          const messageId = randomUUID();
          submittedRecords.push({
            messageId,
            organizationId: params.organizationId,
            domainId: params.domainId,
            from: params.from,
            recipients: params.recipients,
            subject: params.subject,
            ...(params.apiKeyId ? { apiKeyId: params.apiKeyId } : {}),
          });
          return {
            messageId,
            recipientCount: params.recipients.length,
            deduplicated: false,
          };
        },
      },
      spool: {
        writeMime: async (orgId, buf) => ({
          storageKey: `${orgId}/aa/${randomUUID()}.eml`,
          sizeBytes: buf.byteLength,
        }),
      },
    },
  });

  before(async () => {
    await new Promise<void>((res) => {
      server = app.listen(0, '127.0.0.1', () => res());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise<void>((res, rej) => server.close((e) => (e ? rej(e) : res())));
  });

  async function registerOrg(email: string, orgName: string) {
    const res = await fetch(`${baseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'DevCenterPassword!123',
        fullName: 'Developer Lead',
        organizationName: orgName,
      }),
    });
    assert.equal(res.status, 201);
    const data = (await res.json()) as { accessToken: string; user: { orgId: string } };
    return {
      token: data.accessToken,
      orgId: data.user.orgId,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${data.accessToken}`,
      },
    };
  }

  async function createAndVerifyDomain(headers: Record<string, string>, domainName: string) {
    const domRes = await fetch(`${baseUrl}/v1/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ domainName, sendingEnabled: true, hostingEnabled: false }),
    });
    assert.equal(domRes.status, 201);
    const { domain } = (await domRes.json()) as { domain: { id: string; verificationToken: string } };
    mockTxtRecords.set(`_mailplat-verify.${domainName}`, [domain.verificationToken]);
    const verRes = await fetch(`${baseUrl}/v1/domains/${domain.id}/verify`, {
      method: 'POST',
      headers,
    });
    assert.equal(verRes.status, 200);
    return domain.id;
  }

  it('enforces API key least-privilege scopes, domain restrictions, IP allowlist, expiration, rotation, revocation, delete, and rate limits', async () => {
    const orgA = await registerOrg('orga@devtest.example', 'Org Alpha');
    const alphaDomId = await createAndVerifyDomain(orgA.headers, 'alpha.devtest');
    const betaDomId = await createAndVerifyDomain(orgA.headers, 'beta.devtest');

    // 1. Create scoped API key restricted to alpha.devtest and emails:send only
    const createRes = await fetch(`${baseUrl}/v1/api-keys`, {
      method: 'POST',
      headers: orgA.headers,
      body: JSON.stringify({
        name: 'Alpha App Key',
        environment: 'test',
        scopes: ['emails:send'],
        allowedDomains: ['alpha.devtest'],
        ipAllowlist: ['127.0.0.1/8'],
        rateLimitRpm: 10,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      apiKey: { id: string; environment: string; keyPrefix: string; allowedDomains: string[] };
      secret: string;
    };
    assert.equal(created.apiKey.environment, 'test');
    assert.ok(created.secret.startsWith('mk_test_'));
    assert.deepEqual(created.apiKey.allowedDomains, ['alpha.devtest']);

    // Scope enforcement: emails:send-only key cannot access domains, analytics, webhooks, or campaigns
    assert.equal(
      (await fetch(`${baseUrl}/v1/domains`, { headers: { authorization: `Bearer ${created.secret}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/v1/analytics/overview?range=today`, { headers: { authorization: `Bearer ${created.secret}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/v1/webhooks`, { headers: { authorization: `Bearer ${created.secret}` } })).status,
      403
    );
    assert.equal(
      (await fetch(`${baseUrl}/v1/campaigns`, { headers: { authorization: `Bearer ${created.secret}` } })).status,
      403
    );

    // Allowed domain enforcement: beta.devtest rejected by API key domain policy even though org owns/verified it
    const disallowedDomainSend = await fetch(`${baseUrl}/v1/emails`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${created.secret}`,
      },
      body: JSON.stringify({
        domainId: betaDomId,
        from: 'noreply@beta.devtest',
        to: ['user@recipient.test'],
        subject: 'Blocked by API key policy',
        text: 'Hello',
      }),
    });
    assert.equal(disallowedDomainSend.status, 403);
    assert.equal(
      ((await disallowedDomainSend.json()) as { error: { code: string } }).error.code,
      'DOMAIN_NOT_ALLOWED_FOR_KEY'
    );

    // Valid send with attachment on alpha.devtest succeeds + sets rate limit headers
    const okSend = await fetch(`${baseUrl}/v1/emails`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${created.secret}`,
      },
      body: JSON.stringify({
        domainId: alphaDomId,
        from: 'noreply@alpha.devtest',
        to: ['user@recipient.test'],
        subject: 'Welcome with attachment',
        html: '<p>Welcome to FastConnect</p>',
        text: 'Welcome to FastConnect',
        attachments: [
          {
            filename: 'receipt.txt',
            contentType: 'text/plain',
            contentBase64: Buffer.from('Receipt #42', 'utf8').toString('base64'),
          },
        ],
      }),
    });
    assert.equal(okSend.status, 202);
    assert.equal(okSend.headers.get('x-ratelimit-limit'), '10');
    const okJson = (await okSend.json()) as { id: string };

    // Rotate key -> old key rejected, new key accepted
    const rotRes = await fetch(`${baseUrl}/v1/api-keys/${created.apiKey.id}/rotate`, {
      method: 'POST',
      headers: orgA.headers,
    });
    assert.equal(rotRes.status, 200);
    const rotated = (await rotRes.json()) as { secret: string };
    assert.ok(rotated.secret.startsWith('mk_test_'));
    assert.notEqual(rotated.secret, created.secret);

    const staleAttempt = await fetch(`${baseUrl}/v1/emails`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${created.secret}` },
      body: JSON.stringify({
        domainId: alphaDomId,
        from: 'noreply@alpha.devtest',
        to: ['u@recipient.test'],
        subject: 'Stale key',
        text: 'fail',
      }),
    });
    assert.equal(staleAttempt.status, 401);

    // IP allowlist rejection
    const blockedIpKeyRes = await fetch(`${baseUrl}/v1/api-keys`, {
      method: 'POST',
      headers: orgA.headers,
      body: JSON.stringify({
        name: 'External Server Key',
        scopes: ['domains:read'],
        ipAllowlist: ['198.51.100.0/24'],
        rateLimitRpm: 100,
      }),
    });
    assert.equal(blockedIpKeyRes.status, 201);
    const blockedIpKey = (await blockedIpKeyRes.json()) as { secret: string };
    const ipReject = await fetch(`${baseUrl}/v1/domains`, {
      headers: { authorization: `Bearer ${blockedIpKey.secret}` },
    });
    assert.equal(ipReject.status, 403);
    assert.equal(((await ipReject.json()) as { error: { code: string } }).error.code, 'IP_NOT_ALLOWED');

    // Past expiration rejected at API creation (400), and already-expired key rejected at auth (401)
    const pastExpiryCreate = await fetch(`${baseUrl}/v1/api-keys`, {
      method: 'POST',
      headers: orgA.headers,
      body: JSON.stringify({
        name: 'Already Expired Key',
        scopes: ['domains:read'],
        expiresAt: '2020-01-01T00:00:00.000Z',
      }),
    });
    assert.equal(pastExpiryCreate.status, 400);
    assert.equal(
      ((await pastExpiryCreate.json()) as { error: { code: string } }).error.code,
      'INVALID_EXPIRATION'
    );

    const expiredDirect = credentialsStore.createApiKey({
      organizationId: orgA.orgId,
      name: 'Expired Direct Key',
      scopes: ['domains:read'],
      rateLimitRpm: 100,
      expiresAt: '2020-01-01T00:00:00.000Z',
    });
    const expiredAuthAttempt = await fetch(`${baseUrl}/v1/domains`, {
      headers: { authorization: `Bearer ${expiredDirect.secret}` },
    });
    assert.equal(expiredAuthAttempt.status, 401);
    assert.equal(
      ((await expiredAuthAttempt.json()) as { error: { code: string } }).error.code,
      'API_KEY_EXPIRED'
    );

    // Rate limit enforcement (limit 10 rpm; consume remaining window with rotated key)
    const multiScopeRes = await fetch(`${baseUrl}/v1/api-keys`, {
      method: 'POST',
      headers: orgA.headers,
      body: JSON.stringify({
        name: 'Multi Scope Read Key',
        scopes: ['domains:read', 'activity:read', 'analytics:read', 'webhooks:manage', 'campaigns:send'],
        rateLimitRpm: 10,
      }),
    });
    assert.equal(multiScopeRes.status, 201);
    const multiKey = (await multiScopeRes.json()) as { apiKey: { id: string }; secret: string };
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${baseUrl}/v1/domains`, {
        headers: { authorization: `Bearer ${multiKey.secret}` },
      });
      assert.equal(r.status, 200);
    }
    const rateLimited = await fetch(`${baseUrl}/v1/domains`, {
      headers: { authorization: `Bearer ${multiKey.secret}` },
    });
    assert.equal(rateLimited.status, 429);
    assert.equal(
      ((await rateLimited.json()) as { error: { code: string } }).error.code,
      'RATE_LIMIT_EXCEEDED'
    );

    // Check activity & trace while API key is active, then test revoke + permanent delete
    developerStore.recordDeliveryOutcome({
      messageId: okJson.id,
      organizationId: orgA.orgId,
      recipientEmail: 'user@recipient.test',
      state: 'accepted_remote',
      outcome: 'accepted',
      smtpCode: 250,
      enhancedCode: '2.0.0',
      smtpResponse: '250 2.0.0 OK mock-mx',
      remoteMxHost: 'mx.recipient.test',
    });

    const ovRes = await fetch(`${baseUrl}/v1/developer/overview`, { headers: orgA.headers });
    assert.equal(ovRes.status, 200);
    const ov = ((await ovRes.json()) as {
      overview: {
        activeApiKeys: number;
        today: { submitted: number; acceptedByMta: number; remoteAccepted: number };
      };
    }).overview;
    assert.equal(ov.today.submitted, 1);
    assert.equal(ov.today.acceptedByMta, 1);
    assert.equal(ov.today.remoteAccepted, 1);

    const actRes = await fetch(`${baseUrl}/v1/developer/activity?status=remote_accepted`, {
      headers: orgA.headers,
    });
    assert.equal(actRes.status, 200);
    const actJson = (await actRes.json()) as {
      items: Array<{ messageId: string; status: string; environment: string | null }>;
      total: number;
    };
    assert.equal(actJson.total, 1);
    assert.equal(actJson.items[0]?.messageId, okJson.id);
    assert.equal(actJson.items[0]?.status, 'remote_accepted');
    assert.equal(actJson.items[0]?.environment, 'test');

    const traceRes = await fetch(`${baseUrl}/v1/developer/activity/${okJson.id}`, {
      headers: orgA.headers,
    });
    assert.equal(traceRes.status, 200);
    const traceJson = (await traceRes.json()) as {
      detail: { attempts: Array<{ smtpCode: number }>; events: Array<{ eventType: string }> };
    };
    assert.equal(traceJson.detail.attempts[0]?.smtpCode, 250);
    assert.ok(traceJson.detail.events.some((e) => e.eventType === 'delivered'));

    // Usage analytics recorded rateLimitHits & emailsSubmitted
    await new Promise((r) => setTimeout(r, 15));
    const usageRes = await fetch(`${baseUrl}/v1/developer/usage?range=24h`, {
      headers: orgA.headers,
    });
    assert.equal(usageRes.status, 200);
    const usageJson = (await usageRes.json()) as {
      usage: { apiKeys: { totals: { rateLimitHits: number; emailsSubmitted: number; requestsTotal: number } } };
    };
    assert.ok(usageJson.usage.apiKeys.totals.rateLimitHits >= 1);
    assert.equal(usageJson.usage.apiKeys.totals.emailsSubmitted, 1);
    assert.ok(usageJson.usage.apiKeys.totals.requestsTotal >= 12);

    // Revoke -> active deletion guard (409) -> revoke -> permanent delete (204)
    const delBeforeRevoke = await fetch(`${baseUrl}/v1/api-keys/${created.apiKey.id}?permanent=true`, {
      method: 'DELETE',
      headers: orgA.headers,
    });
    assert.equal(delBeforeRevoke.status, 409);

    const revRes = await fetch(`${baseUrl}/v1/api-keys/${created.apiKey.id}/revoke`, {
      method: 'POST',
      headers: orgA.headers,
    });
    assert.equal(revRes.status, 200);

    const delAfterRevoke = await fetch(`${baseUrl}/v1/api-keys/${created.apiKey.id}?permanent=true`, {
      method: 'DELETE',
      headers: orgA.headers,
    });
    assert.equal(delAfterRevoke.status, 204);

    // Org B cannot see Org A activity or trace
    const orgB = await registerOrg('orgb@devtest.example', 'Org Beta');
    const crossTrace = await fetch(`${baseUrl}/v1/developer/activity/${okJson.id}`, {
      headers: orgB.headers,
    });
    assert.equal(crossTrace.status, 404);
    const crossAct = await fetch(`${baseUrl}/v1/developer/activity`, { headers: orgB.headers });
    assert.equal(crossAct.status, 200);
    assert.equal(((await crossAct.json()) as { total: number }).total, 0);
  });

  it('validates SMTP domain ownership, Argon2id reveal-once secrets, rotation, and live STARTTLS/TLS connection testing with redacted transcript', async () => {
    const org = await registerOrg('smtp-dev@devtest.example', 'SMTP Org');
    const unverifiedRes = await fetch(`${baseUrl}/v1/domains`, {
      method: 'POST',
      headers: org.headers,
      body: JSON.stringify({ domainName: 'unverified-smtp.test', sendingEnabled: true, hostingEnabled: false }),
    });
    const { domain: unverifiedDom } = (await unverifiedRes.json()) as { domain: { id: string } };

    // Unverified domain must fail 403
    const badUnverified = await fetch(`${baseUrl}/v1/smtp-credentials`, {
      method: 'POST',
      headers: org.headers,
      body: JSON.stringify({
        name: 'Blocked Key',
        domainId: unverifiedDom.id,
        allowedSenderPatterns: ['*@unverified-smtp.test'],
      }),
    });
    assert.equal(badUnverified.status, 403);

    // Global wildcard or unowned domain must fail 403
    const badGlobal = await fetch(`${baseUrl}/v1/smtp-credentials`, {
      method: 'POST',
      headers: org.headers,
      body: JSON.stringify({
        name: 'Global Bad',
        allowedSenderPatterns: ['*@other-tenant.com'],
      }),
    });
    assert.equal(badGlobal.status, 403);

    // Verified domain succeeds
    const verifiedDomId = await createAndVerifyDomain(org.headers, 'mail-ok.test');
    const smtpCreate = await fetch(`${baseUrl}/v1/smtp-credentials`, {
      method: 'POST',
      headers: org.headers,
      body: JSON.stringify({
        name: 'Transactional SMTP',
        domainId: verifiedDomId,
        environment: 'production',
        allowedSenderPatterns: ['*@mail-ok.test'],
        maxRatePerMin: 300,
      }),
    });
    assert.equal(smtpCreate.status, 201);
    const smtpJson = (await smtpCreate.json()) as {
      credential: { id: string; username: string; name: string };
      secretPassword: string;
    };
    assert.equal(smtpJson.credential.name, 'Transactional SMTP');

    // List endpoint must never leak secret password or passwordHash
    const listSmtp = await fetch(`${baseUrl}/v1/smtp-credentials`, { headers: org.headers });
    assert.equal(listSmtp.status, 200);
    const listSmtpJson = (await listSmtp.json()) as { credentials: Array<Record<string, unknown>> };
    assert.equal(listSmtpJson.credentials.length, 1);
    assert.equal(listSmtpJson.credentials[0]?.secretPassword, undefined);
    assert.equal(listSmtpJson.credentials[0]?.passwordHash, undefined);

    // Spin up real ephemeral STARTTLS + Implicit TLS mock SMTP server
    const activeSmtpCreds = {
      username: smtpJson.credential.username,
      password: smtpJson.secretPassword,
    };
    const mockSmtp = await startMockSmtpServers(activeSmtpCreds);
    smtpPorts = { starttls: mockSmtp.starttlsPort, tls: mockSmtp.implicitTlsPort };

    try {
      // Test STARTTLS live connection + optional test email
      const testStarttlsRes = await fetch(
        `${baseUrl}/v1/smtp-credentials/${smtpJson.credential.id}/test-connection`,
        {
          method: 'POST',
          headers: org.headers,
          body: JSON.stringify({
            encryption: 'starttls',
            password: smtpJson.secretPassword,
            fromEmail: 'hello@mail-ok.test',
            testRecipientEmail: 'dest@example.net',
            sendTestEmail: true,
          }),
        }
      );
      assert.equal(testStarttlsRes.status, 200);
      const starttlsOut = (await testStarttlsRes.json()) as {
        result: {
          ok: boolean;
          authVerified: boolean;
          senderAuthorized: boolean | null;
          deliveryQueued: boolean;
          tlsProtocol: string | null;
          transcript: string[];
        };
      };
      assert.equal(starttlsOut.result.ok, true);
      assert.equal(starttlsOut.result.authVerified, true);
      assert.equal(starttlsOut.result.senderAuthorized, true);
      assert.equal(starttlsOut.result.deliveryQueued, true);
      assert.ok(starttlsOut.result.tlsProtocol);
      // Password and AUTH base64 MUST be redacted from transcript!
      const joinedTranscript = starttlsOut.result.transcript.join('\n');
      assert.ok(!joinedTranscript.includes(smtpJson.secretPassword));
      assert.ok(joinedTranscript.includes('[REDACTED]'));

      // Test Implicit TLS (port 465 equivalent)
      const testTlsRes = await fetch(
        `${baseUrl}/v1/smtp-credentials/${smtpJson.credential.id}/test-connection`,
        {
          method: 'POST',
          headers: org.headers,
          body: JSON.stringify({
            encryption: 'tls',
            password: smtpJson.secretPassword,
            fromEmail: 'hello@mail-ok.test',
            sendTestEmail: false,
          }),
        }
      );
      assert.equal(testTlsRes.status, 200);
      assert.equal(((await testTlsRes.json()) as { result: { ok: boolean } }).result.ok, true);

      // Sender policy violation blocked server-side with 403 SENDER_PATTERN_MISMATCH
      const senderDeniedRes = await fetch(
        `${baseUrl}/v1/smtp-credentials/${smtpJson.credential.id}/test-connection`,
        {
          method: 'POST',
          headers: org.headers,
          body: JSON.stringify({
            encryption: 'starttls',
            password: smtpJson.secretPassword,
            fromEmail: 'spoof@unauthorized.test',
            sendTestEmail: false,
          }),
        }
      );
      assert.equal(senderDeniedRes.status, 403);
      assert.equal(
        ((await senderDeniedRes.json()) as { error: { code: string } }).error.code,
        'SENDER_PATTERN_MISMATCH'
      );

      // Rotate SMTP password -> wrong old password fails auth, rotated password succeeds
      const rotSmtp = await fetch(`${baseUrl}/v1/smtp-credentials/${smtpJson.credential.id}/rotate`, {
        method: 'POST',
        headers: org.headers,
      });
      assert.equal(rotSmtp.status, 200);
      const rotSmtpJson = (await rotSmtp.json()) as { secretPassword: string };
      assert.notEqual(rotSmtpJson.secretPassword, smtpJson.secretPassword);
      activeSmtpCreds.password = rotSmtpJson.secretPassword;

      const badPwTest = await fetch(
        `${baseUrl}/v1/smtp-credentials/${smtpJson.credential.id}/test-connection`,
        {
          method: 'POST',
          headers: org.headers,
          body: JSON.stringify({
            encryption: 'starttls',
            password: smtpJson.secretPassword,
            sendTestEmail: false,
          }),
        }
      );
      assert.equal(badPwTest.status, 200);
      assert.equal(
        ((await badPwTest.json()) as { result: { ok: boolean; authVerified: boolean } }).result.authVerified,
        false
      );

      const goodRotatedPwTest = await fetch(
        `${baseUrl}/v1/smtp-credentials/${smtpJson.credential.id}/test-connection`,
        {
          method: 'POST',
          headers: org.headers,
          body: JSON.stringify({
            encryption: 'starttls',
            password: rotSmtpJson.secretPassword,
            sendTestEmail: false,
          }),
        }
      );
      assert.equal(goodRotatedPwTest.status, 200);
      assert.equal(
        ((await goodRotatedPwTest.json()) as { result: { ok: boolean; authVerified: boolean } }).result.authVerified,
        true
      );
    } finally {
      await mockSmtp.close();
    }
  });

  it('delivers signed test webhooks via POST /v1/webhooks/:id/test and records delivery logs', async () => {
    const org = await registerOrg('wh-dev@devtest.example', 'Webhook Org');
    const received: Array<{ sig: string; body: string }> = [];
    const targetServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        received.push({
          sig: String(req.headers['x-mailforge-signature'] ?? ''),
          body: Buffer.concat(chunks).toString('utf8'),
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"received":true}');
      });
    });
    await new Promise<void>((res) => targetServer.listen(0, '127.0.0.1', () => res()));
    const targetPort = (targetServer.address() as AddressInfo).port;
    webhookTargetPort = targetPort;

    try {
      const whKeyRes = await fetch(`${baseUrl}/v1/api-keys`, {
        method: 'POST',
        headers: org.headers,
        body: JSON.stringify({ name: 'Webhook Manager', scopes: ['webhooks:manage'] }),
      });
      const { secret: whKey } = (await whKeyRes.json()) as { secret: string };

      // Private loopback IP URL is blocked by SSRF policy
      const ssrfBlocked = await fetch(`${baseUrl}/v1/webhooks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${whKey}` },
        body: JSON.stringify({
          url: `http://127.0.0.1:${targetPort}/hooks`,
          eventTypes: ['delivered'],
        }),
      });
      assert.equal(ssrfBlocked.status, 400);

      const createWh = await fetch(`${baseUrl}/v1/webhooks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${whKey}` },
        body: JSON.stringify({
          url: 'https://hooks.example.com/mail-events',
          eventTypes: ['delivered', 'bounced'],
        }),
      });
      assert.equal(createWh.status, 201);
      const { webhook, signingSecret } = (await createWh.json()) as {
        webhook: { id: string };
        signingSecret: string;
      };

      const testRes = await fetch(`${baseUrl}/v1/webhooks/${webhook.id}/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${whKey}` },
        body: JSON.stringify({ eventType: 'delivered' }),
      });
      assert.equal(testRes.status, 200);
      const testOut = (await testRes.json()) as {
        delivered: boolean;
        httpStatus: number;
        eventType: string;
      };
      assert.equal(testOut.delivered, true);
      assert.equal(testOut.httpStatus, 200);
      assert.equal(received.length, 1);

      const first = received[0]!;
      const parts = Object.fromEntries(first.sig.split(',').map((kv) => kv.split('=')));
      const expected = signWebhookPayload(signingSecret, Number(parts.t), first.body);
      assert.equal(first.sig, expected);

      const logsRes = await fetch(`${baseUrl}/v1/webhooks/deliveries`, {
        headers: { authorization: `Bearer ${whKey}` },
      });
      assert.equal(logsRes.status, 200);
      const logsJson = (await logsRes.json()) as {
        deliveries: Array<{ webhookId: string; status: string; httpStatus: number }>;
      };
      assert.equal(logsJson.deliveries.length, 1);
      assert.equal(logsJson.deliveries[0]?.webhookId, webhook.id);
      assert.equal(logsJson.deliveries[0]?.status, 'delivered');
      assert.equal(logsJson.deliveries[0]?.httpStatus, 200);
    } finally {
      targetServer.closeAllConnections();
      await new Promise<void>((res) => targetServer.close(() => res()));
    }
  });
});
