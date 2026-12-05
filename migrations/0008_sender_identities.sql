-- 0008_sender_identities.sql
-- Centralized Sender Identity Management + safe non-destructive migration of existing campaigns & sequences.

CREATE TABLE IF NOT EXISTS sender_identities (
    id                  UUID PRIMARY KEY,
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id           UUID NOT NULL REFERENCES domains(id) ON DELETE RESTRICT,
    name                TEXT NOT NULL,
    from_email          CITEXT NOT NULL,
    reply_to_email      CITEXT,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending', 'verified', 'failed')),
    verified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, from_email)
);

CREATE INDEX IF NOT EXISTS idx_sender_identities_org_status
    ON sender_identities (organization_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sender_identities_domain
    ON sender_identities (domain_id);

ALTER TABLE campaigns
    ADD COLUMN IF NOT EXISTS sender_identity_id UUID REFERENCES sender_identities(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS sender_migration_status TEXT NOT NULL DEFAULT 'ok'
        CHECK (sender_migration_status IN ('ok', 'needs_review'));

ALTER TABLE email_sequences
    ADD COLUMN IF NOT EXISTS sender_identity_id UUID REFERENCES sender_identities(id) ON DELETE SET NULL;

-- Safe non-destructive migration of existing broadcasts & sequences:
-- 1. Create authorized sender identities only when existing from_email matches an ownership-verified,
--    sending-enabled, non-suspended domain belonging to the same organization.
INSERT INTO sender_identities (
    id, organization_id, domain_id, name, from_email, reply_to_email, status, verification_status, verified_at
)
SELECT DISTINCT ON (c.organization_id, LOWER(c.from_email))
    c.id,
    c.organization_id,
    d.id,
    COALESCE(NULLIF(TRIM(c.from_name), ''), SPLIT_PART(c.from_email, '@', 1)),
    LOWER(TRIM(c.from_email)),
    NULLIF(TRIM(c.reply_to), ''),
    'active',
    'verified',
    d.ownership_verified_at
FROM campaigns c
JOIN domains d
  ON d.id = c.domain_id
 AND d.organization_id = c.organization_id
WHERE c.from_email IS NOT NULL
  AND POSITION('@' IN c.from_email) > 1
  AND LOWER(SPLIT_PART(TRIM(c.from_email), '@', 2)) = LOWER(d.domain_name::text)
  AND d.ownership_verified_at IS NOT NULL
  AND d.sending_enabled = TRUE
  AND d.is_suspended = FALSE
ON CONFLICT (organization_id, from_email) DO NOTHING;

-- 2. Link existing campaigns to their matching authorized sender identity.
UPDATE campaigns c
   SET sender_identity_id = si.id,
       sender_migration_status = 'ok'
  FROM sender_identities si
 WHERE si.organization_id = c.organization_id
   AND LOWER(si.from_email::text) = LOWER(TRIM(COALESCE(c.from_email, '')))
   AND c.sender_identity_id IS NULL;

-- 3. Flag any existing campaigns/drafts without a valid authorized sender identity for user review.
UPDATE campaigns
   SET sender_migration_status = 'needs_review'
 WHERE sender_identity_id IS NULL;

-- 4. Link existing sequences where matching authorized sender identity exists.
UPDATE email_sequences s
   SET sender_identity_id = si.id
  FROM sender_identities si
 WHERE si.organization_id = s.organization_id
   AND LOWER(si.from_email::text) = LOWER(TRIM(COALESCE(s.from_email, '')))
   AND s.sender_identity_id IS NULL;
