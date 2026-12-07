import {
  CheckCircle2,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  Users,
  Webhook,
} from 'lucide-react';

const HERO_HIGHLIGHTS = [
  {
    title: 'Transactional REST API & SMTP',
    quote:
      'Submit messages via POST /v1/emails with SHA-256 scoped Bearer keys or STARTTLS on port 587 with idempotency protection.',
    meta: 'REST v1 & STARTTLS :587',
    bgTone: 'bg-[#DDF3E8] text-[#0E6B53]',
    icon: Send,
  },
  {
    title: 'Fail-Closed 2048-bit DKIM Signing',
    quote:
      'Every outbound message is cryptographically signed in Rust before remote delivery—never silently falling back to unsigned mail.',
    meta: 'Rust crates/dkim + AES-256-GCM',
    bgTone: 'bg-[#FCE4DF] text-[#C84A39]',
    icon: ShieldCheck,
  },
  {
    title: 'Honest Remote MX Acceptance Logs',
    quote:
      'Inspect exact timestamps, negotiated TLS ciphers, SMTP 250 OK handoffs, 4xx deferrals, and HMAC-SHA256 webhooks in real time.',
    meta: 'Real PostgreSQL Event Stream',
    bgTone: 'bg-[#E6E4FA] text-[#534AC9]',
    icon: Webhook,
  },
  {
    title: 'Normalized Audience & Reply Inbox',
    quote:
      'Manage contacts once across tags, dynamic segments, broadcasts, sequences, automations, and hosted Dovecot webmail replies.',
    meta: 'Campaigns, Sequences & Webmail',
    bgTone: 'bg-[#FFF3C4] text-[#9A6700]',
    icon: Users,
  },
] as const;

