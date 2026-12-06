import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createApp } from './app.js';
import { hashPasswordArgon2id } from './auth/security.js';
import { loadConfig } from './config.js';
import { RabbitMqManagementClient } from './infra/connectors.js';
import { StructuredLogger } from './logger.js';
import { AdminControlStore } from './routes/admin.js';
import { InMemoryAnalyticsStore } from './routes/analytics.js';
import { InMemoryAuthStore } from './routes/auth.js';
import { InMemoryMarketingStore } from './routes/campaigns.js';
import { InMemoryCredentialsStore } from './routes/credentials.js';
import { InMemoryDeveloperStore, PgDeveloperStore } from './routes/developer.js';
import {
  createHttpMtaSyncClient,
  InMemoryDomainStore,
} from './routes/domains.js';
import {
  createNodeDnsAdapter,
  getInfraDnsConfig,
  runFullDomainDiagnostics,
} from './services/dns-verifier.js';
import { LocalSpoolWriter, PgEmailSubmissionStore, S3SpoolWriter } from './routes/emails.js';
import { InMemoryMailboxStore } from './routes/mailboxes.js';
import type { ReadinessDeps } from './routes/health.js';
import {
  assertAuthorizedSenderIdentity,
  InMemorySenderIdentityStore,
} from './routes/sender-identities.js';
import { InMemoryWebhookStore } from './routes/webhooks.js';
import { PgMarketingPlatformStore, runMarketingBackgroundTick } from './stores/pg-marketing-platform-store.js';
import { PgSenderIdentityStore } from './stores/pg-sender-identity-store.js';
import { InMemoryDnsProviderStore } from './stores/dns-provider-store.js';
import { PgDnsProviderStore } from './stores/pg-dns-provider-store.js';
import { runDnsSyncWorkerTick } from './services/dns-providers/dns-sync-worker.js';
import {
  PgAnalyticsStore,
  PgAuthStore,
  PgCredentialsStore,
  PgDomainStore,
  PgMailboxStore,
  PgWebhookStore,
} from './stores/pg-stores.js';

const config = loadConfig();
const logger = new StructuredLogger('api');
const pgPool = new Pool({ connectionString: config.DATABASE_URL, max: 20 });
const useInMemory = process.env.USE_IN_MEMORY_STORES === 'true';

const authStore = useInMemory ? new InMemoryAuthStore() : new PgAuthStore(pgPool);
const domainStore = useInMemory ? new InMemoryDomainStore() : new PgDomainStore(pgPool);
const dnsProviderStore = useInMemory
  ? new InMemoryDnsProviderStore()
  : new PgDnsProviderStore(pgPool);
const mailboxStore = useInMemory ? new InMemoryMailboxStore() : new PgMailboxStore(pgPool);
const credentialsStore = useInMemory
  ? new InMemoryCredentialsStore()
  : new PgCredentialsStore(pgPool);
const developerStore = useInMemory
  ? new InMemoryDeveloperStore(credentialsStore)
  : new PgDeveloperStore(pgPool, credentialsStore);
const marketingStore = useInMemory ? new InMemoryMarketingStore() : new PgMarketingPlatformStore(pgPool);
const senderIdentityStore = useInMemory
  ? new InMemorySenderIdentityStore(domainStore)
  : new PgSenderIdentityStore(pgPool);
const webhookStore = useInMemory
  ? new InMemoryWebhookStore()
  : new PgWebhookStore(pgPool, process.env.KEY_ENCRYPTION_SECRET ?? config.JWT_ACCESS_SECRET);
const analyticsStore = useInMemory ? new InMemoryAnalyticsStore() : new PgAnalyticsStore(pgPool);

const readiness: ReadinessDeps = {
  checkPostgres: async () => {
    const result = await pgPool.query('SELECT 1');
    return result.rowCount === 1;
  },
};

const rabbitMqManagement = config.RABBITMQ_MANAGEMENT_URL
  ? new RabbitMqManagementClient(
      config.RABBITMQ_MANAGEMENT_URL,
      config.RABBITMQ_USER,
      config.RABBITMQ_PASSWORD
    )
  : undefined;

