import { createHash, randomBytes } from 'node:crypto';
import { redactProviderSecrets } from './credential-vault.js';
import { providerFetchWithRetry, safeJsonParse } from './adapters/http-helper.js';
import { DnsProviderApiError, type ProviderFetchFn } from './types.js';

export interface OAuthProviderEndpoints {
  providerId: string;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  defaultScope: string;
  supportsPkce: boolean;
  clientId: string;
  clientSecret?: string;
}

export function hashOAuthState(rawState: string): string {
  return createHash('sha256').update(rawState, 'utf8').digest('hex');
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function generateCsrfState(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Resolves configured OAuth2 client settings for providers that natively support OAuth.
 * Never fabricates OAuth endpoints or client credentials when unconfigured.
 */
export function resolveOAuthProviderConfig(
  providerId: string,
  env: NodeJS.ProcessEnv = process.env
): OAuthProviderEndpoints | null {
  const norm = providerId.trim().toLowerCase();
  if (norm === 'cloudflare') {
    const clientId = env.CLOUDFLARE_OAUTH_CLIENT_ID?.trim();
    if (!clientId) return null;
    const clientSecret = env.CLOUDFLARE_OAUTH_CLIENT_SECRET?.trim();
    return {
      providerId: 'cloudflare',
      authorizeEndpoint: 'https://dash.cloudflare.com/oauth2/auth',
      tokenEndpoint: 'https://dash.cloudflare.com/oauth2/token',
      defaultScope: 'zone:read dns_records:edit offline_access',
      supportsPkce: true,
      clientId,
      ...(clientSecret ? { clientSecret } : {}),
    };
  }
  return null;
}

export function buildProviderAuthorizeUrl(params: {
  config: OAuthProviderEndpoints;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(params.config.authorizeEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.config.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.config.defaultScope);
  url.searchParams.set('state', params.state);
  if (params.config.supportsPkce) {
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.toString();
}

export interface ExchangedOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  tokenExpiresAt?: string;
  scope?: string;
}

interface RawOAuthTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeAuthorizationCode(params: {
  config: OAuthProviderEndpoints;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  httpFetch?: ProviderFetchFn;
}): Promise<ExchangedOAuthTokens> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: params.config.clientId,
    code: params.code,
    redirect_uri: params.redirectUri,
    ...(params.config.supportsPkce ? { code_verifier: params.codeVerifier } : {}),
    ...(params.config.clientSecret ? { client_secret: params.config.clientSecret } : {}),
  });

  const res = await providerFetchWithRetry({
    providerId: params.config.providerId,
    url: params.config.tokenEndpoint,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
    ...(params.httpFetch ? { httpFetch: params.httpFetch } : {}),
  });

  const parsed = safeJsonParse<RawOAuthTokenResponse>(res.text);
  if (!parsed || res.status >= 400 || parsed.error || !parsed.access_token) {
    const errMsg = redactProviderSecrets(
      parsed?.error_description || parsed?.error || `OAuth token exchange failed (HTTP ${res.status})`
    );
    throw new DnsProviderApiError({
      providerId: params.config.providerId,
      code: 'OAUTH_TOKEN_EXCHANGE_FAILED',
      statusCode: res.status >= 400 ? res.status : 400,
      message: errMsg,
    });
  }

  const expiresAt =
    typeof parsed.expires_in === 'number' && parsed.expires_in > 0
      ? new Date(Date.now() + parsed.expires_in * 1000).toISOString()
      : undefined;

  return {
    accessToken: parsed.access_token,
    ...(parsed.refresh_token ? { refreshToken: parsed.refresh_token } : {}),
    ...(expiresAt ? { tokenExpiresAt: expiresAt } : {}),
    ...(parsed.scope ? { scope: parsed.scope } : {}),
  };
}

export async function refreshOAuthToken(params: {
  config: OAuthProviderEndpoints;
  refreshToken: string;
  httpFetch?: ProviderFetchFn;
}): Promise<ExchangedOAuthTokens> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: params.config.clientId,
    refresh_token: params.refreshToken,
    ...(params.config.clientSecret ? { client_secret: params.config.clientSecret } : {}),
  });

  const res = await providerFetchWithRetry({
    providerId: params.config.providerId,
    url: params.config.tokenEndpoint,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
    ...(params.httpFetch ? { httpFetch: params.httpFetch } : {}),
  });

  const parsed = safeJsonParse<RawOAuthTokenResponse>(res.text);
  if (!parsed || res.status >= 400 || parsed.error || !parsed.access_token) {
    throw new DnsProviderApiError({
      providerId: params.config.providerId,
      code: 'OAUTH_REFRESH_FAILED',
      statusCode: 401,
      message: redactProviderSecrets(
        parsed?.error_description || parsed?.error || 'OAuth refresh token rejected; reauthorization required.'
      ),
    });
  }

  const expiresAt =
    typeof parsed.expires_in === 'number' && parsed.expires_in > 0
      ? new Date(Date.now() + parsed.expires_in * 1000).toISOString()
      : undefined;

  return {
    accessToken: parsed.access_token,
    refreshToken: parsed.refresh_token ?? params.refreshToken,
    ...(expiresAt ? { tokenExpiresAt: expiresAt } : {}),
    ...(parsed.scope ? { scope: parsed.scope } : {}),
  };
}