export function HeroHighlightsColumn() {
  return (
    <div className="relative space-y-3.5" aria-label="Core FastConnect platform capabilities">
      {HERO_HIGHLIGHTS.map((item) => {
        const Icon = item.icon;
        return (
          <div
            key={item.title}
            className="rounded-xl border border-[#1E2220]/10 bg-white p-5 shadow-[0_6px_24px_rgba(30,34,32,0.06)] transition-transform duration-300 hover:-translate-y-0.5"
          >
            <div className="flex items-start gap-4">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${item.bgTone}`}
              >
                <Icon className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#1E2220]">{item.title}</h2>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#4A524D]">{item.quote}</p>
                <div className="mt-2 text-[11px] font-medium text-[#6B746F]">
                  — {item.meta}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* Handcrafted Postmark-style line-art illustrations (flat paper surfaces + pastel offset fills) */
export function DeliverabilityMailIllustration() {
  return (
    <svg
      viewBox="0 0 420 260"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="mx-auto h-auto w-full max-w-[380px]"
      role="img"
      aria-label="Illustration of verified mailbox and authenticated DKIM envelopes"
    >
      {/* Dotted delivery path */}
      <path
        d="M42 188C68 124 128 84 198 92"
        stroke="#C9C3B6"
        strokeWidth="2"
        strokeDasharray="4 6"
        strokeLinecap="round"
      />
      <path
        d="M275 74C325 56 364 88 372 132"
        stroke="#C9C3B6"
        strokeWidth="2"
        strokeDasharray="4 6"
        strokeLinecap="round"
      />

      {/* Checklist card top-left */}
      <rect x="64" y="42" width="84" height="44" rx="8" fill="#FFFFFF" stroke="#D7D0C3" strokeWidth="1.75" />
      <path d="M78 57L83 62L92 52" stroke="#0E6B53" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="99" y1="57" x2="134" y2="57" stroke="#8C938E" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M78 72L83 77L92 67" stroke="#0E6B53" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="99" y1="72" x2="126" y2="72" stroke="#B7BDB8" strokeWidth="2.5" strokeLinecap="round" />

      {/* Mailbox pastel shadow offset */}
      <rect x="190" y="74" width="136" height="82" rx="34" fill="#FCE0DC" />
      {/* Mailbox body */}
      <rect x="182" y="66" width="136" height="82" rx="34" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <path d="M250 66V148" stroke="#22252A" strokeWidth="2.2" />
      {/* Mailbox flag */}
      <line x1="274" y1="66" x2="274" y2="32" stroke="#22252A" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M274 32H298V46H274V32Z" fill="#E05A47" stroke="#22252A" strokeWidth="2.2" strokeLinejoin="round" />
      {/* Mailbox post */}
      <line x1="250" y1="148" x2="250" y2="218" stroke="#22252A" strokeWidth="3" strokeLinecap="round" />
      <line x1="214" y1="218" x2="286" y2="218" stroke="#22252A" strokeWidth="2.5" strokeLinecap="round" />

      {/* Verified Envelope Foreground */}
      <rect x="114" y="136" width="112" height="72" rx="8" fill="#FCE0DC" />
      <rect x="106" y="128" width="112" height="72" rx="8" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <path d="M110 133L162 169L214 133" stroke="#22252A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

      {/* Verified Stamp Seal */}
      <circle cx="212" cy="128" r="15" fill="#DDF3E8" stroke="#22252A" strokeWidth="2.2" />
      <path d="M205 128L210 133L220 123" stroke="#0E6B53" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />

      {/* Ribbon award top-right */}
      <circle cx="348" cy="148" r="18" fill="#FFF3C4" stroke="#22252A" strokeWidth="2" />
      <path d="M342 148L346 152L355 143" stroke="#22252A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StreamSplitIllustration() {
  return (
    <svg
      viewBox="0 0 430 260"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="mx-auto h-auto w-full max-w-[400px]"
      role="img"
      aria-label="Illustration showing clean separation between transactional priority queue and bulk marketing queue"
    >
      {/* Dotted background connectors */}
      <path
        d="M90 130H156C174 130 180 80 206 80H234"
        stroke="#5E5CE6"
        strokeWidth="2.2"
        strokeDasharray="5 5"
      />
      <path
        d="M90 130H156C174 130 180 180 206 180H234"
        stroke="#0E6B53"
        strokeWidth="2.2"
        strokeDasharray="5 5"
      />

      {/* Source API / SMTP node left */}
      <rect x="28" y="96" width="76" height="68" rx="12" fill="#E6E4FA" />
      <rect x="22" y="90" width="76" height="68" rx="12" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <rect x="34" y="106" width="52" height="10" rx="3" fill="#E6E4FA" />
      <rect x="34" y="123" width="40" height="8" rx="3" fill="#D7D0C3" />
      <rect x="34" y="137" width="46" height="8" rx="3" fill="#D7D0C3" />

      {/* Top Path: Transactional Stream */}
      <rect x="234" y="46" width="176" height="74" rx="12" fill="#E6E4FA" />
      <rect x="226" y="38" width="176" height="74" rx="12" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <circle cx="250" cy="64" r="11" fill="#E6E4FA" stroke="#22252A" strokeWidth="2" />
      <path d="M246 64L249 67L255 61" stroke="#534AC9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <text x="270" y="68" fill="#22252A" fontSize="11.5" fontWeight="700" fontFamily="sans-serif">
        Transactional
      </text>
      <text x="239" y="95" fill="#5C6460" fontSize="9.2" fontFamily="monospace">
        mail.outbound.transactional
      </text>

      {/* Bottom Path: Bulk Campaigns Stream */}
      <rect x="234" y="148" width="176" height="74" rx="12" fill="#DDF3E8" />
      <rect x="226" y="140" width="176" height="74" rx="12" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <circle cx="250" cy="166" r="11" fill="#DDF3E8" stroke="#22252A" strokeWidth="2" />
      <path d="M245 166H255M250 161V171" stroke="#0E6B53" strokeWidth="2" strokeLinecap="round" />
      <text x="270" y="170" fill="#22252A" fontSize="11.5" fontWeight="700" fontFamily="sans-serif">
        Campaigns
      </text>
      <text x="239" y="197" fill="#5C6460" fontSize="9.2" fontFamily="monospace">
        mail.outbound.bulk
      </text>
    </svg>
  );
}

export function AudienceHubIllustration() {
  return (
    <svg
      viewBox="0 0 430 260"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="mx-auto h-auto w-full max-w-[400px]"
      role="img"
      aria-label="Illustration of normalized contacts connected to tags, sequences, and replies"
    >
      {/* Curved connecting lines */}
      <path d="M126 112C152 78 182 72 212 74" stroke="#0E6B53" strokeWidth="2" strokeDasharray="4 5" />
      <path d="M126 142C152 178 182 184 212 180" stroke="#D97706" strokeWidth="2" strokeDasharray="4 5" />

      {/* Main normalized contact record card */}
      <rect x="30" y="76" width="144" height="114" rx="12" fill="#DDF3E8" />
      <rect x="22" y="68" width="144" height="114" rx="12" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <circle cx="50" cy="96" r="13" fill="#FFF3C4" stroke="#22252A" strokeWidth="2" />
      <rect x="72" y="88" width="76" height="8" rx="3" fill="#22252A" />
      <rect x="72" y="102" width="54" height="6" rx="3" fill="#9AA39E" />
      {/* Tag pills inside SVG */}
      <rect x="36" y="126" width="54" height="18" rx="9" fill="#DDF3E8" stroke="#0E6B53" strokeWidth="1.5" />
      <rect x="96" y="126" width="54" height="18" rx="9" fill="#FCE0DC" stroke="#C84A39" strokeWidth="1.5" />
      <line x1="36" y1="162" x2="148" y2="162" stroke="#D7D0C3" strokeWidth="2.5" strokeLinecap="round" />

      {/* Top right: Sequence / Automation Card */}
      <rect x="218" y="42" width="186" height="74" rx="12" fill="#FFF3C4" />
      <rect x="210" y="34" width="186" height="74" rx="12" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <text x="226" y="61" fill="#22252A" fontSize="11" fontWeight="700" fontFamily="sans-serif">
        Automated Sequence
      </text>
      <circle cx="378" cy="56" r="6" fill="#22C55E" />
      <text x="226" y="82" fill="#5C6460" fontSize="9.8" fontFamily="sans-serif">
        Trigger: Tag synced → Step 1
      </text>

      {/* Bottom right: Webmail Reply Card */}
      <rect x="218" y="150" width="186" height="74" rx="12" fill="#E6E4FA" />
      <rect x="210" y="142" width="186" height="74" rx="12" fill="#FFFFFF" stroke="#22252A" strokeWidth="2.5" />
      <text x="226" y="169" fill="#22252A" fontSize="11" fontWeight="700" fontFamily="sans-serif">
        Hosted Webmail Reply
      </text>
      <text x="226" y="190" fill="#5C6460" fontSize="9.8" fontFamily="sans-serif">
        Replies route to Dovecot inbox
      </text>
    </svg>
  );
}

/* Clean Light Diagrams used cleanly by ProductDetailPage */
export function DeliveryArchitectureDiagram() {
  const stages = [
    {
      step: '01',
      title: 'Ingress (REST API or SMTP)',
      detail:
        'Authenticated Bearer keys (mk_live_* / mk_test_*) or STARTTLS 587 / Implicit TLS 465 with Argon2id.',
      icon: Mail,
    },
    {
      step: '02',
      title: 'Policy & Quota Guard',
      detail:
        'Enforces verified domain ownership, sender pattern match, suppression filtering & daily/monthly limits.',
      icon: Lock,
    },
    {
      step: '03',
      title: 'Rust MTA & Fail-Closed DKIM',
      detail:
        'Durable RabbitMQ outbox dispatch + versioned KEK ring signs MIME with 2048-bit RSA DKIM before remote delivery.',
      icon: ShieldCheck,
    },
    {
      step: '04',
      title: 'Observability & Webhooks',
      detail:
        'Records SMTP codes (250 OK / 4xx / 5xx), auto-suppresses hard bounces, and pushes HMAC-signed webhooks.',
      icon: Webhook,
    },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {stages.map((s) => {
        const Icon = s.icon;
        return (
          <div
            key={s.step}
            className="rounded-xl border border-[#E5E0D5] bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#E4F3ED] text-[#0E6B53]">
                <Icon className="h-4 w-4" />
              </div>
              <span className="font-mono text-xs font-semibold text-[#7A827D]">{s.step}</span>
            </div>
            <h3 className="mt-4 text-sm font-bold text-[#1E2220]">{s.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#4A524D]">{s.detail}</p>
          </div>
        );
      })}
    </div>
  );
}

export function MarketingWorkspacePreview() {
  return (
    <div
      className="rounded-2xl border border-[#E5E0D5] bg-white p-6 shadow-sm"
      role="img"
      aria-label="FastConnect Marketing & Audience workspace preview"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] pb-3">
        <div>
          <div className="text-sm font-bold text-[#1E2220]">Marketing &amp; Audience Hub</div>
          <div className="text-xs text-[#5C6460]">
            Single normalized contact store • Zero duplicate subscribers
          </div>
        </div>
        <span className="rounded-full bg-[#E4F3ED] px-2.5 py-0.5 text-xs font-semibold text-[#0E6B53]">
          Synced Tags &amp; Segments
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
        <div className="rounded-lg border border-[#E7E2D8] bg-[#FAF8F4] p-3.5">
          <div className="font-bold text-[#1E2220]">Normalized Audience &amp; Tags</div>
          <p className="mt-1 text-[#4A524D]">
            Store each subscriber once with custom fields, consent provenance, suppressions, and centrally managed tag IDs.
          </p>
        </div>
        <div className="rounded-lg border border-[#E7E2D8] bg-[#FAF8F4] p-3.5">
          <div className="font-bold text-[#1E2220]">Broadcast Composer &amp; Autosave</div>
          <p className="mt-1 text-[#4A524D]">
            Full-width editor with debounced autosave, optimistic concurrency locks, block templates, and isolated test sends.
          </p>
        </div>
        <div className="rounded-lg border border-[#E7E2D8] bg-[#FAF8F4] p-3.5">
          <div className="font-bold text-[#1E2220]">Sequences &amp; Automations</div>
          <p className="mt-1 text-[#4A524D]">
            Multi-step timed drip sequences, tag/form triggers, condition branching, and authorized sender identity checks.
          </p>
        </div>
        <div className="rounded-lg border border-[#E7E2D8] bg-[#FAF8F4] p-3.5">
          <div className="font-bold text-[#1E2220]">Forms &amp; Hosted Reply Routing</div>
          <p className="mt-1 text-[#4A524D]">
            Embeddable signup forms &amp; landing pages connected cleanly with FastConnect Webmail reply mailboxes.
          </p>
        </div>
      </div>
    </div>
  );
}

export function DeliverabilityShieldDiagram() {
  const checks = [
    {
      name: 'Domain Ownership TXT',
      record: '_mailplat-verify.yourdomain.com',
      behavior: 'Required before transactional API, SMTP relay, or broadcast dispatch.',
    },
    {
      name: 'SPF Evaluation',
      record: 'v=spf1 ip4:... -all',
      behavior:
        'Recursive lookup diagnostics flagging >10 lookup RFC 7208 limits and duplicate records.',
    },
    {
      name: 'Fail-Closed 2048-bit DKIM',
      record: 'mp1._domainkey.yourdomain.com',
      behavior:
        'Encrypted in PG via versioned AES-256-GCM KEK ring; Rust MTA refuses unsigned fallback.',
    },
    {
      name: 'DMARC & Custom Return-Path',
      record: '_dmarc.yourdomain.com',
      behavior: 'Supports none/quarantine/reject monitoring plus aligned VERP bounce subdomains.',
    },
  ];

  return (
    <div className="rounded-2xl border border-[#E5E0D5] bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-center justify-between border-b border-[#EFEAE0] pb-3">
        <span className="text-sm font-bold text-[#1E2220]">
          DNS Authentication &amp; Alignment Controls
        </span>
        <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#0E6B53]">
          <CheckCircle2 className="h-3.5 w-3.5" /> Fail-Closed Signing
        </span>
      </div>
      <div className="space-y-2.5">
        {checks.map((c) => (
          <div
            key={c.name}
            className="rounded-lg border border-[#E7E2D8] bg-[#FAF8F4] p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#1E2220]">{c.name}</span>
              <code className="rounded border border-[#E2DDD0] bg-white px-2 py-0.5 font-mono text-[11px] text-[#0E6B53]">
                {c.record}
              </code>
            </div>
            <p className="mt-1 text-[#4A524D]">{c.behavior}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
