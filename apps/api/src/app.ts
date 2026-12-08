import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { StructuredLogger } from './logger.js';
import type { ApiKeyAuthenticator, ApiKeyUsageEvent } from './auth/security.js';
import { AppError, createErrorHandler } from './middleware/error-handler.js';
import { type AdminControlStore, createAdminRouter } from './routes/admin.js';
import {
  type AnalyticsStore,
  createAnalyticsRouter,
  createPublicTrackingRouter,
  InMemoryAnalyticsStore,
} from './routes/analytics.js';
import { type AuthStore, createAuthRouter, type UserAccount } from './routes/auth.js';
import { type CampaignRecord, createMarketingRouter, type MarketingStore } from './routes/campaigns.js';
import { createMarketingPlatformRouter } from './routes/marketing-platform.js';
import {
  createCredentialsRouter,
  type CredentialsStore,
  type SmtpRuntimeEndpointConfig,
} from './routes/credentials.js';
import {
  createDeveloperRouter,
  type DeveloperStore,
  InMemoryDeveloperStore,
} from './routes/developer.js';
import {
  createDomainsRouter,
  type DomainStore,
  type MtaDomainSyncClient,
} from './routes/domains.js';
import { createDnsProvidersRouter } from './routes/dns-providers.js';
import type { DnsProviderAdapter, ProviderFetchFn } from './services/dns-providers/types.js';
import type { DnsProviderStore } from './stores/dns-provider-store.js';
import { InMemoryDnsProviderStore } from './stores/dns-provider-store.js';
import type { DnsLookupAdapter } from './services/dns-verifier.js';
import {
  buildBasicRfc5322Mime,
  createEmailsRouter,
  formatRfc5322AddressHeader,
  type EmailSubmissionStore,
  type SpoolWriter,
} from './routes/emails.js';
import {
  buildSubscriberVarMap,
  compileBlocksToHtmlAndText,
  htmlToPlainText,
  instrumentTrackedEmail,
  renderPersonalizedContent,
} from './services/marketing-engine.js';
import { uuidv7 } from './utils/uuidv7.js';
import {
  ApiMetricsCollector,
  createHealthRouter,
  createHttpMetricsMiddleware,
  type ReadinessDeps,
} from './routes/health.js';
import { createMailboxesRouter, type MailboxStore } from './routes/mailboxes.js';
import {
  assertAuthorizedSenderIdentity,
  createSenderIdentitiesRouter,
  type SenderIdentityStore,
} from './routes/sender-identities.js';
import { createWebhooksRouter, type deliverWebhookSigned, type WebhookStore } from './routes/webhooks.js';
import type { runLiveSmtpConnectionTest } from './services/smtp-tester.js';

export interface AppDependencies {
  corsOrigins: string[];
  adminCorsOrigins?: string[];
  publicBaseUrl?: string;
  logger: StructuredLogger;
  readiness: ReadinessDeps;
  jwtSecret?: string;
  authStore?: AuthStore;
  domainStore?: DomainStore;
  dnsProviderStore?: DnsProviderStore;
  isAutoDnsSetupEnabled?: () => boolean;
  dnsAutoApplyEnabled?: boolean;
  dnsServerEnvironment?: 'sandbox' | 'production';
  dnsPublicAppUrl?: string;
  dnsOAuthCallbackBaseUrl?: string;
  dnsOutboundPublicIp?: string;
  dnsRoute53TrustedAccountId?: string;
  dnsRoute53CfnTemplateUrl?: string;
  dnsProviderCustomAdapters?: ReadonlyMap<string, DnsProviderAdapter>;
  dnsProviderHttpFetch?: ProviderFetchFn;
  dnsAdapter?: DnsLookupAdapter;
  mtaDomainSync?: MtaDomainSyncClient;
  mailboxStore?: MailboxStore;
  credentialsStore?: CredentialsStore;
  developerStore?: DeveloperStore;
  smtpConfigResolver?: () => SmtpRuntimeEndpointConfig;
  smtpConnectionTester?: typeof runLiveSmtpConnectionTest;
  deliverWebhook?: typeof deliverWebhookSigned;
  marketingStore?: MarketingStore;
  senderIdentityStore?: SenderIdentityStore;
  webhookStore?: WebhookStore;
  analyticsStore?: AnalyticsStore;
  adminStore?: AdminControlStore;
  emails?: {
    store: EmailSubmissionStore;
    spool: SpoolWriter;
  };
  onPasswordResetRequested?: (input: {
    user: UserAccount;
    resetToken: string;
    expiresAt: number;
    resetUrl: string;
  }) => Promise<void> | void;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  const tenantCors = cors({
    origin: deps.corsOrigins,
    credentials: true,
  });
  const adminCors = cors({
    origin: deps.adminCorsOrigins ?? deps.corsOrigins,
    credentials: true,
  });
  app.use('/v1', tenantCors);
  app.use('/admin/v1', adminCors);
  app.use(express.json({ limit: '16mb' }));

