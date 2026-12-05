import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { resolveDkimKekRing } from '../dkim-service.js';
import type { ProviderCredentialsPayload } from './types.js';

const DEFAULT_DEV_DNS_KEK_HEX = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

export interface EncryptedCredentialEnvelope {
  encryptedCredentials: string;
  encryptedDek: string;
  keyVersion: number;
  credentialFingerprint: string;
}

interface CredentialKekRing {
  activeVersion: number;
  keys: Map<number, Buffer>;
}

function resolveDnsCredentialKekRing(env: NodeJS.ProcessEnv = process.env): CredentialKekRing {
  const isProd = env.NODE_ENV === 'production';
  const dedicated = env.DNS_CREDENTIALS_KEK_HEX?.trim();
  if (dedicated) {
    if (!/^[0-9a-fA-F]{64}$/.test(dedicated)) {
      throw new Error('DNS_CREDENTIALS_KEK_HEX must be exactly 64 hexadecimal characters (32 bytes)');
    }
    if (isProd && dedicated.toLowerCase() === DEFAULT_DEV_DNS_KEK_HEX) {
      throw new Error('DNS_CREDENTIALS_KEK_HEX must not use a development key in production');
    }
    const baseRing = resolveDkimKekRing(env);
    const mergedKeys = new Map<number, Buffer>(baseRing.keys);
    const dedicatedVersion = Math.max(100, baseRing.activeVersion + 1);
    mergedKeys.set(dedicatedVersion, Buffer.from(dedicated, 'hex'));
    return { activeVersion: dedicatedVersion, keys: mergedKeys };
  }

  // Fallback cleanly to the existing versioned external KEK ring managed by the platform.
  return resolveDkimKekRing(env);
}

function aesGcmEncrypt(plaintext: Buffer, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, encrypted, tag]).toString('base64');
}

function aesGcmDecrypt(encodedBase64: string, key: Buffer): Buffer {
  const buf = Buffer.from(encodedBase64, 'base64');
  if (buf.length < 28) {
    throw new Error('Invalid encrypted envelope length');
  }
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ciphertext = buf.subarray(12, buf.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function computeCredentialFingerprint(payload: ProviderCredentialsPayload): string {
  const stableEntries = Object.entries(payload)
    .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const digest = createHash('sha256').update(JSON.stringify(stableEntries)).digest('hex').slice(0, 10);

  const hintCandidate =
    payload.roleArn?.trim() ||
    payload.apiUser?.trim() ||
    payload.apiKey?.trim() ||
    payload.apiToken?.trim() ||
    payload.accessToken?.trim() ||
    '';

  const suffix =
    hintCandidate.length >= 4 ? hintCandidate.slice(-4) : hintCandidate.length > 0 ? hintCandidate : 'xxxx';
  return `...${suffix} (${digest})`;
}

/**
 * Envelope-encrypts DNS provider credentials:
 * - Generates a fresh random 32-byte DEK per connection
 * - Encrypts serialized credential payload with the DEK using AES-256-GCM
 * - Wraps the DEK with the active external KEK version using AES-256-GCM
 */
export function encryptProviderCredentials(
  payload: ProviderCredentialsPayload,
  env: NodeJS.ProcessEnv = process.env
): EncryptedCredentialEnvelope {
  const ring = resolveDnsCredentialKekRing(env);
  const kek = ring.keys.get(ring.activeVersion);
  if (!kek) {
    throw new Error(`Missing active credential KEK version ${ring.activeVersion}`);
  }

  const sanitized: ProviderCredentialsPayload = {};
  for (const [k, v] of Object.entries(payload)) {
    if (typeof v === 'string' && v.trim().length > 0) {
      sanitized[k] = v.trim();
    }
  }

  const dek = randomBytes(32);
  try {
    const encryptedCredentials = aesGcmEncrypt(Buffer.from(JSON.stringify(sanitized), 'utf8'), dek);
    const encryptedDek = aesGcmEncrypt(dek, kek);
    return {
      encryptedCredentials,
      encryptedDek,
      keyVersion: ring.activeVersion,
      credentialFingerprint: computeCredentialFingerprint(sanitized),
    };
  } finally {
    dek.fill(0);
  }
}

export function decryptProviderCredentials(
  envelope: Pick<EncryptedCredentialEnvelope, 'encryptedCredentials' | 'encryptedDek' | 'keyVersion'>,
  env: NodeJS.ProcessEnv = process.env
): ProviderCredentialsPayload {
  const ring = resolveDnsCredentialKekRing(env);
  const kek = ring.keys.get(envelope.keyVersion);
  if (!kek) {
    throw new Error(`No credential KEK loaded for key version ${envelope.keyVersion}`);
  }

  const dek = aesGcmDecrypt(envelope.encryptedDek, kek);
  try {
    const plaintext = aesGcmDecrypt(envelope.encryptedCredentials, dek);
    const parsed = JSON.parse(plaintext.toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Decrypted DNS provider credentials payload is malformed');
    }
    return parsed as ProviderCredentialsPayload;
  } finally {
    dek.fill(0);
  }
}

export function rotateProviderCredentialEnvelope(
  envelope: Pick<EncryptedCredentialEnvelope, 'encryptedCredentials' | 'encryptedDek' | 'keyVersion'>,
  newCredentials?: ProviderCredentialsPayload,
  env: NodeJS.ProcessEnv = process.env
): EncryptedCredentialEnvelope {
  const current = decryptProviderCredentials(envelope, env);
  return encryptProviderCredentials(newCredentials ?? current, env);
}

/**
 * Redacts potential secrets/tokens from provider errors before persistence or API surfacing.
 */
export function redactProviderSecrets(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/sso-key\s+[^\s,;]+/gi, 'sso-key [REDACTED]')
    .replace(/(api[_-]?secret|secret[_-]?key|api[_-]?key|api[_-]?token|password|token)["'=:\s]+[^\s,"';&]+/gi, '$1=[REDACTED]');
}
