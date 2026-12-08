import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  BarChart3,
  FileCode2,
  Filter,
  Info,
  ListOrdered,
  MailCheck,
  Send,
  SlidersHorizontal,
  Tag,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useWorkspaceLayout } from '../lib/workspaceLayout.js';
import { BroadcastsSection } from '../components/marketing/BroadcastsSection.js';
import {
  ImportExportWizardSection,
  SuppressionsSection,
} from '../components/marketing/ImportExportAndSuppressions.js';
import { SegmentsBuilderSection } from '../components/marketing/SegmentsBuilderSection.js';
import { SenderIdentitiesSection } from '../components/marketing/SenderIdentitiesSection.js';
import { SequencesSection } from '../components/marketing/SequencesAutomationsGrowthSections.js';
import { SubscribersSection } from '../components/marketing/SubscribersSection.js';
import {
  CustomFieldsSection,
  TagsSection,
} from '../components/marketing/TagsAndFieldsSection.js';
import {
  type SelectedBroadcastTemplatePayload,
  TemplatesStudioSection,
} from '../components/marketing/TemplatesStudioSection.js';

type AudienceTab = 'subscribers' | 'tags' | 'segments' | 'custom-fields' | 'import-export' | 'suppressions';
type MarketingTab = 'broadcasts' | 'sequences' | 'sender-identities' | 'templates' | 'analytics';

export interface CampaignsViewProps {
  mode: 'subscribers' | 'broadcasts';
}

interface KpiItem {
  label: string;
  value: string | number;
  hint: string;
}

function KpiSummaryBar({ items }: { items: KpiItem[] }) {
  return (
    <div className="grid grid-cols-2 divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
      {items.map((item) => (
        <div key={item.label} className="px-5 py-4">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-text-muted)]">
            <span className="truncate">{item.label}</span>
            <span title={item.hint} className="inline-flex shrink-0 text-[var(--color-text-muted)]/75">
              <Info className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 text-2xl font-bold tracking-tight text-[var(--color-text)]">
            {item.value}
          </div>
        </div>
      ))}
    </div>
  );
}

