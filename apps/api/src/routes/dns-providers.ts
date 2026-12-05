import { randomUUID } from 'node:crypto';
import type { DnsProviderAuthType } from '@mail/shared-types';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireOrgRole } from '../auth/security.js';
import { AppError } from '../middleware/error-handler.js';
import { buildDomainConnectConsentFlow } from '../services/dns-providers/adapters/domain-connect.js';
import {
  decryptProviderCredentials,
  encryptProviderCredentials,
  redactProviderSecrets,
  rotateProviderCredentialEnvelope,
} from '../services/dns-providers/credential-vault.js';
import { buildSafeDnsChangePlan } from '../services/dns-providers/dns-change-planner.js';
import {
  checkDomainDnsDrift,
  executeApprovedDnsOperation,
  verifyPendingDnsOperation,
} from '../services/dns-providers/dns-sync-worker.js';
import { resolveDnsProviderAdapter } from '../services/dns-providers/index.js';
import { detectAuthoritativeDnsProvider } from '../services/dns-providers/ns-detector.js';
import { getDnsProviderById, getDnsProviderRegistry } from '../services/dns-providers/registry.js';
import {
  DnsProviderApiError,
  type DnsProviderAdapter,
  type DnsProviderZone,
  type ProviderCredentialsPayload,
  type ProviderFetchFn,
  normalizeProviderFqdn,
} from '../services/dns-providers/types.js';
import {
  type DnsLookupAdapter,
  createNodeDnsAdapter,
  getInfraDnsConfig,
} from '../services/dns-verifier.js';
import { type DnsProviderStore, toConnectionSummary } from '../stores/dns-provider-store.js';
import { type DomainStore, buildRequiredDnsRecords } from './domains.js';

const AUTH_TYPE_ENUM = z.enum(['oauth', 'scoped_token', 'api_key_secret', 'iam_role', 'domain_connect']);

const createConnectionSchema = z.object({
  providerId: z.string().trim().min(2).max(64),
  label: z.string().trim().min(1).max(120),
  authType: AUTH_TYPE_ENUM.optional(),
  environment: z.enum(['sandbox', 'production']).default('production'),
  credentials: z.record(z.string(), z.string()),
});

const rotateConnectionSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  credentials: z.record(z.string(), z.string()).optional(),
});

const upsertBindingSchema = z.object({
  connectionId: z.string().trim().nullable(),
  zoneId: z.string().trim().nullable().optional(),
  zoneName: z.string().trim().nullable().optional(),
  autoSyncEnabled: z.boolean().optional(),
});

const dnsPlanSchema = z.object({
  connectionId: z.string().trim().optional(),
  zoneId: z.string().trim().optional(),
  zoneName: z.string().trim().optional(),
  allowMxReplacement: z.boolean().optional(),
});

const dnsApplySchema = z.object({
  connectionId: z.string().trim().optional(),
  zoneId: z.string().trim().optional(),
  zoneName: z.string().trim().optional(),
  approved: z.boolean(),
  allowMxReplacement: z.boolean().optional(),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
  verifyImmediately: z.boolean().optional(),
});

export interface DnsProvidersRouterDeps {
  dnsProviderStore: DnsProviderStore;
  domainStore: DomainStore;
  jwtSecret: string;
  dnsAdapter?: DnsLookupAdapter;
  autoApplyEnabled?: boolean;
  customAdapters?: ReadonlyMap<string, DnsProviderAdapter>;
  httpFetch?: ProviderFetchFn;
}

function handleProviderError(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (err instanceof DnsProviderApiError) {
    throw new AppError(err.statusCode, err.code, redactProviderSecrets(err.message));
  }
  const msg = redactProviderSecrets(err instanceof Error ? err.message : String(err));
  throw new AppError(502, 'DNS_PROVIDER_ERROR', msg);
}

