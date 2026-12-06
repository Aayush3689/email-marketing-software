import { z } from 'zod';

export const emailAddressSchema = z
  .string()
  .trim()
  .min(3)
  .max(320)
  .email('Invalid email address');

const DOMAIN_LABEL_RX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_LITERAL_RX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Normalizes a user-supplied domain name:
 * - trims whitespace
 * - strips trailing dots
 * - converts internationalized domain names (IDN) to Punycode ASCII via URL parsing
 * - lowercases
 */
export function normalizeDomainName(raw: string): string {
  const trimmed = raw.trim().replace(/\.+$/, '');
  if (!trimmed || /[\s/\\:?#@[\]]/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  try {
    const parsed = new URL(`https://${trimmed}`);
    return parsed.hostname.replace(/\.+$/, '').toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

export function isValidNormalizedDomain(domain: string): boolean {
  if (!domain || domain.length < 3 || domain.length > 253) return false;
  if (IPV4_LITERAL_RX.test(domain) || domain.includes(':')) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DOMAIN_LABEL_RX.test(label)) return false;
  }
  const tld = labels[labels.length - 1] ?? '';
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9]{2,59})$/.test(tld)) return false;
  return true;
}

export const domainNameSchema = z
  .string()
  .transform(normalizeDomainName)
  .refine(isValidNormalizedDomain, 'Invalid domain name (use a valid root or subdomain like example.com or mail.example.com)');

const noCrlf = (val: string) => !/[\r\n\0]/.test(val);

export const emailAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(255).refine(noCrlf, 'Filename contains invalid characters'),
  contentType: z.string().trim().min(3).max(120).refine(noCrlf, 'Content-Type contains invalid characters'),
  contentBase64: z.string().min(1).max(14_000_000),
  contentId: z.string().trim().max(128).optional(),
});

export const sendEmailRequestSchema = z
  .object({
    from: emailAddressSchema,
    to: z.array(emailAddressSchema).min(1).max(50),
    cc: z.array(emailAddressSchema).max(50).optional(),
    bcc: z.array(emailAddressSchema).max(50).optional(),
    replyTo: emailAddressSchema.optional(),
    domainId: z.string().min(1).max(128).optional(),
    senderIdentityId: z.string().min(1).max(128).optional(),
    subject: z
      .string()
      .min(1)
      .max(998)
      .refine(noCrlf, 'Subject must not contain newline or null control characters'),
    html: z.string().max(2_000_000).optional(),
    text: z.string().max(2_000_000).optional(),
    headers: z
      .record(
        z.string().max(128).refine(noCrlf, 'Header name contains invalid control characters'),
        z.string().max(998).refine(noCrlf, 'Header value contains invalid control characters')
      )
      .optional(),
    attachments: z.array(emailAttachmentSchema).max(10).optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
    trackOpens: z.boolean().optional(),
    trackClicks: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.html || data.text), {
    message: 'Either html or text body is required',
  });

export type SendEmailRequest = z.infer<typeof sendEmailRequestSchema>;

export const apiKeyScopeSchema = z.enum([
  'emails:send',
  'campaigns:send',
  'domains:read',
  'activity:read',
  'analytics:read',
  'webhooks:manage',
]);

export const createApiKeyRequestSchema = z.object({
  name: z.string().trim().min(2, 'Key name must be at least 2 characters').max(80),
  environment: z.enum(['production', 'test']).default('production'),
  scopes: z.array(apiKeyScopeSchema).min(1, 'Select at least one permission scope'),
  allowedDomains: z.array(domainNameSchema).max(50).default([]),
  ipAllowlist: z.array(z.string().trim().min(3).max(64)).max(50).default([]),
  rateLimitRpm: z.number().int().min(10).max(60000).default(600),
  expiresAt: z.string().datetime().nullable().optional(),
});

export const createSmtpCredentialRequestSchema = z.object({
  name: z.string().trim().min(2, 'Credential name must be at least 2 characters').max(80).optional(),
  environment: z.enum(['production', 'test']).default('production'),
  domainId: z.string().trim().min(1).max(128).nullable().default(null),
  allowedSenderPatterns: z.array(z.string().trim().min(3).max(255)).min(1).max(25),
  maxRatePerMin: z.number().int().min(1).max(10000).default(300),
  expiresAt: z.string().datetime().nullable().optional(),
});

export const testSmtpConnectionRequestSchema = z.object({
  password: z.string().min(1).max(256),
  encryption: z.enum(['starttls', 'tls']).default('starttls'),
  port: z.number().int().min(1).max(65535).optional(),
  fromEmail: emailAddressSchema.optional(),
  testRecipientEmail: emailAddressSchema.optional(),
  sendTestEmail: z.boolean().default(false),
});

export const createDomainRequestSchema = z.object({
  domainName: domainNameSchema,
  hostingEnabled: z.boolean().default(false),
  sendingEnabled: z.boolean().default(true),
});

export type CreateDomainRequest = z.infer<typeof createDomainRequestSchema>;

export const dkimSelectorSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'Invalid DKIM selector');

export const rotateDkimSchema = z.object({
  selector: dkimSelectorSchema.optional(),
  algorithm: z.enum(['rsa2048', 'ed25519']).default('rsa2048'),
});

