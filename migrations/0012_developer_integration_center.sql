-- 0012_developer_integration_center.sql
-- Developer Integration Center: credential environments/restrictions/expirations,
-- message credential attribution, and pre-aggregated hourly credential telemetry.

ALTER TABLE api_keys
    ADD COLUMN IF NOT EXISTS environment TEXT NOT NULL DEFAULT 'production'
        CHECK (environment IN ('production', 'test')),
    ADD COLUMN IF NOT EXISTS allowed_domains TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS ip_allowlist TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE smtp_credentials
    ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS environment TEXT NOT NULL DEFAULT 'production'
        CHECK (environment IN ('production', 'test')),
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_auth_failure_at TIMESTAMPTZ;

ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS api_key_id UUID REFERENCES api_keys(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS smtp_credential_id UUID REFERENCES smtp_credentials(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_messages_api_key
    ON messages (organization_id, api_key_id, created_at DESC)
    WHERE api_key_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_smtp_cred
    ON messages (organization_id, smtp_credential_id, created_at DESC)
    WHERE smtp_credential_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS credential_usage_buckets (
    organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    credential_type   TEXT NOT NULL CHECK (credential_type IN ('api_key', 'smtp')),
    credential_id     UUID NOT NULL,
    bucket_hour       TIMESTAMPTZ NOT NULL,
    requests_total    BIGINT NOT NULL DEFAULT 0,
    requests_success  BIGINT NOT NULL DEFAULT 0,
    requests_failed   BIGINT NOT NULL DEFAULT 0,
    status_2xx        BIGINT NOT NULL DEFAULT 0,
    status_4xx        BIGINT NOT NULL DEFAULT 0,
    status_5xx        BIGINT NOT NULL DEFAULT 0,
    rate_limit_hits   BIGINT NOT NULL DEFAULT 0,
    emails_submitted  BIGINT NOT NULL DEFAULT 0,
    auth_attempts     BIGINT NOT NULL DEFAULT 0,
    auth_success      BIGINT NOT NULL DEFAULT 0,
    auth_failure      BIGINT NOT NULL DEFAULT 0,
    smtp_sessions     BIGINT NOT NULL DEFAULT 0,
    messages_accepted BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (organization_id, credential_type, credential_id, bucket_hour)
);

CREATE INDEX IF NOT EXISTS idx_cred_usage_org_hour
    ON credential_usage_buckets (organization_id, credential_type, bucket_hour DESC);
