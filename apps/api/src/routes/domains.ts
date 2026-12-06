import { randomBytes, randomUUID } from 'node:crypto';
import type {
  DnsCheckState,
  DnsOnboardingProviderCapability,
  DnsRecordDescriptor,
  DnsRecordEvaluation,
  DkimKeySummary,
  DomainDeliverabilityMetrics,
  DomainDnsCheckHistoryItem,
  DomainHealthStatus,
  DomainHostingSummary,
  DomainIndependentStatus,
  DomainNotification,
} from '@mail/shared-types';
import {
  createDomainRequestSchema,
  deleteDomainSchema,
  normalizeDomainName,
  rotateDkimSchema,
  runDiagnosticsRequestSchema,
  updateDomainSettingsSchema,
  verifyRecordRequestSchema,
} from '@mail/validation';
import { Router } from 'express';
import {
  type ApiKeyAuthenticator,
  requireAuth,
  requireAuthOrApiKey,
  requireOrgRole,
} from '../auth/security.js';
import { AppError } from '../middleware/error-handler.js';
import { generateDomainDkimKeyPair } from '../services/dkim-service.js';
import {
  type DnsLookupAdapter,
  type FullDomainDnsDiagnostics,
  type InfraDnsConfig,
  buildExpectedDmarcValue,
  computeDomainIndependentStatus,
  createNodeDnsAdapter,
  deriveExpectedSpfToken,
  diffDnsSnapshots,
  getInfraDnsConfig,
  runFullDomainDiagnostics,
} from '../services/dns-verifier.js';

export interface DomainRecord {
  id: string;
  organizationId: string;
  domainName: string;
  verificationToken: string;
  verificationTokenCreatedAt?: string;
  verificationTokenExpiresAt?: string | null;
  verificationVersion?: number;
  ownershipVerifiedAt: string | null;
  sendingEnabled: boolean;
  hostingEnabled: boolean;
  isSuspended: boolean;
  suspensionReason: string | null;
  activeDkimSelector: string | null;
  dkimPolicy: 'required' | 'optional';
  customReturnPathDomain: string | null;
  customTrackingDomain: string | null;
  defaultSenderLocalPart: string | null;
  dmarcPolicy: 'none' | 'quarantine' | 'reject';
  dmarcRua: string | null;
  dmarcRuf: string | null;
  dmarcPct: number;
  dmarcAspf: 'r' | 's';
  dmarcAdkim: 'r' | 's';
  dailySendLimit: number | null;
  mtaStsMode: 'none' | 'testing' | 'enforce';
  mtaStsMaxAge: number;
  tlsRptRua: string | null;
  bimiSelector: string;
  bimiLogoUrl: string | null;
  bimiVmcUrl: string | null;
  lastDnsCheckedAt: string | null;
  lastAuthPassedAt: string | null;
  createdAt: string;
}

export interface StoredDkimKeyRecord {
  id: string;
  domainId: string;
  selector: string;
  algorithm: 'rsa2048' | 'ed25519';
  dnsRecordName: string;
  publicKeyDnsTxt: string;
  keyEncryptionVersion?: number;
  status: 'active' | 'retiring' | 'revoked';
  rotatedAt: string | null;
  createdAt: string;
}

export interface DomainDnsJobRecord {
  id: string;
  organizationId: string;
  domainId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  triggerSource: 'manual' | 'scheduled' | 'verify' | 'auto';
  checkType?: 'verify' | 'diagnostics' | 'reverify' | 'record';
  targetRecordId?: string | null;
  checkVersion?: number | null;
  resultCheckId: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface DomainAuditEvent {
  id: string;
  actorUserId: string;
  actorIp: string | null;
  action: string;
  beforeState: unknown;
  afterState: unknown;
  createdAt: string;
}

export interface DomainUpdatePatch {
  hostingEnabled?: boolean;
  sendingEnabled?: boolean;
  dkimPolicy?: 'required' | 'optional';
  defaultSenderLocalPart?: string | null;
  customReturnPathDomain?: string | null;
  customTrackingDomain?: string | null;
  dailySendLimit?: number | null;
  dmarcPolicy?: 'none' | 'quarantine' | 'reject';
  dmarcRua?: string | null;
  dmarcRuf?: string | null;
  dmarcPct?: number;
  dmarcAspf?: 'r' | 's';
  dmarcAdkim?: 'r' | 's';
  mtaStsMode?: 'none' | 'testing' | 'enforce';
  mtaStsMaxAge?: number;
  tlsRptRua?: string | null;
  bimiSelector?: string;
  bimiLogoUrl?: string | null;
  bimiVmcUrl?: string | null;
}

export interface DomainListItem extends DomainRecord {
  healthStatus: DomainHealthStatus;
  independentStatus?: DomainIndependentStatus;
  spfStatus: DnsCheckState;
  dkimStatus: DnsCheckState;
  dmarcStatus: DnsCheckState;
  mxStatus: DnsCheckState;
  ptrStatus: DnsCheckState;
  mailboxCount: number;
  warningsCount: number;
}

export interface DomainStore {
  listDomains(organizationId: string): Promise<DomainRecord[]>;
  listAllDomains?(): Promise<DomainRecord[]>;
  adminSetSuspended?(
    domainId: string,
    isSuspended: boolean,
    suspensionReason: string | null
  ): Promise<DomainRecord | null>;
  createDomain(input: {
    organizationId: string;
    domainName: string;
    sendingEnabled: boolean;
    hostingEnabled: boolean;
  }): Promise<DomainRecord>;
  getDomain(organizationId: string, domainId: string): Promise<DomainRecord | null>;
  markVerified(organizationId: string, domainId: string): Promise<DomainRecord | null>;
  updateSettings(
    organizationId: string,
    domainId: string,
    patch: DomainUpdatePatch
  ): Promise<DomainRecord | null>;
  regenerateVerificationToken?(orgId: string, domainId: string): Promise<DomainRecord | null>;
  listDkimKeys?(domainId: string): Promise<StoredDkimKeyRecord[]>;
  ensureInitialDkimKey?(domainId: string, domainName: string, selector: string): Promise<StoredDkimKeyRecord>;
  rotateDkimKey?(
    orgId: string,
    domainId: string,
    selector: string,
    algorithm: 'rsa2048' | 'ed25519'
  ): Promise<StoredDkimKeyRecord | null>;
  revokeDkimKey?(orgId: string, domainId: string, keyId: string): Promise<boolean>;
  recordDnsCheckResult?(
    domainId: string,
    report: FullDomainDnsDiagnostics,
    expectedVersion?: number
  ): Promise<DomainDnsCheckHistoryItem>;
  listDnsCheckHistory?(domainId: string, limit?: number): Promise<DomainDnsCheckHistoryItem[]>;
  enqueueDnsJob?(
    orgId: string,
    domainId: string,
    triggerSource: DomainDnsJobRecord['triggerSource'],
    requestedBy?: string | null,
    options?: {
      checkType?: 'verify' | 'diagnostics' | 'reverify' | 'record';
      targetRecordId?: string | null;
    }
  ): Promise<DomainDnsJobRecord>;
  updateDnsJob?(
    jobId: string,
    patch: { status: DomainDnsJobRecord['status']; resultCheckId?: string; errorMessage?: string }
  ): Promise<void>;
  cancelDnsJob?(orgId: string, domainId: string, jobId: string): Promise<DomainDnsJobRecord | null>;
  getDnsJob?(orgId: string, domainId: string, jobId: string): Promise<DomainDnsJobRecord | null>;
  getDeliverabilityMetrics?(orgId: string, domainId: string, domainName: string): Promise<DomainDeliverabilityMetrics>;
  getHostingSummary?(orgId: string, domainId: string, domainName: string): Promise<DomainHostingSummary>;
  recordDomainAudit?(entry: {
    actorUserId: string | null;
    actorIp: string | null;
    organizationId: string;
    domainId: string;
    action: string;
    beforeState?: unknown;
    afterState?: unknown;
  }): Promise<void>;
  listDomainAuditEvents?(orgId: string, domainId: string): Promise<DomainAuditEvent[]>;
  deleteDomain?(
    orgId: string,
    domainId: string,
    confirmCleanup: boolean
  ): Promise<{
    deleted: boolean;
    blockingDependencies?: {
      mailboxCount: number;
      activeCampaignCount: number;
      recentMessagesCount: number;
    };
  }>;
}

export interface MtaDomainSyncClient {
  reloadDkim(): Promise<{ reloaded: number; activeSelectors: Record<string, string[]> } | null>;
  getDkimStatus(): Promise<{ nodeId: string; heloDomain: string; activeSelectors: Record<string, string[]> } | null>;
}

export function createHttpMtaSyncClient(controlUrl?: string, controlToken?: string): MtaDomainSyncClient {
  const base = controlUrl?.replace(/\/+$/, '');
  const headers: Record<string, string> = controlToken ? { Authorization: `Bearer ${controlToken}` } : {};

  async function requestJson<T>(method: 'GET' | 'POST', suffix: string): Promise<T | null> {
    if (!base) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const res = await fetch(`${base}${suffix}`, { method, headers, signal: ctrl.signal });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    reloadDkim: () => requestJson('POST', '/control/dkim/reload'),
    getDkimStatus: () => requestJson('GET', '/control/dkim/status'),
  };
}

export class InMemoryDomainStore implements DomainStore {
  private readonly records = new Map<string, DomainRecord>();
  private readonly dkimKeys = new Map<string, StoredDkimKeyRecord[]>();
  private readonly dnsChecks = new Map<string, DomainDnsCheckHistoryItem[]>();
  private readonly dnsJobs = new Map<string, DomainDnsJobRecord>();
  private readonly audits = new Map<string, DomainAuditEvent[]>();

