# 認証・ユーザー・セッションのデータモデル仕様（auth）

担当: バック①
状態: 初版（ハッカソン MVP）
関連: `docs/spec/services/auth-api.md`、`docs/spec/repositories/auth.md`、`docs/spec/models/team-game.md`

## 1. 目的

Auth0 によるユーザー認証およびアプリ独自セッション管理で使用するデータモデル、バリデーション、状態遷移、PostgreSQL スキーマを定める。

フロントエンドの `User` モデル（`docs/spec/models/team-game.md` の `id`、`name`、`color`）と上位互換を保ち、変換なしで画面・フローへ渡せる構造にする。

## 2. データの形

識別子は UUID v4 文字列、日時は UTC の RFC 3339 文字列（例: `"2026-12-18T05:30:00Z"`）とする。

### 2.1 User（利用者）

| JSON 項目 | Go 型 | DB カラム | 必須 | 説明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid.UUID` | `id` | 必須 | アプリ内部のユーザー ID（UUID v4）。チーム所属・権限判定の唯一の基準 |
| （非公開） | `string` | `auth0_sub` | 必須 | Auth0 の `sub` クレーム。API レスポンスには含めない |
| `name` | `string` | `name` | 必須 | 表示名。`pending_registration` 時は `""`、`deleted` 時は `"退会済みユーザー"` |
| `color` | `AvatarColor` | `color` | 必須 | アバター色。`mint` / `peach` / `yellow` / `lavender` / `blue`（初期値: `mint`） |
| `avatarUrl` | `*string` | `avatar_url` | 任意 | プロフィール画像 URL。未設定・退会時は `null` |
| `role` | `UserRole` | `role` | 必須 | 権限。`member` / `admin`（初期値: `member`） |
| `status` | `UserStatus` | `status` | 必須 | 状態。`pending_registration` / `active` / `suspended` / `deleted` |
| `termsVersion` | `*string` | `terms_version` | 任意 | 同意済み利用規約バージョン（例: `"2026-12-01"`）。未同意時は `null` |
| `termsAcceptedAt` | `*time.Time` | `terms_accepted_at` | 任意 | 利用規約同意日時（UTC）。未同意時は `null` |
| `createdAt` | `time.Time` | `created_at` | 必須 | 作成日時（UTC） |
| `updatedAt` | `time.Time` | `updated_at` | 必須 | 最終更新日時（UTC） |
| （非公開） | `*time.Time` | `deleted_at` | 任意 | 退会日時（UTC）。API レスポンスには含めない |

- `AvatarColor` は `mobile/src/theme.js` のアバター色（`mint` / `peach` / `yellow` / `lavender` / `blue`）に合わせる。
- `UserStatus` の意味:
  - `pending_registration`: 初回 Auth0 ログイン直後。表示名・利用規約同意が未完了
  - `active`: 登録完了済み。通常利用可能
  - `suspended`: 運用管理者により利用停止中
  - `deleted`: 退会済み（匿名化済み・終端状態）

### 2.2 AuthSession（セッション / リフレッシュトークン）

サーバー側で保持するセッションレコード。リフレッシュトークンローテーションごとに新レコードを発行し、同一の `token_family_id` で紐づける。

| Go 項目 / 型 | DB カラム | 必須 | 説明 |
| --- | --- | --- | --- |
| `ID uuid.UUID` | `id` | 必須 | セッション ID（UUID v4）。Access Token の `sid` クレームに格納 |
| `UserID uuid.UUID` | `user_id` | 必須 | 対象ユーザー ID |
| `TokenFamilyID uuid.UUID` | `token_family_id` | 必須 | ローテーション系列 ID（初回ログイン時に生成、リフレッシュ時は継承） |
| `TokenHash string` | `token_hash` | 必須 | Refresh Token 平文の SHA-256（小文字 hex 64 文字）。平文は保存しない |
| `DeviceID *string` | `device_id` | 任意 | 端末識別子 |
| `DeviceName *string` | `device_name` | 任意 | 端末表示名 |
| `Platform ClientPlatform` | `platform` | 必須 | `ios` / `android` / `web` / `unknown` |
| `IPAddress *string` | `ip_address` | 任意 | 発行・更新時のクライアント IP |
| `UserAgent *string` | `user_agent` | 任意 | `User-Agent`（最大 512 文字で切り詰め） |
| `ExpiresAt time.Time` | `expires_at` | 必須 | スライディング有効期限（`absolute_expires_at` が上限） |
| `AbsoluteExpiresAt time.Time` | `absolute_expires_at` | 必須 | セッション系列の絶対有効期限（ローテーションで延長しない） |
| `LastUsedAt time.Time` | `last_used_at` | 必須 | 最終利用日時（UTC） |
| `RotatedAt *time.Time` | `rotated_at` | 任意 | ローテーションで消費された日時。非 NULL の再利用は盗用とみなす |
| `RevokedAt *time.Time` | `revoked_at` | 任意 | 失効日時 |
| `RevokedReason *RevokedReason` | `revoked_reason` | 任意 | `logout` / `logout_all` / `token_reuse` / `user_deleted` / `user_suspended` / `admin_revoke` |
| `CreatedAt time.Time` | `created_at` | 必須 | 作成日時（UTC） |

### 2.3 AccessTokenClaims（アプリ発行 JWT クレーム）

署名方式は `HS256`。

| クレーム | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `iss` | `string` | 必須 | 発行者（`APP_JWT_ISSUER`） |
| `aud` | `[]string` | 必須 | 対象（`APP_JWT_AUDIENCE` の単一要素配列） |
| `sub` | `string` | 必須 | アプリ内部ユーザー ID（`user.id`） |
| `sid` | `string` | 必須 | セッション ID（`auth_sessions.id`） |
| `role` | `string` | 必須 | ユーザー権限（`member` / `admin`） |
| `status` | `string` | 必須 | 発行時のユーザー状態（`pending_registration` / `active`） |
| `iat` | `int64` | 必須 | 発行時刻（Unix 秒） |
| `exp` | `int64` | 必須 | 有効期限（Unix 秒、`iat + ACCESS_TOKEN_TTL`） |
| `jti` | `string` | 必須 | JWT 一意識別子（UUID v4） |

### 2.4 Auth0VerifiedIdentity（Auth0 検証済み結果）

| Go 項目 / 型 | 必須 | 説明 |
| --- | --- | --- |
| `Sub string` | 必須 | Auth0 の `sub` クレーム（空文字不可） |
| `Issuer string` | 必須 | 検証済み `iss` |
| `Audience []string` | 必須 | 検証済み `aud` |
| `ExpiresAt time.Time` | 必須 | 有効期限 |
| `IssuedAt time.Time` | 必須 | 発行時刻 |

### 2.5 AuditLog（監査記録）

要件定義書 NFR-06 に基づき、認証・アカウントの重要操作を追記専用で記録する。

| Go 項目 / 型 | DB カラム | 必須 | 説明 |
| --- | --- | --- | --- |
| `ID uuid.UUID` | `id` | 必須 | 監査ログ ID（UUID v4） |
| `ActorUserID *uuid.UUID` | `actor_user_id` | 任意 | 操作ユーザー ID（未特定時は `NULL`） |
| `Action AuditAction` | `action` | 必須 | 操作種別 |
| `TargetType string` | `target_type` | 必須 | `"user"` / `"auth_session"` |
| `TargetID string` | `target_id` | 必須 | 対象 ID |
| `Metadata map[string]string` | `metadata` | 任意 | 補足情報（JSONB）。トークン平文・秘密鍵・緯度経度は含めない |
| `IPAddress *string` | `ip_address` | 任意 | 実行元 IP |
| `TraceID string` | `trace_id` | 必須 | 追跡 ID |
| `CreatedAt time.Time` | `created_at` | 必須 | 発生日時（UTC） |

`AuditAction` の値: `auth.session.created` / `auth.user.registered` / `auth.session.refreshed` / `auth.session.reuse_detected` / `auth.session.revoked` / `auth.user.profile_updated` / `auth.user.deleted`

### 2.6 ErrorResponse（共通エラー）

`docs/spec/services/game-api.md` 2.1 章と同じ形式を使う。

```json
{
  "error": {
    "code": "invalid_request",
    "message": "入力内容を確認してください。",
    "traceId": "7d9c2a5e-4e82-4d30-9f11-8e6f4a2c1b09",
    "details": {
      "fields": [
        { "field": "name", "reason": "1文字以上24文字以下で入力してください。" }
      ]
    }
  }
}
```

- `code`: 小文字スネークケースの機械判定用コード
- `message`: 利用者にそのまま表示できる日本語メッセージ
- `traceId`: リクエストごとの追跡 ID（`X-Request-Id` と一致）
- `details`: 追加情報オブジェクト。無い場合は省略

## 3. 状態遷移

### 3.1 UserStatus

- 開始 → `pending_registration`（初回 Auth0 認証成功）
- `pending_registration` → `active`（初回登録完了: `POST /api/v1/auth/register`）
- `pending_registration` → `deleted`（退会: `DELETE /api/v1/users/me`）
- `active` → `suspended`（運用管理者による利用停止）
- `suspended` → `active`（運用管理者による停止解除）
- `active` → `deleted`（退会: `DELETE /api/v1/users/me`）
- `suspended` → `deleted`（運用管理者による削除）
- `deleted` は終端状態とし、同一 `auth0_sub` からの再ログイン・状態復帰は不可とする。

### 3.2 AuthSession

- 開始 → `active`（ログインまたはリフレッシュで発行）
- `active` → `rotated`（正常なリフレッシュで `rotated_at` 設定・新セッション発行）
- `active` → `revoked`（ログアウト・退会・利用停止・ファミリー失効で `revoked_at` 設定）
- `active` → `expired`（`expires_at` または `absolute_expires_at` 到達）
- `rotated` → `revoked`（再利用検知時に同一 `token_family_id` 全体を失効）

## 4. バリデーション規則

| 項目 | 規則 | 正規化・補足 |
| --- | --- | --- |
| `name` | Unicode コードポイント数（`utf8.RuneCountInString`）で 1〜24 文字。制御文字（`U+0000`〜`U+001F`、`U+007F`）と改行を禁止 | 検証前に `strings.TrimSpace` で前後空白除去。空白のみは 0 文字として拒否 |
| `color` | `mint` / `peach` / `yellow` / `lavender` / `blue` のいずれか | 初回登録時の省略値は `mint`。更新時の省略は未変更 |
| `avatarUrl` | `null` または `https://` で始まる絶対 URL（UTF-8 で最大 2048 バイト）。ホスト空、空白・制御文字、プライベート IP / localhost は拒否（開発環境除く設定可）。`http://` / `data:` / `javascript:` / 相対パス不可 | 空文字 `""` は不可（削除時は `null` を送る） |
| `termsVersion` | 非空文字列、最大 32 文字。`REQUIRED_TERMS_VERSION` と完全一致 | 不一致時は `400 terms_version_mismatch` |
| `termsAgreed` | 初回登録時は `true` 必須 | `false` または未指定は `400 invalid_request` |
| `auth0AccessToken` | 非空文字列、最大 8192 バイト、JWT 3 セグメント構造 | 署名・クレーム検証は Auth0 JWKS 検証器が実施 |
| `refreshToken` | 非空文字列、Base64URL（パディングなし）43 文字 | 形式不正は DB 照会前に `401 refresh_token_invalid` |
| `deviceId` | 任意、最大 128 文字、印字可能 ASCII（`0x21`〜`0x7E`）のみ | 前後空白除去後、空文字なら `null` 扱い |
| `deviceName` | 任意、最大 128 文字（コードポイント数）、制御文字禁止 | 前後空白除去後、空文字なら `null` 扱い |
| `platform` | `ios` / `android` / `web` / `unknown` のいずれか | 省略時は `unknown` |
| `reason`（退会理由） | 任意、最大 200 文字（コードポイント数）、改行以外の制御文字禁止 | 前後空白除去後、空文字なら省略扱い |

## 5. PostgreSQL スキーマ

PostgreSQL 16 以上を前提とし、日時はすべて `TIMESTAMPTZ`（UTC）で保存する。

```sql
CREATE TABLE users (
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

CREATE INDEX idx_users_status ON users (status);

CREATE TABLE auth_sessions (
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

CREATE INDEX idx_auth_sessions_user_active
    ON auth_sessions (user_id)
    WHERE revoked_at IS NULL AND rotated_at IS NULL;

CREATE INDEX idx_auth_sessions_family_id ON auth_sessions (token_family_id);
CREATE INDEX idx_auth_sessions_expires_at ON auth_sessions (expires_at);

CREATE TABLE audit_logs (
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

CREATE INDEX idx_audit_logs_actor_created ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX idx_audit_logs_trace_id ON audit_logs (trace_id);
```

## 6. 自己レビュー

- 10 人が読んで同じモデル・スキーマを作れるか: JSON / Go / PostgreSQL の対応、`team-game.md` および `game-api.md` との互換性、状態遷移、バリデーション、CHECK 制約まで一意に定義した。96/100。
