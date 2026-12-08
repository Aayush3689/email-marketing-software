import type { EmailTemplateBlock } from '@mail/shared-types';
import { compileClientBlocks } from './marketingDraftHelpers.js';

export interface StarterTemplateDef {
  id: string;
  name: string;
  category: 'newsletter' | 'onboarding' | 'product' | 'transactional';
  badge: string;
  description: string;
  subject: string;
  previewText: string;
  blocks: EmailTemplateBlock[];
  htmlBody: string;
  textBody: string;
}

function buildStarter(
  def: Omit<StarterTemplateDef, 'htmlBody' | 'textBody'>
): StarterTemplateDef {
  const compiled = compileClientBlocks(def.blocks);
  return {
    ...def,
    htmlBody: compiled.htmlBody,
    textBody: compiled.textBody,
  };
}

export const BUILT_IN_STARTER_TEMPLATES: StarterTemplateDef[] = [
  buildStarter({
    id: 'starter-text-only',
    name: 'Text only',
    category: 'transactional',
    badge: 'Classic • Default',
    description: 'Clean editorial text-first layout with clear typography and a focused call to action.',
    subject: 'New Broadcast',
    previewText: '',
    blocks: [
      {
        id: 'st_txt_h1',
        type: 'heading',
        props: { text: 'Hi {{firstName | fallback: "there"}},', level: 'h1' },
      },
      {
        id: 'st_txt_p1',
        type: 'text',
        props: {
          text: 'Write your message here in a clean, readable format that lands naturally in the primary inbox.',
        },
      },
      {
        id: 'st_txt_btn',
        type: 'button',
        props: { label: 'Read more', url: 'https://fastconnect.in', color: '#18181b' },
      },
      {
        id: 'st_txt_ftr',
        type: 'footer',
        props: {
          company: 'FastConnect',
          address: 'Sent to {{email}}',
          unsubscribeText: 'Unsubscribe',
        },
      },
    ],
  }),
  buildStarter({
    id: 'starter-dispatch',
    name: 'The Weekly Dispatch',
    category: 'newsletter',
    badge: 'Newsletter',
    description: 'Structured weekly newsletter with headline, key takeaways, and curated highlight columns.',
    subject: 'This week at a glance',
    previewText: 'Top stories, product highlights, and what is coming next.',
    blocks: [
      {
        id: 'st_disp_h1',
        type: 'heading',
        props: { text: 'The Weekly Dispatch', level: 'h1' },
      },
      {
        id: 'st_disp_p1',
        type: 'text',
        props: {
          text: 'Hey {{firstName | fallback: "friend"}}, here are the biggest highlights and notes from this week.',
        },
      },
      {
        id: 'st_disp_div1',
        type: 'divider',
        props: {},
      },
      {
        id: 'st_disp_cols',
        type: 'columns',
        props: {
          leftText: '01 / Key Metric & Story — Share your primary takeaway or case study insight.',
          rightText: '02 / Quick Resource — Link readers to your latest guide, video, or announcement.',
        },
      },
      {
        id: 'st_disp_btn',
        type: 'button',
        props: { label: 'Explore Full Issue', url: 'https://fastconnect.in', color: '#0E6B53' },
      },
      {
        id: 'st_disp_ftr',
        type: 'footer',
        props: {
          company: 'FastConnect',
          address: 'Sent to {{email}}',
          unsubscribeText: 'Unsubscribe',
        },
      },
    ],
  }),
  buildStarter({
    id: 'starter-course-welcome',
    name: 'Welcome & Onboarding',
    category: 'onboarding',
    badge: 'Starting point',
    description: 'Warm onboarding letter for new subscribers with step-by-step getting started CTA.',
    subject: 'Welcome aboard, {{firstName | fallback: "friend"}}!',
    previewText: 'Here is how to get the most out of your subscription.',
    blocks: [
      {
        id: 'st_onb_h1',
        type: 'heading',
        props: { text: 'Welcome aboard, {{firstName | fallback: "friend"}}', level: 'h1' },
      },
      {
        id: 'st_onb_p1',
        type: 'text',
        props: {
          text: 'Thanks for joining us! Over the next few emails we will share practical playbooks, templates, and product updates.',
        },
      },
      {
        id: 'st_onb_p2',
        type: 'text',
        props: {
          text: 'Start with our quickstart guide below — it takes under 3 minutes.',
        },
      },
      {
        id: 'st_onb_btn',
        type: 'button',
        props: { label: 'Open Quickstart Guide', url: 'https://fastconnect.in/docs', color: '#18181b' },
      },
      {
        id: 'st_onb_ftr',
        type: 'footer',
        props: {
          company: 'FastConnect',
          address: 'Sent to {{email}}',
          unsubscribeText: 'Unsubscribe anytime',
        },
      },
    ],
  }),
  buildStarter({
    id: 'starter-product-launch',
    name: 'Product Release Notes',
    category: 'product',
    badge: 'Announcement',
    description: 'Clean SaaS product update announcement with hero banner, summary, and changelog button.',
    subject: 'What is new this month',
    previewText: 'Faster workflows, new controls, and reliability improvements.',
    blocks: [
      {
        id: 'st_prod_img',
        type: 'image',
        props: {
          src: 'https://placehold.co/560x220/0E6B53/FFFFFF/png?text=Product+Release',
          alt: 'Product Release Banner',
          href: 'https://fastconnect.in',
        },
      },
      {
        id: 'st_prod_h1',
        type: 'heading',
        props: { text: 'Introducing our latest release', level: 'h1' },
      },
      {
        id: 'st_prod_p1',
        type: 'text',
        props: {
          text: 'Hi {{firstName | fallback: "there"}}, we just shipped improvements designed to make your workflow faster and easier to manage.',
        },
      },
      {
        id: 'st_prod_btn',
        type: 'button',
        props: { label: 'See What Is New', url: 'https://fastconnect.in', color: '#0E6B53' },
      },
      {
        id: 'st_prod_ftr',
        type: 'footer',
        props: {
          company: 'FastConnect',
          address: 'Sent to {{email}}',
          unsubscribeText: 'Unsubscribe',
        },
      },
    ],
  }),
];
