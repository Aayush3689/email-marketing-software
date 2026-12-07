/**
 * Centralized FastConnect Pricing Configuration
 * ---------------------------------------------
 * Derived directly from actual backend defaults and plan records:
 * - Trial / Sandbox defaults (`organizations` table, 0001_initial_schema.sql): 500/day, 10,000/month.
 * - Reference tier specs (`BILLING_PLANS`, apps/api/src/routes/analytics.ts): Starter, Growth, Scale, Enterprise.
 *
 * Commercial Pricing Notice:
 * Self-service Stripe checkout is disabled in production (`BILLING_PROVIDER_REQUIRED`) unless explicitly enabled.
 * Plan rates, subscriber tiers, and overage billing rules shown below can be updated in this single module
 * once final commercial pricing is approved by the business.
 */

export type BillingInterval = 'monthly' | 'annual';

export interface PricingTierConfig {
  id: 'trial' | 'starter' | 'growth' | 'scale' | 'enterprise';
  name: string;
  tagline: string;
  badge?: string | undefined;
  /** Reference USD price from BILLING_PLANS (null for Trial or custom quote). */
  referenceMonthlyUsd: number | null;
  /** Proposed annual equivalent per month when annual billing terms are approved. */
  referenceAnnualMonthlyUsd: number | null;
  pricingStatusLabel: string;
  dailyQuota: number | null;
  monthlyEmailVolume: number;
  subscriberLimitNote: string;
  maxDomains: number;
  maxMailboxes: number;
  apiAndSmtpAccess: string;
  dedicatedIpIncluded: boolean;
  supportSla: string;
  overagePolicy: string;
  ctaLabel: string;
  ctaType: 'register' | 'contact';
  highlighted?: boolean | undefined;
  features: readonly string[];
}

export const PRICING_POLICY_NOTICE = {
  headline: 'Pricing & Commercial Activation Status',
  body: 'New workspaces begin in Sandbox / Trial with real database-enforced limits (500/day, 10,000/month). Reference paid tiers below mirror current backend plan quotas in FastConnect and require business & billing-provider approval before self-service card checkout is enabled in production.',
  annualNote:
    'Annual billing discounts shown below are configurable reference projections pending final Stripe subscription activation.',
} as const;

