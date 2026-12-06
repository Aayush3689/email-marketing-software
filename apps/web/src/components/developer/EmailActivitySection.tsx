import type {
  ActivityDisplayStatus,
  ApiKeySummary,
  CredentialEnvironment,
  EmailEventType,
  MessageSourceType,
  SmtpCredentialSummary,
} from '@mail/shared-types';
import { AppDialog, Badge, Button, Card, EmptyState, Input } from '@mail/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FlaskConical,
  Info,
  RefreshCw,
  Search,
  Webhook,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api, type DomainItem } from '../../lib/api.js';
import {
  formatShortRelativeTime,
  getActivityStatusMeta,
} from './developerHelpers.js';

export function EmailActivitySection({
  domains,
  apiKeys,
  smtpCredentials,
  focusMessageId,
  onClearFocusMessageId,
}: {
  domains: DomainItem[];
  apiKeys: ApiKeySummary[];
  smtpCredentials: SmtpCredentialSummary[];
  focusMessageId?: string | null | undefined;
  onClearFocusMessageId?: () => void;
}) {
  const queryClient = useQueryClient();

  // Activity Log Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ActivityDisplayStatus | ''>('');
  const [envFilter, setEnvFilter] = useState<CredentialEnvironment | ''>('');
  const [sourceFilter, setSourceFilter] = useState<MessageSourceType | ''>('');
  const [domainFilter, setDomainFilter] = useState('');
  const [apiKeyFilter, setApiKeyFilter] = useState('');
  const [smtpFilter, setSmtpFilter] = useState('');
  const [page, setPage] = useState(1);

  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [usageRange, setUsageRange] = useState<'1h' | '24h' | '7d' | '30d'>('24h');
  const [testWebhookEvent, setTestWebhookEvent] = useState<EmailEventType>('delivered');

  useEffect(() => {
    if (focusMessageId) {
      setSelectedMessageId(focusMessageId);
      onClearFocusMessageId?.();
    }
  }, [focusMessageId, onClearFocusMessageId]);

  const activityQuery = useQuery({
    queryKey: [
      'developer-activity',
      search,
      statusFilter,
      envFilter,
      sourceFilter,
      domainFilter,
      apiKeyFilter,
      smtpFilter,
      page,
    ],
    queryFn: () =>
      api.listDeveloperActivity({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(envFilter ? { environment: envFilter } : {}),
        ...(sourceFilter ? { sourceType: sourceFilter } : {}),
        ...(domainFilter ? { domainId: domainFilter } : {}),
        ...(apiKeyFilter ? { apiKeyId: apiKeyFilter } : {}),
        ...(smtpFilter ? { smtpCredentialId: smtpFilter } : {}),
        page,
        pageSize: 20,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['developer-activity-detail', selectedMessageId],
    queryFn: () => api.getDeveloperActivityDetail(selectedMessageId!),
    enabled: Boolean(selectedMessageId),
  });

  const usageQuery = useQuery({
    queryKey: ['developer-usage', usageRange],
    queryFn: () => api.getDeveloperUsage({ range: usageRange }),
  });

  const webhooksQuery = useQuery({
    queryKey: ['webhooks'],
    queryFn: () => api.listWebhooks(),
  });

  const testWebhookMutation = useMutation({
    mutationFn: (webhookId: string) => api.testWebhook(webhookId, testWebhookEvent),
    onSuccess: async (res) => {
      if (res.delivered) {
        toast.success(`Test webhook (${res.eventType}) delivered with HTTP ${res.httpStatus}`);
      } else {
        toast.error(res.errorMessage ?? `Test webhook failed (${res.httpStatus ?? 'network error'})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['webhook-deliveries'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Webhook test failed'),
  });

  const activity = activityQuery.data;
  const usage = usageQuery.data?.usage;
  const webhooks = webhooksQuery.data?.webhooks ?? [];
  const detail = detailQuery.data?.detail;

  return (
    <div className="space-y-5">
      {/* 1. Email Activity & Delivery Trace Table */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text)]">
              Email Activity &amp; Delivery Traces
            </h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Every message queued through REST API or SMTP Relay with real MTA delivery attempts and SMTP codes.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void activityQuery.refetch()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${activityQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        {/* Filters */}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--color-text-muted)]" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search recipient, sender, subject, or message ID"
              className="pl-8"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as ActivityDisplayStatus | '');
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
          >
            <option value="">All Statuses</option>
            <option value="queued">Queued</option>
            <option value="accepted_mta">Accepted by MTA</option>
            <option value="processing">Delivering</option>
            <option value="remote_accepted">Remote Accepted (250 OK)</option>
            <option value="deferred">Deferred</option>
            <option value="bounced">Bounced (5xx)</option>
            <option value="rejected">Rejected</option>
          </select>

          <select
            value={domainFilter}
            onChange={(e) => {
              setDomainFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
          >
            <option value="">All Domains</option>
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.domainName}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value as MessageSourceType | '');
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
          >
            <option value="">All Channels</option>
            <option value="api">REST API</option>
            <option value="smtp">SMTP Relay</option>
            <option value="campaign">Campaign</option>
            <option value="webmail">Webmail</option>
          </select>

          <select
            value={envFilter}
            onChange={(e) => {
              setEnvFilter(e.target.value as CredentialEnvironment | '');
              setPage(1);
            }}
            className="h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs text-[var(--color-text)]"
          >
            <option value="">All Environments</option>
            <option value="production">Production</option>
            <option value="test">Test</option>
          </select>
        </div>

        {(apiKeys.length > 0 || smtpCredentials.length > 0) && (
          <div className="flex flex-wrap gap-2 text-xs">
            {apiKeys.length > 0 && (
              <select
                value={apiKeyFilter}
                onChange={(e) => {
                  setApiKeyFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
              >
                <option value="">Filter by API Key</option>
                {apiKeys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} ({k.keyPrefix}...)
                  </option>
                ))}
              </select>
            )}
            {smtpCredentials.length > 0 && (
              <select
                value={smtpFilter}
                onChange={(e) => {
                  setSmtpFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
              >
                <option value="">Filter by SMTP Credential</option>
                {smtpCredentials.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || c.username} ({c.username})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {activityQuery.isLoading ? (
          <div className="py-12 text-center text-xs text-[var(--color-text-muted)]">
            Loading email activity...
          </div>
        ) : !activity || activity.items.length === 0 ? (
          <EmptyState
            icon={<Activity className="h-5 w-5" />}
            title="No matching email activity found"
            description="Send an email via POST /v1/emails, SMTP relay on port 587/465, or the Quickstart Wizard to see live message traces."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
                    <th className="py-2 pr-3">Recipient &amp; Subject</th>
                    <th className="py-2 px-3">Sender &amp; Credential</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">SMTP / MX</th>
                    <th className="py-2 px-3">Timestamp</th>
                    <th className="py-2 pl-3 text-right">Trace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {activity.items.map((row) => {
                    const meta = getActivityStatusMeta(row.status);
                    return (
                      <tr
                        key={`${row.messageId}:${row.recipientId}`}
                        className="hover:bg-[var(--color-surface-muted)]/50 cursor-pointer"
                        onClick={() => setSelectedMessageId(row.messageId)}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[var(--color-text)]">
                            {row.recipientEmail}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)] truncate max-w-[260px]">
                            {row.subject || '(No subject)'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-[11px] text-[var(--color-text)]">
                            {row.senderEmail}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {row.sourceType.toUpperCase()}
                            {row.apiKeyName ? ` • ${row.apiKeyName}` : ''}
                            {row.smtpCredentialName ? ` • ${row.smtpCredentialName}` : ''}
                            {row.environment ? ` • ${row.environment}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span title={meta.hint}>
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-[var(--color-text-muted)]">
                          {row.lastSmtpCode ? (
                            <span className="font-mono">
                              {row.lastSmtpCode} {row.lastEnhancedCode ?? ''}
                            </span>
                          ) : (
                            <span>—</span>
                          )}
                          {row.remoteMxHost && (
                            <div className="truncate max-w-[170px]">{row.remoteMxHost}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--color-text-muted)]">
                          {formatShortRelativeTime(row.lastEventAt)}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedMessageId(row.messageId);
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" /> Inspect
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-text-muted)]">
              <span>
                Showing page {activity.page} of {activity.totalPages} ({activity.total.toLocaleString()} total deliveries)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={activity.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={activity.page >= activity.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* 2. Credential Usage Analytics */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart2 className="h-4 w-4 text-[var(--color-brand)]" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Credential Usage Analytics
              </h3>
              <p className="text-xs text-[var(--color-text-muted)]">
                Real HTTP status counts, rate-limit hits, API submissions, and SMTP AUTH/session telemetry.
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-md border border-[var(--color-border)] p-0.5 text-xs">
            {(['1h', '24h', '7d', '30d'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setUsageRange(r)}
                className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  usageRange === r
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {usage && (
          <div className="grid gap-4 lg:grid-cols-2 text-xs">
            <div className="rounded-md border border-[var(--color-border)] p-3 space-y-2.5">
              <div className="font-semibold text-[var(--color-text)]">REST API Telemetry ({usage.range})</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-[var(--color-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--color-text-muted)]">Requests</div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    {usage.apiKeys.totals.requestsTotal.toLocaleString()}
                  </div>
                </div>
                <div className="rounded bg-[var(--color-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--color-text-muted)]">Emails Queued</div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    {usage.apiKeys.totals.emailsSubmitted.toLocaleString()}
                  </div>
                </div>
                <div className="rounded bg-[var(--color-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--color-text-muted)]">429 Rate Limits</div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    {usage.apiKeys.totals.rateLimitHits.toLocaleString()}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                2xx: {usage.apiKeys.totals.status2xx} • 4xx: {usage.apiKeys.totals.status4xx} • 5xx: {usage.apiKeys.totals.status5xx} • Avg {usage.apiKeys.totals.requestsPerMin} req/min
              </div>
            </div>

            <div className="rounded-md border border-[var(--color-border)] p-3 space-y-2.5">
              <div className="font-semibold text-[var(--color-text)]">SMTP Relay Telemetry ({usage.range})</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-[var(--color-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--color-text-muted)]">Auth Success</div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    {usage.smtp.totals.authSuccess.toLocaleString()}
                  </div>
                </div>
                <div className="rounded bg-[var(--color-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--color-text-muted)]">Auth Failures</div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    {usage.smtp.totals.authFailure.toLocaleString()}
                  </div>
                </div>
                <div className="rounded bg-[var(--color-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--color-text-muted)]">Msgs Accepted</div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    {usage.smtp.totals.messagesAccepted.toLocaleString()}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                Sessions: {usage.smtp.totals.smtpSessions} • Rate-limit hits: {usage.smtp.totals.rateLimitHits}
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* 3. Webhooks & Event Delivery Strip */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Webhook className="h-4 w-4 text-[var(--color-brand)]" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Webhook Delivery &amp; Signed Event Testing
              </h3>
              <p className="text-xs text-[var(--color-text-muted)]">
                Send synthetic HMAC-SHA256 signed test events (<code className="font-mono">X-MailForge-Signature</code>) directly to registered webhook endpoints.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={testWebhookEvent}
              onChange={(e) => setTestWebhookEvent(e.target.value as EmailEventType)}
              className="h-8 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs text-[var(--color-text)]"
            >
              <option value="delivered">delivered</option>
              <option value="bounced">bounced</option>
              <option value="deferred">deferred</option>
              <option value="complained">complained</option>
              <option value="accepted">accepted</option>
            </select>
            <Link to="/webhooks" className="text-xs font-medium text-[var(--color-brand)] hover:underline">
              Manage Webhooks →
            </Link>
          </div>
        </div>

        {webhooks.length === 0 ? (
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-3 py-2.5 text-xs text-[var(--color-text-muted)]">
            No webhook endpoints registered yet. Configure an HTTPS endpoint under{' '}
            <Link to="/webhooks" className="font-medium text-[var(--color-brand)] underline">
              Webhooks &amp; Events
            </Link>{' '}
            to test real-time event signatures.
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            {webhooks.map((wh) => (
              <div
                key={wh.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="font-mono font-medium text-[var(--color-text)] truncate">
                    {wh.url}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {wh.eventTypes.map((ev) => (
                      <Badge key={ev}>{ev}</Badge>
                    ))}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={testWebhookMutation.isPending}
                  onClick={() => testWebhookMutation.mutate(wh.id)}
                >
                  <FlaskConical className="h-3.5 w-3.5" /> Send Test Webhook
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Message Detail / Delivery Trace Dialog */}
      <AppDialog
        open={selectedMessageId !== null}
        onOpenChange={(open) => !open && setSelectedMessageId(null)}
        title="Message Delivery Trace"
        maxWidthClass="max-w-3xl"
      >
        {detailQuery.isLoading ? (
          <div className="py-10 text-center text-xs text-[var(--color-text-muted)]">
            Loading message delivery trace...
          </div>
        ) : !detail ? (
          <div className="py-8 text-center text-xs text-[var(--color-text-muted)]">
            Trace unavailable for this message.
          </div>
        ) : (
          <div className="space-y-4 max-h-[78vh] overflow-y-auto pr-1 text-xs">
            <div className="grid gap-2 sm:grid-cols-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-muted)]/50 p-3">
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Subject</div>
                <div className="font-medium text-[var(--color-text)]">
                  {detail.message.subject || '(No subject)'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Message ID &amp; Header</div>
                <div className="font-mono text-[11px] text-[var(--color-text)] break-all">
                  {detail.message.id}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Sender &amp; Envelope</div>
                <div className="font-mono text-[11px] text-[var(--color-text)]">
                  {detail.message.senderEmail} ({detail.message.sourceType.toUpperCase()})
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--color-text-muted)]">Credential Attribution</div>
                <div className="text-[var(--color-text)]">
                  {detail.message.apiKeyName
                    ? `API Key: ${detail.message.apiKeyName}`
                    : detail.message.smtpCredentialUsername
                      ? `SMTP: ${detail.message.smtpCredentialUsername}`
                      : 'Dashboard / Campaign'}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-md border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-[var(--color-text-muted)]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-brand)]" />
              <span>
                SMTP <strong>250 OK</strong> responses confirm the destination MX accepted handoff of the message. Remote server acceptance does not measure inbox vs. spam folder placement.
              </span>
            </div>

            <div>
              <h4 className="mb-1.5 font-semibold text-[var(--color-text)]">Recipients</h4>
              <div className="space-y-1.5">
                {detail.recipients.map((rcpt) => {
                  const meta = getActivityStatusMeta(rcpt.statusLabel);
                  return (
                    <div
                      key={rcpt.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] px-3 py-2"
                    >
                      <div>
                        <div className="font-medium text-[var(--color-text)]">
                          {rcpt.recipientEmail}
                        </div>
                        {rcpt.lastSmtpResponse && (
                          <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                            {rcpt.lastSmtpCode} {rcpt.lastEnhancedCode ?? ''} — {rcpt.lastSmtpResponse}
                          </div>
                        )}
                      </div>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                  );
                })}
              </div>
            </div>

            {detail.attempts.length > 0 && (
              <div>
                <h4 className="mb-1.5 font-semibold text-[var(--color-text)]">
                  MTA Delivery Attempts
                </h4>
                <div className="overflow-x-auto rounded border border-[var(--color-border)]">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]/60 text-[var(--color-text-muted)]">
                        <th className="py-1.5 px-2">#</th>
                        <th className="py-1.5 px-2">MX Host</th>
                        <th className="py-1.5 px-2">TLS</th>
                        <th className="py-1.5 px-2">Response</th>
                        <th className="py-1.5 px-2">Duration</th>
                        <th className="py-1.5 px-2">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {detail.attempts.map((a) => (
                        <tr key={a.id}>
                          <td className="py-1.5 px-2">{a.attemptNo}</td>
                          <td className="py-1.5 px-2 font-mono">{a.remoteMxHost ?? '—'}</td>
                          <td className="py-1.5 px-2">
                            {a.tlsUsed ? (a.tlsVerified ? 'TLS Verified' : 'TLS') : 'Plaintext'}
                          </td>
                          <td className="py-1.5 px-2 font-mono">
                            {a.smtpCode ?? '—'} {a.enhancedCode ?? ''} {a.smtpResponse ?? a.outcome}
                          </td>
                          <td className="py-1.5 px-2">{a.durationMs}ms</td>
                          <td className="py-1.5 px-2 text-[var(--color-text-muted)]">
                            {new Date(a.attemptedAt).toLocaleTimeString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <h4 className="mb-1.5 font-semibold text-[var(--color-text)]">Event Timeline</h4>
              {detail.events.length === 0 ? (
                <div className="text-[var(--color-text-muted)]">No delivery events logged yet.</div>
              ) : (
                <div className="space-y-1.5">
                  {detail.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] px-3 py-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <Badge>{ev.eventType}</Badge>
                        <span className="text-[var(--color-text)]">
                          {ev.detail ?? ev.recipientEmail}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--color-text-muted)]">
                        {new Date(ev.occurredAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end border-t border-[var(--color-border)] pt-3">
              <Button size="sm" onClick={() => setSelectedMessageId(null)}>
                Close Trace
              </Button>
            </div>
          </div>
        )}
      </AppDialog>
    </div>
  );
}
