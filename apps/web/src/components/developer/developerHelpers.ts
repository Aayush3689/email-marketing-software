import type {
  ActivityDisplayStatus,
  ApiKeyScope,
  ApiKeySummary,
  CredentialEnvironment,
  SmtpConnectionConfigInfo,
  SmtpCredentialSummary,
} from '@mail/shared-types';

export interface ScopeMeta {
  scope: ApiKeyScope;
  label: string;
  description: string;
  risk: 'write' | 'read' | 'admin';
}

export const API_SCOPE_META: readonly ScopeMeta[] = [
  {
    scope: 'emails:send',
    label: 'Send transactional emails',
    description: 'Allows POST /v1/emails (attachments, idempotency keys, verified domain & sender identity checks).',
    risk: 'write',
  },
  {
    scope: 'campaigns:send',
    label: 'Send marketing campaigns',
    description: 'Allows reading, creating, and dispatching marketing broadcasts via /v1/campaigns endpoints.',
    risk: 'write',
  },
  {
    scope: 'activity:read',
    label: 'Read email activity',
    description: 'Allows GET /v1/developer/overview and /v1/developer/activity/* message delivery traces.',
    risk: 'read',
  },
  {
    scope: 'analytics:read',
    label: 'Read analytics & usage',
    description: 'Allows GET /v1/analytics/*, CSV exports, and GET /v1/developer/usage credential metrics.',
    risk: 'read',
  },
  {
    scope: 'domains:read',
    label: 'Read sending domains',
    description: 'Allows GET /v1/domains and GET /v1/domains/:domainId DNS & verification status lookups.',
    risk: 'read',
  },
  {
    scope: 'webhooks:manage',
    label: 'Manage & test webhooks',
    description: 'Allows listing, creating, rotating secrets, testing, and reading logs on /v1/webhooks*.',
    risk: 'admin',
  },
] as const;

export type ApiSnippetLanguage =
  | 'curl'
  | 'node'
  | 'typescript'
  | 'python'
  | 'php'
  | 'go'
  | 'java';

export type SmtpGuideLanguage =
  | 'nodemailer'
  | 'python'
  | 'php'
  | 'java'
  | 'laravel'
  | 'generic';

export function getCredentialLifecycleStatus(
  cred: Pick<ApiKeySummary | SmtpCredentialSummary, 'revokedAt' | 'expiresAt'>,
  nowMs = Date.now()
): 'active' | 'revoked' | 'expired' {
  if (cred.revokedAt) return 'revoked';
  if (cred.expiresAt && Date.parse(cred.expiresAt) <= nowMs) return 'expired';
  return 'active';
}

export function getActivityStatusMeta(status: ActivityDisplayStatus): {
  label: string;
  tone: 'neutral' | 'brand' | 'success' | 'warning' | 'danger';
  hint: string;
} {
  switch (status) {
    case 'remote_accepted':
      return {
        label: 'Remote Server Accepted (250 OK)',
        tone: 'success',
        hint: 'Recipient MX accepted DATA with SMTP 250 OK. Note: remote SMTP acceptance confirms server handoff, not inbox vs spam folder placement.',
      };
    case 'accepted_mta':
      return {
        label: 'Accepted by MTA',
        tone: 'brand',
        hint: 'FastConnect signed/validated the message and queued it into the Rust outbound delivery pipeline.',
      };
    case 'processing':
      return {
        label: 'Delivering',
        tone: 'brand',
        hint: 'Outbound MTA worker is actively connecting to the remote MX host.',
      };
    case 'deferred':
      return {
        label: 'Deferred (Retrying)',
        tone: 'warning',
        hint: 'Temporary 4xx remote response or rate deferral; outbound queue will retry with backoff.',
      };
    case 'bounced':
      return {
        label: 'Bounced (5xx)',
        tone: 'danger',
        hint: 'Permanent 5xx rejection recorded; bounce handler may auto-suppress hard bounces.',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        tone: 'danger',
        hint: 'Rejected by policy, suppression, or remote MX refusal.',
      };
    case 'failed':
      return {
        label: 'Failed / Cancelled',
        tone: 'danger',
        hint: 'Delivery cancelled or failed before remote handoff.',
      };
    case 'queued':
    default:
      return {
        label: 'Queued',
        tone: 'neutral',
        hint: 'Waiting in transactional outbound queue.',
      };
  }
}

export interface ApiQuickstartSnippetInput {
  apiBaseUrl: string;
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  domainId?: string | undefined;
  senderIdentityId?: string | undefined;
  idempotencyKey?: string | undefined;
}

