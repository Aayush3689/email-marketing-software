import { randomUUID } from 'node:crypto';
import type {
  DnsBindingSummary,
  DnsChangeOperationRecord,
  DnsDriftItem,
  DnsOperationAuditItem,
  DnsProviderAuthType,
  DnsProviderConnectionSummary,
} from '@mail/shared-types';
import { getDnsProviderById } from '../services/dns-providers/registry.js';

export interface StoredDnsProviderConnection {
  id: string;
  organizationId: string;
  providerId: string;
  label: string;
  authType: DnsProviderAuthType;
  environment: 'sandbox' | 'production';
  status: 'active' | 'expired' | 'revoked' | 'error';
  encryptedCredentials: string;
  encryptedDek: string;
  keyVersion: number;
  credentialFingerprint: string;
  metadata: Record<string, string>;
  lastValidatedAt: string | null;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDnsConnectionInput {
  organizationId: string;
  providerId: string;
  label: string;
  authType: DnsProviderAuthType;
  environment: 'sandbox' | 'production';
  encryptedCredentials: string;
  encryptedDek: string;
  keyVersion: number;
  credentialFingerprint: string;
  metadata?: Record<string, string>;
  lastValidatedAt?: string | null;
  createdBy?: string | null;
}

export interface UpdateDnsConnectionPatch {
  label?: string;
  status?: StoredDnsProviderConnection['status'];
  encryptedCredentials?: string;
  encryptedDek?: string;
  keyVersion?: number;
  credentialFingerprint?: string;
  metadata?: Record<string, string>;
  lastValidatedAt?: string | null;
  lastError?: string | null;
}

export interface UpsertDomainDnsBindingInput {
  domainId: string;
  organizationId: string;
  connectionId?: string | null;
  providerId?: string | null;
  zoneId?: string | null;
  zoneName?: string | null;
  detectedProviderId?: string | null;
  detectedNameservers?: string[];
  registrarHint?: string | null;
  detectionConfidence?: DnsBindingSummary['detectionConfidence'];
  autoSyncEnabled?: boolean;
  driftStatus?: DnsBindingSummary['driftStatus'];
  driftItems?: DnsDriftItem[];
  lastSyncedAt?: string | null;
  lastDriftCheckedAt?: string | null;
}

export interface CreateDnsOperationInput {
  organizationId: string;
  domainId: string;
  connectionId: string | null;
  providerId: string;
  zoneId: string;
  zoneName: string;
  initiatedBy: string | null;
  idempotencyKey?: string | null;
  status: DnsChangeOperationRecord['status'];
  plan: DnsChangeOperationRecord['plan'];
  approvedAt?: string | null;
  nextVerifyAt?: string | null;
}

export interface UpdateDnsOperationPatch {
  status?: DnsChangeOperationRecord['status'];
  providerChangeId?: string | null;
  executionResults?: DnsChangeOperationRecord['executionResults'];
  verificationStatus?: string | null;
  verificationAttempts?: number;
  nextVerifyAt?: string | null;
  errorMessage?: string | null;
  completedAt?: string | null;
}

export interface CreateDnsAuditLogInput {
  organizationId: string;
  domainId: string;
  operationId: string | null;
  providerId: string;
  zoneId: string;
  actorUserId: string | null;
  recordType: string;
  recordHostname: string;
  action: string;
  previousValue: string | null;
  newValue: string | null;
  providerResponseStatus: string | null;
  verificationResult: string | null;
}

export interface DnsOAuthStateRecord {
  id: string;
  stateHash: string;
  organizationId: string;
  userId: string;
  providerId: string;
  domainId: string | null;
  codeVerifier: string;
  redirectUri: string;
  returnTo: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface CreateDnsOAuthStateInput {
  stateHash: string;
  organizationId: string;
  userId: string;
  providerId: string;
  domainId?: string | null;
  codeVerifier: string;
  redirectUri: string;
  returnTo: string;
  expiresAt: string;
}

export interface DnsProviderStore {
  createConnection(input: CreateDnsConnectionInput): Promise<StoredDnsProviderConnection>;
  getConnection(organizationId: string, connectionId: string): Promise<StoredDnsProviderConnection | null>;
  listConnections(organizationId: string): Promise<StoredDnsProviderConnection[]>;
  updateConnection(
    organizationId: string,
    connectionId: string,
    patch: UpdateDnsConnectionPatch
  ): Promise<StoredDnsProviderConnection | null>;
  deleteConnection(organizationId: string, connectionId: string): Promise<boolean>;