  app.use((req, res, next) => {
    const incomingId = req.header('x-request-id');
    const requestId =
      incomingId && /^[a-zA-Z0-9._-]{1,64}$/.test(incomingId) ? incomingId : randomUUID();
    res.setHeader('x-request-id', requestId);
    next();
  });

  const metricsCollector = new ApiMetricsCollector();
  app.use(createHttpMetricsMiddleware(metricsCollector));
  app.use(createHealthRouter(deps.readiness, metricsCollector));

  const resolveAutoDnsEnabled =
    deps.isAutoDnsSetupEnabled ??
    (deps.adminStore
      ? () => Boolean(deps.adminStore!.getCurrentSettings().autoDnsSetupEnabled)
      : () => true);

  app.get('/v1', (_req, res) => {
    res.status(200).json({
      name: 'Mail Infrastructure API',
      version: 'v1',
      status: 'operational',
    });
  });

  app.get('/v1/features', (_req, res) => {
    res.status(200).json({
      autoDnsSetupEnabled: resolveAutoDnsEnabled(),
    });
  });

  const apiKeysAuthenticator: ApiKeyAuthenticator | undefined = deps.credentialsStore
    ? {
        findActiveByHash: (h: string) => deps.credentialsStore!.findActiveByHash(h),
        touchLastUsed: (id: string) => deps.credentialsStore!.touchLastUsed(id),
        recordUsage: (ev: ApiKeyUsageEvent) => deps.credentialsStore!.recordUsage(ev),
      }
    : undefined;

  const effectiveDeveloperStore: DeveloperStore | undefined =
    deps.developerStore ??
    (deps.credentialsStore ? new InMemoryDeveloperStore(deps.credentialsStore) : undefined);

  const appPublicBaseUrl =
    deps.dnsPublicAppUrl ||
    deps.corsOrigins[0] ||
    deps.publicBaseUrl ||
    process.env.PUBLIC_APP_URL ||
    'http://localhost:5173';

