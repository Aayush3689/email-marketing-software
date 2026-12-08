import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app.js';
import { hashTokenSha256 } from '../auth/security.js';
import { StructuredLogger } from '../logger.js';
import { InMemoryAuthStore } from './auth.js';

describe('@mail/api auth password reset', () => {
  const logger = new StructuredLogger('api-auth-reset-test');
  const authStore = new InMemoryAuthStore();
  const capturedResets: Array<{ email: string; resetToken: string; resetUrl: string }> = [];

  let server: Server;
  let baseUrl: string;

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    dnsPublicAppUrl: 'https://console.fastconnect.example',
    logger,
    jwtSecret: 'test_secret_with_at_least_32_characters_here',
    authStore,
    readiness: {
      checkPostgres: async () => true,
    },
    onPasswordResetRequested: ({ user, resetToken, resetUrl }) => {
      capturedResets.push({ email: user.email, resetToken, resetUrl });
    },
  });

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('returns generic 200 for unknown emails without issuing a reset token', async () => {
    const beforeCount = capturedResets.length;
    const res = await fetch(`${baseUrl}/v1/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'missing@example.com' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; message: string; resetToken?: string };
    assert.equal(body.ok, true);
    assert.equal(body.resetToken, undefined);
    assert.equal(capturedResets.length, beforeCount);
  });

  it('resets password with valid token, revokes old refresh sessions, and blocks token reuse', async () => {
    const regRes = await fetch(`${baseUrl}/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'recover@example.com',
        password: 'InitialPassword#123',
        fullName: 'Recover User',
        organizationName: 'Recover Org',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as {
      refreshToken: string;
      user: { id: string; email: string };
    };

    const forgotRes = await fetch(`${baseUrl}/v1/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'recover@example.com' }),
    });
    assert.equal(forgotRes.status, 200);

    const issued = capturedResets.find((r) => r.email === 'recover@example.com');
    assert.ok(issued);
    assert.ok(issued.resetToken.length >= 20);
    assert.equal(
      issued.resetUrl,
      `https://console.fastconnect.example/reset-password?token=${encodeURIComponent(issued.resetToken)}`
    );

    const invalidResetRes = await fetch(`${baseUrl}/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'totally-invalid-reset-token-123',
        newPassword: 'UpdatedPassword#456',
      }),
    });
    assert.equal(invalidResetRes.status, 400);

    const resetRes = await fetch(`${baseUrl}/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: issued.resetToken,
        newPassword: 'UpdatedPassword#456',
      }),
    });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as { ok: boolean };
    assert.equal(resetBody.ok, true);

    // Prior refresh token must be revoked after password reset
    const oldRefreshRes = await fetch(`${baseUrl}/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regBody.refreshToken }),
    });
    assert.equal(oldRefreshRes.status, 401);

    // Old password must fail
    const oldLoginRes = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'recover@example.com',
        password: 'InitialPassword#123',
      }),
    });
    assert.equal(oldLoginRes.status, 401);

    // New password succeeds
    const newLoginRes = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'recover@example.com',
        password: 'UpdatedPassword#456',
      }),
    });
    assert.equal(newLoginRes.status, 200);

    // Single-use token cannot be replayed
    const replayRes = await fetch(`${baseUrl}/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: issued.resetToken,
        newPassword: 'AnotherPassword#789',
      }),
    });
    assert.equal(replayRes.status, 400);
  });

  it('rejects expired password reset tokens', async () => {
    const user = await authStore.findUserByEmail('recover@example.com');
    assert.ok(user);

    const expiredToken = 'expired-reset-token-example-12345';
    await authStore.createPasswordResetToken({
      id: '01930000-0000-7000-8000-000000000999',
      userId: user.id,
      tokenHash: hashTokenSha256(expiredToken),
      expiresAt: Date.now() - 10_000,
      usedAt: null,
      createdAt: Date.now() - 60_000,
    });

    const res = await fetch(`${baseUrl}/v1/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: expiredToken,
        newPassword: 'UpdatedPassword#999',
      }),
    });
    assert.equal(res.status, 400);
  });
});
