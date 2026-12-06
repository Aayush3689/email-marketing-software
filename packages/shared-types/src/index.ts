export type PlatformRole = 'none' | 'platform_operator' | 'super_admin';

export type OrganizationRole = 'owner' | 'admin' | 'developer' | 'read_only_analyst';

export type AppSurface = 'web' | 'mail' | 'admin';

export type MessageSourceType = 'api' | 'smtp' | 'campaign' | 'webmail' | 'inbound';

export type MessageDirection = 'outbound' | 'inbound';

export type DeliveryState =
  | 'created'
  | 'queued'
  | 'processing'
  | 'accepted_remote'
  | 'deferred'
  | 'bounced'
  | 'rejected'
  | 'cancelled';

export type EmailEventType =
  | 'accepted'
  | 'delivered'
  | 'deferred'
  | 'bounced'
  | 'rejected'
  | 'complained'
  | 'unsubscribed'
  | 'opened'
  | 'clicked';

export type SuppressionReason =
  | 'hard_bounce'
  | 'complaint'
  | 'unsubscribe'
  | 'manual'
  | 'invalid_recipient'
  | 'admin';

export type SubscriberStatus =
  | 'subscribed'
  | 'unsubscribed'
  | 'bounced'
  | 'complained'
  | 'pending_confirmation';

export interface SubscriberRecord {
  id: string;
  organizationId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: SubscriberStatus;
  tags: string[];
  tagIds?: string[];
  attributes: Record<string, string | number | boolean | null>;
  consentSource: string;
  consentedAt: string;
  unsubscribedAt: string | null;
  lastActivityAt: string | null;
  engagementScore: number;
  createdAt: string;
  updatedAt?: string;
}

