-- Webmail persistence for mailbox contacts and signature preferences
CREATE TABLE IF NOT EXISTS webmail_contacts (
    id          UUID PRIMARY KEY,
    mailbox_id  UUID NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    email       CITEXT NOT NULL,
    company     TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (mailbox_id, email)
);

CREATE INDEX IF NOT EXISTS idx_webmail_contacts_mailbox
    ON webmail_contacts(mailbox_id, name);

CREATE TABLE IF NOT EXISTS webmail_settings (
    mailbox_id         UUID PRIMARY KEY REFERENCES mailboxes(id) ON DELETE CASCADE,
    signature_html     TEXT NOT NULL DEFAULT '',
    signature_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS webmail_scheduled_messages (
    id              UUID PRIMARY KEY,
    mailbox_id      UUID NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
    mailbox_email   CITEXT NOT NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    domain_id       UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    payload_json    JSONB NOT NULL,
    send_at         TIMESTAMPTZ NOT NULL,
    status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'dispatched', 'cancelled', 'failed')),
    error_message   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    dispatched_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_webmail_scheduled_due
    ON webmail_scheduled_messages(send_at) WHERE status = 'scheduled';
