-- Universal Multi-Provider Automatic DNS Management Platform
-- Supports encrypted provider connections, zone bindings, approved change plans,
-- async propagation tracking, drift detection, and credential-free audit trails.

CREATE TABLE IF NOT EXISTS dns_provider_connections (
    id                      UUID PRIMARY KEY,
    organization_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider_id             TEXT NOT NULL,
    label                   TEXT NOT NULL,
    auth_type               TEXT NOT NULL CHECK (auth_type IN ('oauth', 'scoped_token', 'api_key_secret', 'iam_role', 'domain_connect')),
    environment             TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('sandbox', 'production')),
    status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'error')),
    encrypted_credentials   BYTEA NOT NULL,
    encrypted_dek           BYTEA NOT NULL,
    kek_version             INTEGER NOT NULL DEFAULT 1,
    credential_fingerprint  TEXT NOT NULL,
    metadata_json           JSONB NOT NULL DEFAULT '{}'::JSONB,
    last_validated_at       TIMESTAMPTZ,
    last_error              TEXT,
    created_by              UUID,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dns_provider_connections_org
    ON dns_provider_connections(organization_id, provider_id, status);

CREATE TABLE IF NOT EXISTS domain_dns_bindings (
    domain_id               UUID PRIMARY KEY REFERENCES domains(id) ON DELETE CASCADE,
    organization_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    connection_id           UUID REFERENCES dns_provider_connections(id) ON DELETE SET NULL,
    provider_id             TEXT,
    zone_id                 TEXT,
    zone_name               TEXT,
    detected_provider_id    TEXT,
    detected_nameservers    TEXT[] NOT NULL DEFAULT '{}',
    registrar_hint          TEXT,
    detection_confidence    TEXT NOT NULL DEFAULT 'unknown' CHECK (detection_confidence IN ('high', 'medium', 'low', 'unknown')),
    auto_sync_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
    drift_status            TEXT NOT NULL DEFAULT 'clean' CHECK (drift_status IN ('clean', 'drifted', 'ignored', 'error')),
    drift_details_json      JSONB,
    last_synced_at          TIMESTAMPTZ,
    last_drift_checked_at   TIMESTAMPTZ,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_domain_dns_bindings_org
    ON domain_dns_bindings(organization_id, drift_status);

CREATE TABLE IF NOT EXISTS dns_change_operations (
    id                      UUID PRIMARY KEY,
    organization_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id               UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    connection_id           UUID REFERENCES dns_provider_connections(id) ON DELETE SET NULL,
    provider_id             TEXT NOT NULL,
    zone_id                 TEXT NOT NULL,
    zone_name               TEXT NOT NULL,
    initiated_by            UUID,
    idempotency_key         TEXT,
    status                  TEXT NOT NULL CHECK (
        status IN (
            'planned',
            'approved',
            'applying',
            'waiting_propagation',
            'verified',
            'partial_failure',
            'failed',
            'manual_required'
        )
    ),
    plan_json               JSONB NOT NULL,
    provider_change_id      TEXT,
    execution_results_json  JSONB,
    verification_status     TEXT,
    verification_attempts   INTEGER NOT NULL DEFAULT 0,
    next_verify_at          TIMESTAMPTZ,
    error_message           TEXT,
    approved_at             TIMESTAMPTZ,
    completed_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dns_change_ops_idempotency
    ON dns_change_operations(organization_id, domain_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dns_change_ops_verify_due
    ON dns_change_operations(next_verify_at)
    WHERE status IN ('waiting_propagation', 'applying');

CREATE TABLE IF NOT EXISTS dns_operation_audit_logs (
    id                       UUID PRIMARY KEY,
    organization_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id                UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    operation_id             UUID REFERENCES dns_change_operations(id) ON DELETE SET NULL,
    provider_id              TEXT NOT NULL,
    zone_id                  TEXT NOT NULL,
    actor_user_id            UUID,
    record_type              TEXT NOT NULL,
    record_hostname          TEXT NOT NULL,
    action                   TEXT NOT NULL,
    previous_value           TEXT,
    new_value                TEXT,
    provider_response_status TEXT,
    verification_result      TEXT,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dns_op_audit_domain_time
    ON dns_operation_audit_logs(organization_id, domain_id, created_at DESC);