  getBindingByDomain(organizationId: string, domainId: string): Promise<DnsBindingSummary | null>;
  listBindingsByOrganization(organizationId: string): Promise<DnsBindingSummary[]>;
  upsertBinding(input: UpsertDomainDnsBindingInput): Promise<DnsBindingSummary>;
  listAutoSyncBindings(limit?: number): Promise<Array<DnsBindingSummary & { organizationId: string }>>;

  createOperation(input: CreateDnsOperationInput): Promise<DnsChangeOperationRecord>;
  getOperation(organizationId: string, operationId: string): Promise<DnsChangeOperationRecord | null>;
  findOperationByIdempotencyKey(
    organizationId: string,
    domainId: string,
    idempotencyKey: string
  ): Promise<DnsChangeOperationRecord | null>;
  updateOperation(
    organizationId: string,
    operationId: string,
    patch: UpdateDnsOperationPatch
  ): Promise<DnsChangeOperationRecord | null>;
  listOperationsByDomain(organizationId: string, domainId: string, limit?: number): Promise<DnsChangeOperationRecord[]>;
  listDuePendingOperations(nowIso: string, limit?: number): Promise<DnsChangeOperationRecord[]>;

  appendAuditLog(input: CreateDnsAuditLogInput): Promise<DnsOperationAuditItem>;
  listAuditLogsByDomain(organizationId: string, domainId: string, limit?: number): Promise<DnsOperationAuditItem[]>;

