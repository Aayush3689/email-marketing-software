import type {
  DnsBindingSummary,
  DnsChangeOperationRecord,
  DnsDriftItem,
} from '@mail/shared-types';
import type { DomainStore } from '../../routes/domains.js';
import type { DnsProviderStore } from '../../stores/dns-provider-store.js';
import {
  type DnsLookupAdapter,
  getInfraDnsConfig,
  runFullDomainDiagnostics,
} from '../dns-verifier.js';
import { decryptProviderCredentials, redactProviderSecrets } from './credential-vault.js';
import { buildSafeDnsChangePlan } from './dns-change-planner.js';
import { resolveDnsProviderAdapter } from './index.js';
import {
  DnsProviderApiError,
  type DnsProviderAdapter,
  type DnsProviderZone,
  type ProviderConnectionContext,
  type ProviderDnsRecord,
  type ProviderFetchFn,
  normalizeProviderFqdn,
} from './types.js';

export interface DnsSyncServiceDeps {
  dnsProviderStore: DnsProviderStore;
  domainStore: DomainStore;
  dnsAdapter: DnsLookupAdapter;
  autoApplyEnabled: boolean;
  customAdapters?: ReadonlyMap<string, DnsProviderAdapter>;
  httpFetch?: ProviderFetchFn;
}

function buildContext(
  connection: {
    authType: ProviderConnectionContext['authType'];
    environment: ProviderConnectionContext['environment'];
    encryptedCredentials: string;
    encryptedDek: string;
    keyVersion: number;
  },
  httpFetch?: ProviderFetchFn
): ProviderConnectionContext {
  const credentials = decryptProviderCredentials(connection);
  return {
    environment: connection.environment,
    authType: connection.authType,
    credentials,
    ...(httpFetch ? { httpFetch } : {}),
  };
}

function applyVirtualMutationToRecords(
  records: ProviderDnsRecord[],
  input: {
    recordId?: string;
    existingRecordId?: string;
    type: string;
    hostname: string;
    relativeHost: string;
    content: string;
    ttl: number;
    priority?: number;
  }
): ProviderDnsRecord[] {
  const fqdn = normalizeProviderFqdn(input.hostname);
  const next = records.filter((r) => {
    if (input.existingRecordId && r.id === input.existingRecordId) return false;
    if (input.type === 'TXT' && /^v=spf1\b/i.test(input.content) && r.name === fqdn && /^v=spf1\b/i.test(r.content)) {
      return false;
    }
    return true;
  });
  next.push({
    id: input.recordId ?? `${input.type}:${input.relativeHost}`,
    type: input.type,
    name: fqdn,
    relativeName: input.relativeHost,
    content: input.content,
    ttl: input.ttl,
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
  });
  return next;
}

/**
 * Executes an approved DNS change operation against the customer's DNS provider adapter.
 * Always enforces the explicit server auto-apply safety gate unless connection.environment === 'sandbox'.
 */