  if (deps.jwtSecret && deps.authStore) {
    app.use(
      '/v1',
      createAuthRouter({
        store: deps.authStore,
        jwtSecret: deps.jwtSecret,
        appPublicBaseUrl,
        sendPasswordResetEmail: async (input) => {
          if (deps.onPasswordResetRequested) {
            await deps.onPasswordResetRequested(input);
          }

          if (!deps.emails || !deps.domainStore || !input.user.orgId) {
            deps.logger.info('Password reset token issued', { userId: input.user.id });
            return;
          }

          const orgDomains = await deps.domainStore.listDomains(input.user.orgId);
          const readyDomain = orgDomains.find(
            (d) => Boolean(d.ownershipVerifiedAt) && d.sendingEnabled && !d.isSuspended
          );
          if (!readyDomain) {
            deps.logger.info('Password reset requested without verified org domain', {
              userId: input.user.id,
            });
            return;
          }

          const escapeHtml = (value: string) =>
            value
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;');
          const fromAddr = `security@${readyDomain.domainName}`;
          const subject = 'Reset your FastConnect password';
          const html = [
            `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1E2220">`,
            `<h2 style="margin-bottom:12px">Reset your FastConnect password</h2>`,
            `<p>Hi ${escapeHtml(input.user.fullName)},</p>`,
            `<p>We received a request to reset the password for <strong>${escapeHtml(input.user.email)}</strong>. This reset token expires in 30 minutes.</p>`,
            `<p style="margin:20px 0"><a href="${escapeHtml(input.resetUrl)}" style="display:inline-block;background:#0E6B53;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Reset Password</a></p>`,
            `<p>Or paste this reset token on the login screen:</p>`,
            `<pre style="background:#FAF8F4;border:1px solid #DCD6C8;padding:10px 12px;border-radius:6px;word-break:break-all">${escapeHtml(input.resetToken)}</pre>`,
            `<p style="font-size:12px;color:#5C6460">If you did not request a password reset, you can safely ignore this email.</p>`,
            `</div>`,
          ].join('');
          const text = [
            `Reset your FastConnect password`,
            ``,
            `Hi ${input.user.fullName},`,
            `We received a request to reset the password for ${input.user.email}. This token expires in 30 minutes.`,
            ``,
            `Open link: ${input.resetUrl}`,
            `Reset token: ${input.resetToken}`,
            ``,
            `If you did not request this, you can safely ignore this email.`,
          ].join('\n');

          const mime = buildBasicRfc5322Mime({
            from: `FastConnect Security <${fromAddr}>`,
            to: [input.user.email],
            subject,
            html,
            text,
          });
          const spooled = await deps.emails.spool.writeMime(input.user.orgId, mime);
          await deps.emails.store.submitTransactionalEmail({
            organizationId: input.user.orgId,
            domainId: readyDomain.id,
            from: fromAddr,
            envelopeFrom: readyDomain.customReturnPathDomain
              ? `bounces@${readyDomain.customReturnPathDomain}`
              : fromAddr,
            recipients: [input.user.email],
            subject,
            bodyStorageKey: spooled.storageKey,
            sizeBytes: spooled.sizeBytes,
          });
          deps.logger.info('Password reset email queued for delivery', { userId: input.user.id });
        },
      })
    );
  }
  if (deps.jwtSecret && deps.domainStore) {
    app.use(
      '/v1',
      createDomainsRouter({
        store: deps.domainStore,
        jwtSecret: deps.jwtSecret,
        ...(apiKeysAuthenticator ? { apiKeys: apiKeysAuthenticator } : {}),
        ...(deps.dnsAdapter ? { dnsAdapter: deps.dnsAdapter } : {}),
        ...(deps.mtaDomainSync ? { mtaSync: deps.mtaDomainSync } : {}),
      })
    );
    app.use(
      '/v1',
      createDnsProvidersRouter({
        dnsProviderStore: deps.dnsProviderStore ?? new InMemoryDnsProviderStore(),
        domainStore: deps.domainStore,
        jwtSecret: deps.jwtSecret,
        isAutoDnsSetupEnabled: resolveAutoDnsEnabled,
        ...(deps.dnsAdapter ? { dnsAdapter: deps.dnsAdapter } : {}),
        ...(deps.dnsAutoApplyEnabled !== undefined ? { autoApplyEnabled: deps.dnsAutoApplyEnabled } : {}),
        ...(deps.dnsServerEnvironment !== undefined ? { serverEnvironment: deps.dnsServerEnvironment } : {}),
        ...(deps.dnsPublicAppUrl ? { publicAppUrl: deps.dnsPublicAppUrl } : {}),
        ...(deps.dnsOAuthCallbackBaseUrl ? { oauthCallbackBaseUrl: deps.dnsOAuthCallbackBaseUrl } : {}),
        ...(deps.dnsOutboundPublicIp ? { outboundPublicIp: deps.dnsOutboundPublicIp } : {}),
        ...(deps.dnsRoute53TrustedAccountId ? { route53TrustedAccountId: deps.dnsRoute53TrustedAccountId } : {}),
        ...(deps.dnsRoute53CfnTemplateUrl ? { route53CfnTemplateUrl: deps.dnsRoute53CfnTemplateUrl } : {}),
        ...(deps.dnsProviderCustomAdapters ? { customAdapters: deps.dnsProviderCustomAdapters } : {}),
        ...(deps.dnsProviderHttpFetch ? { httpFetch: deps.dnsProviderHttpFetch } : {}),
      })
    );
  }
  if (deps.jwtSecret && deps.mailboxStore) {
    app.use(
      '/v1',
      createMailboxesRouter({
        store: deps.mailboxStore,
        jwtSecret: deps.jwtSecret,
        ...(deps.domainStore ? { domainStore: deps.domainStore } : {}),
      })
    );
  }
  if (deps.jwtSecret && deps.credentialsStore) {
    app.use(
      '/v1',
      createCredentialsRouter({
        store: deps.credentialsStore,
        jwtSecret: deps.jwtSecret,
        ...(deps.domainStore ? { domainStore: deps.domainStore } : {}),
        ...(deps.smtpConfigResolver ? { smtpConfigResolver: deps.smtpConfigResolver } : {}),
        ...(deps.smtpConnectionTester ? { smtpConnectionTester: deps.smtpConnectionTester } : {}),
      })
    );
  }
  if (deps.jwtSecret && effectiveDeveloperStore) {
    app.use(
      '/v1',
      createDeveloperRouter({
        store: effectiveDeveloperStore,
        jwtSecret: deps.jwtSecret,
        ...(apiKeysAuthenticator ? { apiKeys: apiKeysAuthenticator } : {}),
        ...(deps.smtpConfigResolver ? { smtpConfigResolver: deps.smtpConfigResolver } : {}),
      })
    );
  }
  const publicBaseUrl =
    deps.publicBaseUrl ||
    process.env.PUBLIC_BASE_URL ||
    (process.env.PRIMARY_DOMAIN ? `https://${process.env.PRIMARY_DOMAIN}` : 'http://localhost:4000');