export interface TagItem {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  color: string;
  subscriberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFieldDef {
  id: string;
  organizationId: string;
  fieldKey: string;
  label: string;
  fieldType: 'text' | 'number' | 'date' | 'boolean';
  description: string;
  createdAt: string;
}

export type SegmentRuleOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'gt'
  | 'lt'
  | 'before'
  | 'after'
  | 'in_last_days'
  | 'is_empty'
  | 'is_not_empty'
  | 'has_tag'
  | 'not_has_tag'
  | 'has_any_tag'
  | 'has_all_tags'
  | 'opened_broadcast'
  | 'not_opened_broadcast'
  | 'clicked_link'
  | 'not_clicked_link';

export interface SegmentConditionRule {
  id: string;
  kind: 'rule';
  field: string;
  operator: SegmentRuleOperator;
  value?: string | string[] | number;
}

export interface SegmentConditionGroup {
  id: string;
  kind: 'group';
  matchType: 'all' | 'any';
  rules: Array<SegmentConditionRule | SegmentConditionGroup>;
}

export interface SegmentItem {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  matchType: 'all' | 'any';
  conditions: Array<SegmentConditionRule | SegmentConditionGroup>;
  subscriberCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type EmailBlockType =
  | 'heading'
  | 'text'
  | 'image'
  | 'button'
  | 'divider'
  | 'social'
  | 'footer'
  | 'columns';

export interface EmailTemplateBlock {
  id: string;
  type: EmailBlockType;
  props: Record<string, string | string[] | boolean | number>;
}

export interface AudienceSelectionSpec {
  mode: 'all' | 'filtered';
  includeTagIds?: string[];
  includeTags?: string[];
  includeSegmentIds?: string[];
  subscriberIds?: string[];
  excludeTagIds?: string[];
  excludeTags?: string[];
  excludeSegmentIds?: string[];
}

export interface AudienceEstimate {
  totalContacts: number;
  matchedBeforeExclusions: number;
  eligibleCount: number;
  excluded: {
    unsubscribed: number;
    bounced: number;
    complained: number;
    suppressed: number;
    invalidEmail: number;
    excludedByRule: number;
  };
}

export interface ContactImportJobItem {
  id: string;
  organizationId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  fileName: string | null;
  consentSource: string;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedDuplicates: number;
  invalidCount: number;
  suppressedCount: number;
  missingConsentCount: number;
  failedCount: number;
  errorReport: Array<{ row: number; email: string; reason: string }>;
  createdAt: string;
  completedAt: string | null;
}

export interface SequenceStepItem {
  id: string;
  sequenceId: string;
  position: number;
  delayDays: number;
  delayHours: number;
  subject: string;
  previewText: string;
  htmlBody: string;
  textBody: string;
  blocksJson: EmailTemplateBlock[];
  enabled: boolean;
}

export interface EmailSequenceItem {
  id: string;
  organizationId: string;
  domainId: string | null;
  senderIdentityId?: string | null;
  name: string;
  description: string;
  fromName: string;
  fromEmail: string | null;
  replyTo: string | null;
  enabled: boolean;
  allowReentry: boolean;
  exitOnUnsubscribe: boolean;
  steps: SequenceStepItem[];
  enrolledCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SequenceEnrollmentItem {
  id: string;
  sequenceId: string;
  subscriberId: string;
  subscriberEmail: string;
  currentStepIndex: number;
  status: 'active' | 'completed' | 'exited' | 'paused';
  nextSendAt: string | null;
  lastSentAt: string | null;
  exitedReason: string | null;
  enrolledAt: string;
  completedAt: string | null;
}

export type AutomationTriggerType =
  | 'tag_added'
  | 'segment_joined'
  | 'form_submitted'
  | 'landing_page_signup'
  | 'api_event';

export type AutomationNodeType =
  | 'trigger'
  | 'condition'
  | 'action_add_tag'
  | 'action_remove_tag'
  | 'action_send_email'
  | 'action_subscribe_sequence'
  | 'action_unsubscribe_sequence'
  | 'action_update_field'
  | 'delay'
  | 'end';

export interface AutomationNode {
  id: string;
  type: AutomationNodeType;
  label: string;
  x: number;
  y: number;
  config: Record<string, unknown>;
}

export interface AutomationEdge {
  id: string;
  source: string;
  target: string;
  branch?: 'yes' | 'no' | 'next';
}

export interface AutomationItem {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  status: 'draft' | 'published' | 'paused';
  triggerType: AutomationTriggerType;
  triggerConfig: Record<string, unknown>;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  runCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunItem {
  id: string;
  automationId: string;
  subscriberId: string;
  subscriberEmail: string;
  currentNodeId: string | null;
  status: 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled';
  nextRunAt: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface GrowthFormItem {
  id: string;
  organizationId: string;
  name: string;
  formType: 'inline' | 'popup' | 'embedded';
  title: string;
  description: string;
  buttonText: string;
  successMessage: string;
  redirectUrl: string | null;
  consentText: string;
  doubleOptIn: boolean;
  fields: Array<{ key: string; label: string; required: boolean }>;
  tagIds: string[];
  published: boolean;
  submissionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LandingPageItem {
  id: string;
  organizationId: string;
  slug: string;
  title: string;
  headline: string;
  subheadline: string;
  bodyHtml: string;
  heroImageUrl: string | null;
  templateKey: string;
  buttonText: string;
  customDomain: string | null;
  formId: string | null;
  tagIds: string[];
  published: boolean;
  viewsCount: number;
  conversionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BroadcastAnalyticsSummary {
  campaignId: string;
  totalTargeted: number;
  eligibleRecipients: number;
  queued: number;
  sent: number;
  acceptedRemote: number;
  delivered: number;
  opens: number;
  uniqueOpens: number;
  clicks: number;
  uniqueClicks: number;
  bounces: number;
  complaints: number;
  unsubscribes: number;
  failed: number;
  cancelled: number;
  topLinks: Array<{ url: string; clicks: number; uniqueClicks: number }>;
  recentActivity: Array<{
    id: string;
    recipientEmail: string;
    eventType: EmailEventType;
    detail: string | null;
    occurredAt: string;
  }>;
}

export interface OutboundDispatchJob {
  messageId: string;
  recipientId: string;
  organizationId: string;
  domainId: string | null;
  sourceType: MessageSourceType;
  envelopeFrom: string;
  recipientEmail: string;
  bodyStorageKey: string;
  ipPoolId: string | null;
  attemptNo: number;
  traceparent?: string;
}

export interface InboundDispatchJob {
  messageId: string;
  bodyStorageKey: string;
  envelopeFrom: string;
  recipients: string[];
  remoteIp: string;
  heloHost: string;
  tlsUsed: boolean;
}

export type DomainHealthStatus =
  | 'verified'
  | 'pending_verification'
  | 'dns_misconfigured'
  | 'auth_incomplete'
  | 'suspended'
  | 'disabled';

export type DnsCheckState = 'pass' | 'warn' | 'fail' | 'unchecked';

export type DnsErrorCode =
  | 'OK'
  | 'NXDOMAIN'
  | 'NODATA'
  | 'SERVFAIL'
  | 'REFUSED'
  | 'TIMEOUT'
  | 'DNSSEC_FAILED'
  | 'INVALID_FORMAT'
  | 'MISMATCH'
  | 'LIMIT_EXCEEDED';

export type DomainOwnershipState =
  | 'pending'
  | 'checking'
  | 'verified'
  | 'warning'
  | 'failed'
  | 'expired'
  | 'unknown';

export type DomainAuthHealthState = 'verified' | 'warning' | 'failed' | 'not_configured' | 'unknown';
export type DomainReadinessState = 'ready' | 'warning' | 'blocked' | 'not_configured' | 'not_ready';

export type DnsRequirementTier = 'mandatory' | 'recommended' | 'optional' | 'infrastructure';
export type DnsConfiguredScope = 'ownership' | 'outbound' | 'inbound' | 'optional_security' | 'infrastructure';
export type DnsManagedBy = 'customer' | 'platform';

export interface DnsOnboardingProviderCapability {
  id: 'cloudflare' | 'godaddy' | 'namecheap' | 'route53';
  name: string;
  autoSetupSupported: boolean;
  authMethod: 'oauth' | 'manual';
  status: 'coming_soon' | 'available';
  description: string;
}

export interface DomainIndependentStatus {
  ownershipStatus: DomainOwnershipState;
  dnsVerificationStatus: DnsCheckState;
  authHealthStatus: DomainAuthHealthState;
  sendingReadiness: DomainReadinessState;
  inboundReadiness: DomainReadinessState;
  securityPosture: 'strong' | 'standard' | 'advisory';
}

export interface DnsRecordEvaluation {
  id: string;
  category:
    | 'ownership'
    | 'spf'
    | 'dkim'
    | 'dmarc'
    | 'mx'
    | 'a'
    | 'aaaa'
    | 'ptr'
    | 'cname'
    | 'return_path'
    | 'mta_sts'
    | 'tls_rpt'
    | 'bimi';
  type: 'TXT' | 'MX' | 'A' | 'AAAA' | 'PTR' | 'CNAME' | 'HTTPS';
  host: string;
  expected: string;
  detected: string[];
  status: DnsCheckState;
  required: boolean;
  requirementTier?: DnsRequirementTier;
  configuredFor?: DnsConfiguredScope;
  managedBy?: DnsManagedBy;
  propagationStatus: 'propagated' | 'partial' | 'not_found' | 'error' | 'unchecked';
  resolver: string;
  error: string | null;
  errorCode?: DnsErrorCode | null;
  ttl?: number | null;
  cached?: boolean;
  latencyMs?: number;
  purpose?: string;
  whyNeeded?: string;
  existingRecordDetected?: boolean;
  existingPolicySummary?: string | null;
  mergeSuggestion?: string | null;
  priority?: number;
  recommendedAction?: string;
  remediation: string;
  checkedAt: string | null;
}

export type DkimSigningPolicy = 'required' | 'optional';

export interface DkimKeySummary {
  id: string;
  domainId: string;
  selector: string;
  algorithm: 'rsa2048' | 'ed25519';
  dnsRecordName: string;
  publicKeyDnsTxt: string;
  keyEncryptionVersion?: number;
  status: 'active' | 'retiring' | 'revoked';
  dnsVerified: boolean;
  mtaLoaded: boolean;
  rotatedAt: string | null;
  createdAt: string;
}

export interface DomainNotification {
  id: string;
  severity: 'error' | 'warning' | 'info';
  code: string;
  title: string;
  message: string;
  recommendedAction: string;
  targetTab:
    | 'overview'
    | 'dns'
    | 'authentication'
    | 'diagnostics'
    | 'deliverability'
    | 'sending'
    | 'hosting'
    | 'security'
    | 'history';
}

export interface DomainDnsCheckHistoryItem {
  id: string;
  domainId: string;
  spfStatus: DnsCheckState;
  dkimStatus: DnsCheckState;
  dmarcStatus: DnsCheckState;
  mxStatus: DnsCheckState;
  ptrStatus: DnsCheckState;
  checkedAt: string;
  changes: string[];
  records: DnsRecordEvaluation[];
}

export interface DomainDeliverabilityMetrics {
  sent30d: number;
  delivered30d: number;
  deferred30d: number;
  bounced30d: number;
  complained30d: number;
  bounceRatePct: number;
  complaintRatePct: number | null;
  lastEmailActivityAt: string | null;
  lastAuthPassedAt: string | null;
  recentFailures: Array<{
    recipientEmail: string;
    smtpCode: number | null;
    enhancedCode: string | null;
    smtpResponse: string | null;
    attemptedAt: string;
  }>;
  reputationStatus: 'not_integrated';
  reputationNote: string;
}

export interface DomainHostingSummary {
  mailboxCount: number;
  activeMailboxCount: number;
  catchAllCount: number;
  totalUsedBytes: number;
  totalQuotaBytes: number;
  mailboxes: Array<{
    id: string;
    emailAddress: string;
    displayName: string;
    status: 'active' | 'suspended';
    usedBytes: number;
    quotaBytes: number;
    isCatchAll: boolean;
  }>;
  lastInboundAt: string | null;
  inboundErrors30d: number;
}

export interface DnsRecordDescriptor {
  id: string;
  section: 'ownership' | 'outbound' | 'inbound' | 'sending_ip' | 'security';
  type: 'TXT' | 'MX' | 'A' | 'AAAA' | 'PTR' | 'CNAME' | 'HTTPS';
  host: string;
  relativeHost: string;
  value: string;
  priority?: number;
  ttl: number;
  required: boolean;
  requirementTier?: DnsRequirementTier;
  configuredFor?: DnsConfiguredScope;
  managedBy?: DnsManagedBy;
  purpose: string;
  whyNeeded?: string;
}

export type SenderIdentityStatus = 'active' | 'inactive';
export type SenderIdentityVerificationStatus = 'pending' | 'verified' | 'failed';

export interface SenderIdentityItem {
  id: string;
  organizationId: string;
  domainId: string;
  domainName: string;
  domainVerified: boolean;
  domainSendingEnabled: boolean;
  domainSuspended: boolean;
  name: string;
  fromEmail: string;
  replyToEmail: string | null;
  status: SenderIdentityStatus;
  verificationStatus: SenderIdentityVerificationStatus;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DnsProviderImplementationStatus = 'supported' | 'beta' | 'planned' | 'unsupported';
export type DnsProviderCategory = 'edge_cdn' | 'cloud' | 'registrar' | 'managed_dns' | 'platform';
export type DnsProviderAuthType =
  | 'oauth'
  | 'scoped_token'
  | 'api_key_secret'
  | 'iam_role'
  | 'domain_connect';

export interface DnsProviderCapabilities {
  supportsZoneListing: boolean;
  supportsRecordList: boolean;
  supportsTxtCreate: boolean;
  supportsTxtUpdate: boolean;
  supportsMxManage: boolean;
  supportsCnameAAaaa: boolean;
  supportsOAuth: boolean;
  supportsBulkUpdates: boolean;
  supportsChangeStatusPolling: boolean;
  supportsProxyControl: boolean;
  supportsDomainConnect: boolean;
  requiresIpWhitelisting?: boolean;
  fullZoneReplacementWarning?: boolean;
}

export interface DnsProviderCredentialField {
  key: string;
  label: string;
  inputType: 'text' | 'password';
  required: boolean;
  placeholder: string;
  helpText?: string;
}

export interface DnsProviderRegistryEntry {
  providerId: string;
  displayName: string;
  tier: 1 | 2 | 3;
  category: DnsProviderCategory;
  shortDescription: string;
  authenticationType: DnsProviderAuthType;
  authBadgeLabel: string;
  supportedAuthTypes: DnsProviderAuthType[];
  supportedCapabilities: DnsProviderCapabilities;
  oauthConfigured?: boolean;
  documentationUrl: string;
  credentialSetupUrl?: string;
  requiredPermissions: string[];
  forbiddenPermissions: string[];
  connectionInstructions: string[];
  limitations: string[];
  implementationStatus: DnsProviderImplementationStatus;
  uiStatusLabel: 'Available' | 'Beta' | 'Coming soon' | 'Unsupported';
  availabilityStatus: 'available' | 'sandbox_required' | 'coming_soon' | 'unsupported';
  credentialFields: DnsProviderCredentialField[];
  nameserverPatterns: string[];
}

export interface DnsProviderConnectionSummary {
  id: string;
  organizationId: string;
  providerId: string;
  displayName: string;
  label: string;
  authType: DnsProviderAuthType;
  environment: 'sandbox' | 'production';
  status: 'active' | 'expired' | 'revoked' | 'error';
  credentialFingerprint: string;
  capabilities?: DnsProviderCapabilities;
  boundZones?: Array<{
    domainId: string;
    domainName: string;
    zoneName: string;
    driftStatus: string;
  }>;
  metadata?: Record<string, string>;
  lastValidatedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Route53DelegationTemplate {
  trustedAccountId: string | null;
  externalId: string;
  roleNameSuggestion: string;
  trustPolicyJson: string;
  permissionsPolicyJson: string;
  cloudFormationLaunchUrl: string | null;
  consoleCreateRoleUrl: string;
}

export interface DnsProviderZone {
  zoneId: string;
  zoneName: string;
  providerId: string;
  status?: string;
  nameservers?: string[];
}

export type DnsChangePlanAction = 'create' | 'update' | 'no_change' | 'skip' | 'manual_required';

export interface DnsChangePlanItem {
  recordId: string;
  recordType: 'TXT' | 'MX' | 'CNAME' | 'A' | 'AAAA';
  hostname: string;
  relativeHost: string;
  currentValue: string | null;
  proposedValue: string;
  priority?: number;
  ttl: number;
  proxied?: boolean;
  action: DnsChangePlanAction;
  reason: string;
  safetyNote?: string;
  existingRecordId?: string;
}

export interface DnsChangePlan {
  domainId: string;
  domainName: string;
  providerId: string;
  zoneId: string;
  zoneName: string;
  generatedAt: string;
  autoApplyAllowed: boolean;
  autoApplyBlockedReason?: string;
  items: DnsChangePlanItem[];
}

export interface DnsProviderDetectionResult {
  domainName: string;
  authoritativeNameservers: string[];
  detectedProviderId: string | null;
  detectedProviderName: string | null;
  confidence: 'high' | 'medium' | 'low' | 'unknown';
  registrarHint: string | null;
  distinctionNote: string;
  domainConnectSupported: boolean;
  domainConnectDiscoveryUrl?: string | null;
}

export type DnsOperationStatus =
  | 'planned'
  | 'approved'
  | 'applying'
  | 'waiting_propagation'
  | 'verified'
  | 'partial_failure'
  | 'failed'
  | 'manual_required';

export interface DnsChangeOperationRecord {
  id: string;
  organizationId: string;
  domainId: string;
  connectionId: string | null;
  providerId: string;
  zoneId: string;
  zoneName: string;
  status: DnsOperationStatus;
  plan: DnsChangePlan;
  providerChangeId?: string | null;
  executionResults?: Array<{
    recordId: string;
    action: DnsChangePlanAction;
    status: 'applied' | 'skipped' | 'failed';
    message?: string;
  }>;
  verificationStatus?: string | null;
  verificationAttempts: number;
  errorMessage?: string | null;
  approvedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DnsDriftItem {
  recordId: string;
  recordType: string;
  hostname: string;
  expectedValue: string;
  observedValue: string | null;
  driftType: 'missing' | 'modified_externally' | 'conflict';
  message: string;
}

export interface DnsBindingSummary {
  domainId: string;
  connectionId: string | null;
  providerId: string | null;
  zoneId: string | null;
  zoneName: string | null;
  detectedProviderId: string | null;
  detectedNameservers: string[];
  registrarHint: string | null;
  detectionConfidence: 'high' | 'medium' | 'low' | 'unknown';
  autoSyncEnabled: boolean;
  driftStatus: 'clean' | 'drifted' | 'ignored' | 'error';
  driftItems: DnsDriftItem[];
  lastSyncedAt: string | null;
  lastDriftCheckedAt: string | null;
}

export interface DnsOperationAuditItem {
  id: string;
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
  createdAt: string;
}

export type CredentialEnvironment = 'production' | 'test';

export type ApiKeyScope =
  | 'emails:send'
  | 'campaigns:send'
  | 'domains:read'
  | 'activity:read'
  | 'analytics:read'
  | 'webhooks:manage';

export interface ApiKeySummary {
  id: string;
  organizationId: string;
  name: string;
  keyPrefix: string;
  environment: CredentialEnvironment;
  scopes: string[];
  allowedDomains: string[];
  ipAllowlist: string[];
  rateLimitRpm: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface SmtpCredentialSummary {
  id: string;
  organizationId: string;
  domainId: string | null;
  domainName?: string | null | undefined;
  name: string;
  environment: CredentialEnvironment;
  username: string;
  allowedSenderPatterns: string[];
  maxRatePerMin: number;
  lastUsedAt: string | null;
  failedAuthCount: number;
  lastAuthFailureAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface SmtpConnectionConfigInfo {
  host: string;
  starttlsPort: number;
  implicitTlsPort: number;
  authRequired: boolean;
  authMethods: string[];
  tlsRequired: boolean;
  starttlsSupported: boolean;
  implicitTlsSupported: boolean;
  notes: string[];
}

export interface OrganizationQuotaSummary {
  organizationId: string;
  orgStatus: 'active' | 'suspended' | 'pending_review';
  sendingMode: 'sandbox' | 'live';
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number | null;
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number | null;
  defaultApiRateLimitRpm: number;
  maxApiRateLimitRpm: number;
  defaultSmtpRateLimitPerMin: number;
  maxSmtpRateLimitPerMin: number;
}

export interface DeveloperOverviewResponse {
  activeApiKeys: number;
  activeSmtpCredentials: number;
  today: {
    submitted: number;
    acceptedByMta: number;
    remoteAccepted: number;
    bounced: number;
    deferred: number;
    failed: number;
  };
  quotas: OrganizationQuotaSummary;
  smtpConfig: SmtpConnectionConfigInfo;
  apiBaseUrl: string;
}

export type ActivityDisplayStatus =
  | 'queued'
  | 'processing'
  | 'accepted_mta'
  | 'remote_accepted'
  | 'deferred'
  | 'bounced'
  | 'rejected'
  | 'failed';

export interface EmailActivityRow {
  messageId: string;
  recipientId: string;
  recipientEmail: string;
  senderEmail: string;
  subject: string;
  domainId: string | null;
  domainName: string | null;
  sourceType: MessageSourceType;
  environment: CredentialEnvironment | null;
  apiKeyId: string | null;
  apiKeyName: string | null;
  smtpCredentialId: string | null;
  smtpCredentialName: string | null;
  status: ActivityDisplayStatus;
  rawState: DeliveryState;
  lastSmtpCode: number | null;
  lastEnhancedCode: string | null;
  lastSmtpResponse: string | null;
  remoteMxHost: string | null;
  attemptCount: number;
  createdAt: string;
  lastEventAt: string;
  lastEventType: EmailEventType | null;
}

export interface EmailActivityDetail {
  message: {
    id: string;
    organizationId: string;
    domainId: string | null;
    domainName: string | null;
    sourceType: MessageSourceType;
    direction: MessageDirection;
    senderEmail: string;
    envelopeFrom: string;
    subject: string;
    messageIdHeader: string;
    idempotencyKey: string | null;
    state: DeliveryState;
    apiKeyId: string | null;
    apiKeyName: string | null;
    smtpCredentialId: string | null;
    smtpCredentialUsername: string | null;
    createdAt: string;
    updatedAt: string;
  };
  recipients: Array<{
    id: string;
    recipientEmail: string;
    recipientDomain: string;
    recipientType: string;
    state: DeliveryState;
    statusLabel: ActivityDisplayStatus;
    attemptCount: number;
    nextRetryAt: string | null;
    lastSmtpCode: number | null;
    lastEnhancedCode: string | null;
    lastSmtpResponse: string | null;
    remoteMxHost: string | null;
    completedAt: string | null;
    createdAt: string;
  }>;
  attempts: Array<{
    id: string;
    recipientId: string;
    mtaNodeId: string;
    remoteMxHost: string | null;
    tlsUsed: boolean;
    tlsVerified: boolean;
    attemptNo: number;
    smtpCode: number | null;
    enhancedCode: string | null;
    smtpResponse: string | null;
    outcome: string;
    durationMs: number;
    attemptedAt: string;
  }>;
  events: Array<{
    id: string;
    eventType: EmailEventType;
    recipientEmail: string;
    detail: string | null;
    metadata: Record<string, unknown>;
    occurredAt: string;
  }>;
}

export interface CredentialUsageSummary {
  range: string;
  from: string;
  to: string;
  apiKeys: {
    totals: {
      requestsTotal: number;
      requestsPerMin: number;
      requestsSuccess: number;
      requestsFailed: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
      rateLimitHits: number;
      emailsSubmitted: number;
    };
    byCredential: Array<{
      credentialId: string;
      name: string;
      keyPrefix: string;
      environment: CredentialEnvironment;
      requestsTotal: number;
      requestsSuccess: number;
      requestsFailed: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
      rateLimitHits: number;
      emailsSubmitted: number;
      lastUsedAt: string | null;
    }>;
    series: Array<{
      bucketHour: string;
      requestsTotal: number;
      requestsSuccess: number;
      requestsFailed: number;
      rateLimitHits: number;
      emailsSubmitted: number;
    }>;
  };
  smtp: {
    totals: {
      authAttempts: number;
      authSuccess: number;
      authFailure: number;
      smtpSessions: number;
      messagesAccepted: number;
      rateLimitHits: number;
    };
    byCredential: Array<{
      credentialId: string;
      name: string;
      username: string;
      environment: CredentialEnvironment;
      authAttempts: number;
      authSuccess: number;
      authFailure: number;
      smtpSessions: number;
      messagesAccepted: number;
      rateLimitHits: number;
      failedAuthCountTotal: number;
      lastUsedAt: string | null;
    }>;
    series: Array<{
      bucketHour: string;
      authSuccess: number;
      authFailure: number;
      messagesAccepted: number;
      rateLimitHits: number;
    }>;
  };
}

export interface SmtpTestConnectionResult {
  ok: boolean;
  host: string;
  port: number;
  encryption: 'starttls' | 'tls';
  durationMs: number;
  steps: Array<{
    step: 'tcp_connect' | 'tls_negotiation' | 'smtp_auth' | 'sender_authorization' | 'test_delivery';
    label: string;
    status: 'passed' | 'failed' | 'skipped';
    detail: string;
  }>;
  banner: string | null;
  tlsProtocol: string | null;
  tlsCipher: string | null;
  authVerified: boolean;
  senderAuthorized: boolean | null;
  deliveryQueued: boolean;
  queuedMessageId: string | null;
  transcript: string[];
  errorMessage: string | null;
}