export async function executeApprovedDnsOperation(
  deps: DnsSyncServiceDeps,
  params: {
    organizationId: string;
    operationId: string;
    actorUserId: string | null;
    verifyImmediately?: boolean;
  }
): Promise<DnsChangeOperationRecord> {
  const op = await deps.dnsProviderStore.getOperation(params.organizationId, params.operationId);
  if (!op) {
    throw new DnsProviderApiError({
      providerId: 'core',
      code: 'OPERATION_NOT_FOUND',
      statusCode: 404,
      message: 'DNS change operation not found.',
    });
  }
  if (!op.connectionId) {
    throw new DnsProviderApiError({
      providerId: op.providerId,
      code: 'CONNECTION_MISSING',
      statusCode: 409,
      message: 'DNS provider connection no longer exists for this operation.',
    });
  }

  const connection = await deps.dnsProviderStore.getConnection(params.organizationId, op.connectionId);
  if (!connection || connection.status !== 'active') {
    throw new DnsProviderApiError({
      providerId: op.providerId,
      code: 'CONNECTION_INACTIVE',
      statusCode: 409,
      message: 'DNS provider connection is inactive or revoked.',
    });
  }

  if (connection.environment === 'production' && !deps.autoApplyEnabled) {
    throw new DnsProviderApiError({
      providerId: op.providerId,
      code: 'AUTO_APPLY_DISABLED',
      statusCode: 403,
      message:
        'Live provider DNS writes are gated by server safety setting (DNS_AUTO_APPLY_ENABLED=false). Connect a sandbox environment for testing or enable DNS_AUTO_APPLY_ENABLED=true after sandbox verification.',
    });
  }

  const adapter = resolveDnsProviderAdapter(op.providerId, deps.customAdapters);
  const zone: DnsProviderZone = {
    zoneId: op.zoneId,
    zoneName: op.zoneName,
    providerId: op.providerId,
  };

  const ctx = buildContext(connection, deps.httpFetch);
  let workingRecords = await adapter.listRecords(ctx, zone);

  const actionableItems = op.plan.items.filter(
    (item) => item.action === 'create' || item.action === 'update'
  );

  if (actionableItems.length === 0) {
    const nowIso = new Date().toISOString();
    const completed = await deps.dnsProviderStore.updateOperation(params.organizationId, op.id, {
      status: op.plan.items.some((i) => i.action === 'manual_required') ? 'manual_required' : 'waiting_propagation',
      executionResults: [],
      nextVerifyAt: nowIso,
    });
    if (params.verifyImmediately && completed && completed.status === 'waiting_propagation') {
      return verifyPendingDnsOperation(deps, completed);
    }
    return completed ?? op;
  }

  const executionResults: NonNullable<DnsChangeOperationRecord['executionResults']> = [];
  let pendingChangeId: string | null = null;
  let appliedCount = 0;
  let failedCount = 0;

  for (const item of actionableItems) {
    try {
      const mutationInput = {
        type: item.recordType,
        hostname: item.hostname,
        relativeHost: item.relativeHost,
        content: item.proposedValue,
        ttl: item.ttl,
        ...(item.priority !== undefined ? { priority: item.priority } : {}),
        ...(item.proxied !== undefined ? { proxied: item.proxied } : {}),
      };

      const res =
        item.action === 'update'
          ? await adapter.updateRecord(ctx, zone, item.existingRecordId, mutationInput, workingRecords)
          : await adapter.createRecord(ctx, zone, mutationInput, workingRecords);

      if (res.changeId && res.status === 'pending') {
        pendingChangeId = res.changeId;
      }

      workingRecords = applyVirtualMutationToRecords(workingRecords, {
        ...(res.recordId ? { recordId: res.recordId } : {}),
        ...(item.existingRecordId ? { existingRecordId: item.existingRecordId } : {}),
        ...mutationInput,
      });

      appliedCount += 1;
      executionResults.push({
        recordId: item.recordId,
        action: item.action,
        status: 'applied',
        ...(res.rawStatus ? { message: res.rawStatus } : {}),
      });

      await deps.dnsProviderStore.appendAuditLog({
        organizationId: params.organizationId,
        domainId: op.domainId,
        operationId: op.id,
        providerId: op.providerId,
        zoneId: op.zoneId,
        actorUserId: params.actorUserId,
        recordType: item.recordType,
        recordHostname: item.hostname,
        action: item.action,
        previousValue: item.currentValue,
        newValue: item.proposedValue,
        providerResponseStatus: res.rawStatus ?? res.status,
        verificationResult: null,
      });
    } catch (err) {
      failedCount += 1;
      const errMsg = redactProviderSecrets(err instanceof Error ? err.message : String(err));
      executionResults.push({
        recordId: item.recordId,
        action: item.action,
        status: 'failed',
        message: errMsg,
      });

      await deps.dnsProviderStore.appendAuditLog({
        organizationId: params.organizationId,
        domainId: op.domainId,
        operationId: op.id,
        providerId: op.providerId,
        zoneId: op.zoneId,
        actorUserId: params.actorUserId,
        recordType: item.recordType,
        recordHostname: item.hostname,
        action: `${item.action}_failed`,
        previousValue: item.currentValue,
        newValue: item.proposedValue,
        providerResponseStatus: errMsg,
        verificationResult: 'failed',
      });
    }
  }

  let nextStatus: DnsChangeOperationRecord['status'];
  if (failedCount > 0 && appliedCount === 0) {
    nextStatus = 'failed';
  } else if (failedCount > 0) {
    nextStatus = 'partial_failure';
  } else if (pendingChangeId) {
    nextStatus = 'applying';
  } else {
    nextStatus = 'waiting_propagation';
  }

  const nextVerifyAt =
    nextStatus === 'applying' || nextStatus === 'waiting_propagation'
      ? new Date(Date.now() + 5_000).toISOString()
      : null;

  const updated = await deps.dnsProviderStore.updateOperation(params.organizationId, op.id, {
    status: nextStatus,
    providerChangeId: pendingChangeId,
    executionResults,
    nextVerifyAt,
    errorMessage:
      failedCount > 0
        ? `${failedCount} record update(s) failed; inspect per-record execution results.`
        : null,
    ...(nextStatus === 'failed' || nextStatus === 'partial_failure'
      ? { completedAt: new Date().toISOString() }
      : {}),
  });

  await deps.domainStore.recordDomainAudit?.({
    actorUserId: params.actorUserId,
    actorIp: null,
    organizationId: params.organizationId,
    domainId: op.domainId,
    action: 'domain.dns_auto_configured',
    afterState: {
      operationId: op.id,
      providerId: op.providerId,
      zoneName: op.zoneName,
      status: nextStatus,
      appliedCount,
      failedCount,
    },
  });

  if (params.verifyImmediately && updated && nextStatus === 'waiting_propagation') {
    return verifyPendingDnsOperation(deps, updated);
  }

  return updated ?? op;
}

