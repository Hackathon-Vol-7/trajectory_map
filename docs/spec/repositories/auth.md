# 認証・ユーザー・セッション Repository 仕様（auth）

担当: バック①
状態: 初版（ハッカソン MVP）
関連: `docs/spec/models/auth.md`、`docs/spec/services/auth-api.md`

## 1. 目的

Go API におけるユーザー・セッション・監査ログのデータアクセス層（Repository）の抽象インターフェース、トランザクション制御、PostgreSQL 実装規約、およびテスト用インメモリ実装の契約を定める。

## 2. 設計方針

- サービス層は具体的な DB ドライバ（`pgx` 等）に依存せず、Go のインターフェースを通じて永続化する。
- テストおよび DB 未接続時の検証用に、同じインターフェースを満たすインメモリ実装を提供する（`sync.RWMutex` で保護し、読み書き時に値コピーを返す）。
- 時刻は Repository 内部で `time.Now()` を直接呼ばず、呼び出し側から UTC の `time.Time` を渡す。
- 複数テーブルや排他制御を伴う処理は `TransactionManager` で原子的に実行する。

## 3. 共通エラー

DB ドライバ固有エラーは上位へ漏らさず、以下のセンチネルエラーへ変換して返す。

| エラー変数 | 意味 | 主な発生条件 |
| --- | --- | --- |
| `ErrNotFound` | 対象レコードが存在しない | ID またはトークンハッシュに一致する行がない |
| `ErrConflict` | 一意制約違反または状態不整合 | `pending_registration` 以外への初回登録実行、重複キー |
| `ErrRefreshTokenReused` | ローテーション済みトークンの再利用検知 | `rotated_at IS NOT NULL` のセッションでリフレッシュを試行（同ファミリーを全失効させて返却） |
| `ErrSessionRevoked` | 失効済みセッション | `revoked_at IS NOT NULL` のセッションを参照・更新 |
| `ErrSessionExpired` | 有効期限切れセッション | `now >= expires_at` または `now >= absolute_expires_at` |

## 4. インターフェース

### 4.1 TransactionManager

```go
type TransactionManager interface {
    WithinTransaction(ctx context.Context, fn func(txCtx context.Context) error) error
}
```

- `txCtx` にトランザクションハンドルを格納し、配下の Repository メソッドは `txCtx` を受け取った場合に同一トランザクション上で実行する。
- `fn` が非 nil エラーを返した場合、またはパニックした場合はロールバックする。
- PostgreSQL の分離レベルは `READ COMMITTED` とし、セッションローテーションの競合は `SELECT ... FOR UPDATE` で直列化する。

### 4.2 UserRepository

```go
type CompleteRegistrationParams struct {
    UserID          uuid.UUID
    Name            string
    Color           model.AvatarColor
    AvatarURL       *string
    TermsVersion    string
    TermsAcceptedAt time.Time
    UpdatedAt       time.Time
}

type UpdateProfileParams struct {
    UserID       uuid.UUID
    Name         *string            // nil の場合は未更新
    Color        *model.AvatarColor // nil の場合は未更新
    SetAvatarURL bool               // true の場合のみ AvatarURL を反映（null クリア対応）
    AvatarURL    *string
    UpdatedAt    time.Time
}

type UserRepository interface {
    FindByID(ctx context.Context, id uuid.UUID) (*model.User, error)
    FindByAuth0Sub(ctx context.Context, auth0Sub string) (*model.User, error)
    FindOrCreateByAuth0Sub(ctx context.Context, newUser *model.User) (user *model.User, created bool, err error)
    CompleteRegistration(ctx context.Context, params CompleteRegistrationParams) (*model.User, error)
    UpdateProfile(ctx context.Context, params UpdateProfileParams) (*model.User, error)
    MarkDeleted(ctx context.Context, userID uuid.UUID, anonymizedName string, now time.Time) error
}
```

各メソッドの振る舞い:

1. `FindByID`: `id` で 1 件取得する。未存在時は `ErrNotFound`。`status = 'deleted'` の行も返却する（サービス層で `user_deleted` と `not_found` を区別するため）。
2. `FindByAuth0Sub`: `auth0_sub` で 1 件取得する。未存在時は `ErrNotFound`。
3. `FindOrCreateByAuth0Sub`: 同時初回ログイン時の競合を防ぐため、`INSERT INTO users (...) VALUES (...) ON CONFLICT (auth0_sub) DO NOTHING RETURNING ...` を実行する。挿入成功時は `(insertedUser, true, nil)`、競合で 0 行時は `SELECT ... FROM users WHERE auth0_sub = $1` を行い `(existingUser, false, nil)` を返す。
4. `CompleteRegistration`: `WHERE id = $1 AND status = 'pending_registration'` で更新し `RETURNING` で返す。0 行時は `FindByID` で確認し、未存在なら `ErrNotFound`、状態不一致なら `ErrConflict` を返す。
5. `UpdateProfile`: `WHERE id = $1 AND status = 'active'` で更新する。未指定項目は既存値を維持する。0 行時は未存在なら `ErrNotFound`、状態不一致なら `ErrConflict` を返す。
6. `MarkDeleted`: `UPDATE users SET status = 'deleted', name = $1, avatar_url = NULL, deleted_at = $2, updated_at = $2 WHERE id = $3 AND status <> 'deleted'` を実行する。0 行時は未存在なら `ErrNotFound`、すでに `deleted` なら `ErrConflict`。必ず `WithinTransaction` 内で `RevokeAllByUserID`・`AuditLogRepository.Record` とともに実行する。