export function CampaignsView({ mode }: CampaignsViewProps) {
  const { fullScreen } = useWorkspaceLayout();
  const [audienceTab, setAudienceTab] = useState<AudienceTab>('subscribers');
  const [pendingTemplate, setPendingTemplate] = useState<SelectedBroadcastTemplatePayload | null>(null);
  const [openPickTemplateKey, setOpenPickTemplateKey] = useState(0);
  const [marketingTab, setMarketingTab] = useState<MarketingTab>(() => {
    try {
      const initial = sessionStorage.getItem('fastconnect_marketing_initial_tab');
      if (initial === 'sender-identities') return 'sender-identities';
    } catch {
      // ignore
    }
    return 'broadcasts';
  });

  useEffect(() => {
    try {
      if (sessionStorage.getItem('fastconnect_marketing_initial_tab')) {
        sessionStorage.removeItem('fastconnect_marketing_initial_tab');
      }
    } catch {
      // ignore
    }
  }, []);

  // Wire top-right header action buttons on /broadcasts
  useEffect(() => {
    if (mode !== 'broadcasts') return;
    const onTemplates = () => setMarketingTab('templates');
    const onNewBroadcast = () => {
      setMarketingTab('broadcasts');
      setOpenPickTemplateKey((k) => k + 1);
    };
    window.addEventListener('fc:open-templates', onTemplates);
    window.addEventListener('fc:new-broadcast', onNewBroadcast);
    return () => {
      window.removeEventListener('fc:open-templates', onTemplates);
      window.removeEventListener('fc:new-broadcast', onNewBroadcast);
    };
  }, [mode]);

  const [tagFilterShortcut, setTagFilterShortcut] = useState<string | undefined>(undefined);

  const subscribersSummary = useQuery({
    queryKey: ['subscribers', 'summary-count'],
    queryFn: () => api.listSubscribers({ pageSize: 1 }),
    enabled: mode === 'subscribers',
  });
  const activeSubscribersSummary = useQuery({
    queryKey: ['subscribers', 'summary-active-count'],
    queryFn: () => api.listSubscribers({ status: 'subscribed', pageSize: 1 }),
    enabled: mode === 'subscribers',
  });
  const analyticsOverviewQuery = useQuery({
    queryKey: ['analytics-overview', '30d'],
    queryFn: () => api.getAnalyticsOverview('30d'),
  });
  const campaignsSummary = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => api.listCampaigns(),
    enabled: mode === 'broadcasts',
  });
  const sequencesSummary = useQuery({
    queryKey: ['sequences'],
    queryFn: () => api.listSequences(),
    enabled: mode === 'broadcasts',
  });

  const handleViewSubscribersWithTag = (tagName: string) => {
    setTagFilterShortcut(tagName);
    setAudienceTab('subscribers');
  };

  const handleOpenImportWizard = () => {
    setAudienceTab('import-export');
  };

  const handleOpenTagManager = () => {
    setAudienceTab('tags');
  };

  const subNavTabClass = (active: boolean) =>
    `inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13.5px] font-medium transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--color-surface)] text-[var(--color-text)] shadow-sm border border-[var(--color-border)]'
        : 'border border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
    }`;

  const ov = analyticsOverviewQuery.data?.overview;

  if (mode === 'subscribers') {
    const totalSubs = subscribersSummary.data?.total ?? 0;
    const activeSubs = activeSubscribersSummary.data?.total ?? 0;
    const sent30d = ov ? (ov.counts.delivered ?? ov.counts.accepted ?? 0) : 0;
    const openRate30d = ov ? `${ov.rates.openRate.toFixed(2)}%` : '0.00%';
    const clickRate30d = ov ? `${ov.rates.clickRate.toFixed(2)}%` : '0.00%';

    return (
      <div className="space-y-6">
        <KpiSummaryBar
          items={[
            { label: 'Total subscribers', value: totalSubs, hint: 'Total contacts stored in your unified audience' },
            { label: 'Active subscribed', value: activeSubs, hint: 'Subscribers eligible to receive emails' },
            { label: 'Emails sent (30d)', value: sent30d, hint: 'Outbound messages handed off in the last 30 days' },
            { label: 'Opened (30d)', value: openRate30d, hint: 'Email open rate over the last 30 days' },
            { label: 'Clicked (30d)', value: clickRate30d, hint: 'Email link click rate over the last 30 days' },
          ]}
        />

        <div className="space-y-5">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-1">
            <button type="button" onClick={() => setAudienceTab('subscribers')} className={subNavTabClass(audienceTab === 'subscribers')}>
              <Users className="h-4 w-4" /> Subscribers
            </button>
            <button type="button" onClick={() => setAudienceTab('tags')} className={subNavTabClass(audienceTab === 'tags')}>
              <Tag className="h-4 w-4" /> Tags
            </button>
            <button type="button" onClick={() => setAudienceTab('segments')} className={subNavTabClass(audienceTab === 'segments')}>
              <Filter className="h-4 w-4" /> Segments
            </button>
            <button type="button" onClick={() => setAudienceTab('custom-fields')} className={subNavTabClass(audienceTab === 'custom-fields')}>
              <SlidersHorizontal className="h-4 w-4" /> Custom Fields
            </button>
            <button type="button" onClick={() => setAudienceTab('import-export')} className={subNavTabClass(audienceTab === 'import-export')}>
              <Upload className="h-4 w-4" /> Import / Export
            </button>
            <button type="button" onClick={() => setAudienceTab('suppressions')} className={subNavTabClass(audienceTab === 'suppressions')}>
              <Ban className="h-4 w-4" /> Suppressions
            </button>
          </div>

          {audienceTab === 'subscribers' && (
            <SubscribersSection
              initialTagFilter={tagFilterShortcut}
              onClearInitialTag={() => setTagFilterShortcut(undefined)}
              onOpenImportWizard={handleOpenImportWizard}
              onOpenTagManager={handleOpenTagManager}
            />
          )}
          {audienceTab === 'tags' && <TagsSection onViewSubscribersWithTag={handleViewSubscribersWithTag} />}
          {audienceTab === 'segments' && <SegmentsBuilderSection />}
          {audienceTab === 'custom-fields' && <CustomFieldsSection />}
          {audienceTab === 'import-export' && <ImportExportWizardSection />}
          {audienceTab === 'suppressions' && <SuppressionsSection />}
        </div>
      </div>
    );
  }

  const allCampaigns = campaignsSummary.data?.campaigns ?? [];
  const publishedCount = allCampaigns.filter(
    (c) => c.status === 'completed' || c.status === 'sending' || c.status === 'running'
  ).length;
  const totalRecipientsSent = allCampaigns.reduce((sum, c) => sum + (c.sentCount ?? 0), 0);
  const openRate30d = ov ? `${ov.rates.openRate.toFixed(2)}%` : '0.00%';
  const clickRate30d = ov ? `${ov.rates.clickRate.toFixed(2)}%` : '0.00%';

  return (
    <div className={fullScreen ? 'min-h-screen' : 'space-y-6'}>
      {!fullScreen && (
        <KpiSummaryBar
          items={[
            { label: 'Total broadcasts', value: allCampaigns.length, hint: 'All draft, scheduled, and sent broadcasts' },
            { label: 'Published', value: publishedCount, hint: 'Broadcasts sent or actively dispatching' },
            { label: 'Recipients sent', value: totalRecipientsSent, hint: 'Total recipient deliveries dispatched across broadcasts' },
            { label: 'Opened (30d)', value: openRate30d, hint: 'Open rate across recent sends' },
            { label: 'Active sequences', value: sequencesSummary.data?.sequences.length ?? 0, hint: `Click rate (30d): ${clickRate30d}` },
          ]}
        />
      )}

      <div className={fullScreen ? 'min-h-screen' : 'space-y-5'}>
        {!fullScreen && (
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-1">
            <button type="button" onClick={() => setMarketingTab('broadcasts')} className={subNavTabClass(marketingTab === 'broadcasts')}>
              <Send className="h-4 w-4" /> Broadcasts
            </button>
            <button type="button" onClick={() => setMarketingTab('sequences')} className={subNavTabClass(marketingTab === 'sequences')}>
              <ListOrdered className="h-4 w-4" /> Sequences
            </button>
            <button type="button" onClick={() => setMarketingTab('sender-identities')} className={subNavTabClass(marketingTab === 'sender-identities')}>
              <MailCheck className="h-4 w-4" /> Sender Identities
            </button>
            <button type="button" onClick={() => setMarketingTab('templates')} className={subNavTabClass(marketingTab === 'templates')}>
              <FileCode2 className="h-4 w-4" /> Templates
            </button>
            <button type="button" onClick={() => setMarketingTab('analytics')} className={subNavTabClass(marketingTab === 'analytics')}>
              <BarChart3 className="h-4 w-4" /> Campaign Analytics
            </button>
          </div>
        )}

        {marketingTab === 'broadcasts' && (
          <BroadcastsSection
            initialMode="broadcasts"
            onOpenTemplates={() => setMarketingTab('templates')}
            pendingTemplate={pendingTemplate}
            onClearPendingTemplate={() => setPendingTemplate(null)}
            openPickTemplateKey={openPickTemplateKey}
          />
        )}
        {marketingTab === 'sequences' && <SequencesSection />}
        {marketingTab === 'sender-identities' && <SenderIdentitiesSection />}
        {marketingTab === 'templates' && (
          <TemplatesStudioSection
            onBackToBroadcasts={() => setMarketingTab('broadcasts')}
            onUseTemplateInBroadcast={(tpl) => {
              setPendingTemplate(tpl);
              setMarketingTab('broadcasts');
            }}
          />
        )}
        {marketingTab === 'analytics' && <BroadcastsSection initialMode="analytics" />}
      </div>
    </div>
  );
}
