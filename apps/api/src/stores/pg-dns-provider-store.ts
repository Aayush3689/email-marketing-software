import type {
  DnsBindingSummary,
  DnsChangeOperationRecord,
  DnsDriftItem,
  DnsOperationAuditItem,
} from '@mail/shared-types';
import type { Pool } from 'pg';
import { uuidv7 } from '../utils/uuidv7.js';
import type {
  CreateDnsAuditLogInput,
  CreateDnsConnectionInput,
  CreateDnsOperationInput,
  DnsProviderStore,
  StoredDnsProviderConnection,
  UpdateDnsConnectionPatch,
  UpdateDnsOperationPatch,
  UpsertDomainDnsBindingInput,
} from './dns-provider-store.js';

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : v;
}

function isoOpt(v: Date | string | null | undefined): string | null {
  return v ? iso(v) : null;
}

function mapConnectionRow(row: Record<string, unknown>): StoredDnsProviderConnection {
  const encCreds = row.encrypted_credentials;
  const encDek = row.encrypted_dek;
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    providerId: String(row.provider_id),
    label: String(row.label),
    authType: String(row.auth_type) as StoredDnsProviderConnection['authType'],
    environment: String(row.environment) as StoredDnsProviderConnection['environment'],
    status: String(row.status) as StoredDnsProviderConnection['status'],
    encryptedCredentials: Buffer.isBuffer(encCreds)
      ? encCreds.toString('utf8')
      : String(encCreds),
    encryptedDek: Buffer.isBuffer(encDek) ? encDek.toString('utf8') : String(encDek),
    keyVersion: Number(row.kek_version ?? 1),
    credentialFingerprint: String(row.credential_fingerprint),
    metadata: (row.metadata_json as Record<string, string>) ?? {},
    lastValidatedAt: isoOpt(row.last_validated_at as Date | string | null),
    lastError: (row.last_error as string | null) ?? null,
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: iso(row.created_at as Date | string),
    updatedAt: iso(row.updated_at as Date | string),
  };
}

function mapBindingRow(row: Record<string, unknown>): DnsBindingSummary & { organizationId: string } {
  return {
    organizationId: String(row.organization_id),
    domainId: String(row.domain_id),
    connectionId: (row.connection_id as string | null) ?? null,
    providerId: (row.provider_id as string | null) ?? null,
    zoneId: (row.zone_id as string | null) ?? null,
    zoneName: (row.zone_name as string | null) ?? null,
    detectedProviderId: (row.detected_provider_id as string | null) ?? null,
    detectedNameservers: Array.isArray(row.detected_nameservers)
      ? (row.detected_nameservers as string[])
      : [],
    registrarHint: (row.registrar_hint as string | null) ?? null,
    detectionConfidence: (String(row.detection_confidence ?? 'unknown') as DnsBindingSummary['detectionConfidence']),
    autoSyncEnabled: Boolean(row.auto_sync_enabled),
    driftStatus: String(row.drift_status ?? 'clean') as DnsBindingSummary['driftStatus'],
    driftItems: Array.isArray(row.drift_details_json)
      ? (row.drift_details_json as DnsDriftItem[])
      : [],
    lastSyncedAt: isoOpt(row.last_synced_at as Date | string | null),
    lastDriftCheckedAt: isoOpt(row.last_drift_checked_at as Date | string | null),
  };
}

function mapOperationRow(row: Record<string, unknown>): DnsChangeOperationRecord {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    domainId: String(row.domain_id),
    connectionId: (row.connection_id as string | null) ?? null,
    providerId: String(row.provider_id),
    zoneId: String(row.zone_id),
    zoneName: String(row.zone_name),
    status: String(row.status) as DnsChangeOperationRecord['status'],
    plan: row.plan_json as DnsChangeOperationRecord['plan'],
    providerChangeId: (row.provider_change_id as string | null) ?? null,
    executionResults: Array.isArray(row.execution_results_json)
      ? (row.execution_results_json as NonNullable<DnsChangeOperationRecord['executionResults']>)
      : [],
    verificationStatus: (row.verification_status as string | null) ?? null,
    verificationAttempts: Number(row.verification_attempts ?? 0),
    errorMessage: (row.error_message as string | null) ?? null,
    approvedAt: isoOpt(row.approved_at as Date | string | null),
    completedAt: isoOpt(row.completed_at as Date | string | null),
    createdAt: iso(row.created_at as Date | string),
    updatedAt: iso(row.updated_at as Date | string),
  };
}