/**
 * Checks pending provider change status (e.g. Route 53 INSYNC) and runs live DNS verification.
 */
export async function verifyPendingDnsOperation(
  deps: DnsSyncServiceDeps,
  op: DnsChangeOperationRecord
): Promise<DnsChangeOperationRecord> {
  if (op.status === 'applying' && op.providerChangeId && op.connectionId) {
    const conn = await deps.dnsProviderStore.getConnection(op.organizationId, op.connectionId);
    if (conn && conn.status === 'active') {
      const adapter = resolveDnsProviderAdapter(op.providerId, deps.customAdapters);
      if (adapter.capabilities.supportsChangeStatusPolling) {
        const ctx = buildContext(conn, deps.httpFetch);
        const zone: DnsProviderZone = {
          zoneId: op.zoneId,
          zoneName: op.zoneName,
          providerId: op.providerId,
        };
        const changeState = await adapter.getChangeStatus(ctx, zone, op.providerChangeId);
        if (changeState.status === 'pending') {
          const attempts = op.verificationAttempts + 1;
          const backoffMs = Math.min(300_000, 15_000 * Math.pow(2, Math.min(attempts, 4)));
          return (
            (await deps.dnsProviderStore.updateOperation(op.organizationId, op.id, {
              status: 'applying',
              verificationStatus: `Provider change ${op.providerChangeId}: PENDING`,
              verificationAttempts: attempts,
              nextVerifyAt: new Date(Date.now() + backoffMs).toISOString(),
            })) ?? op
          );
        }
        if (changeState.status === 'failed') {
          return (
            (await deps.dnsProviderStore.updateOperation(op.organizationId, op.id, {
              status: 'failed',
              verificationStatus: `Provider change ${op.providerChangeId} failed`,
              completedAt: new Date().toISOString(),
              nextVerifyAt: null,
            })) ?? op
          );
        }
      }
    }
  }

  const domain = await deps.domainStore.getDomain(op.organizationId, op.domainId);
  if (!domain) {
    return (
      (await deps.dnsProviderStore.updateOperation(op.organizationId, op.id, {
        status: 'failed',
        errorMessage: 'Associated domain no longer exists.',
        completedAt: new Date().toISOString(),
        nextVerifyAt: null,
      })) ?? op
    );
  }

  const dkimKeys = deps.domainStore.listDkimKeys ? await deps.domainStore.listDkimKeys(domain.id) : [];
  const infra = getInfraDnsConfig();
  const report = await runFullDomainDiagnostics(
    { ...domain, dkimKeys },
    deps.dnsAdapter,
    infra,
    { bypassCache: true }
  );

  if (report.ownershipMatched && !domain.ownershipVerifiedAt) {
    await deps.domainStore.markVerified(domain.organizationId, domain.id);
  }
  if (deps.domainStore.recordDnsCheckResult) {
    await deps.domainStore.recordDnsCheckResult(domain.id, report);
  }

  const expectedRecordIds = new Set(
    op.plan.items
      .filter((i) => i.action === 'create' || i.action === 'update' || i.action === 'no_change')
      .map((i) => i.recordId)
  );

  const matchingEvaluations = report.records.filter((r) => expectedRecordIds.has(r.id));
  const pendingEvals = matchingEvaluations.filter((r) => {
    if (r.id === 'dmarc' && (r.status === 'pass' || r.status === 'warn')) return false;
    return r.status !== 'pass';
  });

  const nowIso = new Date().toISOString();
  const nextAttempts = op.verificationAttempts + 1;

  if (pendingEvals.length === 0) {
    await deps.dnsProviderStore.upsertBinding({
      domainId: domain.id,
      organizationId: domain.organizationId,
      lastSyncedAt: nowIso,
      lastDriftCheckedAt: nowIso,
      driftStatus: 'clean',
      driftItems: [],
    });

    return (
      (await deps.dnsProviderStore.updateOperation(op.organizationId, op.id, {
        status: 'verified',
        verificationStatus: 'All configured DNS records verified on public DNS.',
        verificationAttempts: nextAttempts,
        completedAt: nowIso,
        nextVerifyAt: null,
      })) ?? op
    );
  }

  if (nextAttempts >= 12) {
    return (
      (await deps.dnsProviderStore.updateOperation(op.organizationId, op.id, {
        status: 'partial_failure',
        verificationStatus: `Waiting timed out; still unverified: ${pendingEvals.map((p) => `${p.type} ${p.host}`).join(', ')}`,
        verificationAttempts: nextAttempts,
        completedAt: nowIso,
        nextVerifyAt: null,
      })) ?? op
    );
  }

  const backoffMs = Math.min(600_000, 15_000 * Math.pow(2, Math.min(nextAttempts, 5)));
  return (
    (await deps.dnsProviderStore.updateOperation(op.organizationId, op.id, {
      status: 'waiting_propagation',
      verificationStatus: `Waiting DNS propagation for: ${pendingEvals.map((p) => `${p.type} ${p.host}`).join(', ')}`,
      verificationAttempts: nextAttempts,
      nextVerifyAt: new Date(Date.now() + backoffMs).toISOString(),
    })) ?? op
  );
}

