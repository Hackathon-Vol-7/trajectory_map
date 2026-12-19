-- 認証・ユーザー・セッション・監査ログの初期スキーマ
-- 仕様: docs/spec/models/auth.md 5章

CREATE TABLE IF NOT EXISTS users (
    id                UUID PRIMARY KEY,
    auth0_sub         TEXT NOT NULL UNIQUE,
    name              VARCHAR(24) NOT NULL DEFAULT '',
    color             VARCHAR(16) NOT NULL DEFAULT 'mint'
                      CHECK (color IN ('mint', 'peach', 'yellow', 'lavender', 'blue')),
    avatar_url        TEXT NULL,
    role              VARCHAR(16) NOT NULL DEFAULT 'member'
                      CHECK (role IN ('member', 'admin')),
    status            VARCHAR(32) NOT NULL DEFAULT 'pending_registration'
                      CHECK (status IN ('pending_registration', 'active', 'suspended', 'deleted')),
    terms_version     VARCHAR(32) NULL,
    terms_accepted_at TIMESTAMPTZ NULL,
    created_at        TIMESTAMPTZ NOT NULL,
    updated_at        TIMESTAMPTZ NOT NULL,
    deleted_at        TIMESTAMPTZ NULL,
    CHECK (
        (status <> 'active') OR (char_length(name) BETWEEN 1 AND 24 AND terms_version IS NOT NULL AND terms_accepted_at IS NOT NULL)
    ),
    CHECK (
        (status <> 'deleted') OR (deleted_at IS NOT NULL AND avatar_url IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_users_status ON users (status);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id                  UUID PRIMARY KEY,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    token_family_id     UUID NOT NULL,
    token_hash          CHAR(64) NOT NULL UNIQUE,
    device_id           VARCHAR(128) NULL,
    device_name         VARCHAR(128) NULL,
    platform            VARCHAR(16) NOT NULL DEFAULT 'unknown'
                        CHECK (platform IN ('ios', 'android', 'web', 'unknown')),
    ip_address          INET NULL,
    user_agent          VARCHAR(512) NULL,
    expires_at          TIMESTAMPTZ NOT NULL,
    absolute_expires_at TIMESTAMPTZ NOT NULL,
    last_used_at        TIMESTAMPTZ NOT NULL,
    rotated_at          TIMESTAMPTZ NULL,
    revoked_at          TIMESTAMPTZ NULL,
    revoked_reason      VARCHAR(32) NULL
                        CHECK (revoked_reason IS NULL OR revoked_reason IN (
                            'logout', 'logout_all', 'token_reuse', 'user_deleted', 'user_suspended', 'admin_revoke'
                        )),
    created_at          TIMESTAMPTZ NOT NULL,
    CHECK (expires_at <= absolute_expires_at)
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active
    ON auth_sessions (user_id)
    WHERE revoked_at IS NULL AND rotated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_family_id ON auth_sessions (token_family_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
    id            UUID PRIMARY KEY,
    actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    action        VARCHAR(64) NOT NULL,
    target_type   VARCHAR(32) NOT NULL,
    target_id     TEXT NOT NULL,
    metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address    INET NULL,
    trace_id      VARCHAR(64) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_trace_id ON audit_logs (trace_id);
