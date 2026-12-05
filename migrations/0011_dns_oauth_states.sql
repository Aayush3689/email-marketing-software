-- Short-lived PKCE + CSRF state store for DNS provider OAuth authorization flows
CREATE TABLE IF NOT EXISTS dns_oauth_states (
    id              UUID PRIMARY KEY,
    state_hash      TEXT NOT NULL UNIQUE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL,
    provider_id     TEXT NOT NULL,
    domain_id       UUID REFERENCES domains(id) ON DELETE SET NULL,
    code_verifier   TEXT NOT NULL,
    redirect_uri    TEXT NOT NULL,
    return_to       TEXT NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dns_oauth_states_expires
    ON dns_oauth_states(expires_at);
