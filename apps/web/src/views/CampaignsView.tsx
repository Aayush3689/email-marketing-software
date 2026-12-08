import { useQuery } from '@tanstack/react-query';
import { Card } from '@mail/ui';
import {
  Ban,
  BarChart3,
  FileCode2,
  Filter,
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

export function CampaignsView({ mode }: CampaignsViewProps) {
  const { fullScreen } = useWorkspaceLayout();
  const [audienceTab, setAudienceTab] = useState<AudienceTab>('subscribers');
  const [pendingTemplate, setPendingTemplate] = useState<SelectedBroadcastTemplatePayload | null>(null);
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

  const [tagFilterShortcut, setTagFilterShortcut] = useState<string | undefined>(undefined);

  const subscribersSummary = useQuery({
    queryKey: ['subscribers', 'summary-count'],
    queryFn: () => api.listSubscribers({ pageSize: 1 }),
    enabled: mode === 'subscribers',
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

  if (mode === 'subscribers') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-[var(--color-text-muted)]">
            Manage your unified subscriber audience with central tags, dynamic segments, custom fields, CSV imports, and suppressions.
          </p>
          <Card
            onClick={() => setAudienceTab('subscribers')}
            className="cursor-pointer px-4 py-2.5 hover:border-[var(--color-brand)] transition-colors"
          >
            <div className="flex items-center gap-3">
              <Users className="h-4 w-4 text-[var(--color-text-muted)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--color-text-muted)]">Total Subscribers</div>
                <div className="text-lg font-semibold leading-tight text-[var(--color-text)]">
                  {subscribersSummary.data?.total ?? '—'}
                </div>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-1">
            <button type="button" onClick={() => setAudienceTab('subscribers')} className={subNavTabClass(audienceTab === 'subscribers')}>
              <Users className="h-3.5 w-3.5" /> Subscribers
            </button>
            <button type="button" onClick={() => setAudienceTab('tags')} className={subNavTabClass(audienceTab === 'tags')}>
              <Tag className="h-3.5 w-3.5" /> Tags
            </button>
            <button type="button" onClick={() => setAudienceTab('segments')} className={subNavTabClass(audienceTab === 'segments')}>
              <Filter className="h-3.5 w-3.5" /> Segments
            </button>
            <button type="button" onClick={() => setAudienceTab('custom-fields')} className={subNavTabClass(audienceTab === 'custom-fields')}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Custom Fields
            </button>
            <button type="button" onClick={() => setAudienceTab('import-export')} className={subNavTabClass(audienceTab === 'import-export')}>
              <Upload className="h-3.5 w-3.5" /> Import / Export
            </button>
            <button type="button" onClick={() => setAudienceTab('suppressions')} className={subNavTabClass(audienceTab === 'suppressions')}>
              <Ban className="h-3.5 w-3.5" /> Suppressions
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

  return (
    <div className={fullScreen ? 'min-h-screen' : 'space-y-6'}>
      {!fullScreen && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-[var(--color-text-muted)]">
            Compose, schedule, and analyze email broadcasts, drip sequences, sender identities, and templates.
          </p>
          <div className="flex flex-wrap gap-3">
            <Card
              onClick={() => setMarketingTab('broadcasts')}
              className="cursor-pointer px-4 py-2.5 hover:border-[var(--color-brand)] transition-colors"
            >
              <div className="flex items-center gap-3">
                <Send className="h-4 w-4 text-[var(--color-text-muted)]" />
                <div>
                  <div className="text-[11px] font-medium text-[var(--color-text-muted)]">Broadcasts</div>
                  <div className="text-lg font-semibold leading-tight text-[var(--color-text)]">
                    {campaignsSummary.data?.campaigns.length ?? '—'}
                  </div>
                </div>
              </div>
            </Card>
            <Card
              onClick={() => setMarketingTab('sequences')}
              className="cursor-pointer px-4 py-2.5 hover:border-[var(--color-brand)] transition-colors"
            >
              <div className="flex items-center gap-3">
                <ListOrdered className="h-4 w-4 text-[var(--color-text-muted)]" />
                <div>
                  <div className="text-[11px] font-medium text-[var(--color-text-muted)]">Sequences</div>
                  <div className="text-lg font-semibold leading-tight text-[var(--color-text)]">
                    {sequencesSummary.data?.sequences.length ?? '—'}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}

      <div className={fullScreen ? 'min-h-screen' : 'space-y-5'}>
        {!fullScreen && (
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-1">
            <button type="button" onClick={() => setMarketingTab('broadcasts')} className={subNavTabClass(marketingTab === 'broadcasts')}>
              <Send className="h-3.5 w-3.5" /> Broadcasts
            </button>
            <button type="button" onClick={() => setMarketingTab('sequences')} className={subNavTabClass(marketingTab === 'sequences')}>
              <ListOrdered className="h-3.5 w-3.5" /> Sequences
            </button>
            <button type="button" onClick={() => setMarketingTab('sender-identities')} className={subNavTabClass(marketingTab === 'sender-identities')}>
              <MailCheck className="h-3.5 w-3.5" /> Sender Identities
            </button>
            <button type="button" onClick={() => setMarketingTab('templates')} className={subNavTabClass(marketingTab === 'templates')}>
              <FileCode2 className="h-3.5 w-3.5" /> Templates
            </button>
            <button type="button" onClick={() => setMarketingTab('analytics')} className={subNavTabClass(marketingTab === 'analytics')}>
              <BarChart3 className="h-3.5 w-3.5" /> Campaign Analytics
            </button>
          </div>
        )}

        {marketingTab === 'broadcasts' && (
          <BroadcastsSection
            initialMode="broadcasts"
            onOpenTemplates={() => setMarketingTab('templates')}
            pendingTemplate={pendingTemplate}
            onClearPendingTemplate={() => setPendingTemplate(null)}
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