  async listDomains(organizationId: string): Promise<DomainRecord[]> {
    return [...this.records.values()].filter((d) => d.organizationId === organizationId);
  }

  async listAllDomains(): Promise<DomainRecord[]> {
    return [...this.records.values()];
  }

  async adminSetSuspended(
    domainId: string,
    isSuspended: boolean,
    suspensionReason: string | null
  ): Promise<DomainRecord | null> {
    const found = this.records.get(domainId);
    if (!found) return null;
    found.isSuspended = isSuspended;
    found.suspensionReason = isSuspended ? suspensionReason : null;
    return found;
  }

  async createDomain(input: {
    organizationId: string;
    domainName: string;
    sendingEnabled: boolean;
    hostingEnabled: boolean;
  }): Promise<DomainRecord> {
    const normalized = normalizeDomainName(input.domainName);
    const duplicate = [...this.records.values()].find((d) => d.domainName === normalized);
    if (duplicate) {
      throw new AppError(409, 'DOMAIN_EXISTS', `Domain ${normalized} is already registered`);
    }
    const defaultSel = (process.env.DKIM_SELECTOR || 'mp1').trim().toLowerCase();
    const now = Date.now();
    const record: DomainRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      domainName: normalized,
      verificationToken: `mailplat-verify=${randomBytes(16).toString('hex')}`,
      verificationTokenCreatedAt: new Date(now).toISOString(),
      verificationTokenExpiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
      verificationVersion: 0,
      ownershipVerifiedAt: null,
      sendingEnabled: input.sendingEnabled,
      hostingEnabled: input.hostingEnabled,
      isSuspended: false,
      suspensionReason: null,
      activeDkimSelector: defaultSel,
      dkimPolicy: 'required',
      customReturnPathDomain: null,
      customTrackingDomain: null,
      defaultSenderLocalPart: 'noreply',
      dmarcPolicy: 'none',
      dmarcRua: `mailto:dmarc@${normalized}`,
      dmarcRuf: null,
      dmarcPct: 100,
      dmarcAspf: 'r',
      dmarcAdkim: 'r',
      dailySendLimit: null,
      mtaStsMode: 'none',
      mtaStsMaxAge: 86400,
      tlsRptRua: null,
      bimiSelector: 'default',
      bimiLogoUrl: null,
      bimiVmcUrl: null,
      lastDnsCheckedAt: null,
      lastAuthPassedAt: null,
      createdAt: new Date(now).toISOString(),
    };
    this.records.set(record.id, record);
    await this.ensureInitialDkimKey(record.id, normalized, defaultSel);
    return record;
  }

  async getDomain(organizationId: string, domainId: string): Promise<DomainRecord | null> {
    const found = this.records.get(domainId);
    if (!found || found.organizationId !== organizationId) return null;
    return found;
  }

  async markVerified(organizationId: string, domainId: string): Promise<DomainRecord | null> {
    const found = await this.getDomain(organizationId, domainId);
    if (!found) return null;
    found.ownershipVerifiedAt = found.ownershipVerifiedAt ?? new Date().toISOString();
    return found;
  }

  async regenerateVerificationToken(orgId: string, domainId: string): Promise<DomainRecord | null> {
    const found = await this.getDomain(orgId, domainId);
    if (!found) return null;
    const now = Date.now();
    found.verificationToken = `mailplat-verify=${randomBytes(16).toString('hex')}`;
    found.verificationTokenCreatedAt = new Date(now).toISOString();
    found.verificationTokenExpiresAt = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
    found.ownershipVerifiedAt = null;
    return found;
  }

  async updateSettings(
    organizationId: string,
    domainId: string,
    patch: DomainUpdatePatch
  ): Promise<DomainRecord | null> {
    const found = await this.getDomain(organizationId, domainId);
    if (!found) return null;
    Object.assign(found, patch);
    return found;
  }

  async listDkimKeys(domainId: string): Promise<StoredDkimKeyRecord[]> {
    return this.dkimKeys.get(domainId) ?? [];
  }

