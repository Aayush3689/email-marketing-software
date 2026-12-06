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
import { InMemorySenderIdentityStore } from './sender-identities.js';
import { InMemoryWebhookStore } from './webhooks.js';

describe('Centralized Sender Identity Management & Tenant Isolation', () => {
  const logger = new StructuredLogger('sender-identities-test');
  const domainStore = new InMemoryDomainStore();
  const senderIdentityStore = new InMemorySenderIdentityStore(domainStore);
  const marketingStore = new InMemoryMarketingStore();
  const analyticsStore = new InMemoryAnalyticsStore();
  const submittedEmails: Array<{
    from: string;
    envelopeFrom?: string | undefined;
    recipients: string[];
    subject: string;
    sourceType?: string | undefined;
  }> = [];

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    publicBaseUrl: 'https://mail.test.local',
    logger,
    jwtSecret: 'test_secret_with_at_least_32_characters_here',
    authStore: new InMemoryAuthStore(),
    domainStore,
    mailboxStore: new InMemoryMailboxStore(),
    credentialsStore: new InMemoryCredentialsStore(),
    marketingStore,
    senderIdentityStore,
    webhookStore: new InMemoryWebhookStore(),
    analyticsStore,
    readiness: { checkPostgres: async () => true },
    emails: {
      store: {
        submitTransactionalEmail: async (params) => {
          submittedEmails.push({
            from: params.from,
            envelopeFrom: params.envelopeFrom,
            recipients: params.recipients,
            subject: params.subject,
            sourceType: params.sourceType,
          });
          return {
            messageId: '01930000-0000-7000-8000-000000000201',
            recipientCount: params.recipients.length,
            deduplicated: false,
          };
        },
      },
      spool: {
        writeMime: async (orgId, buf) => ({
          storageKey: `${orgId}/sender-test.eml`,
          sizeBytes: buf.byteLength,
        }),
      },
    },
  });

  let server: Server;
  let baseUrl: string;
  let orgAToken = '';
  let orgBToken = '';
  let orgAId = '';
  let orgBId = '';
  let verifiedDomainAId = '';
  let unverifiedDomainAId = '';
  let suspendedDomainAId = '';
  let disabledSendingDomainAId = '';
  let verifiedDomainBId = '';
  let primarySenderAId = '';
  let secondarySenderAId = '';

  before(async () => {
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    server.keepAliveTimeout = 60_000;
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected numeric port');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const regA = await fetch(`${baseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@org-a.test',
        password: 'StrongPassword123!',
        fullName: 'Owner A',
        organizationName: 'Org A',
      }),
    });
    const regAJson = (await regA.json()) as { accessToken: string; user: { orgId: string } };
    orgAToken = regAJson.accessToken;
    orgAId = regAJson.user.orgId;

    const regB = await fetch(`${baseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@org-b.test',
        password: 'StrongPassword123!',
        fullName: 'Owner B',
        organizationName: 'Org B',
      }),
    });
    const regBJson = (await regB.json()) as { accessToken: string; user: { orgId: string } };
    orgBToken = regBJson.accessToken;
    orgBId = regBJson.user.orgId;

    const dVerified = await domainStore.createDomain({
      organizationId: orgAId,
      domainName: 'brand-a.test',
      sendingEnabled: true,
      hostingEnabled: false,
    });
    await domainStore.markVerified(orgAId, dVerified.id);
    verifiedDomainAId = dVerified.id;

    const dUnverified = await domainStore.createDomain({
      organizationId: orgAId,
      domainName: 'unverified-a.test',
      sendingEnabled: true,
      hostingEnabled: false,
    });
    unverifiedDomainAId = dUnverified.id;

    const dSuspended = await domainStore.createDomain({
      organizationId: orgAId,
      domainName: 'suspended-a.test',
      sendingEnabled: true,
      hostingEnabled: false,
    });
    await domainStore.markVerified(orgAId, dSuspended.id);
    await domainStore.adminSetSuspended(dSuspended.id, true, 'Policy hold');
    suspendedDomainAId = dSuspended.id;

    const dDisabled = await domainStore.createDomain({
      organizationId: orgAId,
      domainName: 'nosend-a.test',
      sendingEnabled: false,
      hostingEnabled: false,
    });
    await domainStore.markVerified(orgAId, dDisabled.id);
    disabledSendingDomainAId = dDisabled.id;

    const dVerifiedB = await domainStore.createDomain({
      organizationId: orgBId,
      domainName: 'brand-b.test',
      sendingEnabled: true,
      hostingEnabled: false,
    });
    await domainStore.markVerified(orgBId, dVerifiedB.id);
    verifiedDomainBId = dVerifiedB.id;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it('validates sender identity creation rules and prevents invalid/unverified/suspended/external/duplicate identities', async () => {
    const hA = { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` };

    // Valid creation
    const okRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'FastConnect Support',
        fromEmail: 'Support@Brand-A.Test',
        replyToEmail: 'help@brand-a.test',
      }),
    });
    assert.equal(okRes.status, 201);
    const okJson = (await okRes.json()) as { senderIdentity: { id: string; fromEmail: string; status: string; verificationStatus: string } };
    assert.equal(okJson.senderIdentity.fromEmail, 'support@brand-a.test');
    assert.equal(okJson.senderIdentity.status, 'active');
    assert.equal(okJson.senderIdentity.verificationStatus, 'verified');
    primarySenderAId = okJson.senderIdentity.id;

    // Second sender identity on same verified domain
    const secondRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'Newsletter Desk',
        fromEmail: 'newsletter@brand-a.test',
      }),
    });
    assert.equal(secondRes.status, 201);
    secondarySenderAId = ((await secondRes.json()) as { senderIdentity: { id: string } }).senderIdentity.id;

    // Invalid email syntax
    const badEmailRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'Broken',
        fromEmail: 'not-an-email',
      }),
    });
    assert.equal(badEmailRes.status, 400);

    // Unverified domain
    const unverifiedRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: unverifiedDomainAId,
        name: 'Unverified',
        fromEmail: 'hello@unverified-a.test',
      }),
    });
    assert.equal(unverifiedRes.status, 403);

    // Suspended domain
    const suspendedRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: suspendedDomainAId,
        name: 'Suspended',
        fromEmail: 'hello@suspended-a.test',
      }),
    });
    assert.equal(suspendedRes.status, 403);

    // Domain with sending disabled
    const disabledDomRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: disabledSendingDomainAId,
        name: 'Disabled Sending',
        fromEmail: 'hello@nosend-a.test',
      }),
    });
    assert.equal(disabledDomRes.status, 403);

    // External From domain mismatch
    const externalRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'External Spoof',
        fromEmail: 'spoof@external-evil.com',
      }),
    });
    assert.equal(externalRes.status, 400);

    // Duplicate sender identity in same organization
    const dupRes = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'Duplicate',
        fromEmail: 'support@brand-a.test',
      }),
    });
    assert.equal(dupRes.status, 409);
  });

  it('enforces strict cross-tenant isolation so Org B cannot inspect, modify, or send with Org A sender identities', async () => {
    const hB = { 'content-type': 'application/json', authorization: `Bearer ${orgBToken}` };

    const listB = await fetch(`${baseUrl}/v1/sender-identities`, { headers: hB });
    assert.equal(listB.status, 200);
    const listBJson = (await listB.json()) as { senderIdentities: unknown[] };
    assert.equal(listBJson.senderIdentities.length, 0);

    const getAFromB = await fetch(`${baseUrl}/v1/sender-identities/${primarySenderAId}`, { headers: hB });
    assert.equal(getAFromB.status, 404);

    const patchAFromB = await fetch(`${baseUrl}/v1/sender-identities/${primarySenderAId}`, {
      method: 'PATCH',
      headers: hB,
      body: JSON.stringify({ name: 'Hijacked' }),
    });
    assert.equal(patchAFromB.status, 404);

    const deactivateAFromB = await fetch(`${baseUrl}/v1/sender-identities/${primarySenderAId}/deactivate`, {
      method: 'POST',
      headers: hB,
    });
    assert.equal(deactivateAFromB.status, 404);

    const createUsingOrgADomain = await fetch(`${baseUrl}/v1/sender-identities`, {
      method: 'POST',
      headers: hB,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'Cross Tenant',
        fromEmail: 'pirate@brand-a.test',
      }),
    });
    assert.equal(createUsingOrgADomain.status, 404);

    // Org B cannot select Org A's senderIdentityId in a broadcast
    const spoofCampB = await fetch(`${baseUrl}/v1/campaigns`, {
      method: 'POST',
      headers: hB,
      body: JSON.stringify({
        domainId: verifiedDomainBId,
        senderIdentityId: primarySenderAId,
        name: 'Cross-tenant Broadcast',
      }),
    });
    assert.equal(spoofCampB.status, 404);

    // Org B cannot select Org A's senderIdentityId in a sequence
    const spoofSeqB = await fetch(`${baseUrl}/v1/sequences`, {
      method: 'POST',
      headers: hB,
      body: JSON.stringify({
        name: 'Cross-tenant Seq',
        senderIdentityId: primarySenderAId,
      }),
    });
    assert.equal(spoofSeqB.status, 404);
  });

  it('rejects arbitrary From spoofing, blocks deactivated sender dispatch, and sends verified broadcasts', async () => {
    const hA = { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` };

    // Add a subscriber in Org A so broadcast dispatch queues 1 email
    await fetch(`${baseUrl}/v1/subscribers`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        email: 'reader@subscriber.test',
        firstName: 'Reader',
        consentSource: 'signup_form',
      }),
    });

    // Reject arbitrary From email without senderIdentityId
    const arbitraryRes = await fetch(`${baseUrl}/v1/campaigns`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        name: 'Arbitrary From Reject',
        fromEmail: 'fake@external-domain.test',
      }),
    });
    assert.equal(arbitraryRes.status, 403);

    // Reject spoofed fromEmail even when supplying valid senderIdentityId
    const spoofRes = await fetch(`${baseUrl}/v1/campaigns`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        domainId: verifiedDomainAId,
        senderIdentityId: primarySenderAId,
        name: 'Mismatch Spoof Reject',
        fromEmail: 'ceo@other-company.test',
      }),
    });
    assert.equal(spoofRes.status, 403);

    // Create campaign with authorized senderIdentityId
    const createOk = await fetch(`${baseUrl}/v1/campaigns`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        senderIdentityId: primarySenderAId,
        name: 'Valid Centralized Broadcast',
        subject: 'Hello {{firstName}}',
        htmlBody: '<p>Hi {{firstName}}</p>',
        textBody: 'Hi {{firstName}}',
      }),
    });
    assert.equal(createOk.status, 201);
    const created = (await createOk.json()) as {
      campaign: { id: string; domainId: string; senderIdentityId: string; fromEmail: string; replyTo: string | null };
    };
    assert.equal(created.campaign.domainId, verifiedDomainAId);
    assert.equal(created.campaign.senderIdentityId, primarySenderAId);
    assert.equal(created.campaign.fromEmail, 'support@brand-a.test');
    assert.equal(created.campaign.replyTo, 'help@brand-a.test');

    // Attempt PATCH to spoof fromEmail directly
    const spoofPatch = await fetch(`${baseUrl}/v1/campaigns/${created.campaign.id}`, {
      method: 'PATCH',
      headers: hA,
      body: JSON.stringify({
        senderIdentityId: primarySenderAId,
        fromEmail: 'spoof@brand-a.test',
      }),
    });
    assert.equal(spoofPatch.status, 403);

    // Deactivate sender identity -> must disappear from /available and block test/start
    const deactRes = await fetch(`${baseUrl}/v1/sender-identities/${primarySenderAId}/deactivate`, {
      method: 'POST',
      headers: hA,
    });
    assert.equal(deactRes.status, 200);

    const availRes = await fetch(`${baseUrl}/v1/sender-identities/available`, { headers: hA });
    const availJson = (await availRes.json()) as { senderIdentities: Array<{ id: string }> };
    assert.equal(availJson.senderIdentities.some((x) => x.id === primarySenderAId), false);
    assert.equal(availJson.senderIdentities.some((x) => x.id === secondarySenderAId), true);

    const sendWithDeactivated = await fetch(`${baseUrl}/v1/campaigns/${created.campaign.id}/start`, {
      method: 'POST',
      headers: hA,
    });
    assert.equal(sendWithDeactivated.status, 409);

    // Reactivate -> send-test & start succeed and deliver via verified identity
    const reactRes = await fetch(`${baseUrl}/v1/sender-identities/${primarySenderAId}/activate`, {
      method: 'POST',
      headers: hA,
    });
    assert.equal(reactRes.status, 200);

    const countBefore = submittedEmails.length;
    const testSend = await fetch(`${baseUrl}/v1/campaigns/${created.campaign.id}/send-test`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({ toEmail: 'qa@brand-a.test' }),
    });
    assert.equal(testSend.status, 200);
    assert.equal(submittedEmails[countBefore]?.from, 'support@brand-a.test');

    const startRes = await fetch(`${baseUrl}/v1/campaigns/${created.campaign.id}/start`, {
      method: 'POST',
      headers: hA,
    });
    assert.equal(startRes.status, 200);
    assert.equal(submittedEmails[countBefore + 1]?.from, 'support@brand-a.test');
    assert.equal(submittedEmails[countBefore + 1]?.sourceType, 'campaign');
  });

  it('preserves legacy unmatched drafts safely as needs_review until re-assigned to an active identity', async () => {
    const hA = { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` };

    // Simulate pre-migration legacy draft seeded directly in store
    const legacyDraft = await marketingStore.createCampaign({
      organizationId: orgAId,
      domainId: verifiedDomainAId,
      senderIdentityId: null,
      senderMigrationStatus: 'needs_review',
      templateId: '',
      name: 'Pre-Migration Draft',
      fromName: 'Legacy Sender',
      fromEmail: 'legacy@brand-a.test',
      replyTo: null,
      subject: 'Legacy draft subject',
      htmlBody: '<p>Legacy content</p>',
      textBody: 'Legacy content',
      timezone: 'UTC',
      scheduledAt: null,
      tagFilter: null,
    });

    // Editing subject preserves the draft cleanly
    const patchSubj = await fetch(`${baseUrl}/v1/campaigns/${legacyDraft.id}`, {
      method: 'PATCH',
      headers: hA,
      body: JSON.stringify({ subject: 'Updated legacy subject' }),
    });
    assert.equal(patchSubj.status, 200);

    // Sending must be blocked while senderMigrationStatus === 'needs_review' / missing senderIdentityId
    const blockedStart = await fetch(`${baseUrl}/v1/campaigns/${legacyDraft.id}/start`, {
      method: 'POST',
      headers: hA,
    });
    assert.equal(blockedStart.status, 400);

    // Assigning a centralized sender identity clears needs_review
    const assignSender = await fetch(`${baseUrl}/v1/campaigns/${legacyDraft.id}`, {
      method: 'PATCH',
      headers: hA,
      body: JSON.stringify({ senderIdentityId: secondarySenderAId }),
    });
    assert.equal(assignSender.status, 200);
    const assignedJson = (await assignSender.json()) as {
      campaign: { senderIdentityId: string; senderMigrationStatus: string; fromEmail: string };
    };
    assert.equal(assignedJson.campaign.senderIdentityId, secondarySenderAId);
    assert.equal(assignedJson.campaign.senderMigrationStatus, 'ok');
    assert.equal(assignedJson.campaign.fromEmail, 'newsletter@brand-a.test');
  });

  it('enforces centralized sender identity selection across Sequences and Automations', async () => {
    const hA = { 'content-type': 'application/json', authorization: `Bearer ${orgAToken}` };

    // Reject arbitrary fromEmail on sequence
    const badSeq = await fetch(`${baseUrl}/v1/sequences`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        name: 'Spoofed Seq',
        fromEmail: 'spoof@other.test',
      }),
    });
    assert.equal(badSeq.status, 403);

    // Reject enabling sequence without senderIdentityId
    const noSenderEnabled = await fetch(`${baseUrl}/v1/sequences`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        name: 'Enabled No Sender',
        enabled: true,
      }),
    });
    assert.equal(noSenderEnabled.status, 400);

    // Valid sequence creation with senderIdentityId
    const okSeq = await fetch(`${baseUrl}/v1/sequences`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        name: 'Welcome Drip',
        senderIdentityId: secondarySenderAId,
        enabled: true,
        steps: [{ subject: 'Day 0', htmlBody: '<p>Welcome</p>' }],
      }),
    });
    assert.equal(okSeq.status, 201);
    const seqJson = (await okSeq.json()) as {
      sequence: { id: string; senderIdentityId: string; fromEmail: string; domainId: string };
    };
    assert.equal(seqJson.sequence.senderIdentityId, secondarySenderAId);
    assert.equal(seqJson.sequence.fromEmail, 'newsletter@brand-a.test');
    assert.equal(seqJson.sequence.domainId, verifiedDomainAId);

    // Reject arbitrary fromEmail inside automation action node
    const badAuto = await fetch(`${baseUrl}/v1/automations`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        name: 'Spoof Auto',
        triggerType: 'api_event',
        nodes: [
          {
            id: 'n1',
            type: 'action_send_email',
            label: 'Spoofed Send',
            config: { fromEmail: 'spoof@external.test' },
          },
        ],
        edges: [],
      }),
    });
    assert.equal(badAuto.status, 403);

    // Valid automation email node using Org A's senderIdentityId
    const okAuto = await fetch(`${baseUrl}/v1/automations`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        name: 'Authorized Auto',
        triggerType: 'api_event',
        nodes: [
          {
            id: 'n1',
            type: 'action_send_email',
            label: 'Welcome Email',
            config: { senderIdentityId: primarySenderAId },
          },
        ],
        edges: [],
      }),
    });
    assert.equal(okAuto.status, 201);
    const autoJson = (await okAuto.json()) as {
      automation: { nodes: Array<{ config: { fromEmail?: string; domainId?: string } }> };
    };
    assert.equal(autoJson.automation.nodes[0]?.config.fromEmail, 'support@brand-a.test');
    assert.equal(autoJson.automation.nodes[0]?.config.domainId, verifiedDomainAId);
  });
});