const adminStore = new AdminControlStore({
  authStore,
  domainStore,
  analyticsStore,
  infra: {
    readiness,
    ...(!useInMemory ? { pgPool } : {}),
    ...(config.REDIS_URL ? { redisUrl: config.REDIS_URL } : {}),
    ...(config.MAIL_ENGINE_CONTROL_TOKEN
      ? { mtaControlToken: config.MAIL_ENGINE_CONTROL_TOKEN }
      : {}),
    ...(rabbitMqManagement ? { rabbitMqManagement } : {}),
  },
});

if (config.MAIL_ENGINE_CONTROL_URL) {
  adminStore.registerNode(
    {
      id: config.MAIL_ENGINE_NODE_ID,
      hostname: new URL(config.MAIL_ENGINE_CONTROL_URL).hostname,
      roles: ['ingress', 'outbound', 'inbound'],
      controlUrl: config.MAIL_ENGINE_CONTROL_URL,
    },
    { userId: 'system-bootstrap', ip: null }
  );
}

const mtaDomainSync = createHttpMtaSyncClient(
  config.MAIL_ENGINE_CONTROL_URL,
  config.MAIL_ENGINE_CONTROL_TOKEN
);

const app = createApp({
  corsOrigins: config.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  adminCorsOrigins: config.ADMIN_CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  logger,
  jwtSecret: config.JWT_ACCESS_SECRET,
  authStore,
  domainStore,
  mtaDomainSync,
  mailboxStore,
  credentialsStore,
  developerStore,
  smtpConfigResolver: () => {
    const host =
      config.SMTP_PUBLIC_HOST?.trim() ||
      config.MAIL_HELO_DOMAIN.trim() ||
      (config.PRIMARY_DOMAIN ? `mx1.${config.PRIMARY_DOMAIN.trim()}` : 'mx1.fastconnect.in');
    const connectHost = config.SMTP_INTERNAL_HOST?.trim() || host;
    const connectStarttlsPort = config.SMTP_INTERNAL_HOST?.trim()
      ? config.SMTP_INTERNAL_PORT_STARTTLS
      : config.SMTP_PUBLIC_PORT_STARTTLS;
    const connectTlsPort = config.SMTP_INTERNAL_HOST?.trim()
      ? config.SMTP_INTERNAL_PORT_TLS
      : config.SMTP_PUBLIC_PORT_TLS;
    const rejectUnauthorized =
      config.SMTP_TEST_REJECT_UNAUTHORIZED ?? !config.SMTP_INTERNAL_HOST?.trim();
    return {
      connectionInfo: {
        host,
        starttlsPort: config.SMTP_PUBLIC_PORT_STARTTLS,
        implicitTlsPort: config.SMTP_PUBLIC_PORT_TLS,
        authRequired: true,
        authMethods: ['PLAIN', 'LOGIN'],
        tlsRequired: true,
        starttlsSupported: true,
        implicitTlsSupported: true,
        notes: [
          `STARTTLS upgrades plaintext submission on port ${config.SMTP_PUBLIC_PORT_STARTTLS} before advertising AUTH PLAIN / LOGIN.`,
          `Implicit TLS negotiates encryption immediately on connect on port ${config.SMTP_PUBLIC_PORT_TLS}.`,
          'Your MAIL FROM sender address must match both the credential sender pattern and a verified sending domain.',
        ],
      },
      connectHost,
      connectStarttlsPort,
      connectTlsPort,
      rejectUnauthorized,
    };
  },
  marketingStore,
  senderIdentityStore,
  webhookStore,
  analyticsStore,
  adminStore,
  readiness,
  emails: {
    store: new PgEmailSubmissionStore(pgPool),
    spool:
      config.SPOOL_BACKEND === 's3' && config.S3_ENDPOINT
        ? new S3SpoolWriter({
            endpoint: config.S3_ENDPOINT,
            region: config.S3_REGION,
            bucket: config.S3_BUCKET,
            accessKey: config.S3_ACCESS_KEY ?? '',
            secretKey: config.S3_SECRET_KEY ?? '',
          })
        : new LocalSpoolWriter(config.SPOOL_DIR),
  },
  dnsProviderStore,
  dnsAutoApplyEnabled: config.DNS_AUTO_APPLY_ENABLED,
  dnsServerEnvironment:
    config.DNS_PROVIDER_ENVIRONMENT ??
    (config.NODE_ENV === 'production' ? 'production' : 'sandbox'),
  dnsPublicAppUrl:
    config.PUBLIC_APP_URL ??
    config.CORS_ORIGINS.split(',')[0]?.trim() ??
    'http://localhost:5173',
  ...(config.DNS_OUTBOUND_PUBLIC_IP ? { dnsOutboundPublicIp: config.DNS_OUTBOUND_PUBLIC_IP } : {}),
  ...(config.AWS_ROUTE53_TRUSTED_ACCOUNT_ID
    ? { dnsRoute53TrustedAccountId: config.AWS_ROUTE53_TRUSTED_ACCOUNT_ID }
    : {}),
  ...(config.AWS_ROUTE53_CFN_TEMPLATE_URL
    ? { dnsRoute53CfnTemplateUrl: config.AWS_ROUTE53_CFN_TEMPLATE_URL }
    : {}),
});