  async ensureInitialDkimKey(
    domainId: string,
    domainName: string,
    selector: string
  ): Promise<StoredDkimKeyRecord> {
    const existing = this.dkimKeys.get(domainId) ?? [];
    const active = existing.find((k) => k.status === 'active');
    if (active) return active;

    const generated = generateDomainDkimKeyPair(domainName, selector, 'rsa2048');
    const rec: StoredDkimKeyRecord = {
      id: randomUUID(),
      domainId,
      selector: generated.selector,
      algorithm: generated.algorithm,
      dnsRecordName: generated.dnsRecordName,
      publicKeyDnsTxt: generated.publicKeyDnsTxt,
      keyEncryptionVersion: generated.keyEncryptionVersion,
      status: 'active',
      rotatedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.dkimKeys.set(domainId, [...existing, rec]);
    return rec;
  }

  async rotateDkimKey(
    orgId: string,
    domainId: string,
    selector: string,
    algorithm: 'rsa2048' | 'ed25519'
  ): Promise<StoredDkimKeyRecord | null> {
    const dom = await this.getDomain(orgId, domainId);
    if (!dom) return null;
    const list = this.dkimKeys.get(domainId) ?? [];
    if (list.some((k) => k.selector === selector)) {
      throw new AppError(409, 'SELECTOR_EXISTS', `DKIM selector "${selector}" already exists on ${dom.domainName}`);
    }
    const now = new Date().toISOString();
    for (const k of list) {
      if (k.status === 'active') {
        k.status = 'retiring';
        k.rotatedAt = now;
      }
    }
    const generated = generateDomainDkimKeyPair(dom.domainName, selector, algorithm);
    const rec: StoredDkimKeyRecord = {
      id: randomUUID(),
      domainId,
      selector: generated.selector,
      algorithm: generated.algorithm,
      dnsRecordName: generated.dnsRecordName,
      publicKeyDnsTxt: generated.publicKeyDnsTxt,
      keyEncryptionVersion: generated.keyEncryptionVersion,
      status: 'active',
      rotatedAt: null,
      createdAt: now,
    };
    list.unshift(rec);
    this.dkimKeys.set(domainId, list);
    dom.activeDkimSelector = generated.selector;
    return rec;
  }

  async revokeDkimKey(orgId: string, domainId: string, keyId: string): Promise<boolean> {
    const dom = await this.getDomain(orgId, domainId);
    if (!dom) return false;
    const list = this.dkimKeys.get(domainId) ?? [];
    const target = list.find((k) => k.id === keyId);
    if (!target) return false;
    if (target.status === 'active') {
      throw new AppError(400, 'CANNOT_REVOKE_ACTIVE', 'Rotate to a new active DKIM selector before revoking this key');
    }
    target.status = 'revoked';
    return true;
  }

  async recordDnsCheckResult(
    domainId: string,
    report: FullDomainDnsDiagnostics,
    expectedVersion?: number
  ): Promise<DomainDnsCheckHistoryItem> {
    const dom = this.records.get(domainId);
    const currentVersion = dom?.verificationVersion ?? 0;
    const isStale = expectedVersion !== undefined && expectedVersion < currentVersion;
    if (dom && !isStale) {
      dom.verificationVersion = currentVersion + 1;
      dom.lastDnsCheckedAt = report.checkedAt;
      if (report.ownershipMatched && !dom.ownershipVerifiedAt) {
        dom.ownershipVerifiedAt = report.checkedAt;
      }
      if (report.spfStatus === 'pass' && report.dkimStatus === 'pass') {
        dom.lastAuthPassedAt = report.checkedAt;
      }
    }
    const prevList = this.dnsChecks.get(domainId) ?? [];
    const changes = diffDnsSnapshots(prevList[0]?.records, report.records);
    const item: DomainDnsCheckHistoryItem = {
      id: randomUUID(),
      domainId,
      spfStatus: report.spfStatus,
      dkimStatus: report.dkimStatus,
      dmarcStatus: report.dmarcStatus,
      mxStatus: report.mxStatus,
      ptrStatus: report.ptrStatus,
      checkedAt: report.checkedAt,
      changes: isStale ? [...changes, '(stale background check ignored for domain summary)'] : changes,
      records: report.records,
    };
    if (!isStale) {
      this.dnsChecks.set(domainId, [item, ...prevList].slice(0, 25));
    }
    return item;
  }

  async listDnsCheckHistory(domainId: string, limit = 15): Promise<DomainDnsCheckHistoryItem[]> {
    return (this.dnsChecks.get(domainId) ?? []).slice(0, limit);
  }

  async enqueueDnsJob(
    orgId: string,
    domainId: string,
    triggerSource: DomainDnsJobRecord['triggerSource'],
    _requestedBy?: string | null,
    options?: { checkType?: 'verify' | 'diagnostics' | 'reverify' | 'record'; targetRecordId?: string | null }
  ): Promise<DomainDnsJobRecord> {
    const checkType = options?.checkType ?? 'diagnostics';
    for (const existing of this.dnsJobs.values()) {
      if (
        existing.organizationId === orgId &&
        existing.domainId === domainId &&
        (existing.checkType ?? 'diagnostics') === checkType &&
        (existing.status === 'queued' || existing.status === 'running')
      ) {
        return existing;
      }
    }
    const dom = this.records.get(domainId);
    const job: DomainDnsJobRecord = {
      id: randomUUID(),
      organizationId: orgId,
      domainId,
      status: 'queued',
      triggerSource,
      checkType,
      targetRecordId: options?.targetRecordId ?? null,
      checkVersion: dom?.verificationVersion ?? 0,
      resultCheckId: null,
      errorMessage: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
    };
    this.dnsJobs.set(job.id, job);
    return job;
  }

  async updateDnsJob(
    jobId: string,
    patch: { status: DomainDnsJobRecord['status']; resultCheckId?: string; errorMessage?: string }
  ): Promise<void> {
    const job = this.dnsJobs.get(jobId);
    if (!job || job.status === 'cancelled') return;
    job.status = patch.status;
    if (patch.status === 'running') job.startedAt = new Date().toISOString();
    if (patch.status === 'completed' || patch.status === 'failed' || patch.status === 'cancelled') {
      job.completedAt = new Date().toISOString();
    }
    if (patch.resultCheckId) job.resultCheckId = patch.resultCheckId;
    if (patch.errorMessage) job.errorMessage = patch.errorMessage;
  }

  async cancelDnsJob(orgId: string, domainId: string, jobId: string): Promise<DomainDnsJobRecord | null> {
    const job = await this.getDnsJob(orgId, domainId, jobId);
    if (!job) return null;
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.completedAt = new Date().toISOString();
    }
    return job;
  }

  async getDnsJob(orgId: string, domainId: string, jobId: string): Promise<DomainDnsJobRecord | null> {
    const job = this.dnsJobs.get(jobId);
    if (!job || job.organizationId !== orgId || job.domainId !== domainId) return null;
    return job;
  }

  async getDeliverabilityMetrics(_orgId: string, domainId: string): Promise<DomainDeliverabilityMetrics> {
    const dom = this.records.get(domainId);
    return {
      sent30d: 0,
      delivered30d: 0,
      deferred30d: 0,
      bounced30d: 0,
      complained30d: 0,
      bounceRatePct: 0,
      complaintRatePct: null,
      lastEmailActivityAt: null,
      lastAuthPassedAt: dom?.lastAuthPassedAt ?? null,
      recentFailures: [],
      reputationStatus: 'not_integrated',
      reputationNote: 'No external reputation feed (Google Postmaster / Microsoft SNDS) is integrated yet.',
    };
  }

  async getHostingSummary(): Promise<DomainHostingSummary> {
    return {
      mailboxCount: 0,
      activeMailboxCount: 0,
      catchAllCount: 0,
      totalUsedBytes: 0,
      totalQuotaBytes: 0,
      mailboxes: [],
      lastInboundAt: null,
      inboundErrors30d: 0,
    };
  }

  async recordDomainAudit(entry: {
    actorUserId: string | null;
    actorIp: string | null;
    organizationId: string;
    domainId: string;
    action: string;
    beforeState?: unknown;
    afterState?: unknown;
  }): Promise<void> {
    const list = this.audits.get(entry.domainId) ?? [];
    list.unshift({
      id: randomUUID(),
      actorUserId: entry.actorUserId ?? 'system',
      actorIp: entry.actorIp,
      action: entry.action,
      beforeState: entry.beforeState ?? null,
      afterState: entry.afterState ?? null,
      createdAt: new Date().toISOString(),
    });
    this.audits.set(entry.domainId, list.slice(0, 50));
  }

  async listDomainAuditEvents(_orgId: string, domainId: string): Promise<DomainAuditEvent[]> {
    return this.audits.get(domainId) ?? [];
  }

  async deleteDomain(orgId: string, domainId: string): Promise<{ deleted: boolean }> {
    const dom = await this.getDomain(orgId, domainId);
    if (!dom) return { deleted: false };
    this.records.delete(domainId);
    return { deleted: true };
  }
}

function relativeHostLabel(fqdn: string, rootDomain: string): string {
  const lowFqdn = fqdn.toLowerCase();
  const lowRoot = rootDomain.toLowerCase();
  if (lowFqdn === lowRoot) return '@';
  const suffix = `.${lowRoot}`;
  if (lowFqdn.endsWith(suffix)) {
    return lowFqdn.slice(0, -suffix.length);
  }
  return lowFqdn;
}

const ONBOARDING_PROVIDERS: DnsOnboardingProviderCapability[] = [
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    autoSetupSupported: false,
    authMethod: 'oauth',
    status: 'coming_soon',
    description: 'Manual setup available now; Cloudflare OAuth auto-provisioning planned.',
  },
  {
    id: 'godaddy',
    name: 'GoDaddy',
    autoSetupSupported: false,
    authMethod: 'oauth',
    status: 'coming_soon',
    description: 'Manual setup available now; Domain Connect / OAuth flow planned.',
  },
  {
    id: 'namecheap',
    name: 'Namecheap',
    autoSetupSupported: false,
    authMethod: 'manual',
    status: 'coming_soon',
    description: 'Manual Advanced DNS setup supported with exact short-host copy helpers.',
  },
  {
    id: 'route53',
    name: 'AWS Route 53',
    autoSetupSupported: false,
    authMethod: 'oauth',
    status: 'coming_soon',
    description: 'Manual Hosted Zone setup supported including multi-line DKIM string guidance.',
  },
];

