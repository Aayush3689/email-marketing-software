import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildApiSendSnippet,
  buildSmtpClientSnippet,
  getActivityStatusMeta,
  getCredentialLifecycleStatus,
} from './developerHelpers.js';

describe('Developer Integration Center helpers', () => {
  it('computes active, revoked, and expired lifecycle states accurately', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    assert.equal(getCredentialLifecycleStatus({ revokedAt: null, expiresAt: null }, now), 'active');
    assert.equal(
      getCredentialLifecycleStatus({ revokedAt: '2026-12-01T00:00:00Z', expiresAt: null }, now),
      'revoked'
    );
    assert.equal(
      getCredentialLifecycleStatus({ revokedAt: null, expiresAt: '2026-12-06T00:00:00Z' }, now),
      'expired'
    );
    assert.equal(
      getCredentialLifecycleStatus({ revokedAt: null, expiresAt: '2026-12-10T00:00:00Z' }, now),
      'active'
    );
  });

  it('generates accurate FastConnect REST API examples without invented headers or endpoints', () => {
    const snippet = buildApiSendSnippet('curl', {
      apiBaseUrl: 'https://api.fastconnect.in/',
      apiKey: 'mk_live_example',
      from: 'noreply@acme.com',
      to: 'user@example.net',
      subject: 'Welcome',
      html: '<p>Hello</p>',
      text: 'Hello',
      idempotencyKey: 'signup-1234',
    });
    assert.ok(snippet.includes('https://api.fastconnect.in/v1/emails'));
    assert.ok(snippet.includes('Authorization: Bearer mk_live_example'));
    assert.ok(snippet.includes('"idempotencyKey": "signup-1234"'));
    assert.ok(!snippet.includes('x-organization-id'));
  });

  it('generates STARTTLS (587) and Implicit TLS (465) SMTP snippets matching runtime config', () => {
    const cfg = {
      host: 'mx1.fastconnect.in',
      starttlsPort: 587,
      implicitTlsPort: 465,
      authRequired: true,
      authMethods: ['PLAIN', 'LOGIN'],
      tlsRequired: true,
      starttlsSupported: true,
      implicitTlsSupported: true,
      notes: [],
    };
    const starttls = buildSmtpClientSnippet('nodemailer', cfg, {
      username: 'smtp_abc',
      encryption: 'starttls',
      fromEmail: 'hello@acme.com',
      toEmail: 'user@example.net',
    });
    assert.ok(starttls.includes('port: 587'));
    assert.ok(starttls.includes('secure: false'));
    assert.ok(starttls.includes('requireTLS: true'));

    const implicit = buildSmtpClientSnippet('python', cfg, {
      username: 'smtp_abc',
      encryption: 'tls',
      fromEmail: 'hello@acme.com',
      toEmail: 'user@example.net',
    });
    assert.ok(implicit.includes('smtplib.SMTP_SSL("mx1.fastconnect.in", 465'));
  });

  it('labels remote 250 OK honestly without claiming inbox placement', () => {
    const meta = getActivityStatusMeta('remote_accepted');
    assert.equal(meta.label, 'Remote Server Accepted (250 OK)');
    assert.ok(meta.hint.includes('not inbox vs spam folder placement'));
  });
});