/**
 * Compares live DNS state and (if connected) provider zone state against FastConnect requirements
 * to flag unexpected external DNS drift without silently reverting customer manual edits.
 */
export async function checkDomainDnsDrift(
  deps: DnsSyncServiceDeps,
  params: {
    organizationId: string;
    domainId: string;
    force?: boolean;
  }
): Promise<DnsBindingSummary | null> {
  const domain = await deps.domainStore.getDomain(params.organizationId, params.domainId);
  if (!domain) return null;

  const existingBinding = await deps.dnsProviderStore.getBindingByDomain(
    params.organizationId,
    params.domainId
  );
  if (!existingBinding) return null;

  if (existingBinding.driftStatus === 'ignored' && !params.force) {
    return existingBinding;
  }

  const dkimKeys = deps.domainStore.listDkimKeys ? await deps.domainStore.listDkimKeys(domain.id) : [];
  const infra = getInfraDnsConfig();
  const report = await runFullDomainDiagnostics(
    { ...domain, dkimKeys },
    deps.dnsAdapter,
    infra,
    { bypassCache: true }
  );

  const driftItems: DnsDriftItem[] = [];
  for (const rec of report.records) {
    if (!rec.required && rec.id !== 'dmarc' && rec.id !== 'spf' && !rec.id.startsWith('dkim')) {
      continue;
    }
    if (rec.status === 'fail') {
      const missing = rec.detected.length === 0;
      driftItems.push({
        recordId: rec.id,
        recordType: rec.type,
        hostname: rec.host,
        expectedValue: rec.expected,
        observedValue: rec.detected[0] ?? null,
        driftType: missing
          ? 'missing'
          : rec.errorCode === 'INVALID_FORMAT' || rec.errorCode === 'LIMIT_EXCEEDED'
            ? 'conflict'
            : 'modified_externally',
        message: rec.remediation || `${rec.type} ${rec.host} drifted outside FastConnect.`,
      });
    }
  }

  // Also inspect provider zone directly when connection is active (detects Cloudflare proxying or missing zone records)
  if (existingBinding.connectionId && existingBinding.zoneId && existingBinding.providerId) {
    const conn = await deps.dnsProviderStore.getConnection(
      params.organizationId,
      existingBinding.connectionId
    );
    if (conn && conn.status === 'active') {
      try {
        const adapter = resolveDnsProviderAdapter(existingBinding.providerId, deps.customAdapters);
        const ctx = buildContext(conn, deps.httpFetch);
        const zone: DnsProviderZone = {
          zoneId: existingBinding.zoneId,
          zoneName: existingBinding.zoneName ?? domain.domainName,
          providerId: existingBinding.providerId,
        };
        const liveZoneRecords = await adapter.listRecords(ctx, zone);
        const plan = buildSafeDnsChangePlan({
          domain,
          dkimKeys,
          connection: { providerId: conn.providerId, environment: conn.environment },
          zone,
          existingZoneRecords: liveZoneRecords,
          autoApplyEnabled: deps.autoApplyEnabled,
          infra,
        });
        for (const item of plan.items) {
          if (
            (item.action === 'create' || item.action === 'update') &&
            !driftItems.some((d) => d.recordId === item.recordId)
          ) {
            driftItems.push({
              recordId: item.recordId,
              recordType: item.recordType,
              hostname: item.hostname,
              expectedValue: item.proposedValue,
              observedValue: item.currentValue,
              driftType: item.currentValue === null ? 'missing' : 'modified_externally',
              message: `DNS configuration changed outside FastConnect (${item.reason}).`,
            });
          }
        }
      } catch {
        // Keep public DNS drift findings even if provider token temporarily fails.
      }
    }
  }

  const nowIso = new Date().toISOString();
  const nextDriftStatus: DnsBindingSummary['driftStatus'] =
    driftItems.length > 0 ? 'drifted' : 'clean';

  return deps.dnsProviderStore.upsertBinding({
    domainId: domain.id,
    organizationId: domain.organizationId,
    driftStatus: nextDriftStatus,
    driftItems,
    lastDriftCheckedAt: nowIso,
  });
}

export async function runDnsSyncWorkerTick(deps: DnsSyncServiceDeps): Promise<{
  verifiedCount: number;
  driftCheckedCount: number;
}> {
  const dueOps = await deps.dnsProviderStore.listDuePendingOperations(new Date().toISOString(), 20);
  let verifiedCount = 0;
  for (const op of dueOps) {
    try {
      const updated = await verifyPendingDnsOperation(deps, op);
      if (updated.status === 'verified') {
        verifiedCount += 1;
      }
    } catch {
      // Resilient loop; individual operation failures are persisted on next tick.
    }
  }

  const bindings = await deps.dnsProviderStore.listAutoSyncBindings(25);
  let driftCheckedCount = 0;
  const staleCutoffMs = Date.now() - 55 * 60_000;
  for (const binding of bindings) {
    if (binding.lastDriftCheckedAt && Date.parse(binding.lastDriftCheckedAt) > staleCutoffMs) {
      continue;
    }
    try {
      await checkDomainDnsDrift(deps, {
        organizationId: binding.organizationId,
        domainId: binding.domainId,
      });
      driftCheckedCount += 1;
    } catch {
      // Continue scanning other domains.
    }
  }

  return { verifiedCount, driftCheckedCount };
}