  const dispatchCampaignBroadcast = async (campaign: CampaignRecord): Promise<number> => {
    if (!deps.emails || !deps.domainStore || !deps.marketingStore) return 0;
    const orgId = campaign.organizationId;
    let domain = await deps.domainStore.getDomain(orgId, campaign.domainId);
    let authorizedFromEmail: string | null = null;
    let authorizedReplyTo: string | null = campaign.replyTo ?? null;

    if (deps.senderIdentityStore) {
      if (!campaign.senderIdentityId) {
        throw new AppError(400, 'SENDER_IDENTITY_REQUIRED', 'Broadcast requires an active verified sender identity');
      }
      if (campaign.senderMigrationStatus === 'needs_review') {
        throw new AppError(400, 'SENDER_IDENTITY_REVIEW_REQUIRED', 'Broadcast uses a legacy sender address that needs review before sending');
      }
      const verified = await assertAuthorizedSenderIdentity({
        orgId,
        senderIdentityId: campaign.senderIdentityId,
        senderIdentityStore: deps.senderIdentityStore,
        domainStore: deps.domainStore,
      });
      if (campaign.fromEmail && campaign.fromEmail.trim().toLowerCase() !== verified.identity.fromEmail.toLowerCase()) {
        throw new AppError(403, 'SENDER_IDENTITY_MISMATCH', 'Broadcast From email does not match its assigned sender identity');
      }
      domain = verified.domain;
      authorizedFromEmail = verified.identity.fromEmail;
      if (authorizedReplyTo === null) authorizedReplyTo = verified.identity.replyToEmail;
    }

    if (!domain || !domain.ownershipVerifiedAt || !domain.sendingEnabled || domain.isSuspended) {
      throw new AppError(403, 'DOMAIN_NOT_READY', 'Sending domain must be verified, enabled, and active');
    }

    const templates = await deps.marketingStore.listTemplates(orgId, true);
    const tpl = templates.find((t) => t.id === campaign.templateId);
    const tplVer =
      tpl?.versions.find((v) => v.versionNumber === tpl.activeVersion) ?? tpl?.versions[tpl.versions.length - 1];

    const spec =
      campaign.audienceSpec ??
      (campaign.tagFilter ? { mode: 'filtered' as const, includeTags: [campaign.tagFilter] } : { mode: 'all' as const });

    let eligible = [];
    if (deps.marketingStore.estimateBroadcastAudience) {
      eligible = (await deps.marketingStore.estimateBroadcastAudience(orgId, spec, deps.analyticsStore)).eligible;
    } else {
      const suppressed = new Set((await deps.marketingStore.listSuppressions(orgId)).map((s) => s.email.toLowerCase()));
      eligible = (await deps.marketingStore.listContacts(orgId, campaign.tagFilter ?? undefined)).filter(
        (c) => !c.unsubscribedAt && c.status !== 'unsubscribed' && !suppressed.has(c.email.toLowerCase())
      );
    }

    if (deps.marketingStore.snapshotCampaignRecipients) {
      await deps.marketingStore.snapshotCampaignRecipients(orgId, campaign.id, eligible);
    }

    let rawSubject = campaign.subject || tplVer?.subject || campaign.name;
    let rawHtml = campaign.htmlBody ?? tplVer?.htmlBody ?? '';
    let rawText = campaign.textBody ?? tplVer?.textBody ?? '';
    if (!rawHtml && campaign.blocksJson && campaign.blocksJson.length > 0) {
      const compiled = compileBlocksToHtmlAndText(campaign.blocksJson, {
        subject: rawSubject,
        ...(campaign.previewText ? { previewText: campaign.previewText } : {}),
      });
      rawHtml = compiled.htmlBody;
      if (!rawText) rawText = compiled.textBody;
    }
    if (!rawHtml && !rawText) return 0;

    const senderLocal = domain.defaultSenderLocalPart || 'newsletter';
    const fromAddr = authorizedFromEmail ?? campaign.fromEmail ?? `${senderLocal}@${domain.domainName}`;
    let sent = 0;

    for (const contact of eligible) {
      // Stop cleanly if campaign was paused or cancelled mid-flight
      const fresh = (await deps.marketingStore.listCampaigns(orgId)).find((x) => x.id === campaign.id);
      if (fresh && (fresh.status === 'cancelled' || fresh.status === 'paused')) break;

      const vars = buildSubscriberVarMap(contact);
      const subject = renderPersonalizedContent(rawSubject, vars);
      let html = renderPersonalizedContent(rawHtml, vars);
      let text = renderPersonalizedContent(rawText || htmlToPlainText(html), vars);
      let headers: Record<string, string> = {};
      if (authorizedReplyTo) headers['Reply-To'] = authorizedReplyTo;

      const messageRefId = uuidv7();
      const recipientId = uuidv7();

      if (deps.analyticsStore) {
        const tracked = await instrumentTrackedEmail({
          baseUrl: publicBaseUrl,
          organizationId: orgId,
          messageId: messageRefId,
          recipientEmail: contact.email,
          campaignId: campaign.id,
          domainId: domain.id,
          subscriberId: contact.id,
          htmlBody: html,
          textBody: text,
          createTrackingToken: async (t) => deps.analyticsStore!.createTrackingToken(t),
        });
        html = tracked.html;
        text = tracked.text;
        headers = { ...headers, ...tracked.headers };
      }

      const envFromAddr = domain.customReturnPathDomain
        ? `bounces+${recipientId}@${domain.customReturnPathDomain}`
        : `bounces+${recipientId}@${domain.domainName}`;

      const mime = buildBasicRfc5322Mime({
        from: formatRfc5322AddressHeader(fromAddr, campaign.fromName),
        to: [contact.email],
        subject,
        html,
        text,
        headers,
      });
      const spooled = await deps.emails.spool.writeMime(orgId, mime);
      const sub = await deps.emails.store.submitTransactionalEmail({
        organizationId: orgId,
        domainId: domain.id,
        from: fromAddr,
        envelopeFrom: envFromAddr,
        recipients: [contact.email],
        subject,
        bodyStorageKey: spooled.storageKey,
        sizeBytes: spooled.sizeBytes,
        sourceType: 'campaign',
        campaignId: campaign.id,
        recipientId,
        routingKey: 'mail.outbound.bulk',
      });
      await deps.marketingStore.markCampaignRecipientStatus?.(campaign.id, contact.email, 'queued', sub.messageId);
      sent += 1;
    }
    return sent;
  };

