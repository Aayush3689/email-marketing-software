import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractResetTokenFromSearch,
  resolveAuthModeFromPath,
  resolvePathForAuthMode,
  resolvePostAuthRedirectPath,
} from './authRoute.js';

describe('authRoute helpers', () => {
  it('resolves login, register, forgot, and reset mode from URL paths', () => {
    assert.equal(resolveAuthModeFromPath('/register'), 'register');
    assert.equal(resolveAuthModeFromPath('/register/'), 'register');
    assert.equal(resolveAuthModeFromPath('/signup'), 'register');
    assert.equal(resolveAuthModeFromPath('/forgot-password'), 'forgot');
    assert.equal(resolveAuthModeFromPath('/reset-password/'), 'reset');
    assert.equal(resolveAuthModeFromPath('/login'), 'login');
    assert.equal(resolveAuthModeFromPath('/'), 'login');
    assert.equal(resolveAuthModeFromPath('/domains'), 'login');
  });

  it('maps auth modes back to canonical route paths', () => {
    assert.equal(resolvePathForAuthMode('login'), '/login');
    assert.equal(resolvePathForAuthMode('register'), '/register');
    assert.equal(resolvePathForAuthMode('forgot'), '/forgot-password');
    assert.equal(resolvePathForAuthMode('reset'), '/reset-password');
  });

  it('redirects auth entry paths to workspace root while preserving deep links', () => {
    assert.equal(resolvePostAuthRedirectPath('/login'), '/');
    assert.equal(resolvePostAuthRedirectPath('/register'), '/');
    assert.equal(resolvePostAuthRedirectPath('/signup/'), '/');
    assert.equal(resolvePostAuthRedirectPath('/forgot-password'), '/');
    assert.equal(resolvePostAuthRedirectPath('/reset-password'), '/');
    assert.equal(resolvePostAuthRedirectPath('/domains'), null);
    assert.equal(resolvePostAuthRedirectPath('/credentials'), null);
  });

  it('extracts password reset token from URL query parameters', () => {
    assert.equal(extractResetTokenFromSearch('?token=abc_123-XYZ'), 'abc_123-XYZ');
    assert.equal(extractResetTokenFromSearch('?token=%20trimmed%20'), 'trimmed');
    assert.equal(extractResetTokenFromSearch(''), '');
  });
});
