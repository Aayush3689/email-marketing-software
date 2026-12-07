export interface ProductDetailSpec {
  slug: string;
  title: string;
  eyebrow: string;
  headline: string;
  summary: string;
  seoDescription: string;
  capabilities: Array<{ title: string; detail: string }>;
  technicalSpecs: Array<{ label: string; value: string }>;
  codeTitle?: string;
  codeSnippet?: string;
  notes?: string[];
  relatedDocsPath: string;
  relatedDocsLabel: string;
}

export const PRODUCT_CATALOG: Record<string, ProductDetailSpec> = {
  'email-api': {
    slug: 'email-api',
    title: 'Email API',
    eyebrow: 'REST Email API',
    headline: 'Authenticated JSON email submission over HTTPS.',
    summary:
      'Send transactional emails via POST /v1/emails with SHA-256 scoped Bearer keys (mk_live_* and mk_test_*), base64 attachments, idempotency keys and domain/IP allowlists.',
    seoDescription:
      'FastConnect REST Email API: send transactional emails via /v1/emails with scoped Bearer credentials, attachments, idempotency keys and W3C traceparent attribution.',
    capabilities: [
      {
        title: 'Scoped Least-Privilege Credentials',
        detail:
          'Grant exact permissions (emails:send, activity:read, analytics:read, domains:read, webhooks:manage, campaigns:send) rather than all-access keys.',
      },
      {
        title: 'IP & Domain Restrictions',
        detail:
          'Pin API keys to specific verified sending domains and IPv4 CIDR allowlists enforced at the authentication middleware boundary.',
      },
      {
        title: 'Idempotent Delivery & Attachments',
        detail:
          'Attach up to 10 files (10 MiB decoded total) and supply idempotencyKey (8–128 chars) backed by a unique PostgreSQL index.',
      },
      {
        title: 'Immediate Trace Correlation',
        detail:
          'Every HTTP 202 Accepted response returns the UUID message id and traceId matching the x-trace-id header and MTA delivery records.',
      },
    ],
    technicalSpecs: [
      { label: 'Endpoint', value: 'POST https://api.fastconnect.in/v1/emails' },
      { label: 'Auth Header', value: 'Authorization: Bearer mk_live_... | mk_test_...' },
      { label: 'Success Response', value: 'HTTP 202 { id, status: "queued", recipientCount, deduplicated, traceId }' },
      { label: 'Attachments Limit', value: 'Up to 10 attachments, 10 MiB decoded payload max' },
      { label: 'Rate Limit Headers', value: 'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset' },
    ],
    codeTitle: 'POST /v1/emails Example',
    codeSnippet: `curl -X POST "https://api.fastconnect.in/v1/emails" \\
  -H "Authorization: Bearer mk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "billing@yourdomain.com",
    "to": ["customer@example.net"],
    "subject": "Invoice #1042",
    "html": "<p>Your monthly invoice is attached.</p>",
    "text": "Your monthly invoice is attached.",
    "idempotencyKey": "invoice-1042-retry-safe"
  }'`,
    relatedDocsPath: '/docs/api',
    relatedDocsLabel: 'Read complete Email API docs',
  },
  'smtp-relay': {
    slug: 'smtp-relay',
    title: 'SMTP Relay',
    eyebrow: 'Authenticated SMTP Submission',
    headline: 'Drop-in TLS SMTP submission backed by our Rust MTA.',
    summary:
      'Connect Nodemailer, PHPMailer, Laravel, Python smtplib, Jakarta Mail or legacy apps directly to FastConnect mail-engine over STARTTLS (587) or Implicit TLS (465).',
    seoDescription:
      'FastConnect SMTP Relay documentation and architecture: STARTTLS on port 587, Implicit TLS on port 465, Argon2id credentials and live connection diagnostics.',
    capabilities: [
      {
        title: 'Dual Encrypted Submission Ports',
        detail:
          'Port 587 upgrades plaintext sessions with STARTTLS before advertising AUTH PLAIN / LOGIN. Port 465 negotiates Implicit TLS immediately on connect.',
      },
      {
        title: 'Argon2id Hashed Secrets & Rotation',
        detail:
          'SMTP passwords are generated with cryptographic randomness, revealed once on creation/rotation, and hashed with Argon2id.',
      },
      {
        title: 'Server-Side Sender Authorization',
        detail:
          'Credentials only accept verified sending domains under your organization; global * wildcards are blocked.',
      },
      {
        title: 'Built-In Live Connection Tester',
        detail:
          'Test TCP connect, TLS handshake, AUTH PLAIN, sender pattern matching and optional live message queuing right from the Developer Center.',
      },
    ],
    technicalSpecs: [
      { label: 'SMTP Host', value: 'mx1.fastconnect.in' },
      { label: 'STARTTLS Port', value: '587 (secure: false, requireTLS: true)' },
      { label: 'Implicit TLS Port', value: '465 (secure: true)' },
      { label: 'Auth Methods', value: 'AUTH PLAIN, AUTH LOGIN (required)' },
      { label: 'Default Rate Limit', value: '300 messages / min per credential (configurable up to 10,000/min)' },
    ],
    codeTitle: 'Nodemailer Configuration (Port 587 STARTTLS)',
    codeSnippet: `const transporter = nodemailer.createTransport({
  host: "mx1.fastconnect.in",
  port: 587,
  secure: false,
  requireTLS: true,
  auth: {
    user: "smtp_your_username",
    pass: "your_smtp_password",
  },
});`,
    relatedDocsPath: '/docs/smtp',
    relatedDocsLabel: 'Read SMTP setup guide',
  },
  'transactional-email': {
    slug: 'transactional-email',
    title: 'Transactional Email',
    eyebrow: 'Critical Application Messaging',
    headline: 'Reliable delivery for OTPs, receipts and security alerts.',
    summary:
      'Isolate time-sensitive application messages from marketing broadcasts at the API, routing key, suppression and credential telemetry layers.',
    seoDescription:
      'FastConnect Transactional Email: priority outbound routing, idempotent retries, sender identities and webhook delivery tracking.',
    capabilities: [
      {
        title: 'Priority Outbound Routing',
        detail:
          'API and SMTP transactional messages enqueue onto mail.outbound.transactional, keeping critical notifications separate from bulk campaign traffic.',
      },
      {
        title: 'Sender Identity & Reply-To Binding',
        detail:
          'Pin a verified senderIdentityId to lock display name, From, Reply-To and custom return-path headers consistently.',
      },
      {
        title: 'Suppression Safety Check',
        detail:
          'Recipients on your organization hard-bounce or manual suppression list are screened prior to dispatch.',
      },
      {
        title: 'End-to-End Activity Traceability',
        detail:
          'Inspect per-recipient queue timestamps, remote MX hostnames, TLS cipher negotiation and SMTP 250 OK / bounce responses.',
      },
    ],
    technicalSpecs: [
      { label: 'Routing Key', value: 'mail.outbound.transactional' },
      { label: 'Suppression Guard', value: 'HTTP 422 ALL_RECIPIENTS_SUPPRESSED when all targets suppressed' },
      { label: 'DKIM Enforcement', value: 'Fail-closed 2048-bit RSA signature in Rust MTA' },
      { label: 'Trace Propagation', value: 'W3C traceparent across API -> Outbox -> RabbitMQ -> MTA' },
    ],
    notes: [
      'Both transactional and bulk messages share outbound server IP infrastructure by default unless dedicated IP pool assignment is configured.',
    ],
    relatedDocsPath: '/docs/quickstart',
    relatedDocsLabel: 'Try the Quickstart Guide',
  },
  'email-marketing': {
    slug: 'email-marketing',
    title: 'Email Marketing',
    eyebrow: 'Audience & Campaign Platform',
    headline: 'Manage subscribers, broadcasts, sequences and automations cleanly.',
    summary:
      'Run newsletters and automated customer journeys atop a single normalized subscriber table synchronized with centralized tags and verified sender identities.',
    seoDescription:
      'FastConnect Email Marketing: single normalized audience, tags, dynamic segments, full-width broadcast composer, sequences, visual automations and forms.',
    capabilities: [
      {
        title: 'Single Normalized Audience',
        detail:
          'Each contact is stored once (contacts + tags + custom_fields) with CSV import/export and unified consent status.',
      },
      {
        title: 'Full-Width Broadcast Composer',
        detail:
          'Write HTML/block emails with debounced server autosave, offline localStorage draft recovery and optimistic concurrency locks (409 DRAFT_CONFLICT).',
      },
      {
        title: 'Multi-Step Sequences & Visual Automations',
        detail:
          'Trigger timed follow-ups on tag additions, signup form submissions or custom rules using graph-based automation workflows.',
      },
      {
        title: 'One-Click Unsubscribe & Broadcast Isolation',
        detail:
          'Broadcast test sends bypass campaign recipient tables so analytics remain uncontaminated, while RFC 8058 unsubscribe tokens update suppressions.',
      },
    ],
    technicalSpecs: [
      { label: 'Bulk Routing Key', value: 'mail.outbound.bulk' },
      { label: 'Unsubscribe Standard', value: 'RFC 8058 One-Click POST + GET verification landing' },
      { label: 'Editor Safety', value: 'Optimistic concurrency expectedUpdatedAt + local recovery' },
      { label: 'Personalization', value: 'Variable substitution with fallback tokens & XSS escaping' },
    ],
    relatedDocsPath: '/resources/guides',
    relatedDocsLabel: 'Explore Marketing Guides',
  },
  templates: {
    slug: 'templates',
    title: 'Email Templates',
    eyebrow: 'Reusable Content & Personalization',
    headline: 'Versioned HTML and structured block templates.',
    summary:
      'Create multi-version email templates with live variable previewing, XSS-safe block compilation, and reusable layouts for campaigns and sequences.',
    seoDescription:
      'FastConnect Email Templates: versioned HTML/plain-text storage, visual block rendering and personalization variable preview.',
    capabilities: [
      {
        title: 'HTML + Plain-Text Pairings',
        detail:
          'Every template stores active version history alongside HTML and plain-text fallbacks (multipart/alternative).',
      },
      {
        title: 'Safe Block Compilation',
        detail:
          'Structured JSON blocks compile cleanly to responsive email HTML while stripping unsafe script tags and preserving {{variable}} tokens.',
      },
      {
        title: 'Live Preview Rendering',
        detail:
          'Test variable substitutions via POST /v1/templates/preview before launching any broadcast.',
      },
    ],
    technicalSpecs: [
      { label: 'Preview Endpoint', value: 'POST /v1/templates/preview' },
      { label: 'Block Compiler', value: 'POST /v1/templates/render-blocks' },
      { label: 'Versioning', value: 'Immutable version history per template' },
    ],
    relatedDocsPath: '/docs/api',
    relatedDocsLabel: 'View API Documentation',
  },
  deliverability: {
    slug: 'deliverability',
    title: 'Email Deliverability',
    eyebrow: 'Authentication & Reputation Discipline',
    headline: 'Strict DNS alignment, fail-closed DKIM and bounce hygiene.',
    summary:
      'Protect your sender domain reputation with live DNS diagnostics, encrypted 2048-bit DKIM keys, bounce classification and suppression enforcement.',
    seoDescription:
      'FastConnect Deliverability: recursive SPF evaluation, fail-closed 2048-bit DKIM signing, DMARC alignment and automatic suppression management.',
    capabilities: [
      {
        title: 'Fail-Closed DKIM Signing',
        detail:
          'Private keys encrypted via AES-256-GCM versioned KEK ring; Rust MTA refuses silent unsigned downgrade when DKIM is required.',
      },
      {
        title: 'Recursive SPF Diagnostics',
        detail:
          'Detects duplicate SPF records, syntax errors and RFC 7208 >10 DNS lookup limit hazards prior to live sending.',
      },
      {
        title: 'Bounce Classification & Suppression',
        detail:
          '5xx hard bounces trigger automatic organization suppression entries; 4xx soft failures schedule backoff retries cleanly.',
      },
    ],
    technicalSpecs: [
      { label: 'DKIM Key Spec', value: '2048-bit RSA signed in Rust crates/dkim' },
      { label: 'Key Protection', value: 'Versioned AES-256-GCM KEK ring (unsafe_code = "forbid")' },
      { label: 'Activation Gate', value: 'Verified ownership TXT + sending_enabled required' },
    ],
    notes: [
      'No email provider can guarantee Primary inbox placement; FastConnect enforces cryptographic authentication, list hygiene and clear bounce signals.',
    ],
    relatedDocsPath: '/resources/deliverability',
    relatedDocsLabel: 'Read Deliverability Guide',
  },
  analytics: {
    slug: 'analytics',
    title: 'Email Analytics & Activity',
    eyebrow: 'Delivery Telemetry & Tracing',
    headline: 'Complete visibility into queue handoff, SMTP codes and engagement.',
    summary:
      'Audit every transactional and marketing delivery in real time, export event streams to CSV and inspect API/SMTP credential health.',
    seoDescription:
      'FastConnect Email Analytics: real-time message traces, SMTP attempt logs, credential usage buckets, open/click metrics and CSV exports.',
    capabilities: [
      {
        title: 'Message Delivery Trace View',
        detail:
          'Drill into sender/envelope addresses, remote MX hostnames, TLS cipher negotiation and chronological delivery events.',
      },
      {
        title: 'Pre-Aggregated Credential Telemetry',
        detail:
          'Monitor 2xx/4xx/5xx HTTP codes, 429 rate-limit hits, SMTP AUTH failures and accepted volume per credential.',
      },
      {
        title: 'Honest Remote 250 OK Semantics',
        detail:
          'Statuses distinguish Accepted by MTA from Remote Server Accepted (250 OK) so your engineering team sees exact SMTP facts.',
      },
    ],
    technicalSpecs: [
      { label: 'Activity API', value: 'GET /v1/developer/activity & GET /v1/developer/activity/:id' },
      { label: 'Usage Telemetry', value: 'GET /v1/developer/usage?range=1h|24h|7d|30d' },
      { label: 'Analytics Export', value: 'GET /v1/analytics/export.csv (requires analytics:read)' },
    ],
    relatedDocsPath: '/docs/api-reference',
    relatedDocsLabel: 'Inspect Analytics API Endpoints',
  },
  webhooks: {
    slug: 'webhooks',
    title: 'Webhooks & Events',
    eyebrow: 'Real-Time Event Streams',
    headline: 'Cryptographically signed HTTPS notifications as events occur.',
    summary:
      'Subscribe to accepted, delivered, deferred, bounced, complained, unsubscribed, opened and clicked events with HMAC-SHA256 replay protection.',
    seoDescription:
      'FastConnect Webhooks: HMAC-SHA256 X-MailForge-Signature verification, secret rotation, SSRF-pinned delivery and synthetic webhook testing.',
    capabilities: [
      {
        title: 'HMAC-SHA256 Signed Requests',
        detail:
          'Every request carries X-MailForge-Signature: t=<unix_sec>,v1=<hex> signed over ${timestamp}.${rawBody}.',
      },
      {
        title: 'SSRF-Hardened Dispatch',
        detail:
          'HTTPS URL validation and pinned public DNS resolution defend against DNS rebinding and private network SSRF.',
      },
      {
        title: 'One-Click Test Trigger & Rotation',
        detail:
          'Send synthetic signed webhook events via POST /v1/webhooks/:id/test and rotate signing secrets safely.',
      },
    ],
    technicalSpecs: [
      { label: 'Signature Header', value: 'X-MailForge-Signature: t=<unix_sec>,v1=<hmac_sha256_hex>' },
      { label: 'Secret Prefix', value: 'whsec_... (encrypted at rest)' },
      { label: 'Test Trigger', value: 'POST /v1/webhooks/:id/test' },
    ],
    codeTitle: 'Verifying Webhook Signatures in Node.js',
    codeSnippet: `import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifySignature(secret, header, rawBody) {
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=')));
  const expected = createHmac('sha256', secret)
    .update(\`\${parts.t}.\${rawBody}\`)
    .digest('hex');
  return timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
}`,
    relatedDocsPath: '/docs/api-reference',
    relatedDocsLabel: 'View Webhooks API Reference',
  },
  'domain-authentication': {
    slug: 'domain-authentication',
    title: 'Domain Authentication',
    eyebrow: 'DNS Verification & Custom Alignment',
    headline: 'Verify domain ownership and monitor DNS health continuously.',
    summary:
      'Add domains via the Developer Console, publish required TXT/MX records, verify asynchronously or on-demand, and manage DKIM keys cleanly.',
    seoDescription:
      'FastConnect Domain Authentication: ownership TXT verification, SPF/DKIM/DMARC evaluation, custom return-path and DNS change history.',
    capabilities: [
      {
        title: 'Mandatory Ownership TXT Check',
        detail:
          'Sending APIs, SMTP credentials and campaigns reject unverified domains until _mailplat-verify.<domain> matches.',
      },
      {
        title: 'Custom Return-Path & Tracking Domains',
        detail:
          'Configure custom bounce and tracking subdomains per domain for clean alignment across transactional and marketing mail.',
      },
      {
        title: 'Multi-Provider DNS Integrations (Configurable)',
        detail:
          'Supports guided manual DNS setup as well as admin-toggleable provider integrations where enabled for your workspace.',
      },
    ],
    technicalSpecs: [
      { label: 'Ownership Record', value: 'TXT _mailplat-verify.<domain>' },
      { label: 'DKIM Record', value: 'TXT <selector>._domainkey.<domain>' },
      { label: 'Domains Read Scope', value: 'GET /v1/domains (scope: domains:read)' },
    ],
    relatedDocsPath: '/resources/deliverability',
    relatedDocsLabel: 'Read DNS Setup Checklist',
  },
};