export class PgDnsProviderStore implements DnsProviderStore {
  constructor(private readonly pool: Pool) {}

  async createConnection(input: CreateDnsConnectionInput): Promise<StoredDnsProviderConnection> {
    const id = uuidv7();
    const { rows } = await this.pool.query(
      `INSERT INTO dns_provider_connections (
         id, organization_id, provider_id, label, auth_type, environment, status,
         encrypted_credentials, encrypted_dek, kek_version, credential_fingerprint,
         metadata_json, last_validated_at, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, $10, $11::jsonb, $12, $13)
       RETURNING *`,
      [
        id,
        input.organizationId,
        input.providerId,
        input.label,
        input.authType,
        input.environment,
        Buffer.from(input.encryptedCredentials, 'utf8'),
        Buffer.from(input.encryptedDek, 'utf8'),
        input.keyVersion,
        input.credentialFingerprint,
        JSON.stringify(input.metadata ?? {}),
        input.lastValidatedAt ?? new Date().toISOString(),
        input.createdBy ?? null,
      ]
    );
    return mapConnectionRow(rows[0]!);
  }

  async getConnection(
    organizationId: string,
    connectionId: string
  ): Promise<StoredDnsProviderConnection | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_provider_connections WHERE organization_id = $1 AND id = $2`,
      [organizationId, connectionId]
    );
    return rows[0] ? mapConnectionRow(rows[0]) : null;
  }

  async listConnections(organizationId: string): Promise<StoredDnsProviderConnection[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_provider_connections WHERE organization_id = $1 ORDER BY created_at DESC`,
      [organizationId]
    );
    return rows.map(mapConnectionRow);
  }

  async updateConnection(
    organizationId: string,
    connectionId: string,
    patch: UpdateDnsConnectionPatch
  ): Promise<StoredDnsProviderConnection | null> {
    const current = await this.getConnection(organizationId, connectionId);
    if (!current) return null;

    const { rows } = await this.pool.query(
      `UPDATE dns_provider_connections
       SET label = $3,
           status = $4,
           encrypted_credentials = $5,
           encrypted_dek = $6,
           kek_version = $7,
           credential_fingerprint = $8,
           metadata_json = $9::jsonb,
           last_validated_at = $10,
           last_error = $11,
           updated_at = NOW()
       WHERE organization_id = $1 AND id = $2
       RETURNING *`,
      [
        organizationId,
        connectionId,
        patch.label ?? current.label,
        patch.status ?? current.status,
        Buffer.from(patch.encryptedCredentials ?? current.encryptedCredentials, 'utf8'),
        Buffer.from(patch.encryptedDek ?? current.encryptedDek, 'utf8'),
        patch.keyVersion ?? current.keyVersion,
        patch.credentialFingerprint ?? current.credentialFingerprint,
        JSON.stringify(patch.metadata ?? current.metadata),
        patch.lastValidatedAt !== undefined ? patch.lastValidatedAt : current.lastValidatedAt,
        patch.lastError !== undefined ? patch.lastError : current.lastError,
      ]
    );
    return rows[0] ? mapConnectionRow(rows[0]) : null;
  }

  async deleteConnection(organizationId: string, connectionId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM dns_provider_connections WHERE organization_id = $1 AND id = $2`,
      [organizationId, connectionId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async getBindingByDomain(organizationId: string, domainId: string): Promise<DnsBindingSummary | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM domain_dns_bindings WHERE organization_id = $1 AND domain_id = $2`,
      [organizationId, domainId]
    );
    if (!rows[0]) return null;
    const { organizationId: _org, ...summary } = mapBindingRow(rows[0]);
    return summary;
  }

  async upsertBinding(input: UpsertDomainDnsBindingInput): Promise<DnsBindingSummary> {
    const prev = await this.getBindingByDomain(input.organizationId, input.domainId);
    const { rows } = await this.pool.query(
      `INSERT INTO domain_dns_bindings (
         domain_id, organization_id, connection_id, provider_id, zone_id, zone_name,
         detected_provider_id, detected_nameservers, registrar_hint, detection_confidence,
         auto_sync_enabled, drift_status, drift_details_json, last_synced_at, last_drift_checked_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
       ON CONFLICT (domain_id) DO UPDATE SET
         connection_id = EXCLUDED.connection_id,
         provider_id = EXCLUDED.provider_id,
         zone_id = EXCLUDED.zone_id,
         zone_name = EXCLUDED.zone_name,
         detected_provider_id = EXCLUDED.detected_provider_id,
         detected_nameservers = EXCLUDED.detected_nameservers,
         registrar_hint = EXCLUDED.registrar_hint,
         detection_confidence = EXCLUDED.detection_confidence,
         auto_sync_enabled = EXCLUDED.auto_sync_enabled,
         drift_status = EXCLUDED.drift_status,
         drift_details_json = EXCLUDED.drift_details_json,
         last_synced_at = EXCLUDED.last_synced_at,
         last_drift_checked_at = EXCLUDED.last_drift_checked_at,
         updated_at = NOW()
       RETURNING *`,
      [
        input.domainId,
        input.organizationId,
        input.connectionId !== undefined ? input.connectionId : (prev?.connectionId ?? null),
        input.providerId !== undefined ? input.providerId : (prev?.providerId ?? null),
        input.zoneId !== undefined ? input.zoneId : (prev?.zoneId ?? null),
        input.zoneName !== undefined ? input.zoneName : (prev?.zoneName ?? null),
        input.detectedProviderId !== undefined ? input.detectedProviderId : (prev?.detectedProviderId ?? null),
        input.detectedNameservers !== undefined ? input.detectedNameservers : (prev?.detectedNameservers ?? []),
        input.registrarHint !== undefined ? input.registrarHint : (prev?.registrarHint ?? null),
        input.detectionConfidence !== undefined ? input.detectionConfidence : (prev?.detectionConfidence ?? 'unknown'),
        input.autoSyncEnabled !== undefined ? input.autoSyncEnabled : (prev?.autoSyncEnabled ?? false),
        input.driftStatus !== undefined ? input.driftStatus : (prev?.driftStatus ?? 'clean'),
        JSON.stringify(input.driftItems !== undefined ? input.driftItems : (prev?.driftItems ?? [])),
        input.lastSyncedAt !== undefined ? input.lastSyncedAt : (prev?.lastSyncedAt ?? null),
        input.lastDriftCheckedAt !== undefined ? input.lastDriftCheckedAt : (prev?.lastDriftCheckedAt ?? null),
      ]
    );
    const { organizationId: _org, ...summary } = mapBindingRow(rows[0]!);
    return summary;
  }

  async listAutoSyncBindings(limit = 50): Promise<Array<DnsBindingSummary & { organizationId: string }>> {
    const { rows } = await this.pool.query(
      `SELECT * FROM domain_dns_bindings
       WHERE connection_id IS NOT NULL AND zone_id IS NOT NULL
       ORDER BY last_drift_checked_at ASC NULLS FIRST
       LIMIT $1`,
      [limit]
    );
    return rows.map(mapBindingRow);
  }

  async createOperation(input: CreateDnsOperationInput): Promise<DnsChangeOperationRecord> {
    const id = uuidv7();
    const { rows } = await this.pool.query(
      `INSERT INTO dns_change_operations (
         id, organization_id, domain_id, connection_id, provider_id, zone_id, zone_name,
         initiated_by, idempotency_key, status, plan_json, approved_at, next_verify_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13)
       RETURNING *`,
      [
        id,
        input.organizationId,
        input.domainId,
        input.connectionId,
        input.providerId,
        input.zoneId,
        input.zoneName,
        input.initiatedBy,
        input.idempotencyKey ?? null,
        input.status,
        JSON.stringify(input.plan),
        input.approvedAt ?? null,
        input.nextVerifyAt ?? null,
      ]
    );
    return mapOperationRow(rows[0]!);
  }

  async getOperation(
    organizationId: string,
    operationId: string
  ): Promise<DnsChangeOperationRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_change_operations WHERE organization_id = $1 AND id = $2`,
      [organizationId, operationId]
    );
    return rows[0] ? mapOperationRow(rows[0]) : null;
  }

  async findOperationByIdempotencyKey(
    organizationId: string,
    domainId: string,
    idempotencyKey: string
  ): Promise<DnsChangeOperationRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_change_operations
       WHERE organization_id = $1 AND domain_id = $2 AND idempotency_key = $3
       LIMIT 1`,
      [organizationId, domainId, idempotencyKey]
    );
    return rows[0] ? mapOperationRow(rows[0]) : null;
  }

  async updateOperation(
    organizationId: string,
    operationId: string,
    patch: UpdateDnsOperationPatch
  ): Promise<DnsChangeOperationRecord | null> {
    const current = await this.getOperation(organizationId, operationId);
    if (!current) return null;

    const { rows } = await this.pool.query(
      `UPDATE dns_change_operations
       SET status = $3,
           provider_change_id = $4,
           execution_results_json = $5::jsonb,
           verification_status = $6,
           verification_attempts = $7,
           next_verify_at = $8,
           error_message = $9,
           completed_at = $10,
           updated_at = NOW()
       WHERE organization_id = $1 AND id = $2
       RETURNING *`,
      [
        organizationId,
        operationId,
        patch.status ?? current.status,
        patch.providerChangeId !== undefined ? patch.providerChangeId : (current.providerChangeId ?? null),
        JSON.stringify(
          patch.executionResults !== undefined ? patch.executionResults : (current.executionResults ?? [])
        ),
        patch.verificationStatus !== undefined
          ? patch.verificationStatus
          : (current.verificationStatus ?? null),
        patch.verificationAttempts !== undefined ? patch.verificationAttempts : current.verificationAttempts,
        patch.nextVerifyAt !== undefined ? patch.nextVerifyAt : null,
        patch.errorMessage !== undefined ? patch.errorMessage : (current.errorMessage ?? null),
        patch.completedAt !== undefined ? patch.completedAt : current.completedAt,
      ]
    );
    return rows[0] ? mapOperationRow(rows[0]) : null;
  }

  async listOperationsByDomain(
    organizationId: string,
    domainId: string,
    limit = 20
  ): Promise<DnsChangeOperationRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_change_operations
       WHERE organization_id = $1 AND domain_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [organizationId, domainId, limit]
    );
    return rows.map(mapOperationRow);
  }

  async listDuePendingOperations(nowIso: string, limit = 25): Promise<DnsChangeOperationRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_change_operations
       WHERE status IN ('applying', 'waiting_propagation')
         AND (next_verify_at IS NULL OR next_verify_at <= $1)
       ORDER BY next_verify_at ASC NULLS FIRST
       LIMIT $2`,
      [nowIso, limit]
    );
    return rows.map(mapOperationRow);
  }

  async appendAuditLog(input: CreateDnsAuditLogInput): Promise<DnsOperationAuditItem> {
    const id = uuidv7();
    const { rows } = await this.pool.query(
      `INSERT INTO dns_operation_audit_logs (
         id, organization_id, domain_id, operation_id, provider_id, zone_id,
         actor_user_id, record_type, record_hostname, action, previous_value, new_value,
         provider_response_status, verification_result
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        id,
        input.organizationId,
        input.domainId,
        input.operationId,
        input.providerId,
        input.zoneId,
        input.actorUserId,
        input.recordType,
        input.recordHostname,
        input.action,
        input.previousValue,
        input.newValue,
        input.providerResponseStatus,
        input.verificationResult,
      ]
    );
    const r = rows[0]!;
    return {
      id: String(r.id),
      operationId: (r.operation_id as string | null) ?? null,
      providerId: String(r.provider_id),
      zoneId: String(r.zone_id),
      actorUserId: (r.actor_user_id as string | null) ?? null,
      recordType: String(r.record_type),
      recordHostname: String(r.record_hostname),
      action: String(r.action),
      previousValue: (r.previous_value as string | null) ?? null,
      newValue: (r.new_value as string | null) ?? null,
      providerResponseStatus: (r.provider_response_status as string | null) ?? null,
      verificationResult: (r.verification_result as string | null) ?? null,
      createdAt: iso(r.created_at as Date | string),
    };
  }

  async listAuditLogsByDomain(
    organizationId: string,
    domainId: string,
    limit = 50
  ): Promise<DnsOperationAuditItem[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM dns_operation_audit_logs
       WHERE organization_id = $1 AND domain_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [organizationId, domainId, limit]
    );
    return rows.map((r) => ({
      id: String(r.id),
      operationId: (r.operation_id as string | null) ?? null,
      providerId: String(r.provider_id),
      zoneId: String(r.zone_id),
      actorUserId: (r.actor_user_id as string | null) ?? null,
      recordType: String(r.record_type),
      recordHostname: String(r.record_hostname),
      action: String(r.action),
      previousValue: (r.previous_value as string | null) ?? null,
      newValue: (r.new_value as string | null) ?? null,
      providerResponseStatus: (r.provider_response_status as string | null) ?? null,
      verificationResult: (r.verification_result as string | null) ?? null,
      createdAt: iso(r.created_at as Date | string),
    }));
  }

  async listBindingsByOrganization(organizationId: string): Promise<DnsBindingSummary[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM domain_dns_bindings WHERE organization_id = $1`,
      [organizationId]
    );
    return rows.map((r) => {
      const { organizationId: _org, ...summary } = mapBindingRow(r);
      return summary;
    });
  }

  async createOAuthState(input: {
    stateHash: string;
    organizationId: string;
    userId: string;
    providerId: string;
    domainId?: string | null;
    codeVerifier: string;
    redirectUri: string;
    returnTo: string;
    expiresAt: string;
  }) {
    const id = uuidv7();
    const { rows } = await this.pool.query(
      `INSERT INTO dns_oauth_states (
         id, state_hash, organization_id, user_id, provider_id, domain_id,
         code_verifier, redirect_uri, return_to, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        id,
        input.stateHash,
        input.organizationId,
        input.userId,
        input.providerId,
        input.domainId ?? null,
        input.codeVerifier,
        input.redirectUri,
        input.returnTo,
        input.expiresAt,
      ]
    );
    const r = rows[0]!;
    return {
      id: String(r.id),
      stateHash: String(r.state_hash),
      organizationId: String(r.organization_id),
      userId: String(r.user_id),
      providerId: String(r.provider_id),
      domainId: (r.domain_id as string | null) ?? null,
      codeVerifier: String(r.code_verifier),
      redirectUri: String(r.redirect_uri),
      returnTo: String(r.return_to),
      expiresAt: iso(r.expires_at as Date | string),
      consumedAt: isoOpt(r.consumed_at as Date | string | null),
      createdAt: iso(r.created_at as Date | string),
    };
  }

  async consumeOAuthState(stateHash: string) {
    const { rows } = await this.pool.query(
      `UPDATE dns_oauth_states
       SET consumed_at = NOW()
       WHERE state_hash = $1
         AND consumed_at IS NULL
         AND expires_at > NOW()
       RETURNING *`,
      [stateHash]
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: String(r.id),
      stateHash: String(r.state_hash),
      organizationId: String(r.organization_id),
      userId: String(r.user_id),
      providerId: String(r.provider_id),
      domainId: (r.domain_id as string | null) ?? null,
      codeVerifier: String(r.code_verifier),
      redirectUri: String(r.redirect_uri),
      returnTo: String(r.return_to),
      expiresAt: iso(r.expires_at as Date | string),
      consumedAt: isoOpt(r.consumed_at as Date | string | null),
      createdAt: iso(r.created_at as Date | string),
    };
  }
}
