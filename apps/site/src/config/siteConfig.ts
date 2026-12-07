export interface NavLinkItem {
  label: string;
  to: string;
  description?: string;
}

export const SITE_META = {
  brandName: 'FastConnect',
  tagline: 'Email infrastructure built for speed, scale and deliverability.',
  marketingOrigin: 'https://fastconnect.in',
  appOrigin: 'https://app.fastconnect.in',
  apiOrigin: 'https://api.fastconnect.in',
  mailOrigin: 'https://mail.fastconnect.in',
  smtpHost: 'mx1.fastconnect.in',
  contactEmail: 'support@fastconnect.in',
  legalEmail: 'legal@fastconnect.in',
} as const;

export function getAppBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_APP_URL
      : undefined;
  if (configured?.trim()) return configured.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
    return 'http://localhost:5173';
  }
  return SITE_META.appOrigin;
}

export function getLoginUrl(): string {
  return `${getAppBaseUrl()}/login`;
}

export function getRegisterUrl(planId?: string): string {
  const base = `${getAppBaseUrl()}/register`;
  return planId ? `${base}?plan=${encodeURIComponent(planId)}` : base;
}

export const PRODUCT_NAV_ITEMS: readonly NavLinkItem[] = [
  {
    label: 'Email API',
    to: '/products/email-api',
    description: 'REST HTTP submission with attachments, idempotency keys & scoped credentials.',
  },
  {
    label: 'SMTP Relay',
    to: '/products/smtp-relay',
    description: 'Authenticated STARTTLS (587) and Implicit TLS (465) via our Rust MTA.',
  },
  {
    label: 'Transactional Email',
    to: '/products/transactional-email',
    description: 'Time-sensitive password resets, receipts & security notifications.',
  },
  {
    label: 'Email Marketing',
    to: '/products/email-marketing',
    description: 'Normalized subscriber CRM, tags, segments, broadcasts, sequences & automations.',
  },
  {
    label: 'Email Deliverability',
    to: '/products/deliverability',
    description: 'SPF diagnostics, fail-closed 2048-bit DKIM signing, DMARC & suppressions.',
  },
  {
    label: 'Email Analytics',
    to: '/products/analytics',
    description: 'Real-time message activity, SMTP attempt traces & credential telemetry.',
  },
  {
    label: 'Webhooks & Events',
    to: '/products/webhooks',
    description: 'HMAC-SHA256 signed event notifications with SSRF-safe delivery.',
  },
  {
    label: 'Domain Authentication',
    to: '/products/domain-authentication',
    description: 'Verify domain ownership and monitor DNS record alignment.',
  },
];

export const DEVELOPER_NAV_ITEMS: readonly NavLinkItem[] = [
  {
    label: 'API Documentation',
    to: '/docs/api',
    description: 'Authentication, payload schema, idempotency, attachments & rate limits.',
  },
  {
    label: 'SMTP Documentation',
    to: '/docs/smtp',
    description: 'Ports 587/465, TLS configuration & verified sender pattern enforcement.',
  },
  {
    label: 'Quickstart',
    to: '/docs/quickstart',
    description: 'Step-by-step guide from verified domain to first queued email.',
  },
  {
    label: 'SDKs & Integrations',
    to: '/docs/integrations',
    description: 'Tested copy-paste examples for cURL, Node.js, TypeScript, Python, PHP, Go & Java.',
  },
  {
    label: 'API Reference',
    to: '/docs/api-reference',
    description: 'Complete v1 endpoint contracts, scopes and error responses.',
  },
];

export const RESOURCES_NAV_ITEMS: readonly NavLinkItem[] = [
  {
    label: 'Guides',
    to: '/resources/guides',
    description: 'Architecture walkthroughs for transactional and marketing sending.',
  },
  {
    label: 'Blog',
    to: '/blog',
    description: 'Engineering notes on email authentication, MTA safety and infrastructure.',
  },
  {
    label: 'Tutorials',
    to: '/resources/tutorials',
    description: 'Practical setup tutorials for Nodemailer, webhooks & DKIM rotation.',
  },
  {
    label: 'Deliverability Resources',
    to: '/resources/deliverability',
    description: 'SPF 10-lookup discipline, DMARC rollout & bounce hygiene.',
  },
  {
    label: 'Support Center',
    to: '/support',
    description: 'Troubleshooting guides and workspace assistance channels.',
  },
  {
    label: 'System Status',
    to: '/status',
    description: 'Live API health, database readiness and SMTP subsystem overview.',
  },
];

export interface FooterColumn {
  heading: string;
  links: readonly NavLinkItem[];
}

export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    heading: 'Product',
    links: [
      { label: 'Email API', to: '/products/email-api' },
      { label: 'SMTP Relay', to: '/products/smtp-relay' },
      { label: 'Transactional Email', to: '/products/transactional-email' },
      { label: 'Email Marketing', to: '/products/email-marketing' },
      { label: 'Email Templates', to: '/products/templates' },
      { label: 'Analytics', to: '/products/analytics' },
      { label: 'Deliverability', to: '/products/deliverability' },
      { label: 'Pricing', to: '/pricing' },
    ],
  },
  {
    heading: 'Developers',
    links: [
      { label: 'API Documentation', to: '/docs/api' },
      { label: 'SMTP Setup', to: '/docs/smtp' },
      { label: 'Quickstart', to: '/docs/quickstart' },
      { label: 'API Reference', to: '/docs/api-reference' },
      { label: 'Webhooks', to: '/products/webhooks' },
      { label: 'Integrations', to: '/docs/integrations' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Blog', to: '/blog' },
      { label: 'Guides', to: '/resources/guides' },
      { label: 'Tutorials', to: '/resources/tutorials' },
      { label: 'Deliverability Guide', to: '/resources/deliverability' },
      { label: 'Support Center', to: '/support' },
      { label: 'System Status', to: '/status' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About Us', to: '/company/about' },
      { label: 'Solutions', to: '/solutions' },
      { label: 'Contact', to: '/company/contact' },
    ],
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy Policy', to: '/legal/privacy' },
      { label: 'Terms of Service', to: '/legal/terms' },
      { label: 'Acceptable Use Policy', to: '/legal/aup' },
      { label: 'Data Processing Agreement', to: '/legal/dpa' },
    ],
  },
];

export const ALL_DEFINED_ROUTES: readonly string[] = [
  '/',
  '/solutions',
  '/pricing',
  '/products/email-api',
  '/products/smtp-relay',
  '/products/transactional-email',
  '/products/email-marketing',
  '/products/templates',
  '/products/deliverability',
  '/products/analytics',
  '/products/webhooks',
  '/products/domain-authentication',
  '/developers',
  '/docs',
  '/docs/api',
  '/docs/smtp',
  '/docs/quickstart',
  '/docs/integrations',
  '/docs/api-reference',
  '/docs/webhooks',
  '/resources',
  '/resources/guides',
  '/resources/tutorials',
  '/resources/deliverability',
  '/blog',
  '/support',
  '/status',
  '/company/about',
  '/company/contact',
  '/legal/privacy',
  '/legal/terms',
  '/legal/aup',
  '/legal/dpa',
];
