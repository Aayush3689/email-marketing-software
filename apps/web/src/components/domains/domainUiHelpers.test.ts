import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DnsRecordDescriptor } from '@mail/shared-types';
import { filterWizardDnsRecords, formatRelativeDnsHost } from './domainUiHelpers.js';

describe('Domains onboarding UI helpers', () => {
  it('filters mandatory and recommended customer DNS records while excluding platform infrastructure records', () => {
    const sample: DnsRecordDescriptor[] = [
      {
        id: 'ownership',
        section: 'ownership',
        type: 'TXT',
        host: '_mailplat-verify.example.com',
        relativeHost: '_mailplat-verify',
        value: 'mp-verify-123',
        ttl: 300,
        required: true,
        requirementTier: 'mandatory',
        managedBy: 'customer',
        purpose: 'Ownership',
      },
      {
        id: 'spf',
        section: 'outbound',
        type: 'TXT',
        host: 'example.com',
        relativeHost: '@',
        value: 'v=spf1 ip4:56.228.75.94 -all',
        ttl: 300,
        required: true,
        requirementTier: 'mandatory',
        managedBy: 'customer',
        purpose: 'SPF',
      },
      {
        id: 'dmarc',
        section: 'outbound',
        type: 'TXT',
        host: '_dmarc.example.com',
        relativeHost: '_dmarc',
        value: 'v=DMARC1; p=none',
        ttl: 300,
        required: false,
        requirementTier: 'recommended',
        managedBy: 'customer',
        purpose: 'DMARC',
      },
      {
        id: 'ptr',
        section: 'sending_ip',
        type: 'PTR',
        host: '56.228.75.94',
        relativeHost: '56.228.75.94',
        value: 'mx1.fastconnect.in',
        ttl: 300,
        required: false,
        requirementTier: 'infrastructure',
        managedBy: 'platform',
        purpose: 'PTR',
      },
    ];

    const step3 = filterWizardDnsRecords(sample, {
      includeRecommended: true,
      includeOwnership: false,
    });
    assert.deepEqual(
      step3.map((r) => r.id),
      ['spf', 'dmarc'],
    );

    const step4 = filterWizardDnsRecords(sample, {
      includeRecommended: true,
      includeOwnership: true,
    });
    assert.deepEqual(
      step4.map((r) => r.id),
      ['ownership', 'spf', 'dmarc'],
    );

    const strictOnly = filterWizardDnsRecords(sample, {
      includeRecommended: false,
      includeOwnership: false,
    });
    assert.deepEqual(
      strictOnly.map((r) => r.id),
      ['spf'],
    );
  });

  it('formats registrar-relative hostnames cleanly', () => {
    assert.equal(formatRelativeDnsHost('fastconnect.in', 'fastconnect.in'), '@');
    assert.equal(formatRelativeDnsHost('mp1._domainkey.fastconnect.in', 'fastconnect.in'), 'mp1._domainkey');
    assert.equal(formatRelativeDnsHost('other.example', 'fastconnect.in'), 'other.example');
  });
});