export function buildApiSendSnippet(
  lang: ApiSnippetLanguage,
  input: ApiQuickstartSnippetInput
): string {
  const baseUrl = input.apiBaseUrl.replace(/\/+$/, '');
  const endpoint = `${baseUrl}/v1/emails`;
  const key = input.apiKey.trim() || 'YOUR_FASTCONNECT_API_KEY';

  const payloadObj: Record<string, unknown> = {
    from: input.from,
    to: [input.to],
    subject: input.subject,
    html: input.html,
    text: input.text,
    ...(input.domainId ? { domainId: input.domainId } : {}),
    ...(input.senderIdentityId ? { senderIdentityId: input.senderIdentityId } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  };
  const jsonPretty = JSON.stringify(payloadObj, null, 2);

  switch (lang) {
    case 'curl':
      return `curl -X POST "${endpoint}" \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '${jsonPretty}'`;

    case 'node':
      return `const response = await fetch("${endpoint}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ${key}",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(${jsonPretty}),
});

if (!response.ok) {
  const err = await response.json();
  throw new Error(err?.error?.message ?? \`HTTP \${response.status}\`);
}

// 202 Accepted: { id, status: "queued", recipientCount, deduplicated, traceId }
const result = await response.json();
console.log("Queued message ID:", result.id, "traceId:", result.traceId);`;

    case 'typescript':
      return `interface FastConnectSendResponse {
  id: string;
  status: "queued";
  recipientCount: number;
  deduplicated: boolean;
  traceId: string;
}

const response = await fetch("${endpoint}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ${key}",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(${jsonPretty}),
});

if (!response.ok) {
  const failure = (await response.json()) as { error: { code: string; message: string } };
  throw new Error(\`[\${failure.error.code}] \${failure.error.message}\`);
}

const data = (await response.json()) as FastConnectSendResponse;
console.log(data.id, data.traceId);`;

    case 'python':
      return `import requests

response = requests.post(
    "${endpoint}",
    headers={
        "Authorization": "Bearer ${key}",
        "Content-Type": "application/json",
    },
    json={
        "from": ${JSON.stringify(input.from)},
        "to": [${JSON.stringify(input.to)}],
        "subject": ${JSON.stringify(input.subject)},
        "html": ${JSON.stringify(input.html)},
        "text": ${JSON.stringify(input.text)},${input.domainId ? `\n        "domainId": ${JSON.stringify(input.domainId)},` : ''}${input.idempotencyKey ? `\n        "idempotencyKey": ${JSON.stringify(input.idempotencyKey)},` : ''}
    },
    timeout=15,
)
response.raise_for_status()
print(response.json())  # {"id": "...", "status": "queued", "traceId": "..."}`;

    case 'php':
      return `<?php
$ch = curl_init("${endpoint}");
$payload = json_encode(${jsonPretty});

curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer ${key}",
        "Content-Type: application/json",
    ],
    CURLOPT_POSTFIELDS => $payload,
]);

$body = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

echo "HTTP {$status}: {$body}\\n";`;

    case 'go':
      return `package main

import (
\t"bytes"
\t"encoding/json"
\t"fmt"
\t"io"
\t"net/http"
)

func main() {
\tpayload, _ := json.Marshal(map[string]any{
\t\t"from":    ${JSON.stringify(input.from)},
\t\t"to":      []string{${JSON.stringify(input.to)}},
\t\t"subject": ${JSON.stringify(input.subject)},
\t\t"html":    ${JSON.stringify(input.html)},
\t\t"text":    ${JSON.stringify(input.text)},
\t})
\treq, _ := http.NewRequest("POST", "${endpoint}", bytes.NewBuffer(payload))
\treq.Header.Set("Authorization", "Bearer ${key}")
\treq.Header.Set("Content-Type", "application/json")

\tresp, err := (&http.Client{}).Do(req)
\tif err != nil {
\t\tpanic(err)
\t}
\tdefer resp.Body.Close()
\tbody, _ := io.ReadAll(resp.Body)
\tfmt.Println(resp.StatusCode, string(body))
}`;

    case 'java':
      return `import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

var json = ${JSON.stringify(jsonPretty)};

var client = HttpClient.newHttpClient();
var request = HttpRequest.newBuilder()
    .uri(URI.create("${endpoint}"))
    .header("Authorization", "Bearer ${key}")
    .header("Content-Type", "application/json")
    .POST(HttpRequest.BodyPublishers.ofString(json))
    .build();

var response = client.send(request, HttpResponse.BodyHandlers.ofString());
System.out.println(response.statusCode() + " " + response.body());`;
  }
}

export function buildSmtpClientSnippet(
  lang: SmtpGuideLanguage,
  cfg: SmtpConnectionConfigInfo,
  options: {
    username: string;
    password?: string | undefined;
    encryption: 'starttls' | 'tls';
    fromEmail: string;
    toEmail: string;
  }
): string {
  const port = options.encryption === 'tls' ? cfg.implicitTlsPort : cfg.starttlsPort;
  const secure = options.encryption === 'tls';
  const username = options.username || 'YOUR_SMTP_USERNAME';
  const password = options.password?.trim() || 'YOUR_SMTP_PASSWORD';

  switch (lang) {
    case 'nodemailer':
      return `import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: ${JSON.stringify(cfg.host)},
  port: ${port},
  secure: ${secure ? 'true' : 'false'}, // ${secure ? 'Implicit TLS on port ' + port : 'STARTTLS upgrade on port ' + port}
  requireTLS: true,
  auth: {
    user: ${JSON.stringify(username)},
    pass: ${JSON.stringify(password)},
  },
});

const info = await transporter.sendMail({
  from: ${JSON.stringify(options.fromEmail)},
  to: ${JSON.stringify(options.toEmail)},
  subject: "Hello via FastConnect SMTP",
  text: "Sent securely over FastConnect SMTP submission.",
  html: "<p>Sent securely over <strong>FastConnect SMTP</strong>.</p>",
});

console.log("Accepted message ID:", info.messageId);`;

    case 'python':
      return secure
        ? `import smtplib
from email.message import EmailMessage

msg = EmailMessage()
msg["From"] = ${JSON.stringify(options.fromEmail)}
msg["To"] = ${JSON.stringify(options.toEmail)}
msg["Subject"] = "Hello via FastConnect SMTP"
msg.set_content("Sent via FastConnect Implicit TLS SMTP.")

with smtplib.SMTP_SSL(${JSON.stringify(cfg.host)}, ${port}, timeout=15) as server:
    server.login(${JSON.stringify(username)}, ${JSON.stringify(password)})
    server.send_message(msg)`
        : `import smtplib
from email.message import EmailMessage

msg = EmailMessage()
msg["From"] = ${JSON.stringify(options.fromEmail)}
msg["To"] = ${JSON.stringify(options.toEmail)}
msg["Subject"] = "Hello via FastConnect SMTP"
msg.set_content("Sent via FastConnect STARTTLS SMTP.")

with smtplib.SMTP(${JSON.stringify(cfg.host)}, ${port}, timeout=15) as server:
    server.ehlo()
    server.starttls()
    server.ehlo()
    server.login(${JSON.stringify(username)}, ${JSON.stringify(password)})
    server.send_message(msg)`;

    case 'php':
      return `<?php
use PHPMailer\\PHPMailer\\PHPMailer;

$mail = new PHPMailer(true);
$mail->isSMTP();
$mail->Host       = ${JSON.stringify(cfg.host)};
$mail->SMTPAuth   = true;
$mail->Username   = ${JSON.stringify(username)};
$mail->Password   = ${JSON.stringify(password)};
$mail->SMTPSecure = ${secure ? 'PHPMailer::ENCRYPTION_SMTPS' : 'PHPMailer::ENCRYPTION_STARTTLS'};
$mail->Port       = ${port};

$mail->setFrom(${JSON.stringify(options.fromEmail)});
$mail->addAddress(${JSON.stringify(options.toEmail)});
$mail->Subject = 'Hello via FastConnect SMTP';
$mail->Body    = 'Sent securely over FastConnect SMTP.';
$mail->send();`;

    case 'java':
      return `Properties props = new Properties();
props.put("mail.smtp.auth", "true");
props.put("mail.smtp.host", ${JSON.stringify(cfg.host)});
props.put("mail.smtp.port", "${port}");
${
  secure
    ? `props.put("mail.smtp.ssl.enable", "true");`
    : `props.put("mail.smtp.starttls.enable", "true");\nprops.put("mail.smtp.starttls.required", "true");`
}

Session session = Session.getInstance(props, new Authenticator() {
    protected PasswordAuthentication getPasswordAuthentication() {
        return new PasswordAuthentication(${JSON.stringify(username)}, ${JSON.stringify(password)});
    }
});`;

    case 'laravel':
      return `MAIL_MAILER=smtp
MAIL_HOST=${cfg.host}
MAIL_PORT=${port}
MAIL_USERNAME=${username}
MAIL_PASSWORD=${password}
MAIL_ENCRYPTION=${secure ? 'ssl' : 'tls'}
MAIL_FROM_ADDRESS=${options.fromEmail}`;

    case 'generic':
      return `SMTP Server / Host: ${cfg.host}
Port: ${port} (${secure ? 'Implicit TLS / SMTPS' : 'STARTTLS'})
Authentication: Required (${cfg.authMethods.join(', ')})
TLS Required: ${cfg.tlsRequired ? 'Yes' : 'Optional'}
Username: ${username}
Password: ${password}
Allowed From Address: ${options.fromEmail}`;
  }
}

export function formatShortRelativeTime(isoString: string | null): string {
  if (!isoString) return 'Never';
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60 && diffSec >= -60) return 'Just now';
  if (diffSec > 0) {
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }
  const aheadSec = Math.abs(diffSec);
  if (aheadSec < 3600) return `In ${Math.ceil(aheadSec / 60)}m`;
  if (aheadSec < 86400) return `In ${Math.ceil(aheadSec / 3600)}h`;
  return `In ${Math.ceil(aheadSec / 86400)}d`;
}

export function formatEnvironmentLabel(env: CredentialEnvironment | null): string {
  return env === 'test' ? 'Test' : 'Production';
}