const safeReportUriSchema = z
  .string()
  .trim()
  .max(320)
  .refine(
    (v) => v === '' || /^(mailto:[^\s,;]+|https:\/\/[^\s,;]+)$/i.test(v),
    'Report URI must be mailto:address or https:// URL'
  );

const safeHttpsUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine((v) => v === '' || /^https:\/\/[^\s]+$/i.test(v), 'Must be a valid https:// URL');

export const updateDomainSettingsSchema = z.object({
  hostingEnabled: z.boolean().optional(),
  sendingEnabled: z.boolean().optional(),
  defaultSenderLocalPart: z
    .string()
    .trim()
    .max(64)
    .regex(/^[a-zA-Z0-9._+-]*$/, 'Invalid local-part')
    .nullable()
    .optional(),
  customReturnPathDomain: domainNameSchema.nullable().optional(),
  customTrackingDomain: domainNameSchema.nullable().optional(),
  dailySendLimit: z.number().int().min(0).max(10_000_000).nullable().optional(),
  dmarcPolicy: z.enum(['none', 'quarantine', 'reject']).optional(),
  dmarcRua: safeReportUriSchema.nullable().optional(),
  dmarcRuf: safeReportUriSchema.nullable().optional(),
  dmarcPct: z.number().int().min(0).max(100).optional(),
  dmarcAspf: z.enum(['r', 's']).optional(),
  dmarcAdkim: z.enum(['r', 's']).optional(),
  mtaStsMode: z.enum(['none', 'testing', 'enforce']).optional(),
  mtaStsMaxAge: z.number().int().min(60).max(31_557_600).optional(),
  tlsRptRua: safeReportUriSchema.nullable().optional(),
  bimiSelector: dkimSelectorSchema.optional(),
  bimiLogoUrl: safeHttpsUrlSchema.nullable().optional(),
  bimiVmcUrl: safeHttpsUrlSchema.nullable().optional(),
  dkimPolicy: z.enum(['required', 'optional']).optional(),
});

export type UpdateDomainSettingsRequest = z.infer<typeof updateDomainSettingsSchema>;

export const deleteDomainSchema = z.object({
  confirmDomainName: z.string().transform(normalizeDomainName).pipe(z.string().min(3).max(253)),
  confirmCleanup: z.boolean().default(false),
});

export const verifyRecordRequestSchema = z.object({
  recordId: z.string().trim().min(1).max(64),
  bypassCache: z.boolean().optional(),
});

export const runDiagnosticsRequestSchema = z.object({
  async: z.boolean().optional(),
  checkType: z.enum(['verify', 'diagnostics', 'reverify']).optional(),
  bypassCache: z.boolean().optional(),
});

export const createSenderIdentitySchema = z.object({
  domainId: z.string().trim().min(1).max(128),
  name: z
    .string()
    .trim()
    .min(1, 'Sender display name is required')
    .max(120)
    .refine(noCrlf, 'Sender name must not contain control characters'),
  fromEmail: emailAddressSchema.transform((v) => v.toLowerCase()),
  replyToEmail: emailAddressSchema
    .transform((v) => v.toLowerCase())
    .nullable()
    .optional(),
  requireMailboxVerification: z.boolean().optional(),
});

export const updateSenderIdentitySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Sender display name is required')
    .max(120)
    .refine(noCrlf, 'Sender name must not contain control characters')
    .optional(),
  replyToEmail: emailAddressSchema
    .transform((v) => v.toLowerCase())
    .nullable()
    .optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const createTagSchema = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().max(300).default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563eb'),
});

export const createCustomFieldSchema = z.object({
  fieldKey: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9_]*$/, 'Field key must start with a letter and use lowercase letters, numbers, or underscores'),
  label: z.string().trim().min(1).max(80),
  fieldType: z.enum(['text', 'number', 'date', 'boolean']).default('text'),
  description: z.string().trim().max(300).default(''),
});

export const segmentConditionSchema: z.ZodType<Record<string, unknown>> = z.lazy(() =>
  z.object({
    id: z.string().min(1).max(64),
    kind: z.enum(['rule', 'group']),
    field: z.string().optional(),
    operator: z.string().optional(),
    value: z.union([z.string(), z.number(), z.array(z.string())]).optional(),
    matchType: z.enum(['all', 'any']).optional(),
    rules: z.array(segmentConditionSchema).optional(),
  })
);

export const saveSegmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).default(''),
  matchType: z.enum(['all', 'any']).default('all'),
  conditions: z.array(segmentConditionSchema).max(50).default([]),
});

export const upsertSubscriberSchema = z.object({
  email: emailAddressSchema,
  firstName: z.string().trim().max(120).default(''),
  lastName: z.string().trim().max(120).default(''),
  status: z.enum(['subscribed', 'unsubscribed', 'pending_confirmation']).default('subscribed'),
  tags: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
  attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
  consentSource: z.string().trim().min(2).max(200),
  consentedAt: z.string().datetime().optional(),
});

export const audienceSelectionSchema = z.object({
  mode: z.enum(['all', 'filtered']).default('all'),
  includeTagIds: z.array(z.string()).default([]),
  includeTags: z.array(z.string()).default([]),
  includeSegmentIds: z.array(z.string()).default([]),
  subscriberIds: z.array(z.string()).default([]),
  excludeTagIds: z.array(z.string()).default([]),
  excludeTags: z.array(z.string()).default([]),
  excludeSegmentIds: z.array(z.string()).default([]),
});
