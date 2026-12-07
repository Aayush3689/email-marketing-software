import { BookOpen, Check, Copy, Server, Terminal } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SeoHead } from '../components/SeoHead.js';
import { getRegisterUrl } from '../config/siteConfig.js';

export type DocsSectionKey =
  | 'quickstart'
  | 'api'
  | 'smtp'
  | 'integrations'
  | 'api-reference'
  | 'webhooks';

const REST_EXAMPLES = {
  curl: `curl -X POST "https://api.fastconnect.in/v1/emails" \\
  -H "Authorization: Bearer mk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "noreply@yourdomain.com",
    "to": ["user@example.net"],
    "subject": "Welcome to FastConnect",
    "html": "<h1>Welcome</h1><p>Sent via FastConnect REST API.</p>",
    "text": "Welcome - Sent via FastConnect REST API.",
    "idempotencyKey": "signup-user-42"
  }'`,
  node: `const res = await fetch("https://api.fastconnect.in/v1/emails", {
  method: "POST",
  headers: {
    "Authorization": "Bearer mk_live_your_api_key",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    from: "noreply@yourdomain.com",
    to: ["user@example.net"],
    subject: "Welcome to FastConnect",
    html: "<h1>Welcome</h1><p>Sent via FastConnect REST API.</p>",
    text: "Welcome - Sent via FastConnect REST API.",
    idempotencyKey: "signup-user-42",
  }),
});
const data = await res.json();
console.log(data.id, data.traceId);`,
  typescript: `interface SendEmailResult {
  id: string;
  status: "queued";
  recipientCount: number;
  deduplicated: boolean;
  traceId: string;
}

const res = await fetch("https://api.fastconnect.in/v1/emails", {
  method: "POST",
  headers: {
    Authorization: "Bearer mk_live_your_api_key",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    from: "noreply@yourdomain.com",
    to: ["user@example.net"],
    subject: "Welcome",
    html: "<h1>Welcome</h1>",
    text: "Welcome",
  }),
});
const result = (await res.json()) as SendEmailResult;`,
  python: `import requests

r = requests.post(
    "https://api.fastconnect.in/v1/emails",
    headers={
        "Authorization": "Bearer mk_live_your_api_key",
        "Content-Type": "application/json",
    },
    json={
        "from": "noreply@yourdomain.com",
        "to": ["user@example.net"],
        "subject": "Welcome to FastConnect",
        "html": "<h1>Welcome</h1>",
        "text": "Welcome",
        "idempotencyKey": "signup-user-42",
    },
    timeout=15,
)
r.raise_for_status()
print(r.json())`,
  php: `<?php
$ch = curl_init("https://api.fastconnect.in/v1/emails");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer mk_live_your_api_key",
        "Content-Type: application/json",
    ],
    CURLOPT_POSTFIELDS => json_encode([
        "from" => "noreply@yourdomain.com",
        "to" => ["user@example.net"],
        "subject" => "Welcome to FastConnect",
        "html" => "<h1>Welcome</h1>",
        "text" => "Welcome",
    ]),
]);
$response = curl_exec($ch);
curl_close($ch);`,
  go: `payload, _ := json.Marshal(map[string]any{
    "from":    "noreply@yourdomain.com",
    "to":      []string{"user@example.net"},
    "subject": "Welcome to FastConnect",
    "html":    "<h1>Welcome</h1>",
    "text":    "Welcome",
})
req, _ := http.NewRequest("POST", "https://api.fastconnect.in/v1/emails", bytes.NewBuffer(payload))
req.Header.Set("Authorization", "Bearer mk_live_your_api_key")
req.Header.Set("Content-Type", "application/json")
resp, _ := (&http.Client{}).Do(req)`,
  java: `var client = HttpClient.newHttpClient();
var request = HttpRequest.newBuilder()
    .uri(URI.create("https://api.fastconnect.in/v1/emails"))
    .header("Authorization", "Bearer mk_live_your_api_key")
    .header("Content-Type", "application/json")
    .POST(HttpRequest.BodyPublishers.ofString(jsonPayload))
    .build();
var response = client.send(request, HttpResponse.BodyHandlers.ofString());`,
} as const;