  createOAuthState(input: CreateDnsOAuthStateInput): Promise<DnsOAuthStateRecord>;
  consumeOAuthState(stateHash: string): Promise<DnsOAuthStateRecord | null>;
}

/**
 * Strips all encrypted blobs and converts stored connection into a safe API summary DTO.
 */
export function toConnectionSummary(
  row: StoredDnsProviderConnection,
  boundZones?: DnsProviderConnectionSummary['boundZones']
): DnsProviderConnectionSummary {
  const entry = getDnsProviderById(row.providerId);
  return {
    id: row.id,
    organizationId: row.organizationId,
    providerId: row.providerId,
    displayName: entry?.displayName ?? row.providerId,
    label: row.label,
    authType: row.authType,
    environment: row.environment,
    status: row.status,
    credentialFingerprint: row.credentialFingerprint,
    ...(entry ? { capabilities: entry.supportedCapabilities } : {}),
    ...(boundZones ? { boundZones } : {}),
    metadata: row.metadata,
    lastValidatedAt: row.lastValidatedAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class InMemoryDnsProviderStore implements DnsProviderStore {
  private readonly connections = new Map<string, StoredDnsProviderConnection>();
  private readonly bindings = new Map<string, DnsBindingSummary & { organizationId: string }>();
  private readonly operations = new Map<string, DnsChangeOperationRecord & { idempotencyKey: string | null; nextVerifyAt: string | null }>();
  private readonly auditLogs: Array<DnsOperationAuditItem & { organizationId: string; domainId: string }> = [];
  private readonly oauthStates = new Map<string, DnsOAuthStateRecord>();

  async createConnection(input: CreateDnsConnectionInput): Promise<StoredDnsProviderConnection> {
    const now = new Date().toISOString();
    const row: StoredDnsProviderConnection = {
      id: randomUUID(),
      organizationId: input.organizationId,
      providerId: input.providerId,
      label: input.label,
      authType: input.authType,
      environment: input.environment,
      status: 'active',
      encryptedCredentials: input.encryptedCredentials,
      encryptedDek: input.encryptedDek,
      keyVersion: input.keyVersion,
      credentialFingerprint: input.credentialFingerprint,
      metadata: input.metadata ?? {},
      lastValidatedAt: input.lastValidatedAt ?? now,
      lastError: null,
      createdBy: input.createdBy ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.connections.set(row.id, row);
    return row;
  }

  async getConnection(organizationId: string, connectionId: string): Promise<StoredDnsProviderConnection | null> {
    const row = this.connections.get(connectionId);
    if (!row || row.organizationId !== organizationId) return null;
    return row;
  }

  async listConnections(organizationId: string): Promise<StoredDnsProviderConnection[]> {
    return [...this.connections.values()]
      .filter((c) => c.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateConnection(
    organizationId: string,
    connectionId: string,
    patch: UpdateDnsConnectionPatch
  ): Promise<StoredDnsProviderConnection | null> {
    const current = await this.getConnection(organizationId, connectionId);
    if (!current) return null;
    const updated: StoredDnsProviderConnection = {
      ...current,
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.encryptedCredentials !== undefined ? { encryptedCredentials: patch.encryptedCredentials } : {}),
      ...(patch.encryptedDek !== undefined ? { encryptedDek: patch.encryptedDek } : {}),
      ...(patch.keyVersion !== undefined ? { keyVersion: patch.keyVersion } : {}),
      ...(patch.credentialFingerprint !== undefined ? { credentialFingerprint: patch.credentialFingerprint } : {}),
      ...(patch.metadata !== undefined ? { metadata: patch.metadata } : {}),
      ...(patch.lastValidatedAt !== undefined ? { lastValidatedAt: patch.lastValidatedAt } : {}),
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.connections.set(connectionId, updated);
    return updated;
  }

  async deleteConnection(organizationId: string, connectionId: string): Promise<boolean> {
    const row = await this.getConnection(organizationId, connectionId);
    if (!row) return false;
    this.connections.delete(connectionId);
    return true;
  }

  async getBindingByDomain(organizationId: string, domainId: string): Promise<DnsBindingSummary | null> {
    const row = this.bindings.get(domainId);
    if (!row || row.organizationId !== organizationId) return null;
    const { organizationId: _org, ...summary } = row;
    return summary;
  }

  async upsertBinding(input: UpsertDomainDnsBindingInput): Promise<DnsBindingSummary> {
    const prev = this.bindings.get(input.domainId);
    const next: DnsBindingSummary & { organizationId: string } = {
      organizationId: input.organizationId,
      domainId: input.domainId,
      connectionId: input.connectionId !== undefined ? input.connectionId : (prev?.connectionId ?? null),
      providerId: input.providerId !== undefined ? input.providerId : (prev?.providerId ?? null),
      zoneId: input.zoneId !== undefined ? input.zoneId : (prev?.zoneId ?? null),
      zoneName: input.zoneName !== undefined ? input.zoneName : (prev?.zoneName ?? null),
      detectedProviderId:
        input.detectedProviderId !== undefined ? input.detectedProviderId : (prev?.detectedProviderId ?? null),
      detectedNameservers:
        input.detectedNameservers !== undefined ? input.detectedNameservers : (prev?.detectedNameservers ?? []),
      registrarHint: input.registrarHint !== undefined ? input.registrarHint : (prev?.registrarHint ?? null),
      detectionConfidence:
        input.detectionConfidence !== undefined ? input.detectionConfidence : (prev?.detectionConfidence ?? 'unknown'),
      autoSyncEnabled:
        input.autoSyncEnabled !== undefined ? input.autoSyncEnabled : (prev?.autoSyncEnabled ?? false),
      driftStatus: input.driftStatus !== undefined ? input.driftStatus : (prev?.driftStatus ?? 'clean'),
      driftItems: input.driftItems !== undefined ? input.driftItems : (prev?.driftItems ?? []),
      lastSyncedAt: input.lastSyncedAt !== undefined ? input.lastSyncedAt : (prev?.lastSyncedAt ?? null),
      lastDriftCheckedAt:
        input.lastDriftCheckedAt !== undefined ? input.lastDriftCheckedAt : (prev?.lastDriftCheckedAt ?? null),
    };
    this.bindings.set(input.domainId, next);
    const { organizationId: _org, ...summary } = next;
    return summary;
  }

  async listAutoSyncBindings(limit = 50): Promise<Array<DnsBindingSummary & { organizationId: string }>> {
    return [...this.bindings.values()]
      .filter((b) => Boolean(b.connectionId && b.zoneId))
      .slice(0, limit);
  }

  async createOperation(input: CreateDnsOperationInput): Promise<DnsChangeOperationRecord> {
    const now = new Date().toISOString();
    const record: DnsChangeOperationRecord & { idempotencyKey: string | null; nextVerifyAt: string | null } = {
      id: randomUUID(),
      organizationId: input.organizationId,
      domainId: input.domainId,
      connectionId: input.connectionId,
      providerId: input.providerId,
      zoneId: input.zoneId,
      zoneName: input.zoneName,
      status: input.status,
      plan: input.plan,
      providerChangeId: null,
      executionResults: [],
      verificationStatus: null,
      verificationAttempts: 0,
      errorMessage: null,
      approvedAt: input.approvedAt ?? null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      idempotencyKey: input.idempotencyKey ?? null,
      nextVerifyAt: input.nextVerifyAt ?? null,
    };
    this.operations.set(record.id, record);
    return record;
  }

  async getOperation(organizationId: string, operationId: string): Promise<DnsChangeOperationRecord | null> {
    const row = this.operations.get(operationId);
    if (!row || row.organizationId !== organizationId) return null;
    return row;
  }

  async findOperationByIdempotencyKey(
    organizationId: string,
    domainId: string,
    idempotencyKey: string
  ): Promise<DnsChangeOperationRecord | null> {
    for (const row of this.operations.values()) {
      if (
        row.organizationId === organizationId &&
        row.domainId === domainId &&
        row.idempotencyKey === idempotencyKey
      ) {
        return row;
      }
    }
    return null;
  }

  async updateOperation(
    organizationId: string,
    operationId: string,
    patch: UpdateDnsOperationPatch
  ): Promise<DnsChangeOperationRecord | null> {
    const row = this.operations.get(operationId);
    if (!row || row.organizationId !== organizationId) return null;
    const updated = {
      ...row,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.providerChangeId !== undefined ? { providerChangeId: patch.providerChangeId } : {}),
      ...(patch.executionResults !== undefined ? { executionResults: patch.executionResults } : {}),
      ...(patch.verificationStatus !== undefined ? { verificationStatus: patch.verificationStatus } : {}),
      ...(patch.verificationAttempts !== undefined ? { verificationAttempts: patch.verificationAttempts } : {}),
      ...(patch.nextVerifyAt !== undefined ? { nextVerifyAt: patch.nextVerifyAt } : {}),
      ...(patch.errorMessage !== undefined ? { errorMessage: patch.errorMessage } : {}),
      ...(patch.completedAt !== undefined ? { completedAt: patch.completedAt } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.operations.set(operationId, updated);
    return updated;
  }

  async listOperationsByDomain(
    organizationId: string,
    domainId: string,
    limit = 20
  ): Promise<DnsChangeOperationRecord[]> {
    return [...this.operations.values()]
      .filter((op) => op.organizationId === organizationId && op.domainId === domainId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async listDuePendingOperations(nowIso: string, limit = 25): Promise<DnsChangeOperationRecord[]> {
    return [...this.operations.values()]
      .filter(
        (op) =>
          (op.status === 'applying' || op.status === 'waiting_propagation') &&
          (!op.nextVerifyAt || op.nextVerifyAt <= nowIso)
      )
      .slice(0, limit);
  }

  async appendAuditLog(input: CreateDnsAuditLogInput): Promise<DnsOperationAuditItem> {
    const item: DnsOperationAuditItem & { organizationId: string; domainId: string } = {
      id: randomUUID(),
      organizationId: input.organizationId,
      domainId: input.domainId,
      operationId: input.operationId,
      providerId: input.providerId,
      zoneId: input.zoneId,
      actorUserId: input.actorUserId,
      recordType: input.recordType,
      recordHostname: input.recordHostname,
      action: input.action,
      previousValue: input.previousValue,
      newValue: input.newValue,
      providerResponseStatus: input.providerResponseStatus,
      verificationResult: input.verificationResult,
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.push(item);
    const { organizationId: _o, domainId: _d, ...dto } = item;
    return dto;
  }

  async listAuditLogsByDomain(
    organizationId: string,
    domainId: string,
    limit = 50
  ): Promise<DnsOperationAuditItem[]> {
    return this.auditLogs
      .filter((a) => a.organizationId === organizationId && a.domainId === domainId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(({ organizationId: _o, domainId: _d, ...dto }) => dto);
  }

  async listBindingsByOrganization(organizationId: string): Promise<DnsBindingSummary[]> {
    return [...this.bindings.values()]
      .filter((b) => b.organizationId === organizationId)
      .map(({ organizationId: _org, ...summary }) => summary);
  }

  async createOAuthState(input: CreateDnsOAuthStateInput): Promise<DnsOAuthStateRecord> {
    const record: DnsOAuthStateRecord = {
      id: randomUUID(),
      stateHash: input.stateHash,
      organizationId: input.organizationId,
      userId: input.userId,
      providerId: input.providerId,
      domainId: input.domainId ?? null,
      codeVerifier: input.codeVerifier,
      redirectUri: input.redirectUri,
      returnTo: input.returnTo,
      expiresAt: input.expiresAt,
      consumedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.oauthStates.set(record.stateHash, record);
    return record;
  }

  async consumeOAuthState(stateHash: string): Promise<DnsOAuthStateRecord | null> {
    const row = this.oauthStates.get(stateHash);
    if (!row || row.consumedAt !== null) return null;
    if (Date.parse(row.expiresAt) <= Date.now()) {
      return null;
    }
    const updated: DnsOAuthStateRecord = {
      ...row,
      consumedAt: new Date().toISOString(),
    };
    this.oauthStates.set(stateHash, updated);
    return updated;
  }
}
