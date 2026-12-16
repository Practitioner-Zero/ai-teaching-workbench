ALTER TABLE app_user
    ADD COLUMN IF NOT EXISTS email VARCHAR(255),
    ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_user_email
    ON app_user (lower(email))
    WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_verification_code (
    id UUID PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    code_hash VARCHAR(64) NOT NULL,
    client_ip VARCHAR(64),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    attempt_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_evc_email_purpose_created
    ON email_verification_code (email, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_evc_ip_created
    ON email_verification_code (client_ip, created_at DESC);
