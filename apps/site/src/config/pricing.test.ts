import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatTierPriceDisplay, PRICING_TIERS } from './pricing.js';
import {
  ALL_DEFINED_ROUTES,
  DEVELOPER_NAV_ITEMS,
  FOOTER_COLUMNS,
  PRODUCT_NAV_ITEMS,
  RESOURCES_NAV_ITEMS,
} from './siteConfig.js';

describe('@mail/site configuration & integrity checks', () => {
  it('all header dropdown links and footer links map to implemented routes without admin exposure', () => {
    const routeSet = new Set(ALL_DEFINED_ROUTES);
    const allLinks = [
      ...PRODUCT_NAV_ITEMS,
      ...DEVELOPER_NAV_ITEMS,
      ...RESOURCES_NAV_ITEMS,
      ...FOOTER_COLUMNS.flatMap((col) => col.links),
    ];

    for (const item of allLinks) {
      assert.ok(routeSet.has(item.to), `Unmapped route in navigation/footer: ${item.to}`);
      assert.ok(!item.to.includes('admin'), `Internal admin route exposed publicly: ${item.to}`);
      assert.notEqual(item.to, '/status', 'System status route should not be exposed publicly');
    }
    assert.ok(!routeSet.has('/status'));
  });

  it('pricing config mirrors real Sandbox database defaults and requires approval for paid tiers', () => {
    const trial = PRICING_TIERS.find((t) => t.id === 'trial');
    assert.ok(trial);
    assert.equal(trial.dailyQuota, 500);
    assert.equal(trial.monthlyEmailVolume, 10_000);

    const starter = PRICING_TIERS.find((t) => t.id === 'starter');
    assert.ok(starter);
    assert.equal(starter.monthlyEmailVolume, 50_000);
    assert.ok(starter.pricingStatusLabel.toLowerCase().includes('approval'));

    const annualDisplay = formatTierPriceDisplay(starter, 'annual');
    assert.ok(annualDisplay.sub.toLowerCase().includes('approval'));
  });
});
