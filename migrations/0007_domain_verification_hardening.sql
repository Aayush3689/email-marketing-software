-- 0007_domain_verification_hardening.sql
-- Non-destructive hardening for domain ownership token expiry, monotonic verification versioning,
-- independent status posture fields, and job deduplication/cancellation.

ALTER TABLE domains
    ADD COLUMN IF NOT EXISTS verification_token_created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS verification_token_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    ADD COLUMN IF NOT EXISTS verification_version BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS ownership_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (ownership_status IN ('pending', 'checking', 'verified', 'warning', 'failed', 'expired', 'unknown')),
    ADD COLUMN IF NOT EXISTS auth_health_status TEXT NOT NULL DEFAULT 'unknown'
        CHECK (auth_health_status IN ('verified', 'warning', 'failed', 'not_configured', 'unknown')),
    ADD COLUMN IF NOT EXISTS sending_readiness TEXT NOT NULL DEFAULT 'not_ready'
        CHECK (sending_readiness IN ('ready', 'warning', 'blocked', 'not_configured', 'not_ready')),
    ADD COLUMN IF NOT EXISTS inbound_readiness TEXT NOT NULL DEFAULT 'not_configured'
        CHECK (inbound_readiness IN ('ready', 'warning', 'blocked', 'not_configured'));

-- Backfill ownership_status for already-verified domains
UPDATE domains
   SET ownership_status = 'verified'
 WHERE ownership_verified_at IS NOT NULL
   AND ownership_status = 'pending';

ALTER TABLE domain_dns_jobs
    ADD COLUMN IF NOT EXISTS check_type TEXT NOT NULL DEFAULT 'diagnostics'
        CHECK (check_type IN ('verify', 'diagnostics', 'reverify', 'record')),
    ADD COLUMN IF NOT EXISTS target_record_id TEXT,
    ADD COLUMN IF NOT EXISTS check_version BIGINT;

ALTER TABLE domain_dns_jobs
    DROP CONSTRAINT IF EXISTS domain_dns_jobs_status_check;

ALTER TABLE domain_dns_jobs
    ADD CONSTRAINT domain_dns_jobs_status_check
        CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled'));

-- Prevent duplicate active verification jobs for the same domain and check_type
CREATE UNIQUE INDEX IF NOT EXISTS uq_domain_dns_jobs_active
    ON domain_dns_jobs (domain_id, check_type)
    WHERE status IN ('queued', 'running');