const SMTP_EXAMPLES = {
  nodemailer: `import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: "mx1.fastconnect.in",
  port: 587,
  secure: false, // STARTTLS upgrade before AUTH PLAIN/LOGIN
  requireTLS: true,
  auth: {
    user: "smtp_your_username",
    pass: "your_smtp_password",
  },
});`,
  python: `import smtplib
from email.message import EmailMessage

msg = EmailMessage()
msg["From"] = "noreply@yourdomain.com"
msg["To"] = "user@example.net"
msg["Subject"] = "SMTP Test"
msg.set_content("Sent via FastConnect SMTP relay.")

with smtplib.SMTP("mx1.fastconnect.in", 587, timeout=15) as server:
    server.ehlo()
    server.starttls()
    server.ehlo()
    server.login("smtp_your_username", "your_smtp_password")
    server.send_message(msg)`,
  laravel: `MAIL_MAILER=smtp
MAIL_HOST=mx1.fastconnect.in
MAIL_PORT=587
MAIL_USERNAME=smtp_your_username
MAIL_PASSWORD=your_smtp_password
MAIL_ENCRYPTION=tls
MAIL_FROM_ADDRESS=noreply@yourdomain.com`,
  phpmailer: `$mail->isSMTP();
$mail->Host       = 'mx1.fastconnect.in';
$mail->SMTPAuth   = true;
$mail->Username   = 'smtp_your_username';
$mail->Password   = 'your_smtp_password';
$mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
$mail->Port       = 587;`,
} as const;

const DOC_NAV: ReadonlyArray<{ key: DocsSectionKey; label: string; to: string }> = [
  { key: 'quickstart', label: 'Quickstart', to: '/docs/quickstart' },
  { key: 'api', label: 'Email API Guide', to: '/docs/api' },
  { key: 'smtp', label: 'SMTP Setup Guide', to: '/docs/smtp' },
  { key: 'integrations', label: 'SDKs & Languages', to: '/docs/integrations' },
  { key: 'api-reference', label: 'v1 API Reference', to: '/docs/api-reference' },
  { key: 'webhooks', label: 'Webhooks & HMAC', to: '/docs/webhooks' },
];