const server = app.listen(config.API_PORT, config.API_HOST, () => {
  logger.info('API server started', {
    host: config.API_HOST,
    port: config.API_PORT,
    env: config.NODE_ENV,
    persistence: useInMemory ? 'in-memory' : 'postgres',
  });
});

async function bootstrapFromEnv(): Promise<void> {
  await adminStore.hydrateFromPostgres();
  if (!config.ADMIN_BOOTSTRAP_EMAIL || !config.ADMIN_BOOTSTRAP_PASSWORD) return;

  let orgId: string;
  if (authStore instanceof PgAuthStore) {
    const existing = await authStore.findUserByEmail(config.ADMIN_BOOTSTRAP_EMAIL);
    if (existing?.orgId) {
      orgId = existing.orgId;
    } else {
      const passwordHash = await hashPasswordArgon2id(config.ADMIN_BOOTSTRAP_PASSWORD);
      const seeded = await authStore.seedSuperAdminFromBootstrap({
        email: config.ADMIN_BOOTSTRAP_EMAIL,
        fullName: config.ADMIN_BOOTSTRAP_ORG,
        passwordHash,
        organizationName: config.ADMIN_BOOTSTRAP_ORG,
      });
      orgId = seeded.orgId;
    }
  } else {
    const existing = await authStore.findUserByEmail(config.ADMIN_BOOTSTRAP_EMAIL);
    if (existing) return;
    const passwordHash = await hashPasswordArgon2id(config.ADMIN_BOOTSTRAP_PASSWORD);
    orgId = randomUUID();
    const userId = randomUUID();
    (authStore as InMemoryAuthStore).seedUser({
      id: userId,
      email: config.ADMIN_BOOTSTRAP_EMAIL.toLowerCase(),
      fullName: config.ADMIN_BOOTSTRAP_ORG,
      passwordHash,
      status: 'active',
      platformRole: 'super_admin',
      orgId,
      orgRole: 'owner',
      mfaEnabled: false,
    });
    adminStore.upsertOrganization({
      id: orgId,
      name: config.ADMIN_BOOTSTRAP_ORG,
      slug: 'primary',
      status: 'active',
      sendingMode: 'live',
      dailySendLimit: 100_000,
      monthlySendLimit: 3_000_000,
      defaultIpPoolId: null,
      createdAt: new Date().toISOString(),
    });
  }

  if (config.PRIMARY_DOMAIN) {
    const normalized = config.PRIMARY_DOMAIN.toLowerCase();
    const existingDomains = await domainStore.listDomains(orgId);
    if (!existingDomains.some((d) => d.domainName === normalized)) {
      const dom = await domainStore.createDomain({
        organizationId: orgId,
        domainName: normalized,
        sendingEnabled: true,
        hostingEnabled: true,
      });
      await domainStore.markVerified(orgId, dom.id);
      logger.info('Bootstrapped primary domain & workspace from environment', {
        organizationId: orgId,
        domainId: dom.id,
        domainName: dom.domainName,
        adminEmail: config.ADMIN_BOOTSTRAP_EMAIL.toLowerCase(),
      });
    }
  }
}

void bootstrapFromEnv().catch((err) => {
  logger.error('Failed bootstrapping environment workspace', {
    error: err instanceof Error ? err.message : String(err),
  });
});