export function createDnsProvidersRouter(deps: DnsProvidersRouterDeps): Router {
  const router = Router();
  const auth = requireAuth(deps.jwtSecret);
  const dnsAdapter =
    deps.dnsAdapter ?? createNodeDnsAdapter(Number(process.env.DNS_CHECK_TIMEOUT_MS || 3500));
  const autoApplyEnabled = deps.autoApplyEnabled ?? false;

  // -------------------------------------------------------------------------
  // 1. Centralized Provider Registry (single source of truth for UI & API)
  // -------------------------------------------------------------------------
  router.get('/dns-providers', auth, (_req, res) => {
    res.json({
      providers: getDnsProviderRegistry(),
      autoApplyEnabled,
    });
  });

  // -------------------------------------------------------------------------
  // 2. Encrypted DNS Provider Connections (never exposes credentials/secrets)
  // -------------------------------------------------------------------------
  router.get(
    '/dns-connections',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const rows = await deps.dnsProviderStore.listConnections(orgId);
      res.json({ connections: rows.map(toConnectionSummary) });
    }
  );

  router.post(
    '/dns-connections',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const body = createConnectionSchema.parse(req.body);
      const entry = getDnsProviderById(body.providerId);
      if (!entry) {
        throw new AppError(400, 'UNKNOWN_PROVIDER', `Unknown DNS provider "${body.providerId}".`);
      }

      const authType: DnsProviderAuthType = body.authType ?? entry.authenticationType;
      if (!entry.supportedAuthTypes.includes(authType)) {
        throw new AppError(
          400,
          'UNSUPPORTED_AUTH_TYPE',
          `${entry.displayName} does not support authentication type "${authType}".`
        );
      }

      const credentials: ProviderCredentialsPayload = { ...body.credentials };
      let accountMetadata: Record<string, string> = {};
      try {
        const adapter = resolveDnsProviderAdapter(entry.providerId, deps.customAdapters);
        const authResult = await adapter.authenticate({
          environment: body.environment,
          authType,
          credentials,
          ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
        });
        accountMetadata = {
          ...(authResult.accountLabel ? { accountLabel: authResult.accountLabel } : {}),
          ...(authResult.metadata ?? {}),
        };
      } catch (err) {
        handleProviderError(err);
      }

      const envelope = encryptProviderCredentials(credentials);
      const created = await deps.dnsProviderStore.createConnection({
        organizationId: orgId,
        providerId: entry.providerId,
        label: body.label,
        authType,
        environment: body.environment,
        encryptedCredentials: envelope.encryptedCredentials,
        encryptedDek: envelope.encryptedDek,
        keyVersion: envelope.keyVersion,
        credentialFingerprint: envelope.credentialFingerprint,
        metadata: accountMetadata,
        lastValidatedAt: new Date().toISOString(),
        createdBy: req.auth?.sub ?? null,
      });

      res.status(201).json({ connection: toConnectionSummary(created) });
    }
  );

  router.post(
    '/dns-connections/:connectionId/validate',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const connectionId = String(req.params.connectionId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const row = await deps.dnsProviderStore.getConnection(orgId, connectionId);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'DNS provider connection not found');

      try {
        const adapter = resolveDnsProviderAdapter(row.providerId, deps.customAdapters);
        const credentials = decryptProviderCredentials(row);
        const check = await adapter.validateCredentials({
          environment: row.environment,
          authType: row.authType,
          credentials,
          ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
        });

        const updated = await deps.dnsProviderStore.updateConnection(orgId, row.id, {
          status: check.valid ? 'active' : 'error',
          lastValidatedAt: new Date().toISOString(),
          lastError: check.valid ? null : redactProviderSecrets(check.error ?? 'Validation failed'),
          ...(check.metadata || check.accountLabel
            ? {
                metadata: {
                  ...row.metadata,
                  ...(check.accountLabel ? { accountLabel: check.accountLabel } : {}),
                  ...(check.metadata ?? {}),
                },
              }
            : {}),
        });

        res.json({
          valid: check.valid,
          ...(check.accountLabel ? { accountLabel: check.accountLabel } : {}),
          ...(check.permissionsChecked ? { permissionsChecked: check.permissionsChecked } : {}),
          ...(check.error ? { error: redactProviderSecrets(check.error) } : {}),
          connection: toConnectionSummary(updated ?? row),
        });
      } catch (err) {
        handleProviderError(err);
      }
    }
  );

  router.post(
    '/dns-connections/:connectionId/rotate',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const connectionId = String(req.params.connectionId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const row = await deps.dnsProviderStore.getConnection(orgId, connectionId);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'DNS provider connection not found');

      const body = rotateConnectionSchema.parse(req.body ?? {});
      const newCreds = body.credentials ? ({ ...body.credentials } as ProviderCredentialsPayload) : undefined;

      if (newCreds) {
        try {
          const adapter = resolveDnsProviderAdapter(row.providerId, deps.customAdapters);
          await adapter.authenticate({
            environment: row.environment,
            authType: row.authType,
            credentials: newCreds,
            ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
          });
        } catch (err) {
          handleProviderError(err);
        }
      }

      const rotated = rotateProviderCredentialEnvelope(row, newCreds);
      const updated = await deps.dnsProviderStore.updateConnection(orgId, row.id, {
        ...(body.label ? { label: body.label } : {}),
        status: 'active',
        encryptedCredentials: rotated.encryptedCredentials,
        encryptedDek: rotated.encryptedDek,
        keyVersion: rotated.keyVersion,
        credentialFingerprint: rotated.credentialFingerprint,
        lastValidatedAt: new Date().toISOString(),
        lastError: null,
      });

      res.json({ connection: toConnectionSummary(updated ?? row) });
    }
  );

  router.delete(
    '/dns-connections/:connectionId',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const connectionId = String(req.params.connectionId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const row = await deps.dnsProviderStore.getConnection(orgId, connectionId);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'DNS provider connection not found');

      try {
        const adapter = resolveDnsProviderAdapter(row.providerId, deps.customAdapters);
        const credentials = decryptProviderCredentials(row);
        await adapter
          .disconnect({
            environment: row.environment,
            authType: row.authType,
            credentials,
            ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
          })
          .catch(() => null);
      } catch {
        // Proceed with local revocation even if provider token already expired.
      }

      await deps.dnsProviderStore.deleteConnection(orgId, row.id);
      res.json({ deleted: true });
    }
  );

  router.get(
    '/dns-connections/:connectionId/zones',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const connectionId = String(req.params.connectionId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const row = await deps.dnsProviderStore.getConnection(orgId, connectionId);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'DNS provider connection not found');

      try {
        const adapter = resolveDnsProviderAdapter(row.providerId, deps.customAdapters);
        const credentials = decryptProviderCredentials(row);
        const ctx = {
          environment: row.environment,
          authType: row.authType,
          credentials,
          ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
        };
        let zones = await adapter.listZones(ctx);
        const domainFilter = typeof req.query.domain === 'string' ? normalizeProviderFqdn(req.query.domain) : '';
        if (domainFilter) {
          const filtered = zones.filter((z) => z.zoneName === domainFilter);
          if (filtered.length > 0) {
            zones = filtered;
          } else {
            const direct = await adapter.getZone(ctx, domainFilter).catch(() => null);
            if (direct) zones = [direct];
          }
        }
        res.json({ zones });
      } catch (err) {
        handleProviderError(err);
      }
    }
  );

  // -------------------------------------------------------------------------
  // 3. Per-Domain Provider Detection, Zone Binding, Preview Plan & Auto-Apply
  // -------------------------------------------------------------------------
  router.get(
    '/domains/:domainId/provider-detection',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const domain = await deps.domainStore.getDomain(orgId, domainId);
      if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

      const [detection, dkimKeys] = await Promise.all([
        detectAuthoritativeDnsProvider(domain.domainName, dnsAdapter),
        deps.domainStore.listDkimKeys ? deps.domainStore.listDkimKeys(domain.id) : Promise.resolve([]),
      ]);

      const requiredRecords = buildRequiredDnsRecords(domain, dkimKeys, getInfraDnsConfig());
      const domainConnect = await buildDomainConnectConsentFlow({
        domainName: domain.domainName,
        requiredRecords,
        dnsAdapter,
      });

      const binding = await deps.dnsProviderStore.upsertBinding({
        domainId: domain.id,
        organizationId: orgId,
        detectedProviderId: detection.detectedProviderId,
        detectedNameservers: detection.authoritativeNameservers,
        registrarHint: detection.registrarHint,
        detectionConfidence: detection.confidence,
      });

      res.json({ detection, binding, domainConnect });
    }
  );

  router.get(
    '/domains/:domainId/dns-binding',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const domain = await deps.domainStore.getDomain(orgId, domainId);
      if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

      const binding = await deps.dnsProviderStore.getBindingByDomain(orgId, domain.id);
      res.json({ binding });
    }
  );

  router.post(
    '/domains/:domainId/dns-binding',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const domain = await deps.domainStore.getDomain(orgId, domainId);
      if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

      const body = upsertBindingSchema.parse(req.body ?? {});

      if (!body.connectionId) {
        const binding = await deps.dnsProviderStore.upsertBinding({
          domainId: domain.id,
          organizationId: orgId,
          connectionId: null,
          providerId: null,
          zoneId: null,
          zoneName: null,
          autoSyncEnabled: false,
        });
        return res.json({ binding });
      }

      const conn = await deps.dnsProviderStore.getConnection(orgId, body.connectionId);
      if (!conn) {
        throw new AppError(404, 'CONNECTION_NOT_FOUND', 'DNS provider connection not found');
      }

      const targetZoneName = normalizeProviderFqdn(body.zoneName || domain.domainName);
      if (targetZoneName !== normalizeProviderFqdn(domain.domainName)) {
        throw new AppError(
          409,
          'ZONE_DOMAIN_MISMATCH',
          `Selected DNS zone "${targetZoneName}" does not match domain "${domain.domainName}".`
        );
      }

      let resolvedZone: DnsProviderZone | null = null;
      try {
        const adapter = resolveDnsProviderAdapter(conn.providerId, deps.customAdapters);
        const credentials = decryptProviderCredentials(conn);
        const ctx = {
          environment: conn.environment,
          authType: conn.authType,
          credentials,
          ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
        };
        resolvedZone = await adapter.getZone(ctx, body.zoneId || domain.domainName);
      } catch (err) {
        handleProviderError(err);
      }

      if (!resolvedZone) {
        throw new AppError(
          404,
          'ZONE_NOT_FOUND',
          `Could not locate DNS zone "${domain.domainName}" inside connected ${conn.providerId} account.`
        );
      }
      if (normalizeProviderFqdn(resolvedZone.zoneName) !== normalizeProviderFqdn(domain.domainName)) {
        throw new AppError(
          409,
          'ZONE_DOMAIN_MISMATCH',
          `Provider zone "${resolvedZone.zoneName}" does not match "${domain.domainName}".`
        );
      }

      const binding = await deps.dnsProviderStore.upsertBinding({
        domainId: domain.id,
        organizationId: orgId,
        connectionId: conn.id,
        providerId: conn.providerId,
        zoneId: resolvedZone.zoneId,
        zoneName: resolvedZone.zoneName,
        autoSyncEnabled: body.autoSyncEnabled ?? true,
      });

      res.json({ binding });
    }
  );

  async function prepareZoneAndPlan(params: {
    orgId: string;
    domainId: string;
    connectionId?: string;
    zoneId?: string;
    zoneName?: string;
    allowMxReplacement?: boolean;
  }) {
    const domain = await deps.domainStore.getDomain(params.orgId, params.domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const binding = await deps.dnsProviderStore.getBindingByDomain(params.orgId, domain.id);
    const connId = params.connectionId ?? binding?.connectionId ?? null;
    if (!connId) {
      throw new AppError(400, 'CONNECTION_REQUIRED', 'Connect and select a DNS provider first.');
    }

    const conn = await deps.dnsProviderStore.getConnection(params.orgId, connId);
    if (!conn) throw new AppError(404, 'CONNECTION_NOT_FOUND', 'DNS provider connection not found');

    const adapter = resolveDnsProviderAdapter(conn.providerId, deps.customAdapters);
    const credentials = decryptProviderCredentials(conn);
    const ctx = {
      environment: conn.environment,
      authType: conn.authType,
      credentials,
      ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
    };

    const zoneName = normalizeProviderFqdn(params.zoneName ?? binding?.zoneName ?? domain.domainName);
    const explicitZoneId = params.zoneId ?? (binding?.connectionId === conn.id ? binding.zoneId : null);
    let zone: DnsProviderZone;
    if (explicitZoneId) {
      zone = {
        zoneId: explicitZoneId,
        zoneName,
        providerId: conn.providerId,
      };
    } else {
      const matchedZone = await adapter.getZone(ctx, zoneName);
      if (!matchedZone) {
        throw new AppError(
          404,
          'ZONE_NOT_FOUND',
          `Could not locate DNS zone "${zoneName}" inside connected ${conn.providerId} account.`
        );
      }
      zone = matchedZone;
    }

    const [existingZoneRecords, dkimKeys] = await Promise.all([
      adapter.listRecords(ctx, zone),
      deps.domainStore.listDkimKeys ? deps.domainStore.listDkimKeys(domain.id) : Promise.resolve([]),
    ]);

    const infra = getInfraDnsConfig();
    const plan = buildSafeDnsChangePlan({
      domain,
      dkimKeys,
      connection: { providerId: conn.providerId, environment: conn.environment },
      zone,
      existingZoneRecords,
      autoApplyEnabled,
      infra,
      ...(params.allowMxReplacement !== undefined ? { allowMxReplacement: params.allowMxReplacement } : {}),
    });

    return { domain, conn, zone, existingZoneRecords, plan, binding };
  }

  router.post(
    '/domains/:domainId/dns-plan',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const body = dnsPlanSchema.parse(req.body ?? {});

      try {
        const prepared = await prepareZoneAndPlan({
          orgId,
          domainId,
          ...(body.connectionId ? { connectionId: body.connectionId } : {}),
          ...(body.zoneId ? { zoneId: body.zoneId } : {}),
          ...(body.zoneName ? { zoneName: body.zoneName } : {}),
          ...(body.allowMxReplacement !== undefined ? { allowMxReplacement: body.allowMxReplacement } : {}),
        });
        res.json({
          plan: prepared.plan,
          existingRecordCount: prepared.existingZoneRecords.length,
          zone: prepared.zone,
        });
      } catch (err) {
        handleProviderError(err);
      }
    }
  );

  router.post(
    '/domains/:domainId/dns-apply',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const body = dnsApplySchema.parse(req.body ?? {});

      if (!body.approved) {
        throw new AppError(
          400,
          'APPROVAL_REQUIRED',
          'Explicit user confirmation (`approved: true`) is required before modifying DNS records.'
        );
      }

      const idempotencyKey =
        body.idempotencyKey || (req.header('idempotency-key') ?? '').trim() || randomUUID();
      const existingOp = await deps.dnsProviderStore.findOperationByIdempotencyKey(
        orgId,
        domainId,
        idempotencyKey
      );
      if (existingOp) {
        return res.status(200).json({ operation: existingOp, idempotentReplay: true });
      }

      try {
        const prepared = await prepareZoneAndPlan({
          orgId,
          domainId,
          ...(body.connectionId ? { connectionId: body.connectionId } : {}),
          ...(body.zoneId ? { zoneId: body.zoneId } : {}),
          ...(body.zoneName ? { zoneName: body.zoneName } : {}),
          ...(body.allowMxReplacement !== undefined ? { allowMxReplacement: body.allowMxReplacement } : {}),
        });

        if (!prepared.plan.autoApplyAllowed) {
          throw new AppError(
            403,
            'AUTO_APPLY_DISABLED',
            prepared.plan.autoApplyBlockedReason ??
              'Automatic DNS modification is currently blocked by server safety policy.'
          );
        }

        // Persist binding on apply so future drift detection knows authoritative zone.
        await deps.dnsProviderStore.upsertBinding({
          domainId: prepared.domain.id,
          organizationId: orgId,
          connectionId: prepared.conn.id,
          providerId: prepared.conn.providerId,
          zoneId: prepared.zone.zoneId,
          zoneName: prepared.zone.zoneName,
          autoSyncEnabled: true,
        });

        const nowIso = new Date().toISOString();
        const op = await deps.dnsProviderStore.createOperation({
          organizationId: orgId,
          domainId: prepared.domain.id,
          connectionId: prepared.conn.id,
          providerId: prepared.conn.providerId,
          zoneId: prepared.zone.zoneId,
          zoneName: prepared.zone.zoneName,
          initiatedBy: req.auth?.sub ?? null,
          idempotencyKey,
          status: 'approved',
          plan: prepared.plan,
          approvedAt: nowIso,
          nextVerifyAt: nowIso,
        });

        const executed = await executeApprovedDnsOperation(
          {
            dnsProviderStore: deps.dnsProviderStore,
            domainStore: deps.domainStore,
            dnsAdapter,
            autoApplyEnabled,
            ...(deps.customAdapters ? { customAdapters: deps.customAdapters } : {}),
            ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
          },
          {
            organizationId: orgId,
            operationId: op.id,
            actorUserId: req.auth?.sub ?? null,
            verifyImmediately: body.verifyImmediately ?? false,
          }
        );

        const binding = await deps.dnsProviderStore.getBindingByDomain(orgId, domainId);
        res.status(executed.status === 'verified' ? 200 : 202).json({
          operation: executed,
          binding,
        });
      } catch (err) {
        handleProviderError(err);
      }
    }
  );

  // -------------------------------------------------------------------------
  // 4. Operation History, Manual Verify Trigger, Audit Logs, Drift Detection
  // -------------------------------------------------------------------------
  router.get(
    '/domains/:domainId/dns-operations',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const domain = await deps.domainStore.getDomain(orgId, domainId);
      if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

      const operations = await deps.dnsProviderStore.listOperationsByDomain(orgId, domainId, 20);
      res.json({ operations });
    }
  );

  router.post(
    '/domains/:domainId/dns-operations/:operationId/verify',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      const operationId = String(req.params.operationId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');

      const op = await deps.dnsProviderStore.getOperation(orgId, operationId);
      if (!op || op.domainId !== domainId) {
        throw new AppError(404, 'NOT_FOUND', 'DNS change operation not found');
      }

      try {
        const updated = await verifyPendingDnsOperation(
          {
            dnsProviderStore: deps.dnsProviderStore,
            domainStore: deps.domainStore,
            dnsAdapter,
            autoApplyEnabled,
            ...(deps.customAdapters ? { customAdapters: deps.customAdapters } : {}),
            ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
          },
          op
        );
        const binding = await deps.dnsProviderStore.getBindingByDomain(orgId, domainId);
        res.json({ operation: updated, binding });
      } catch (err) {
        handleProviderError(err);
      }
    }
  );

  router.get(
    '/domains/:domainId/dns-audit',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const domain = await deps.domainStore.getDomain(orgId, domainId);
      if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

      const logs = await deps.dnsProviderStore.listAuditLogsByDomain(orgId, domainId, 50);
      res.json({ logs });
    }
  );

  router.get(
    '/domains/:domainId/dns-drift',
    auth,
    requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const binding = await deps.dnsProviderStore.getBindingByDomain(orgId, domainId);
      res.json({ binding });
    }
  );

  router.post(
    '/domains/:domainId/dns-drift/check',
    auth,
    requireOrgRole(['owner', 'admin', 'developer']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');

      const domain = await deps.domainStore.getDomain(orgId, domainId);
      if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

      // Ensure binding record exists so drift checks can persist even for unbound domains using manual DNS
      const existing = await deps.dnsProviderStore.getBindingByDomain(orgId, domainId);
      if (!existing) {
        await deps.dnsProviderStore.upsertBinding({
          domainId: domain.id,
          organizationId: orgId,
        });
      }

      const binding = await checkDomainDnsDrift(
        {
          dnsProviderStore: deps.dnsProviderStore,
          domainStore: deps.domainStore,
          dnsAdapter,
          autoApplyEnabled,
          ...(deps.customAdapters ? { customAdapters: deps.customAdapters } : {}),
          ...(deps.httpFetch ? { httpFetch: deps.httpFetch } : {}),
        },
        { organizationId: orgId, domainId, force: true }
      );
      res.json({ binding });
    }
  );

  router.post(
    '/domains/:domainId/dns-drift/ignore',
    auth,
    requireOrgRole(['owner', 'admin']),
    async (req, res) => {
      const orgId = req.auth?.orgId;
      const domainId = String(req.params.domainId ?? '');
      if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
      const binding = await deps.dnsProviderStore.upsertBinding({
        domainId,
        organizationId: orgId,
        driftStatus: 'ignored',
      });
      res.json({ binding });
    }
  );

  return router;
}