### 4.3 AuthSessionRepository

```go
type RotateSessionParams struct {
    CurrentTokenHash string
    NewSessionID     uuid.UUID
    NewTokenHash     string
    IPAddress        *string
    UserAgent        *string
    SlidingTTL       time.Duration
    Now              time.Time
}

type AuthSessionRepository interface {
    Create(ctx context.Context, session *model.AuthSession) error
    FindByID(ctx context.Context, id uuid.UUID) (*model.AuthSession, error)
    FindByTokenHash(ctx context.Context, tokenHash string) (*model.AuthSession, error)
    Rotate(ctx context.Context, params RotateSessionParams) (*model.AuthSession, error)
    RevokeByID(ctx context.Context, sessionID uuid.UUID, userID uuid.UUID, reason model.RevokedReason, now time.Time) error
    RevokeFamily(ctx context.Context, familyID uuid.UUID, reason model.RevokedReason, now time.Time) error
    RevokeAllByUserID(ctx context.Context, userID uuid.UUID, reason model.RevokedReason, now time.Time) error
    DeleteExpired(ctx context.Context, before time.Time) (int64, error)
}
```

各メソッドの振る舞い:

1. `Create`: 新規 `auth_sessions` 行を挿入する。`token_hash` 衝突時は `ErrConflict`。
2. `FindByID`: 認証ミドルウェアやセッション確認から参照する。未存在時は `ErrNotFound`。
3. `FindByTokenHash`: リフレッシュトークンハッシュで検索する。未存在時は `ErrNotFound`。
4. `Rotate`（原子的ローテーション＆再利用検知）: 単一トランザクション内で以下を実行する。
   1. `SELECT ... FROM auth_sessions WHERE token_hash = $1 FOR UPDATE` で対象行をロック取得する。未存在時は `ErrNotFound`。
   2. `current.RotatedAt != nil` の場合、同一トランザクション内で `UPDATE auth_sessions SET revoked_at = $1, revoked_reason = 'token_reuse' WHERE token_family_id = $2 AND revoked_at IS NULL` を実行し、**トランザクションをコミットした上で** `ErrRefreshTokenReused` を返す（ロールバックして失効を取り消さない）。
   3. `current.RevokedAt != nil` の場合は `ErrSessionRevoked` を返す。
   4. `!params.Now.Before(current.ExpiresAt)` または `!params.Now.Before(current.AbsoluteExpiresAt)` の場合は `ErrSessionExpired` を返す。
   5. 既存行に `rotated_at = params.Now`, `last_used_at = params.Now` を設定し、`newExpiresAt = min(params.Now.Add(params.SlidingTTL), current.AbsoluteExpiresAt)` を算出して新規行を挿入する。
      - 継承フィールド: `user_id`, `token_family_id`, `device_id`, `device_name`, `platform`, `absolute_expires_at`
      - 新規・更新フィールド: `id`, `token_hash`, `ip_address`, `user_agent`, `expires_at`, `last_used_at`, `created_at`
   6. コミットし、新規作成した `AuthSession` を返す。
5. `RevokeByID`: `WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL` を更新する。すでに失効済みでもエラーにしない（冪等）。
6. `RevokeFamily`: `WHERE token_family_id = $1 AND revoked_at IS NULL` を更新する。
7. `RevokeAllByUserID`: `WHERE user_id = $1 AND revoked_at IS NULL` を更新する。
8. `DeleteExpired`: `DELETE FROM auth_sessions WHERE expires_at < $1 OR revoked_at < $1` を実行し削除件数を返す。盗用検知・監査の猶予期間として、運用時は `before = now - 7日` を渡す。

### 4.4 AuditLogRepository

```go
type AuditLogRepository interface {
    Record(ctx context.Context, entry *model.AuditLog) error
}
```

- `audit_logs` への追記（INSERT）のみを提供する。

## 5. キャッシュ方針

| 対象 | 方針 | 理由 |
| --- | --- | --- |
| Auth0 JWKS 公開鍵 | メモリキャッシュ（TTL: `AUTH0_JWKS_CACHE_TTL`、既定 5 分）。未知 `kid` 時は再取得 | Auth0 への過剰リクエスト防止と鍵ローテーション追従 |
| `users` / `auth_sessions` | キャッシュしない（DB 直接参照） | ログアウト・退会・利用停止・再利用検知を即時反映するため |

## 6. インメモリ実装規約（テスト・MVP 用）

- `MemoryAuthStore` に `users`・`sessions`・`auditLogs` を持ち、`sync.RWMutex` で保護する。
- `WithinTransaction` はスナップショット復元等でロールバックを再現する。ただし `Rotate` の再利用検知（`ErrRefreshTokenReused`）時は PostgreSQL 実装と同じくファミリー失効を確定させる。
- 取得・保存のたびに構造体とポインタフィールドをディープコピーし、呼び出し側からの内部状態変更を防ぐ。

## 7. 自己レビュー

- 10 人が読んで同じ Repository 層を作れるか: Go インターフェース、エラー契約、UPSERT 競合回避、`FOR UPDATE` 排他制御、再利用検知時のコミット保証、継承フィールド、インメモリ実装規約をすべて確定した。96/100。