export function buildRequiredDnsRecords(
  domain: DomainRecord,
  dkimKeys: StoredDkimKeyRecord[] = [],
  resolvedInfra?: InfraDnsConfig,
  resolvedHeloIps: string[] = []
): DnsRecordDescriptor[] {
  const infra = resolvedInfra ?? getInfraDnsConfig();
  const spfMechanism = deriveExpectedSpfToken(infra, resolvedHeloIps);
  const activeKey = dkimKeys.find((k) => k.status === 'active');
  const activeSel = activeKey?.selector ?? domain.activeDkimSelector ?? 'mp1';
  const expectedDkim = activeKey?.publicKeyDnsTxt ?? 'v=DKIM1; k=rsa; p=<generating>';

  const records: DnsRecordDescriptor[] = [];

  // 1. Ownership verification TXT (mandatory while pending; reference once verified)
  const ownershipVerified = Boolean(domain.ownershipVerifiedAt);
  records.push({
    id: 'ownership',
    section: 'ownership',
    type: 'TXT',
    host: `_mailplat-verify.${domain.domainName}`,
    relativeHost: relativeHostLabel(`_mailplat-verify.${domain.domainName}`, domain.domainName),
    value: domain.verificationToken,
    ttl: 300,
    required: !ownershipVerified,
    requirementTier: ownershipVerified ? 'optional' : 'mandatory',
    configuredFor: 'ownership',
    managedBy: 'customer',
    purpose: 'Domain ownership verification',
    whyNeeded: 'Proves domain control before production sending is enabled.',
  });

  // 2. Outbound sending authentication records (only when outbound sending is enabled)
  if (domain.sendingEnabled) {
    records.push({
      id: 'spf',
      section: 'outbound',
      type: 'TXT',
      host: domain.customReturnPathDomain || domain.domainName,
      relativeHost: relativeHostLabel(domain.customReturnPathDomain || domain.domainName, domain.domainName),
      value: `v=spf1 ${spfMechanism} -all`,
      ttl: 3600,
      required: true,
      requirementTier: 'mandatory',
      configuredFor: 'outbound',
      managedBy: 'customer',
      purpose: 'SPF — Authorize FastConnect to send emails',
      whyNeeded: 'Authorizes FastConnect servers to send mail on behalf of your domain.',
    });

    records.push({
      id: `dkim-${activeSel}`,
      section: 'outbound',
      type: 'TXT',
      host: activeKey?.dnsRecordName ?? `${activeSel}._domainkey.${domain.domainName}`,
      relativeHost: relativeHostLabel(
        activeKey?.dnsRecordName ?? `${activeSel}._domainkey.${domain.domainName}`,
        domain.domainName
      ),
      value: expectedDkim,
      ttl: 3600,
      required: true,
      requirementTier: 'mandatory',
      configuredFor: 'outbound',
      managedBy: 'customer',
      purpose: `DKIM — Cryptographic signing (selector: ${activeSel})`,
      whyNeeded: 'Signs outbound mail cryptographically so providers verify sender authenticity.',
    });

    records.push({
      id: 'dmarc',
      section: 'outbound',
      type: 'TXT',
      host: `_dmarc.${domain.domainName}`,
      relativeHost: '_dmarc',
      value: buildExpectedDmarcValue(domain),
      ttl: 3600,
      required: false,
      requirementTier: 'recommended',
      configuredFor: 'outbound',
      managedBy: 'customer',
      purpose: 'DMARC — Domain alignment & reporting policy',
      whyNeeded: 'Protects your domain from spoofing and enables aggregate authentication reports.',
    });

    if (domain.customReturnPathDomain) {
      records.push({
        id: 'return-path-mx',
        section: 'outbound',
        type: 'MX',
        host: domain.customReturnPathDomain,
        relativeHost: relativeHostLabel(domain.customReturnPathDomain, domain.domainName),
        value: `10 ${infra.heloDomain}`,
        priority: 10,
        ttl: 3600,
        required: true,
        requirementTier: 'mandatory',
        configuredFor: 'outbound',
        managedBy: 'customer',
        purpose: 'Custom Return-Path bounce reception',
        whyNeeded: 'Routes SMTP bounce notifications directly to FastConnect.',
      });
    }
  }

  // 3. Inbound hosting records (strictly only when inbound hosting is enabled)
  if (domain.hostingEnabled) {
    records.push({
      id: 'mx',
      section: 'inbound',
      type: 'MX',
      host: domain.domainName,
      relativeHost: '@',
      value: `10 ${infra.heloDomain}`,
      priority: 10,
      ttl: 3600,
      required: true,
      requirementTier: 'mandatory',
      configuredFor: 'inbound',
      managedBy: 'customer',
      purpose: 'MX — Inbound mailbox delivery routing',
      whyNeeded: 'Directs incoming emails for your hosted mailboxes to FastConnect mail servers.',
    });
  }

  // 4. Optional features (strictly shown only when configured/enabled by customer)
  if (domain.customTrackingDomain) {
    records.push({
      id: 'tracking-cname',
      section: 'outbound',
      type: 'CNAME',
      host: domain.customTrackingDomain,
      relativeHost: relativeHostLabel(domain.customTrackingDomain, domain.domainName),
      value: infra.trackingCnameTarget || infra.heloDomain,
      ttl: 3600,
      required: false,
      requirementTier: 'optional',
      configuredFor: 'optional_security',
      managedBy: 'customer',
      purpose: 'Custom open/click tracking CNAME',
      whyNeeded: 'Enables branded link tracking using DNS-only resolution.',
    });
  }
  if (domain.mtaStsMode !== 'none') {
    records.push({
      id: 'mta-sts',
      section: 'security',
      type: 'TXT',
      host: `_mta-sts.${domain.domainName}`,
      relativeHost: '_mta-sts',
      value: `v=STSv1; id=${new Date().toISOString().slice(0, 10).replaceAll('-', '')}01`,
      ttl: 3600,
      required: false,
      requirementTier: 'optional',
      configuredFor: 'optional_security',
      managedBy: 'customer',
      purpose: `MTA-STS transport policy (${domain.mtaStsMode})`,
    });
  }
  if (domain.tlsRptRua) {
    records.push({
      id: 'tls-rpt',
      section: 'security',
      type: 'TXT',
      host: `_smtp._tls.${domain.domainName}`,
      relativeHost: '_smtp._tls',
      value: `v=TLSRPTv1; rua=${domain.tlsRptRua}`,
      ttl: 3600,
      required: false,
      requirementTier: 'optional',
      configuredFor: 'optional_security',
      managedBy: 'customer',
      purpose: 'SMTP TLS Reporting (TLSRPT)',
    });
  }
  if (domain.bimiLogoUrl) {
    records.push({
      id: 'bimi',
      section: 'security',
      type: 'TXT',
      host: `${domain.bimiSelector || 'default'}._bimi.${domain.domainName}`,
      relativeHost: `${domain.bimiSelector || 'default'}._bimi`,
      value: `v=BIMI1; l=${domain.bimiLogoUrl}${domain.bimiVmcUrl ? `; a=${domain.bimiVmcUrl}` : ''}`,
      ttl: 3600,
      required: false,
      requirementTier: 'optional',
      configuredFor: 'optional_security',
      managedBy: 'customer',
      purpose: 'BIMI brand indicator (optional)',
    });
  }
  return records;
}

function deriveDomainHealthSummary(
  domain: DomainRecord,
  latestCheck: DomainDnsCheckHistoryItem | undefined,
  mailboxCount: number
): DomainListItem {
  const spfStatus = latestCheck?.spfStatus ?? 'unchecked';
  const dkimStatus = latestCheck?.dkimStatus ?? 'unchecked';
  const dmarcStatus = latestCheck?.dmarcStatus ?? 'unchecked';
  const mxStatus = domain.hostingEnabled ? (latestCheck?.mxStatus ?? 'unchecked') : 'unchecked';
  const ptrStatus = latestCheck?.ptrStatus ?? 'unchecked';

  const ownershipExpired =
    !domain.ownershipVerifiedAt &&
    Boolean(domain.verificationTokenExpiresAt) &&
    Date.parse(domain.verificationTokenExpiresAt!) < Date.now();

  const independentStatus = computeDomainIndependentStatus({
    isSuspended: domain.isSuspended,
    ownershipVerifiedAt: domain.ownershipVerifiedAt,
    ownershipMatched: Boolean(domain.ownershipVerifiedAt),
    ownershipExpired,
    sendingEnabled: domain.sendingEnabled,
    hostingEnabled: domain.hostingEnabled,
    spfStatus,
    dkimStatus,
    dmarcStatus,
    mxStatus,
    ptrStatus,
  });

  let healthStatus: DomainHealthStatus;
  if (domain.isSuspended) {
    healthStatus = 'suspended';
  } else if (!domain.sendingEnabled && !domain.hostingEnabled) {
    healthStatus = 'disabled';
  } else if (!domain.ownershipVerifiedAt) {
    healthStatus = 'pending_verification';
  } else if (
    (domain.sendingEnabled && (spfStatus === 'fail' || dkimStatus === 'fail' || dmarcStatus === 'fail')) ||
    (domain.hostingEnabled && mxStatus === 'fail')
  ) {
    healthStatus = 'dns_misconfigured';
  } else if (
    (domain.sendingEnabled && (spfStatus !== 'pass' || dkimStatus !== 'pass')) ||
    (domain.hostingEnabled && mxStatus !== 'pass')
  ) {
    healthStatus = 'auth_incomplete';
  } else {
    healthStatus = 'verified';
  }

  // Count only actionable customer DNS failures/incomplete required checks matching domain configuration
  let warningsCount = 0;
  if (!domain.ownershipVerifiedAt) warningsCount += 1;
  if (domain.sendingEnabled) {
    if (spfStatus === 'fail') warningsCount += 1;
    if (dkimStatus === 'fail') warningsCount += 1;
    if (dmarcStatus === 'fail') warningsCount += 1;
  }
  if (domain.hostingEnabled && mxStatus === 'fail') {
    warningsCount += 1;
  }

  return {
    ...domain,
    healthStatus,
    independentStatus,
    spfStatus,
    dkimStatus,
    dmarcStatus,
    mxStatus,
    ptrStatus,
    mailboxCount,
    warningsCount,
  };
}