  if (deps.jwtSecret && deps.senderIdentityStore && deps.domainStore) {
    app.use(
      '/v1',
      createSenderIdentitiesRouter({
        store: deps.senderIdentityStore,
        domainStore: deps.domainStore,
        jwtSecret: deps.jwtSecret,
      })
    );
  }

  if (deps.jwtSecret && deps.marketingStore) {
    app.use(
      '/v1',
      createMarketingRouter({
        store: deps.marketingStore,
        jwtSecret: deps.jwtSecret,
        ...(apiKeysAuthenticator ? { apiKeys: apiKeysAuthenticator } : {}),
        ...(deps.analyticsStore ? { analyticsStore: deps.analyticsStore } : {}),
        ...(deps.domainStore ? { domainStore: deps.domainStore } : {}),
        ...(deps.senderIdentityStore ? { senderIdentityStore: deps.senderIdentityStore } : {}),
        ...(deps.emails && deps.domainStore
          ? {
              onCampaignStarted: dispatchCampaignBroadcast,
              onSendTestEmail: async (input) => {
                const dom = await deps.domainStore!.getDomain(input.organizationId, input.domainId);
                if (!dom) throw new AppError(404, 'DOMAIN_NOT_FOUND', 'Domain not found');
                const headers: Record<string, string> = {};
                if (input.replyTo) headers['Reply-To'] = input.replyTo;
                const mime = buildBasicRfc5322Mime({
                  from: formatRfc5322AddressHeader(input.fromEmail, input.fromName),
                  to: [input.toEmail],
                  subject: input.subject,
                  html: input.htmlBody,
                  text: input.textBody,
                  headers,
                });
                const spooled = await deps.emails!.spool.writeMime(input.organizationId, mime);
                await deps.emails!.store.submitTransactionalEmail({
                  organizationId: input.organizationId,
                  domainId: dom.id,
                  from: input.fromEmail,
                  envelopeFrom: dom.customReturnPathDomain ? `bounces@${dom.customReturnPathDomain}` : input.fromEmail,
                  recipients: [input.toEmail],
                  subject: input.subject,
                  bodyStorageKey: spooled.storageKey,
                  sizeBytes: spooled.sizeBytes,
                });
              },
              onCancelCampaign: async (orgId, campaignId) =>
                deps.marketingStore!.cancelBroadcastRecipients
                  ? deps.marketingStore!.cancelBroadcastRecipients(orgId, campaignId)
                  : { cancelledCount: 0, handedOffCount: 0 },
            }
          : {}),
      })
    );
    app.use(
      '/v1',
      createMarketingPlatformRouter({
        store: deps.marketingStore,
        jwtSecret: deps.jwtSecret,
        ...(deps.analyticsStore ? { analyticsStore: deps.analyticsStore } : {}),
        ...(deps.domainStore ? { domainStore: deps.domainStore } : {}),
        ...(deps.senderIdentityStore ? { senderIdentityStore: deps.senderIdentityStore } : {}),
      })
    );
  }
  if (deps.jwtSecret && deps.webhookStore) {
    app.use(
      '/v1',
      createWebhooksRouter({
        store: deps.webhookStore,
        jwtSecret: deps.jwtSecret,
        ...(apiKeysAuthenticator ? { apiKeys: apiKeysAuthenticator } : {}),
        ...(deps.deliverWebhook ? { deliverWebhook: deps.deliverWebhook } : {}),
      })
    );
  }
  if (deps.jwtSecret && deps.analyticsStore) {
    app.use(
      '/v1',
      createAnalyticsRouter({
        store: deps.analyticsStore,
        jwtSecret: deps.jwtSecret,
        ...(apiKeysAuthenticator ? { apiKeys: apiKeysAuthenticator } : {}),
      })
    );
  }
  if (deps.analyticsStore && deps.marketingStore) {
    app.use(
      '/v1',
      createPublicTrackingRouter({
        analyticsStore: deps.analyticsStore,
        marketingStore: deps.marketingStore,
      })
    );
  }
  if (deps.emails) {
    const emailRouterDeps: Parameters<typeof createEmailsRouter>[0] = {
      ...deps.emails,
      ...(deps.jwtSecret ? { jwtSecret: deps.jwtSecret } : {}),
      ...(apiKeysAuthenticator ? { apiKeys: apiKeysAuthenticator } : {}),
      ...(deps.domainStore ? { domainStore: deps.domainStore } : {}),
      ...(deps.senderIdentityStore ? { senderIdentityStore: deps.senderIdentityStore } : {}),
      ...(effectiveDeveloperStore instanceof InMemoryDeveloperStore
        ? {
            onSubmitted: (entry) => {
              effectiveDeveloperStore.recordSubmission({
                messageId: entry.messageId,
                organizationId: entry.organizationId,
                domainId: entry.domainId,
                domainName: entry.domainName,
                sourceType: 'api',
                from: entry.from,
                recipients: entry.recipients,
                subject: entry.subject,
                apiKeyId: entry.apiKeyId ?? null,
              });
            },
          }
        : {}),
      ...(deps.marketingStore
        ? {
            filterSuppressedRecipients: async (orgId, emails) => {
              const suppressed = new Set(
                (await deps.marketingStore!.listSuppressions(orgId)).map((s) => s.email.toLowerCase())
              );
              return emails.filter((e) => !suppressed.has(e.toLowerCase()));
            },
          }
        : {}),
    };
    app.use('/v1', createEmailsRouter(emailRouterDeps));
  }
  if (deps.jwtSecret && deps.adminStore) {
    app.use('/admin/v1', createAdminRouter({ store: deps.adminStore, jwtSecret: deps.jwtSecret }));
  }

  app.use((_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  app.use(createErrorHandler(deps.logger));
  return app;
}
