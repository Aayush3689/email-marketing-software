import type { ApiKeySummary } from '@mail/shared-types';
import { AppTabs } from '@mail/ui';
import { useQuery } from '@tanstack/react-query';
import { Activity, BookOpen, KeyRound, Server } from 'lucide-react';
import { useState } from 'react';
import { ApiKeysPanel } from '../components/developer/ApiKeysPanel.js';
import { DeveloperOverviewBanner } from '../components/developer/DeveloperOverviewBanner.js';
import { EmailActivitySection } from '../components/developer/EmailActivitySection.js';
import { QuickstartDocsSection } from '../components/developer/QuickstartDocsSection.js';
import { SmtpRelayPanel } from '../components/developer/SmtpRelayPanel.js';
import { api } from '../lib/api.js';

type DeveloperTab = 'api-keys' | 'smtp' | 'quickstart' | 'activity';

export function CredentialsView() {
  const [activeTab, setActiveTab] = useState<DeveloperTab>('api-keys');
  // Freshly revealed API key secret kept strictly in component memory for Quickstart Wizard convenience
  const [quickstartKey, setQuickstartKey] = useState<{
    secret: string;
    meta: ApiKeySummary;
  } | null>(null);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['developer-overview'],
    queryFn: () => api.getDeveloperOverview(),
  });
  const keysQuery = useQuery({
    queryKey: ['api-keys'],
    queryFn: () => api.listApiKeys(),
  });
  const smtpQuery = useQuery({
    queryKey: ['smtp-credentials'],
    queryFn: () => api.listSmtpCredentials(),
  });
  const domainsQuery = useQuery({
    queryKey: ['domains'],
    queryFn: () => api.listDomains(),
  });
  const identitiesQuery = useQuery({
    queryKey: ['sender-identities'],
    queryFn: () => api.listSenderIdentities(),
  });

  const overview = overviewQuery.data?.overview;
  const apiKeys = keysQuery.data?.apiKeys ?? [];
  const smtpCredentials = smtpQuery.data?.credentials ?? [];
  const smtpConfig = smtpQuery.data?.connectionInfo ?? overview?.smtpConfig;
  const domains = domainsQuery.data?.domains ?? [];
  const senderIdentities = identitiesQuery.data?.senderIdentities ?? [];
  const apiBaseUrl =
    overview?.apiBaseUrl ??
    (typeof window !== 'undefined' ? window.location.origin : 'https://api.fastconnect.in');

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--color-text)]">
          Developer Integration Center
        </h2>
        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
          Connect your applications to FastConnect using our REST API or SMTP relay. Create credentials, follow setup guides and monitor your email delivery.
        </p>
      </div>

      <DeveloperOverviewBanner
        overview={overview}
        isLoading={overviewQuery.isLoading}
        onSelectSection={(tab) => setActiveTab(tab)}
      />

      <AppTabs.Root
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as DeveloperTab)}
      >
        <AppTabs.List className="flex flex-wrap gap-1 border-b border-[var(--color-border)] pb-2">
          <AppTabs.Tab
            value="api-keys"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'api-keys'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            API Keys
            <span className="rounded bg-black/15 px-1.5 py-0.2 text-[10px]">
              {apiKeys.filter((k) => !k.revokedAt).length}
            </span>
          </AppTabs.Tab>

          <AppTabs.Tab
            value="smtp"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'smtp'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            SMTP Relay
            <span className="rounded bg-black/15 px-1.5 py-0.2 text-[10px]">
              {smtpCredentials.filter((c) => !c.revokedAt).length}
            </span>
          </AppTabs.Tab>

          <AppTabs.Tab
            value="quickstart"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'quickstart'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Quickstart &amp; Documentation
          </AppTabs.Tab>

          <AppTabs.Tab
            value="activity"
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === 'activity'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-fg)]'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Email Activity
          </AppTabs.Tab>
        </AppTabs.List>

        <div className="mt-4">
          <AppTabs.Panel value="api-keys">
            <ApiKeysPanel
              apiKeys={apiKeys}
              domains={domains}
              isLoading={keysQuery.isLoading}
              onUseSecretInQuickstart={(secret, meta) => {
                setQuickstartKey({ secret, meta });
                setActiveTab('quickstart');
              }}
            />
          </AppTabs.Panel>

          <AppTabs.Panel value="smtp">
            <SmtpRelayPanel
              credentials={smtpCredentials}
              connectionInfo={smtpConfig}
              domains={domains}
              isLoading={smtpQuery.isLoading}
            />
          </AppTabs.Panel>

          <AppTabs.Panel value="quickstart">
            <QuickstartDocsSection
              apiBaseUrl={apiBaseUrl}
              domains={domains}
              senderIdentities={senderIdentities}
              apiKeys={apiKeys}
              preselectedApiKeySecret={quickstartKey?.secret}
              preselectedApiKeyId={quickstartKey?.meta.id}
              onInspectMessageTrace={(msgId) => {
                setFocusMessageId(msgId);
                setActiveTab('activity');
              }}
            />
          </AppTabs.Panel>

          <AppTabs.Panel value="activity">
            <EmailActivitySection
              domains={domains}
              apiKeys={apiKeys}
              smtpCredentials={smtpCredentials}
              focusMessageId={focusMessageId}
              onClearFocusMessageId={() => setFocusMessageId(null)}
            />
          </AppTabs.Panel>
        </div>
      </AppTabs.Root>
    </div>
  );
}