function buildFallbackEvaluations(
  domain: DomainRecord,
  dkimKeys: StoredDkimKeyRecord[],
  resolvedInfra?: InfraDnsConfig,
  resolvedHeloIps: string[] = []
): DnsRecordEvaluation[] {
  return buildRequiredDnsRecords(domain, dkimKeys, resolvedInfra, resolvedHeloIps).map((r) => ({
    id: r.id,
    category: r.id.startsWith('dkim-')
      ? 'dkim'
      : r.id === 'ownership'
        ? 'ownership'
        : r.id === 'spf'
          ? 'spf'
          : r.id === 'dmarc'
            ? 'dmarc'
            : r.id === 'return-path-mx'
              ? 'return_path'
              : r.id === 'tracking-cname'
                ? 'cname'
                : r.id === 'mta-sts'
                  ? 'mta_sts'
                  : r.id === 'tls-rpt'
                    ? 'tls_rpt'
                    : r.id === 'bimi'
                      ? 'bimi'
                      : 'mx',
    type: r.type,
    host: r.host,
    expected: r.value,
    detected: [],
    status: r.id === 'ownership' && domain.ownershipVerifiedAt ? 'pass' : 'unchecked',
    required: r.required,
    ...(r.requirementTier ? { requirementTier: r.requirementTier } : {}),
    ...(r.configuredFor ? { configuredFor: r.configuredFor } : {}),
    ...(r.managedBy ? { managedBy: r.managedBy } : {}),
    ...(r.purpose ? { purpose: r.purpose } : {}),
    ...(r.whyNeeded ? { whyNeeded: r.whyNeeded } : {}),
    ...(r.priority !== undefined ? { priority: r.priority } : {}),
    ttl: r.ttl,
    propagationStatus: 'unchecked',
    resolver: 'not checked yet',
    error: null,
    remediation: 'Click Verify DNS Records to check live DNS.',
    checkedAt: null,
  }));
}

function buildDkimSummaries(
  _domain: DomainRecord,
  keys: StoredDkimKeyRecord[],
  latestCheck: DomainDnsCheckHistoryItem | undefined,
  mtaLoadedSelectors: string[],
  mtaReachable: boolean
): DkimKeySummary[] {
  return keys.map((k) => {
    const rec = latestCheck?.records.find((r) => r.id === `dkim-${k.selector}`);
    return {
      id: k.id,
      domainId: k.domainId,
      selector: k.selector,
      algorithm: k.algorithm,
      dnsRecordName: k.dnsRecordName,
      publicKeyDnsTxt: k.publicKeyDnsTxt,
      ...(k.keyEncryptionVersion !== undefined ? { keyEncryptionVersion: k.keyEncryptionVersion } : {}),
      status: k.status,
      dnsVerified: rec?.status === 'pass',
      mtaLoaded: mtaReachable && mtaLoadedSelectors.includes(k.selector),
      rotatedAt: k.rotatedAt,
      createdAt: k.createdAt,
    };
  });
}