export const PRICING_TIERS: readonly PricingTierConfig[] = [
  {
    id: 'trial',
    name: 'Sandbox / Trial',
    tagline: 'Test REST API keys, SMTP relay (587/465) and domain verification safely.',
    badge: 'Default on Signup',
    referenceMonthlyUsd: 0,
    referenceAnnualMonthlyUsd: 0,
    pricingStatusLabel: 'Included on account creation',
    dailyQuota: 500,
    monthlyEmailVolume: 10_000,
    subscriberLimitNote: 'Single normalized subscriber store',
    maxDomains: 3,
    maxMailboxes: 10,
    apiAndSmtpAccess: 'Scoped API keys + STARTTLS/TLS SMTP',
    dedicatedIpIncluded: false,
    supportSla: 'Documentation & Community Support',
    overagePolicy: 'Hard stop at daily/monthly org quota',
    ctaLabel: 'Start in Sandbox',
    ctaType: 'register',
    features: [
      'REST API & SMTP Relay (ports 587 & 465)',
      '2048-bit DKIM, SPF & DMARC DNS diagnostics',
      'Live SMTP connection & credential tester',
      'Signed webhooks & activity delivery traces',
      'Subscribers, tags, segments & broadcast composer',
    ],
  },
  {
    id: 'starter',
    name: 'Starter',
    tagline: 'For SaaS apps and growing teams moving into production sending.',
    referenceMonthlyUsd: 29,
    referenceAnnualMonthlyUsd: null,
    pricingStatusLabel: 'Reference tier • Business approval required',
    dailyQuota: null,
    monthlyEmailVolume: 50_000,
    subscriberLimitNote: 'Configurable subscriber allocation (requires approval)',
    maxDomains: 3,
    maxMailboxes: 10,
    apiAndSmtpAccess: 'Up to 60,000 req/min API ceiling',
    dedicatedIpIncluded: false,
    supportSla: 'Email support (24h)',
    overagePolicy: 'Configurable overage or soft/hard quota (requires approval)',
    ctaLabel: 'Request Starter Activation',
    ctaType: 'register',
    features: [
      '50,000 included emails / month',
      'Up to 3 verified domains & 10 webmail mailboxes',
      'Production & test API key environments',
      'Automated sequences & visual workflows',
      'HMAC-SHA256 webhook event delivery',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    tagline: 'Multi-domain transactional + marketing workflows at production scale.',
    badge: 'Popular Configuration',
    referenceMonthlyUsd: 99,
    referenceAnnualMonthlyUsd: null,
    pricingStatusLabel: 'Reference tier • Business approval required',
    dailyQuota: null,
    monthlyEmailVolume: 300_000,
    subscriberLimitNote: 'Configurable subscriber allocation (requires approval)',
    maxDomains: 15,
    maxMailboxes: 50,
    apiAndSmtpAccess: 'API keys + multi-credential SMTP + webhooks',
    dedicatedIpIncluded: false,
    supportSla: 'Priority support (8h)',
    overagePolicy: 'Configurable overage terms (requires approval)',
    ctaLabel: 'Get Started with Growth',
    ctaType: 'register',
    highlighted: true,
    features: [
      '300,000 included emails / month',
      'Up to 15 domains & 50 hosted mailboxes',
      'Sender Identities + Webmail reply routing',
      'CSV import, suppression lists & engagement analytics',
      'Priority support response SLA (8h)',
    ],
  },
  {
    id: 'scale',
    name: 'Business / Scale',
    tagline: 'Dedicated IP support and higher multi-domain capacity for mature senders.',
    referenceMonthlyUsd: 299,
    referenceAnnualMonthlyUsd: null,
    pricingStatusLabel: 'Reference tier • Business approval required',
    dailyQuota: null,
    monthlyEmailVolume: 1_500_000,
    subscriberLimitNote: 'Configurable subscriber allocation (requires approval)',
    maxDomains: 100,
    maxMailboxes: 250,
    apiAndSmtpAccess: 'Full REST API, SMTP Relay & IP pool assignment',
    dedicatedIpIncluded: true,
    supportSla: '24/7 engineering support (2h)',
    overagePolicy: 'Volume-tiered overage schedule (requires approval)',
    ctaLabel: 'Request Business Tier',
    ctaType: 'register',
    features: [
      '1,500,000 included emails / month',
      'Up to 100 domains & 250 mailboxes',
      'Dedicated IP pool allocation included',
      'Multi-KEK DKIM key rotation & audit logging',
      '24/7 engineering support SLA (2h)',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Custom volume quotas, dedicated IP infrastructure & engineering onboarding.',
    referenceMonthlyUsd: 999,
    referenceAnnualMonthlyUsd: null,
    pricingStatusLabel: 'Custom contract • Business approval required',
    dailyQuota: null,
    monthlyEmailVolume: 10_000_000,
    subscriberLimitNote: 'Custom subscriber tiers agreed per MSA',
    maxDomains: 1_000,
    maxMailboxes: 2_500,
    apiAndSmtpAccess: 'Custom rate limits, isolated IP pools & RBAC',
    dedicatedIpIncluded: true,
    supportSla: 'Dedicated deliverability engineer (15m)',
    overagePolicy: 'Custom committed volume & overage agreement',
    ctaLabel: 'Contact Sales',
    ctaType: 'contact',
    features: [
      '10,000,000+ included emails / month',
      'Up to 1,000 domains & 2,500 mailboxes',
      'Dedicated IP pool & custom warmup configuration',
      'Custom DPA review & enterprise onboarding',
      'Dedicated deliverability engineer support SLA (15m)',
    ],
  },
];

export interface ComparisonRow {
  capability: string;
  trial: string;
  starter: string;
  growth: string;
  scale: string;
  enterprise: string;
}

export const PRICING_COMPARISON_ROWS: readonly ComparisonRow[] = [
  {
    capability: 'Monthly email volume quota',
    trial: '10,000 / mo (500 / day cap)',
    starter: '50,000 / mo',
    growth: '300,000 / mo',
    scale: '1,500,000 / mo',
    enterprise: '10,000,000+ / mo',
  },
  {
    capability: 'Verified sending domains',
    trial: '3',
    starter: '3',
    growth: '15',
    scale: '100',
    enterprise: '1,000',
  },
  {
    capability: 'Hosted webmail mailboxes',
    trial: '10',
    starter: '10',
    growth: '50',
    scale: '250',
    enterprise: '2,500',
  },
  {
    capability: 'REST API + SMTP Relay (587 / 465)',
    trial: 'Included',
    starter: 'Included',
    growth: 'Included',
    scale: 'Included',
    enterprise: 'Included',
  },
  {
    capability: 'Scoped API keys & IP allowlists',
    trial: 'Included',
    starter: 'Included',
    growth: 'Included',
    scale: 'Included',
    enterprise: 'Included',
  },
  {
    capability: 'Fail-closed 2048-bit DKIM signing',
    trial: 'Included',
    starter: 'Included',
    growth: 'Included',
    scale: 'Included',
    enterprise: 'Included',
  },
  {
    capability: 'Audience CRM, broadcasts & automations',
    trial: 'Included',
    starter: 'Included',
    growth: 'Included',
    scale: 'Included',
    enterprise: 'Included',
  },
  {
    capability: 'Signed webhooks & delivery traces',
    trial: 'Included',
    starter: 'Included',
    growth: 'Included',
    scale: 'Included',
    enterprise: 'Included',
  },
  {
    capability: 'Dedicated IP pool option',
    trial: 'Not included',
    starter: 'Not included',
    growth: 'Optional add-on',
    scale: 'Included',
    enterprise: 'Included',
  },
  {
    capability: 'Support SLA target',
    trial: 'Docs & community',
    starter: 'Email (24h)',
    growth: 'Priority (8h)',
    scale: '24/7 Eng (2h)',
    enterprise: 'Dedicated Eng (15m)',
  },
];

export function formatTierPriceDisplay(
  tier: PricingTierConfig,
  interval: BillingInterval
): { main: string; sub: string } {
  if (tier.id === 'trial') {
    return { main: '$0', sub: 'Sandbox default quota' };
  }
  if (interval === 'annual') {
    if (tier.referenceAnnualMonthlyUsd !== null) {
      return { main: `$${tier.referenceAnnualMonthlyUsd}`, sub: 'per month, billed annually' };
    }
    return {
      main: tier.referenceMonthlyUsd !== null ? `From $${tier.referenceMonthlyUsd}` : 'Custom',
      sub: 'Annual discount terms pending business approval',
    };
  }
  if (tier.referenceMonthlyUsd !== null) {
    return {
      main: `$${tier.referenceMonthlyUsd}`,
      sub: '/mo reference rate • subject to commercial approval',
    };
  }
  return { main: 'Custom', sub: 'Tailored volume pricing' };
}