export function DocsPage({ section }: { section: DocsSectionKey }) {
  const [apiLang, setApiLang] = useState<keyof typeof REST_EXAMPLES>('curl');
  const [smtpLang, setSmtpLang] = useState<keyof typeof SMTP_EXAMPLES>('nodemailer');
  const [copied, setCopied] = useState(false);

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <SeoHead
        title={`Developers — ${DOC_NAV.find((d) => d.key === section)?.label ?? 'Documentation'}`}
        description="Official FastConnect developer documentation for POST /v1/emails, SMTP relay on ports 587 and 465, scoped API keys, idempotency, attachments and webhooks."
        canonicalPath={`/docs/${section}`}
      />

      <div className="border-b border-[#E7E1D3] bg-[#F4EFE2]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-10 sm:px-6 lg:px-8">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0E6B53]">
              <BookOpen className="h-3.5 w-3.5" /> FastConnect Developer Documentation
            </div>
            <h1 className="mt-2 font-display text-2xl font-extrabold text-[#1E2220] sm:text-4xl">
              {DOC_NAV.find((d) => d.key === section)?.label ?? 'Documentation'}
            </h1>
          </div>
          <a
            href={getRegisterUrl()}
            className="inline-flex items-center rounded-md bg-[#0E6B53] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0A5340]"
          >
            Open Developer Center in App
          </a>
        </div>
      </div>

      <div className="bg-[#FAF8F4] py-10">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-[220px_1fr] lg:px-8">
          <aside className="min-w-0">
            <nav aria-label="Documentation sections" className="flex flex-row gap-1 overflow-x-auto pb-1 lg:flex-col lg:pb-0">
              {DOC_NAV.map((item) => (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    section === item.key
                      ? 'bg-[#0E6B53] text-white shadow-xs'
                      : 'text-[#4A524D] hover:bg-white hover:text-[#1E2220]'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </aside>

          <article className="min-w-0 space-y-8 rounded-2xl border border-[#E5E0D5] bg-white p-4 text-sm text-[#4A524D] shadow-xs sm:p-8">
          {section === 'quickstart' && (
            <>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-slate-950">Send Your First Email in 4 Steps</h2>
                <p>
                  Every sending domain must verify ownership before FastConnect accepts API requests, SMTP sessions, or campaign broadcasts.
                </p>
              </div>
              <ol className="space-y-3 text-xs sm:text-sm">
                <li className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <strong>1. Sign up &amp; register your domain:</strong> Create your organization workspace at{' '}
                  <span className="font-mono">app.fastconnect.in/register</span>, add your domain under Domains &amp; DNS, and publish the TXT records (<code className="font-mono">_mailplat-verify</code>, SPF, DKIM, DMARC).
                </li>
                <li className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <strong>2. Issue a scoped credential:</strong> In Developer Center, generate a least-privilege API key (<code className="font-mono">emails:send</code>) or domain-scoped SMTP credential. Secrets are shown only once.
                </li>
                <li className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <strong>3. Send via REST API or SMTP Relay:</strong> Use the interactive Quickstart Wizard in the console or call{' '}
                  <code className="font-mono">POST https://api.fastconnect.in/v1/emails</code>.
                </li>
                <li className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <strong>4. Inspect message activity &amp; webhook events:</strong> Track MTA acceptance, remote MX <code className="font-mono">250 OK</code> responses, deferrals and bounce suppressions.
                </li>
              </ol>
            </>
          )}

          {(section === 'api' || section === 'quickstart' || section === 'integrations') && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[#111816]">
                  <Terminal className="h-4 w-4 text-[#0E6B53]" />
                  REST API Examples (POST /v1/emails)
                </h2>
                <button
                  type="button"
                  onClick={() => void handleCopy(REST_EXAMPLES[apiLang])}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#111816]/15 px-2.5 py-1 text-xs font-medium text-[#111816] hover:bg-[#F7F4EC] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy snippet'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1 border-b border-[#111816]/10 pb-2 text-xs">
                {(Object.keys(REST_EXAMPLES) as Array<keyof typeof REST_EXAMPLES>).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setApiLang(lang)}
                    className={`rounded-md px-2.5 py-1 font-medium capitalize cursor-pointer ${
                      apiLang === lang
                        ? 'bg-[#0E6B53] text-white'
                        : 'text-[#4A5551] hover:bg-[#F7F4EC]'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>

              <pre className="overflow-x-auto rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-4 font-mono text-xs leading-relaxed text-[#22252A]">
                <code>{REST_EXAMPLES[apiLang]}</code>
              </pre>
            </div>
          )}

          {(section === 'smtp' || section === 'integrations') && (
            <div className="space-y-4">
              <h2 className="flex items-center gap-2 text-lg font-bold text-[#111816]">
                <Server className="h-4 w-4 text-[#0E6B53]" />
                SMTP Relay Configuration (mx1.fastconnect.in)
              </h2>
              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg border border-[#111816]/10 bg-[#FAF8F4] p-3">
                  <div className="text-[#5C6662]">Host</div>
                  <div className="font-mono font-semibold text-[#111816]">mx1.fastconnect.in</div>
                </div>
                <div className="rounded-lg border border-[#111816]/10 bg-[#FAF8F4] p-3">
                  <div className="text-[#5C6662]">Recommended Port</div>
                  <div className="font-mono font-semibold text-[#111816]">587 (STARTTLS)</div>
                </div>
                <div className="rounded-lg border border-[#111816]/10 bg-[#FAF8F4] p-3">
                  <div className="text-[#5C6662]">Implicit TLS Port</div>
                  <div className="font-mono font-semibold text-[#111816]">465 (SMTPS / SSL)</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1 border-b border-[#111816]/10 pb-2 text-xs">
                {(Object.keys(SMTP_EXAMPLES) as Array<keyof typeof SMTP_EXAMPLES>).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setSmtpLang(lang)}
                    className={`rounded-md px-2.5 py-1 font-medium capitalize cursor-pointer ${
                      smtpLang === lang
                        ? 'bg-[#0E6B53] text-white'
                        : 'text-[#4A5551] hover:bg-[#F7F4EC]'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>

              <pre className="overflow-x-auto rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-4 font-mono text-xs leading-relaxed text-[#22252A]">
                <code>{SMTP_EXAMPLES[smtpLang]}</code>
              </pre>
            </div>
          )}

          {(section === 'api-reference' || section === 'api') && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-[#1E2220]">Canonical v1 Endpoints &amp; Error Codes</h2>
              {/* Stacked endpoint cards for narrow phones (< md) */}
              <div className="space-y-2.5 md:hidden">
                {[
                  { ep: 'POST /v1/emails', scope: 'emails:send', desc: 'Submit transactional message with attachments & idempotency' },
                  { ep: 'GET /v1/domains', scope: 'domains:read', desc: 'List domains & verification/DNS health summary' },
                  { ep: 'GET /v1/developer/overview', scope: 'activity:read', desc: 'Overview metrics, active credentials & quotas' },
                  { ep: 'GET /v1/developer/activity', scope: 'activity:read', desc: 'Filterable message delivery logs & SMTP status' },
                  { ep: 'GET /v1/developer/usage', scope: 'analytics:read', desc: 'API 2xx/4xx/5xx & SMTP auth/session metrics' },
                  { ep: 'POST /v1/webhooks/:id/test', scope: 'webhooks:manage', desc: 'Dispatch signed synthetic webhook test payload' },
                ].map((row) => (
                  <div key={row.ep} className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] p-3 text-xs">
                    <div className="font-mono font-semibold text-[#1E2220] break-all">{row.ep}</div>
                    <div className="mt-1 font-mono text-[11px] text-[#0E6B53]">Scope: {row.scope}</div>
                    <p className="mt-1 text-[#4A524D]">{row.desc}</p>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-lg border border-[#E5E0D5] md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E0D5] bg-[#FAF8F4] text-[#5C6460]">
                      <th className="py-2.5 px-3">Method &amp; Path</th>
                      <th className="py-2.5 px-3">Required Scope</th>
                      <th className="py-2.5 px-3">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEAE0] font-mono text-[11px]">
                    <tr><td className="py-2 px-3">POST /v1/emails</td><td className="py-2 px-3">emails:send</td><td className="py-2 px-3 font-sans text-xs">Submit transactional message with attachments &amp; idempotency</td></tr>
                    <tr><td className="py-2 px-3">GET /v1/domains</td><td className="py-2 px-3">domains:read</td><td className="py-2 px-3 font-sans text-xs">List domains &amp; verification/DNS health summary</td></tr>
                    <tr><td className="py-2 px-3">GET /v1/developer/overview</td><td className="py-2 px-3">activity:read</td><td className="py-2 px-3 font-sans text-xs">Overview metrics, active credentials &amp; quotas</td></tr>
                    <tr><td className="py-2 px-3">GET /v1/developer/activity</td><td className="py-2 px-3">activity:read</td><td className="py-2 px-3 font-sans text-xs">Filterable message delivery logs &amp; SMTP status</td></tr>
                    <tr><td className="py-2 px-3">GET /v1/developer/usage</td><td className="py-2 px-3">analytics:read</td><td className="py-2 px-3 font-sans text-xs">API 2xx/4xx/5xx &amp; SMTP auth/session metrics</td></tr>
                    <tr><td className="py-2 px-3">POST /v1/webhooks/:id/test</td><td className="py-2 px-3">webhooks:manage</td><td className="py-2 px-3 font-sans text-xs">Dispatch signed synthetic webhook test payload</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs space-y-1">
                <div><strong>Error Envelope:</strong> <code className="font-mono">{`{ error: { code, message, details?, requestId } }`}</code></div>
                <div><strong>401:</strong> UNAUTHORIZED, INVALID_API_KEY, API_KEY_EXPIRED</div>
                <div><strong>403:</strong> INSUFFICIENT_SCOPE, IP_NOT_ALLOWED, DOMAIN_NOT_ALLOWED_FOR_KEY, DOMAIN_UNVERIFIED</div>
                <div><strong>422 / 429:</strong> ALL_RECIPIENTS_SUPPRESSED, RATE_LIMIT_EXCEEDED, DAILY_QUOTA_EXCEEDED</div>
              </div>
            </div>
          )}

          {section === 'webhooks' && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-950">Signed Webhook Verification</h2>
              <p>
                FastConnect signs every webhook payload with your endpoint secret (<code className="font-mono">whsec_...</code>) using HMAC-SHA256 over{' '}
                <code className="font-mono">${'{timestamp}'}.${'{rawBody}'}</code> inside the <code className="font-mono">X-MailForge-Signature</code> header.
              </p>
              <pre className="overflow-x-auto rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-4 font-mono text-xs leading-relaxed text-[#22252A]">
                <code>{`// Header: X-MailForge-Signature: t=1765000000,v1=9a8b...
import { createHmac, timingSafeEqual } from 'node:crypto';

const parts = Object.fromEntries(header.split(',').map((s) => s.split('=')));
const expected = createHmac('sha256', signingSecret)
  .update(\`\${parts.t}.\${rawBody}\`)
  .digest('hex');
const valid = timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));`}</code>
              </pre>
            </div>
          )}
          </article>
        </div>
      </div>
    </>
  );
}