function nextSelectorName(existing: StoredDkimKeyRecord[]): string {
  const used = new Set(existing.map((k) => k.selector));
  for (let i = 2; i < 100; i += 1) {
    const candidate = `mp${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `mp${Date.now().toString(36).slice(-4)}`;
}

export function createDomainsRouter(deps: {
  store: DomainStore;
  jwtSecret: string;
  apiKeys?: ApiKeyAuthenticator | undefined;
  dnsAdapter?: DnsLookupAdapter;
  mtaSync?: MtaDomainSyncClient;
  verifyRateLimitPerMin?: number;
}): Router {
  const router = Router();
  const auth = requireAuth(deps.jwtSecret);
  const readAuth = requireAuthOrApiKey({
    jwtSecret: deps.jwtSecret,
    apiKeys: deps.apiKeys,
    requiredScope: 'domains:read',
    allowedOrgRoles: ['owner', 'admin', 'developer', 'read_only_analyst'],
  });
  const dnsAdapter = deps.dnsAdapter ?? createNodeDnsAdapter(Number(process.env.DNS_CHECK_TIMEOUT_MS || 3500));
  const mtaSync = deps.mtaSync;
  const verifyRateLimitPerMin =
    deps.verifyRateLimitPerMin ?? Number(process.env.DOMAIN_VERIFY_RATE_LIMIT || (process.env.NODE_ENV === 'production' ? 20 : 120));
  const verifyRateWindows = new Map<string, { count: number; resetAt: number }>();
  const scheduledAsyncJobs = new Set<string>();

  function enforceVerifyRateLimit(orgId: string): void {
    if (verifyRateLimitPerMin <= 0) return;
    const now = Date.now();
    const cur = verifyRateWindows.get(orgId);
    if (!cur || cur.resetAt <= now) {
      verifyRateWindows.set(orgId, { count: 1, resetAt: now + 60_000 });
      return;
    }
    if (cur.count >= verifyRateLimitPerMin) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many DNS verification requests. Please wait a minute and retry.');
    }
    cur.count += 1;
  }

  async function resolveLiveInfra(bypassCache?: boolean): Promise<{
    infra: InfraDnsConfig;
    heloIps: string[];
    mtaStatus: Awaited<ReturnType<MtaDomainSyncClient['getDkimStatus']>> | null;
  }> {
    const infra = getInfraDnsConfig();
    const mtaStatus = mtaSync ? await mtaSync.getDkimStatus().catch(() => null) : null;
    const heloIps = infra.publicIp
      ? [infra.publicIp]
      : (
          await dnsAdapter
            .resolve4(infra.heloDomain, bypassCache ? { bypassCache: true } : undefined)
            .catch(() => null)
        )?.records ?? [];
    return { infra, heloIps, mtaStatus };
  }

  async function executeDiagnosticsForDomain(
    domain: DomainRecord,
    triggerSource: DomainDnsJobRecord['triggerSource'],
    mtaLoadedSelectors?: string[],
    options?: {
      bypassCache?: boolean;
      expectedVersion?: number;
      actorUserId?: string | null;
      actorIp?: string | null;
    }
  ): Promise<{
    report: FullDomainDnsDiagnostics;
    historyItem: DomainDnsCheckHistoryItem | null;
    updatedDomain: DomainRecord;
    infra: InfraDnsConfig;
    heloIps: string[];
  }> {
    const [keys, live] = await Promise.all([
      deps.store.listDkimKeys ? deps.store.listDkimKeys(domain.id) : Promise.resolve([]),
      resolveLiveInfra(options?.bypassCache),
    ]);
    const report = await runFullDomainDiagnostics(
      {
        ...domain,
        dkimKeys: keys,
        mtaLoadedSelectors:
          mtaLoadedSelectors ??
          live.mtaStatus?.activeSelectors?.[domain.domainName.toLowerCase()],
      },
      dnsAdapter,
      live.infra,
      options?.bypassCache ? { bypassCache: true } : {}
    );

    if (report.ownershipMatched && !domain.ownershipVerifiedAt) {
      await deps.store.markVerified(domain.organizationId, domain.id);
    }

    const historyItem = deps.store.recordDnsCheckResult
      ? await deps.store.recordDnsCheckResult(domain.id, report, options?.expectedVersion)
      : null;

    const updatedDomain = (await deps.store.getDomain(domain.organizationId, domain.id)) ?? domain;
    if (triggerSource === 'verify' && report.ownershipMatched && !domain.ownershipVerifiedAt) {
      await deps.store.recordDomainAudit?.({
        actorUserId: options?.actorUserId ?? null,
        actorIp: options?.actorIp ?? null,
        organizationId: domain.organizationId,
        domainId: domain.id,
        action: 'domain.verified',
        afterState: { ownershipVerifiedAt: updatedDomain.ownershipVerifiedAt },
      });
    }
    return { report, historyItem, updatedDomain, infra: live.infra, heloIps: live.heloIps };
  }

  router.get('/domains', readAuth, async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const allDomains = await deps.store.listDomains(orgId);

    const enrichedAll = await Promise.all(
      allDomains.map(async (d) => {
        const [history, hosting] = await Promise.all([
          deps.store.listDnsCheckHistory ? deps.store.listDnsCheckHistory(d.id, 1) : Promise.resolve([]),
          deps.store.getHostingSummary ? deps.store.getHostingSummary(orgId, d.id, d.domainName) : Promise.resolve(null),
        ]);
        return deriveDomainHealthSummary(d, history[0], hosting?.mailboxCount ?? 0);
      })
    );

    const summary = {
      total: enrichedAll.length,
      verified: enrichedAll.filter((d) => Boolean(d.ownershipVerifiedAt)).length,
      authHealthy: enrichedAll.filter((d) => d.healthStatus === 'verified').length,
      authIncomplete: enrichedAll.filter((d) => d.healthStatus === 'auth_incomplete').length,
      dnsIssues: enrichedAll.filter(
        (d) => d.healthStatus === 'dns_misconfigured' || d.healthStatus === 'auth_incomplete'
      ).length,
      sendingEnabled: enrichedAll.filter((d) => d.sendingEnabled && !d.isSuspended).length,
      hostingEnabled: enrichedAll.filter((d) => d.hostingEnabled && !d.isSuspended).length,
    };

    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const healthFilter = typeof req.query.health === 'string' ? req.query.health : '';
    const verifiedFilter = typeof req.query.verified === 'string' ? req.query.verified : '';
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : '';
    const sortBy = typeof req.query.sort === 'string' ? req.query.sort : 'recent';

    let filtered = enrichedAll.filter((d) => {
      if (search && !d.domainName.toLowerCase().includes(search)) return false;
      if (healthFilter && d.healthStatus !== healthFilter) return false;
      if (verifiedFilter === 'verified' && !d.ownershipVerifiedAt) return false;
      if (verifiedFilter === 'pending' && Boolean(d.ownershipVerifiedAt)) return false;
      if (roleFilter === 'sending' && !d.sendingEnabled) return false;
      if (roleFilter === 'hosting' && !d.hostingEnabled) return false;
      return true;
    });

    if (sortBy === 'name') {
      filtered = [...filtered].sort((a, b) => a.domainName.localeCompare(b.domainName));
    } else if (sortBy === 'health') {
      const rank: Record<DomainHealthStatus, number> = {
        suspended: 0,
        dns_misconfigured: 1,
        pending_verification: 2,
        auth_incomplete: 3,
        disabled: 4,
        verified: 5,
      };
      filtered = [...filtered].sort((a, b) => rank[a.healthStatus] - rank[b.healthStatus]);
    } else {
      filtered = [...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    res.json({ domains: filtered, summary });
  });

  router.post('/domains', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const parsed = createDomainRequestSchema.parse(req.body);
    const domain = await deps.store.createDomain({
      organizationId: orgId,
      domainName: parsed.domainName,
      sendingEnabled: parsed.sendingEnabled,
      hostingEnabled: parsed.hostingEnabled,
    });
    const [dkimKeys, live] = await Promise.all([
      deps.store.listDkimKeys ? deps.store.listDkimKeys(domain.id) : Promise.resolve([]),
      resolveLiveInfra(),
    ]);
    await mtaSync?.reloadDkim().catch(() => null);
    await deps.store.recordDomainAudit?.({
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
      organizationId: orgId,
      domainId: domain.id,
      action: 'domain.created',
      afterState: { domainName: domain.domainName, sendingEnabled: domain.sendingEnabled, hostingEnabled: domain.hostingEnabled },
    });
    res.status(201).json({
      domain,
      dnsRecords: buildRequiredDnsRecords(domain, dkimKeys, live.infra, live.heloIps),
      dkimKeys,
      onboardingProviders: ONBOARDING_PROVIDERS,
    });
  });

  router.get('/domains/:domainId', readAuth, async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const domain = await deps.store.getDomain(orgId, domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const defaultSel = domain.activeDkimSelector ?? (process.env.DKIM_SELECTOR || 'mp1');
    if (deps.store.ensureInitialDkimKey) {
      await deps.store.ensureInitialDkimKey(domain.id, domain.domainName, defaultSel);
    }

    const [dkimKeys, history, deliverability, hosting, auditEvents, live] = await Promise.all([
      deps.store.listDkimKeys ? deps.store.listDkimKeys(domain.id) : Promise.resolve([]),
      deps.store.listDnsCheckHistory ? deps.store.listDnsCheckHistory(domain.id, 15) : Promise.resolve([]),
      deps.store.getDeliverabilityMetrics
        ? deps.store.getDeliverabilityMetrics(orgId, domain.id, domain.domainName)
        : Promise.resolve(null),
      deps.store.getHostingSummary
        ? deps.store.getHostingSummary(orgId, domain.id, domain.domainName)
        : Promise.resolve(null),
      deps.store.listDomainAuditEvents
        ? deps.store.listDomainAuditEvents(orgId, domain.id)
        : Promise.resolve([]),
      resolveLiveInfra(),
    ]);

    const latestCheck = history[0];
    const mtaStatus = live.mtaStatus;
    const mtaLoadedSelectors = mtaStatus?.activeSelectors?.[domain.domainName.toLowerCase()] ?? [];
    const summaryItem = deriveDomainHealthSummary(domain, latestCheck, hosting?.mailboxCount ?? 0);
    const records =
      latestCheck?.records ?? buildFallbackEvaluations(domain, dkimKeys, live.infra, live.heloIps);
    const dkimSummaries = buildDkimSummaries(domain, dkimKeys, latestCheck, mtaLoadedSelectors, Boolean(mtaStatus));
    const infra = live.infra;

    const notifications: DomainNotification[] = [];
    if (domain.isSuspended) {
      notifications.push({
        id: 'suspended',
        severity: 'error',
        code: 'DOMAIN_SUSPENDED',
        title: 'Domain is suspended',
        message: domain.suspensionReason || 'Suspended by platform administrator.',
        recommendedAction: 'Contact platform operations to resolve suspension.',
        targetTab: 'overview',
      });
    }
    if (!domain.ownershipVerifiedAt) {
      notifications.push({
        id: 'verify-pending',
        severity: 'warning',
        code: 'OWNERSHIP_PENDING',
        title: 'Domain ownership verification required',
        message: `Publish TXT record _mailplat-verify.${domain.domainName} before enabling production sends.`,
        recommendedAction: 'Copy the verification TXT record and click Verify Ownership.',
        targetTab: 'dns',
      });
    }
    for (const r of records) {
      // Avoid duplicating ownership banner or alarming customer about unconfigured inbound MX, valid DMARC p=none, or platform-managed PTR
      if (r.category === 'ownership') continue;
      if (r.category === 'mx' && !domain.hostingEnabled) continue;
      if ((r.category === 'spf' || r.category === 'dkim' || r.category === 'dmarc') && !domain.sendingEnabled) continue;
      if (r.category === 'dmarc' && r.existingRecordDetected && r.status === 'warn') continue;
      if (r.category === 'a' || r.category === 'aaaa' || r.category === 'ptr') {
        if (r.category === 'ptr' && r.status === 'fail' && r.remediation) {
          notifications.push({
            id: `rec-${r.id}`,
            severity: 'info',
            code: 'DNS_PTR_ADVISORY',
            title: 'Reverse DNS (PTR) check',
            message: r.remediation,
            recommendedAction: 'Review server reverse DNS settings in Advanced Diagnostics.',
            targetTab: 'diagnostics',
          });
        }
        continue;
      }

      if ((r.status === 'fail' || r.status === 'warn') && r.remediation) {
        notifications.push({
          id: `rec-${r.id}`,
          severity: r.status === 'fail' ? 'error' : 'warning',
          code: `DNS_${r.category.toUpperCase()}_${r.status.toUpperCase()}`,
          title:
            r.category === 'spf'
              ? 'SPF authorization needs attention'
              : r.category === 'dkim'
                ? 'DKIM record needs attention'
                : r.category === 'dmarc'
                  ? 'DMARC policy notice'
                  : r.category === 'mx'
                    ? 'Inbound MX record needs attention'
                    : `${r.type} ${r.host} (${r.status})`,
          message: r.remediation,
          recommendedAction: r.mergeSuggestion
            ? `Update ${r.type} at ${r.host} to: ${r.mergeSuggestion}`
            : `Update ${r.type} record at ${r.host}.`,
          targetTab: r.category === 'mx' ? 'hosting' : 'dns',
        });
      }
    }

    res.json({
      domain: summaryItem,
      dnsRecords: buildRequiredDnsRecords(domain, dkimKeys, infra, live.heloIps),
      diagnostics: {
        checkedAt: latestCheck?.checkedAt ?? null,
        records,
      },
      dkimKeys: dkimSummaries,
      deliverability,
      hosting,
      history,
      auditEvents,
      notifications,
      onboardingProviders: ONBOARDING_PROVIDERS,
      infra: {
        heloDomain: infra.heloDomain,
        publicIp: infra.publicIp ?? live.heloIps[0] ?? null,
        spfIncludeDomain: infra.spfIncludeDomain ?? null,
        trackingCnameTarget: infra.trackingCnameTarget ?? null,
        mtaNodeId: mtaStatus?.nodeId ?? null,
        mtaLoadedSelectors,
      },
    });
  });

  router.post('/domains/:domainId/verify', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    enforceVerifyRateLimit(orgId);
    const domain = await deps.store.getDomain(orgId, domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const bypassCache = Boolean((req.body as { bypassCache?: boolean } | undefined)?.bypassCache) || req.query.bypassCache === 'true';

    if (deps.store.ensureInitialDkimKey) {
      await deps.store.ensureInitialDkimKey(domain.id, domain.domainName, domain.activeDkimSelector ?? 'mp1');
    }
    const mtaStatus = mtaSync ? await mtaSync.getDkimStatus().catch(() => null) : null;
    const mtaLoaded = mtaStatus?.activeSelectors?.[domain.domainName.toLowerCase()];
    const { report, updatedDomain, infra, heloIps } = await executeDiagnosticsForDomain(domain, 'verify', mtaLoaded, {
      bypassCache,
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
    });

    const ownershipRec = report.records.find((r) => r.id === 'ownership');
    res.json({
      domain: updatedDomain,
      verified: Boolean(updatedDomain.ownershipVerifiedAt && report.ownershipMatched),
      ownershipMatched: report.ownershipMatched,
      diagnostics: report,
      dnsRecords: buildRequiredDnsRecords(
        updatedDomain,
        deps.store.listDkimKeys ? await deps.store.listDkimKeys(updatedDomain.id) : [],
        infra,
        heloIps
      ),
      message: report.ownershipMatched
        ? 'Domain ownership verified via live DNS lookup'
        : ownershipRec?.remediation || 'Verification TXT record not detected in DNS yet',
    });
  });

  router.post('/domains/:domainId/verify-record', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    enforceVerifyRateLimit(orgId);
    const domain = await deps.store.getDomain(orgId, domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const parsed = verifyRecordRequestSchema.parse(req.body ?? {});
    const mtaStatus = mtaSync ? await mtaSync.getDkimStatus().catch(() => null) : null;
    const mtaLoaded = mtaStatus?.activeSelectors?.[domain.domainName.toLowerCase()];
    const { report, updatedDomain } = await executeDiagnosticsForDomain(domain, 'manual', mtaLoaded, {
      bypassCache: parsed.bypassCache ?? true,
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
    });

    const record = report.records.find((r) => r.id === parsed.recordId || r.category === parsed.recordId);
    if (!record) {
      throw new AppError(404, 'RECORD_NOT_FOUND', `No DNS check found for record "${parsed.recordId}"`);
    }

    res.json({
      domain: updatedDomain,
      record,
      diagnostics: report,
    });
  });

  router.post('/domains/:domainId/diagnostics', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    enforceVerifyRateLimit(orgId);
    const domain = await deps.store.getDomain(orgId, domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const bodyParsed = runDiagnosticsRequestSchema.parse(req.body ?? {});
    const asyncMode = req.query.async === 'true' || bodyParsed.async === true;
    const checkType = bodyParsed.checkType ?? (req.query.reverify === 'true' ? 'reverify' : 'diagnostics');
    const bypassCache = bodyParsed.bypassCache ?? checkType === 'reverify';

    const mtaStatus = mtaSync ? await mtaSync.getDkimStatus().catch(() => null) : null;
    const mtaLoaded = mtaStatus?.activeSelectors?.[domain.domainName.toLowerCase()];

    if (asyncMode && deps.store.enqueueDnsJob && deps.store.updateDnsJob) {
      const job = await deps.store.enqueueDnsJob(orgId, domain.id, 'manual', req.auth?.sub ?? null, { checkType });
      if (job.status === 'running' || scheduledAsyncJobs.has(job.id)) {
        return res.status(202).json({ job, deduplicated: true });
      }
      scheduledAsyncJobs.add(job.id);
      setImmediate(() => {
        void (async () => {
          try {
            const latestJob = deps.store.getDnsJob ? await deps.store.getDnsJob(orgId, domain.id, job.id) : job;
            if (latestJob?.status === 'cancelled') return;
            await deps.store.updateDnsJob!(job.id, { status: 'running' });
            const { historyItem } = await executeDiagnosticsForDomain(domain, 'manual', mtaLoaded, {
              bypassCache,
              ...(job.checkVersion !== null && job.checkVersion !== undefined ? { expectedVersion: job.checkVersion } : {}),
              actorUserId: req.auth?.sub ?? null,
              actorIp: req.ip ?? null,
            });
            await deps.store.updateDnsJob!(job.id, {
              status: 'completed',
              ...(historyItem ? { resultCheckId: historyItem.id } : {}),
            });
          } catch (err) {
            await deps.store.updateDnsJob!(job.id, {
              status: 'failed',
              errorMessage: err instanceof Error ? err.message : String(err),
            });
          } finally {
            scheduledAsyncJobs.delete(job.id);
          }
        })();
      });
      return res.status(202).json({ job });
    }

    const job = deps.store.enqueueDnsJob
      ? await deps.store.enqueueDnsJob(orgId, domain.id, 'manual', req.auth?.sub ?? null, { checkType })
      : null;
    if (job && deps.store.updateDnsJob) {
      await deps.store.updateDnsJob(job.id, { status: 'running' });
    }
    const { report, historyItem, updatedDomain } = await executeDiagnosticsForDomain(domain, 'manual', mtaLoaded, {
      bypassCache,
      ...(job?.checkVersion !== null && job?.checkVersion !== undefined ? { expectedVersion: job.checkVersion } : {}),
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
    });
    if (job && deps.store.updateDnsJob) {
      await deps.store.updateDnsJob(job.id, {
        status: 'completed',
        ...(historyItem ? { resultCheckId: historyItem.id } : {}),
      });
    }
    return res.json({ domain: updatedDomain, diagnostics: report, check: historyItem, job });
  });

  router.post('/domains/:domainId/diagnostics/:jobId/cancel', auth, requireOrgRole(['owner', 'admin', 'developer']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    const jobId = String(req.params.jobId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    if (!deps.store.cancelDnsJob) throw new AppError(404, 'NOT_FOUND', 'DNS job cancellation not supported');
    const job = await deps.store.cancelDnsJob(orgId, domainId, jobId);
    if (!job) throw new AppError(404, 'NOT_FOUND', 'DNS job not found');
    res.json({ job });
  });

  router.get('/domains/:domainId/diagnostics/:jobId', auth, requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    const jobId = String(req.params.jobId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    if (!deps.store.getDnsJob) throw new AppError(404, 'NOT_FOUND', 'DNS job not found');
    const job = await deps.store.getDnsJob(orgId, domainId, jobId);
    if (!job) throw new AppError(404, 'NOT_FOUND', 'DNS job not found');
    res.json({ job });
  });

  router.get('/domains/:domainId/history', auth, requireOrgRole(['owner', 'admin', 'developer', 'read_only_analyst']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const domain = await deps.store.getDomain(orgId, domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');
    const [history, auditEvents] = await Promise.all([
      deps.store.listDnsCheckHistory ? deps.store.listDnsCheckHistory(domainId, 30) : Promise.resolve([]),
      deps.store.listDomainAuditEvents ? deps.store.listDomainAuditEvents(orgId, domainId) : Promise.resolve([]),
    ]);
    res.json({ history, auditEvents });
  });

  router.post('/domains/:domainId/regenerate-token', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const existing = await deps.store.getDomain(orgId, domainId);
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Domain not found');
    const updated = deps.store.regenerateVerificationToken
      ? await deps.store.regenerateVerificationToken(orgId, domainId)
      : null;
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Domain not found');
    await deps.store.recordDomainAudit?.({
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
      organizationId: orgId,
      domainId,
      action: 'domain.token_regenerated',
      beforeState: { verified: Boolean(existing.ownershipVerifiedAt) },
      afterState: { verified: false },
    });
    res.json({ domain: updated });
  });

  router.post('/domains/:domainId/dkim/rotate', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const existing = await deps.store.getDomain(orgId, domainId);
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Domain not found');
    if (!deps.store.rotateDkimKey) {
      throw new AppError(501, 'NOT_SUPPORTED', 'DKIM key rotation is not supported by store');
    }

    const parsed = rotateDkimSchema.parse(req.body ?? {});
    const existingKeys = deps.store.listDkimKeys ? await deps.store.listDkimKeys(domainId) : [];
    const selector = parsed.selector ?? nextSelectorName(existingKeys);

    const newKey = await deps.store.rotateDkimKey(orgId, domainId, selector, parsed.algorithm);
    if (!newKey) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const syncResult = await mtaSync?.reloadDkim().catch(() => null);
    await deps.store.recordDomainAudit?.({
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
      organizationId: orgId,
      domainId,
      action: 'domain.dkim_rotated',
      beforeState: { activeDkimSelector: existing.activeDkimSelector },
      afterState: { activeDkimSelector: newKey.selector, algorithm: newKey.algorithm },
    });

    const dkimKeys = deps.store.listDkimKeys ? await deps.store.listDkimKeys(domainId) : [newKey];
    res.status(201).json({ key: newKey, dkimKeys, mtaSynced: Boolean(syncResult) });
  });

  router.post('/domains/:domainId/dkim/:keyId/revoke', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    const keyId = String(req.params.keyId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    if (!deps.store.revokeDkimKey) {
      throw new AppError(501, 'NOT_SUPPORTED', 'DKIM key revocation is not supported');
    }
    const ok = await deps.store.revokeDkimKey(orgId, domainId, keyId);
    if (!ok) throw new AppError(404, 'NOT_FOUND', 'DKIM key not found');
    await mtaSync?.reloadDkim().catch(() => null);
    await deps.store.recordDomainAudit?.({
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
      organizationId: orgId,
      domainId,
      action: 'domain.dkim_revoked',
      afterState: { keyId },
    });
    res.json({ revoked: true });
  });

  router.patch('/domains/:domainId', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const before = await deps.store.getDomain(orgId, domainId);
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const patch = updateDomainSettingsSchema.parse(req.body);
    if (patch.sendingEnabled === true && !before.sendingEnabled) {
      if (before.isSuspended) {
        throw new AppError(409, 'DOMAIN_SUSPENDED', 'Cannot enable outbound sending while domain is suspended.');
      }
      if (!before.ownershipVerifiedAt) {
        throw new AppError(409, 'OWNERSHIP_REQUIRED', 'Verify domain ownership TXT record before enabling outbound sending.');
      }
      const latestCheck = deps.store.listDnsCheckHistory ? (await deps.store.listDnsCheckHistory(domainId, 1))[0] : undefined;
      if (latestCheck && (latestCheck.spfStatus === 'fail' || latestCheck.dkimStatus === 'fail')) {
        throw new AppError(
          409,
          'DNS_AUTH_REQUIRED',
          'Outbound sending requires valid SPF and DKIM DNS records. Fix failing authentication checks and re-verify DNS.'
        );
      }
    }
    if (patch.hostingEnabled === true && !before.hostingEnabled && before.isSuspended) {
      throw new AppError(409, 'DOMAIN_SUSPENDED', 'Cannot enable inbound hosting while domain is suspended.');
    }
    const domain = await deps.store.updateSettings(orgId, domainId, {
      ...(patch.hostingEnabled !== undefined ? { hostingEnabled: patch.hostingEnabled } : {}),
      ...(patch.sendingEnabled !== undefined ? { sendingEnabled: patch.sendingEnabled } : {}),
      ...(patch.dkimPolicy !== undefined ? { dkimPolicy: patch.dkimPolicy } : {}),
      ...(patch.defaultSenderLocalPart !== undefined ? { defaultSenderLocalPart: patch.defaultSenderLocalPart } : {}),
      ...(patch.customReturnPathDomain !== undefined ? { customReturnPathDomain: patch.customReturnPathDomain } : {}),
      ...(patch.customTrackingDomain !== undefined ? { customTrackingDomain: patch.customTrackingDomain } : {}),
      ...(patch.dailySendLimit !== undefined ? { dailySendLimit: patch.dailySendLimit } : {}),
      ...(patch.dmarcPolicy !== undefined ? { dmarcPolicy: patch.dmarcPolicy } : {}),
      ...(patch.dmarcRua !== undefined ? { dmarcRua: patch.dmarcRua || null } : {}),
      ...(patch.dmarcRuf !== undefined ? { dmarcRuf: patch.dmarcRuf || null } : {}),
      ...(patch.dmarcPct !== undefined ? { dmarcPct: patch.dmarcPct } : {}),
      ...(patch.dmarcAspf !== undefined ? { dmarcAspf: patch.dmarcAspf } : {}),
      ...(patch.dmarcAdkim !== undefined ? { dmarcAdkim: patch.dmarcAdkim } : {}),
      ...(patch.mtaStsMode !== undefined ? { mtaStsMode: patch.mtaStsMode } : {}),
      ...(patch.mtaStsMaxAge !== undefined ? { mtaStsMaxAge: patch.mtaStsMaxAge } : {}),
      ...(patch.tlsRptRua !== undefined ? { tlsRptRua: patch.tlsRptRua || null } : {}),
      ...(patch.bimiSelector !== undefined ? { bimiSelector: patch.bimiSelector } : {}),
      ...(patch.bimiLogoUrl !== undefined ? { bimiLogoUrl: patch.bimiLogoUrl || null } : {}),
      ...(patch.bimiVmcUrl !== undefined ? { bimiVmcUrl: patch.bimiVmcUrl || null } : {}),
    });
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    await deps.store.recordDomainAudit?.({
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
      organizationId: orgId,
      domainId,
      action: 'domain.settings_updated',
      beforeState: {
        sendingEnabled: before.sendingEnabled,
        hostingEnabled: before.hostingEnabled,
        dmarcPolicy: before.dmarcPolicy,
        customReturnPathDomain: before.customReturnPathDomain,
        customTrackingDomain: before.customTrackingDomain,
        mtaStsMode: before.mtaStsMode,
      },
      afterState: patch,
    });

    res.json({ domain });
  });

  router.delete('/domains/:domainId', auth, requireOrgRole(['owner', 'admin']), async (req, res) => {
    const orgId = req.auth?.orgId;
    const domainId = String(req.params.domainId ?? '');
    if (!orgId) throw new AppError(400, 'NO_ORG', 'Organization context required');
    const domain = await deps.store.getDomain(orgId, domainId);
    if (!domain) throw new AppError(404, 'NOT_FOUND', 'Domain not found');

    const body = deleteDomainSchema.parse(req.body ?? {});
    if (body.confirmDomainName !== domain.domainName.toLowerCase()) {
      throw new AppError(400, 'CONFIRMATION_MISMATCH', `Type "${domain.domainName}" to confirm domain deletion`);
    }

    if (!deps.store.deleteDomain) {
      throw new AppError(501, 'NOT_SUPPORTED', 'Domain deletion is not supported');
    }

    const result = await deps.store.deleteDomain(orgId, domainId, body.confirmCleanup);
    if (!result.deleted && result.blockingDependencies) {
      return res.status(409).json({
        error: {
          code: 'DOMAIN_HAS_DEPENDENCIES',
          message:
            'Domain has active mailboxes, campaigns, or recent message records. Confirm cleanup explicitly to proceed.',
          dependencies: result.blockingDependencies,
        },
      });
    }

    await mtaSync?.reloadDkim().catch(() => null);
    await deps.store.recordDomainAudit?.({
      actorUserId: req.auth?.sub ?? null,
      actorIp: req.ip ?? null,
      organizationId: orgId,
      domainId,
      action: 'domain.deleted',
      beforeState: { domainName: domain.domainName },
    });

    return res.status(204).send();
  });

  return router;
}