// Background periodic DNS re-verification for pending domains and stale diagnostics
const dnsAutoTimer = setInterval(() => {
  if (useInMemory || !domainStore.listAllDomains) return;
  void (async () => {
    try {
      const all = await domainStore.listAllDomains!();
      const now = Date.now();
      const pendingOrStale = all.filter((d) => {
        if (d.isSuspended) return false;
        const lastMs = d.lastDnsCheckedAt ? Date.parse(d.lastDnsCheckedAt) : 0;
        if (!d.ownershipVerifiedAt) return now - lastMs > 120_000;
        return now - lastMs > 6 * 60 * 60 * 1000;
      });
      if (pendingOrStale.length === 0) return;

      const adapter = createNodeDnsAdapter(config.DNS_CHECK_TIMEOUT_MS);
      const mtaStatus = await mtaDomainSync.getDkimStatus().catch(() => null);
      for (const dom of pendingOrStale.slice(0, 5)) {
        const keys = domainStore.listDkimKeys ? await domainStore.listDkimKeys(dom.id) : [];
        const mtaLoaded = mtaStatus?.activeSelectors?.[dom.domainName.toLowerCase()];
        const report = await runFullDomainDiagnostics(
          { ...dom, dkimKeys: keys, mtaLoadedSelectors: mtaLoaded },
          adapter,
          getInfraDnsConfig()
        );
        if (report.ownershipMatched && !dom.ownershipVerifiedAt) {
          await domainStore.markVerified(dom.organizationId, dom.id);
        }
        await domainStore.recordDnsCheckResult?.(dom.id, report);
      }
    } catch (err) {
      logger.warn('Background DNS verification sweep skipped', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
}, 120_000);
dnsAutoTimer.unref();

const dnsProviderSyncTimer = setInterval(() => {
  if (useInMemory) return;
  void runDnsSyncWorkerTick({
    dnsProviderStore,
    domainStore,
    dnsAdapter: createNodeDnsAdapter(config.DNS_CHECK_TIMEOUT_MS),
    autoApplyEnabled: config.DNS_AUTO_APPLY_ENABLED,
  }).catch((err) => {
    logger.warn('Automatic DNS sync worker tick failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  });
}, config.DNS_SYNC_POLL_INTERVAL_MS);
dnsProviderSyncTimer.unref();

const marketingAutoTimer = setInterval(() => {
  if (useInMemory || !(marketingStore instanceof PgMarketingPlatformStore)) return;
  void runMarketingBackgroundTick({
    pool: pgPool,
    marketingStore,
    dispatchCampaign: async (campaign) => {
      const emailStore = new PgEmailSubmissionStore(pgPool);
      const spool =
        config.SPOOL_BACKEND === 's3' && config.S3_ENDPOINT
          ? new S3SpoolWriter({
              endpoint: config.S3_ENDPOINT,
              region: config.S3_REGION,
              bucket: config.S3_BUCKET,
              accessKey: config.S3_ACCESS_KEY ?? '',
              secretKey: config.S3_SECRET_KEY ?? '',
            })
          : new LocalSpoolWriter(config.SPOOL_DIR);
      if (!campaign.senderIdentityId || campaign.senderMigrationStatus === 'needs_review') {
        throw new Error('Scheduled broadcast requires an active verified sender identity');
      }
      const verifiedSender = await assertAuthorizedSenderIdentity({
        orgId: campaign.organizationId,
        senderIdentityId: campaign.senderIdentityId,
        senderIdentityStore,
        domainStore,
      });
      if (campaign.fromEmail && campaign.fromEmail.trim().toLowerCase() !== verifiedSender.identity.fromEmail.toLowerCase()) {
        throw new Error('Broadcast From email does not match its assigned sender identity');
      }
      const dom = verifiedSender.domain;
      const { eligible } = await marketingStore.estimateBroadcastAudience(
        campaign.organizationId,
        campaign.audienceSpec ?? { mode: 'all' }
      );
      await marketingStore.snapshotCampaignRecipients(campaign.organizationId, campaign.id, eligible);
      const fromAddr = verifiedSender.identity.fromEmail;
      const replyToAddr = campaign.replyTo ?? verifiedSender.identity.replyToEmail;
      const { buildBasicRfc5322Mime } = await import('./routes/emails.js');
      const { instrumentTrackedEmail, renderPersonalizedContent, buildSubscriberVarMap, htmlToPlainText } = await import('./services/marketing-engine.js');
      const { uuidv7 } = await import('./utils/uuidv7.js');
      const baseUrl = process.env.PUBLIC_BASE_URL || (config.PRIMARY_DOMAIN ? `https://${config.PRIMARY_DOMAIN}` : 'http://localhost:4000');
      let sent = 0;
      for (const c of eligible) {
        const vars = buildSubscriberVarMap(c);
        const subj = renderPersonalizedContent(campaign.subject || campaign.name, vars);
        const htmlRaw = renderPersonalizedContent(campaign.htmlBody || '', vars);
        const textRaw = renderPersonalizedContent(campaign.textBody || htmlToPlainText(htmlRaw), vars);
        const recipientId = uuidv7();
        const tracked = await instrumentTrackedEmail({
          baseUrl,
          organizationId: campaign.organizationId,
          messageId: uuidv7(),
          recipientEmail: c.email,
          campaignId: campaign.id,
          domainId: dom.id,
          subscriberId: c.id,
          htmlBody: htmlRaw,
          textBody: textRaw,
          createTrackingToken: async (t) => analyticsStore.createTrackingToken(t),
        });
        const envFrom = dom.customReturnPathDomain ? `bounces+${recipientId}@${dom.customReturnPathDomain}` : fromAddr;
        const mime = buildBasicRfc5322Mime({
          from: campaign.fromName ? `${campaign.fromName} <${fromAddr}>` : fromAddr,
          to: [c.email],
          subject: subj,
          html: tracked.html,
          text: tracked.text,
          headers: {
            ...(replyToAddr ? { 'Reply-To': replyToAddr } : {}),
            ...tracked.headers,
          },
        });
        const sp = await spool.writeMime(campaign.organizationId, mime);
        const res = await emailStore.submitTransactionalEmail({
          organizationId: campaign.organizationId,
          domainId: dom.id,
          from: fromAddr,
          envelopeFrom: envFrom,
          recipients: [c.email],
          subject: subj,
          bodyStorageKey: sp.storageKey,
          sizeBytes: sp.sizeBytes,
          sourceType: 'campaign',
          campaignId: campaign.id,
          recipientId,
          routingKey: 'mail.outbound.bulk',
        });
        await marketingStore.markCampaignRecipientStatus(campaign.id, c.email, 'queued', res.messageId);
        sent += 1;
      }
      return sent;
    },
    sendSequenceStepEmail: async (step) => {
      if (!step.senderIdentityId) return;
      const verifiedSender = await assertAuthorizedSenderIdentity({
        orgId: step.organizationId,
        senderIdentityId: step.senderIdentityId,
        senderIdentityStore,
        domainStore,
      });
      const dom = verifiedSender.domain;
      const emailStore = new PgEmailSubmissionStore(pgPool);
      const spool = new LocalSpoolWriter(config.SPOOL_DIR);
      const { buildBasicRfc5322Mime } = await import('./routes/emails.js');
      const { uuidv7 } = await import('./utils/uuidv7.js');
      const fromAddr = verifiedSender.identity.fromEmail;
      const replyToAddr = step.replyTo ?? verifiedSender.identity.replyToEmail;
      const rcptId = uuidv7();
      const envFrom = dom.customReturnPathDomain ? `bounces+${rcptId}@${dom.customReturnPathDomain}` : fromAddr;
      const mime = buildBasicRfc5322Mime({
        from: step.fromName ? `${step.fromName} <${fromAddr}>` : fromAddr,
        to: [step.recipientEmail],
        subject: step.subject,
        html: step.htmlBody,
        text: step.textBody,
        headers: replyToAddr ? { 'Reply-To': replyToAddr } : {},
      });
      const sp = await spool.writeMime(step.organizationId, mime);
      await emailStore.submitTransactionalEmail({
        organizationId: step.organizationId,
        domainId: dom.id,
        from: fromAddr,
        envelopeFrom: envFrom,
        recipients: [step.recipientEmail],
        subject: step.subject,
        bodyStorageKey: sp.storageKey,
        sizeBytes: sp.sizeBytes,
        sourceType: 'campaign',
        recipientId: rcptId,
        routingKey: 'mail.outbound.bulk',
      });
    },
  }).catch(() => undefined);
}, 20_000);
marketingAutoTimer.unref();

async function shutdown(signal: string): Promise<void> {
  clearInterval(dnsAutoTimer);
  clearInterval(dnsProviderSyncTimer);
  clearInterval(marketingAutoTimer);
  logger.info('Shutting down API server', { signal });
  server.close(async () => {
    await pgPool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
