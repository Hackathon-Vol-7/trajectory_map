# Auth0 ユーザー認証・セッション管理 API 仕様（auth-api）

担当: バック①
状態: 初版（ハッカソン MVP）。他担当との合意・要確認事項は 12 章にまとめる。
関連: `docs/spec/models/auth.md`、`docs/spec/repositories/auth.md`、`docs/spec/services/game-api.md`、`docs/spec/models/team-game.md`

## 1. 目的

モバイルアプリ（React Native / Expo）と Go API（Gin）の間で、Auth0 によるユーザー認証とアプリ独自セッションの保持・更新・失効を行う HTTP JSON API の契約を定める（要件定義書 FR-A01〜A04、API-01）。

既存の `api/cmd/server/main.go` にある仮エンドポイント `POST /api/register` は、本仕様の `POST /api/v1/auth/session` および `POST /api/v1/auth/register` に置き換える。

### 1.1 認証・セッション方式（ハイブリッド方式）

1. モバイルアプリが Auth0 Universal Login（Authorization Code Flow + PKCE）でログインし、本 API 向けの **Auth0 Access Token（JWT）** を取得する。
2. モバイルアプリは Auth0 Access Token を `POST /api/v1/auth/session` へ送る。Go API は Auth0 の JWKS で検証し、アプリ内ユーザーを特定（初回は `pending_registration` として仮作成）した上で、**アプリ独自の Access Token（短命 JWT）** と **Refresh Token（長命不透明トークン）** を発行する。
3. 以降の全 API 通信は `Authorization: Bearer <appAccessToken>` を付与する。Go API は共通ミドルウェアで JWT と `auth_sessions` を検証し、操作ユーザーを特定する。
4. Access Token 期限切れ時は `POST /api/v1/auth/refresh` でリフレッシュトークンをローテーションする。ログアウト・退会・不正再利用検知時はサーバー側でセッションを即時失効させる。

## 2. 共通ルール

| 項目 | ルール |
| --- | --- |
| URL | `/api/v1` から始める |
| 形式 | リクエスト・レスポンスとも JSON（UTF-8）。未知の JSON フィールドは前方互換性のため無視する |
| 認証 | `Authorization: Bearer <appAccessToken>`。操作ユーザーはトークンと `auth_sessions` から特定する |
| 追跡 ID | リクエストヘッダー `X-Request-Id`（1〜64 文字、`^[A-Za-z0-9._-]+$`）があれば採用し、無ければ UUID v4 を生成する。全レスポンスの `X-Request-Id` とエラー JSON の `error.traceId` に同じ値を返す |
| キャッシュ | 認証・ユーザー系レスポンスにはすべて `Cache-Control: no-store` と `Pragma: no-cache` を付与する |
| 時刻 | UTC の RFC 3339 文字列（例: `"2026-12-18T05:30:00Z"`） |
| ID | UUID v4 文字列 |

### 2.1 エラーの形

`docs/spec/services/game-api.md` 2.1 章と共通の形式を使う。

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

全 API 共通のエラー（`game-api.md` と統一）:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 400 | `invalid_request` | JSON が読めない、必須項目が無い、型・範囲が違う |
| 401 | `unauthorized` | トークンが無い・形式不正・署名不正 |
| 403 | `forbidden` | 操作権限が無い |
| 404 | `not_found` | 対象リソースが存在しない |
| 429 | `rate_limited` | レート制限超過（`Retry-After` ヘッダー付与） |
| 500 | `internal_error` | サーバー内部のエラー |

認証・アカウント固有のエラーコード:

| HTTP | `code` | 利用者向け既定 `message` | クライアント推奨挙動 |
| --- | --- | --- | --- |
| 400 | `terms_version_mismatch` | 最新の利用規約への同意が必要です。 | 最新規約を再表示 |
| 401 | `token_expired` | セッションの有効期限が切れました。 | `/api/v1/auth/refresh` を 1 回試行 |
| 401 | `session_revoked` | セッションが無効になりました。再度ログインしてください。 | ローカルトークン破棄→ログイン画面へ |
| 401 | `auth0_token_invalid` | 認証に失敗しました。もう一度ログインしてください。 | Auth0 ログインを再実行 |
| 401 | `refresh_token_invalid` | セッションが無効です。再度ログインしてください。 | ローカルトークン破棄→ログイン画面へ |
| 401 | `refresh_token_expired` | セッションの有効期限が切れました。再度ログインしてください。 | ローカルトークン破棄→ログイン画面へ |
| 401 | `refresh_token_revoked` | ログアウトされたか、セッションが無効になりました。再度ログインしてください。 | ローカルトークン破棄→ログイン画面へ |
| 401 | `refresh_token_reused` | セキュリティ保護のためセッションを終了しました。再度ログインしてください。 | ローカルトークン破棄→警告表示しログイン画面へ |
| 403 | `registration_required` | プロフィール登録を完了してください。 | 初回登録画面へ遷移 |
| 403 | `user_suspended` | このアカウントは現在利用停止中です。 | 利用停止案内を表示しローカル破棄 |
| 403 | `user_deleted` | このアカウントは退会済みです。 | 退会済み案内を表示しローカル破棄 |
| 409 | `already_registered` | すでに登録が完了しています。 | `/api/v1/users/me` を再取得しホームへ |
| 503 | `auth0_unavailable` | 認証サービスに接続できません。時間をおいて再度お試しください。 | 再試行ボタンを表示 |

## 3. 環境変数・トークン・ミドルウェア仕様

### 3.1 環境変数

ハードコーディングを禁止し、起動時に読み込む。必須値が未設定または不正な場合は即座に終了（fail-fast）する。

| 環境変数名 | 必須 | 既定値 | 仕様 |
| --- | --- | --- | --- |
| `PORT` | 任意 | `8080` | 待受ポート |
| `AUTH0_DOMAIN` | 必須 | なし | Auth0 ドメイン（例: `example.jp.auth0.com`）。スキーム・末尾スラッシュ不要 |
| `AUTH0_AUDIENCE` | 必須 | なし | Auth0 API Identifier（例: `https://api.track-mapping.example`） |
| `AUTH0_JWKS_CACHE_TTL` | 任意 | `5m` | JWKS キャッシュ有効期間（最小 `1m`） |
| `AUTH0_CLOCK_SKEW` | 任意 | `60s` | Auth0 JWT 時刻ずれ許容幅 |
| `APP_JWT_SECRET` | 必須 | なし | アプリ JWT（`HS256`）署名鍵。UTF-8 で 32 バイト以上必須。ログ出力禁止 |
| `APP_JWT_ISSUER` | 任意 | `track-mapping-api` | アプリ JWT の `iss` |
| `APP_JWT_AUDIENCE` | 任意 | `track-mapping-mobile` | アプリ JWT の `aud` |
| `APP_JWT_CLOCK_SKEW` | 任意 | `5s` | アプリ JWT 時刻ずれ許容幅 |
| `ACCESS_TOKEN_TTL` | 任意 | `15m` | アプリ Access Token 有効期間 |
| `REFRESH_TOKEN_TTL` | 任意 | `720h`（30 日） | Refresh Token のスライディング有効期間 |
| `REFRESH_TOKEN_ABSOLUTE_TTL` | 任意 | `2160h`（90 日） | セッション系列の絶対有効期間（`>= REFRESH_TOKEN_TTL`） |
| `REQUIRED_TERMS_VERSION` | 必須 | なし | 初回登録時に同意が必要な利用規約バージョン（例: `2026-12-01`） |
| `DATABASE_URL` | 必須（DB 使用時） | なし | PostgreSQL 接続文字列 |
| `CORS_ALLOWED_ORIGINS` | 任意 | `*`（開発時のみ） | 許可 Origin（カンマ区切り） |
| `AUTH_RATE_LIMIT_PER_MIN` | 任意 | `30` | 未認証エンドポイントの IP あたり 1 分間上限 |

### 3.2 Auth0 Access Token 検証

- 検証対象は **Auth0 Access Token**（`aud` に `AUTH0_AUDIENCE` を含む JWT）のみとし、Auth0 ID Token は受け入れない。
- `github.com/auth0/go-jwt-middleware/v2/jwks`（`NewCachingProvider`）と `validator` を使用する。
- 検証条件: 署名アルゴリズムが `RS256`、JWKS（`https://{AUTH0_DOMAIN}/.well-known/jwks.json`、HTTP タイムアウト 5 秒）で署名一致、`iss == "https://{AUTH0_DOMAIN}/"`、`aud` に `AUTH0_AUDIENCE` を含む、`exp` 有効（`AUTH0_CLOCK_SKEW` 許容）、`sub` 非空。
- JWKS 取得に失敗しキャッシュにも該当 `kid` が無い場合は `503 auth0_unavailable` を返す。

### 3.3 アプリ発行トークン

- **Access Token**: `github.com/golang-jwt/jwt/v5` を用い `HS256` で署名する。クレームは `docs/spec/models/auth.md` 2.3 章に従う。レスポンスの `expiresIn` は有効秒数（整数、例: `900`）。
- **Refresh Token**: `crypto/rand` で 32 バイト乱数を生成し `base64.RawURLEncoding`（43 文字）で返す。DB には `sha256.Sum256` の小文字 hex（64 文字）のみ保存する。

### 3.4 共通認証ミドルウェア（全 API 共通）

バック②（`game-api`）を含む全保護 API で再利用するため、以下の 2 段階ミドルウェアを提供する。

1. `RequireAuth`（認証必須・登録状態不問）
   1. `Authorization` ヘッダーから `Bearer <token>` を抽出。未指定・形式不正は `401 unauthorized`。
   2. `HS256` のみ許可（`jwt.WithValidMethods`）し、`iss`, `aud`, `exp`, `sub`, `sid` を `APP_JWT_CLOCK_SKEW` 許容で検証。期限切れは `401 token_expired`、それ以外は `401 unauthorized`。
   3. `AuthSessionRepository.FindByID(sid)` を照会する。
      - 未存在、`session.UserID != sub`、`revoked_at != nil`、`rotated_at != nil` のいずれかなら `401 session_revoked`。
      - `!now.Before(session.ExpiresAt)` または `!now.Before(session.AbsoluteExpiresAt)` なら `401 token_expired`。
   4. `UserRepository.FindByID(sub)` を照会する。
      - 未存在: `401 unauthorized`
      - `status == "suspended"`: `403 user_suspended`
      - `status == "deleted"`: `403 user_deleted`
   5. Gin コンテキストへ以下のキーを設定し、ヘルパー関数（`authmw.UserID(c)` / `authmw.AuthUser(c)`）から取得できるようにする。

| Gin Context キー | 型 | 説明 |
| --- | --- | --- |
| `userId` | `string`（UUID 文字列） | 操作中ユーザーの ID（`game-api` 等から参照） |
| `sessionId` | `string`（UUID 文字列） | 現在のセッション ID |
| `userRole` | `string` | `member` / `admin` |
| `authUser` | `*model.User` | 検証済みユーザー情報全体 |

2. `RequireActiveUser`（`RequireAuth` の直後に適用）
   - `authUser.Status != "active"` の場合は `403 registration_required` を返す。
   - `PATCH /api/v1/users/me` およびチーム・ゲーム・チェックイン・採点など全業務 API に適用する。

---

## 4. セッションを作成する（ログイン / 仮アカウント作成）

Auth0 で取得した Access Token を検証し、アプリ独自のセッション（Access Token + Refresh Token）を発行する。

```
POST /api/v1/auth/session
```

認証: 不要（未認証レート制限対象）

リクエスト:

```json
{
  "auth0AccessToken": "eyJhbGciOiJSUzI1NiIs...",
  "device": {
    "deviceId": "ios-device-uuid-001",
    "deviceName": "iPhone 16",
    "platform": "ios"
  }
}
```

- `auth0AccessToken`（必須）: Auth0 Access Token
- `device`（任意）: 未指定時は `platform = "unknown"`、他は `null`

処理:

1. リクエスト JSON とバリデーションを検証する。
2. 3.2 章の手順で Auth0 Access Token を検証し、`sub` を得る。
3. `UserRepository.FindOrCreateByAuth0Sub` を実行する（新規時は `status = "pending_registration"`, `name = ""`, `color = "mint"`, `role = "member"`）。
4. ユーザー状態を確認する。`suspended` は `403 user_suspended`、`deleted` は `403 user_deleted`。
5. 新規 `sessionId`・`tokenFamilyId`・`refreshToken` を生成し、`auth_sessions` へ保存する（`expires_at = now + REFRESH_TOKEN_TTL`、`absolute_expires_at = now + REFRESH_TOKEN_ABSOLUTE_TTL`）。
6. アプリ Access Token を生成し、監査ログ `auth.session.created` を記録する。

成功: `200`

```json
{
  "tokenType": "Bearer",
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "expiresIn": 900,
  "refreshToken": "k9F2xP8qL1mN4vR7wZ0cB3dH6jS5tY8uA2eG9iK1oP4",
  "refreshExpiresAt": "2027-01-17T05:30:00Z",
  "sessionId": "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  "needsRegistration": true,
  "requiredTermsVersion": "2026-12-01",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "",
    "color": "mint",
    "avatarUrl": null,
    "role": "member",
    "status": "pending_registration",
    "termsVersion": null,
    "termsAcceptedAt": null,
    "createdAt": "2026-12-18T05:30:00Z",
    "updatedAt": "2026-12-18T05:30:00Z"
  }
}
```

- `needsRegistration`: `user.status == "pending_registration"` なら `true`、`"active"` なら `false`。

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 400 | `invalid_request` | JSON 不正またはフィールド検証エラー |
| 401 | `auth0_token_invalid` | Auth0 トークン検証失敗 |
| 403 | `user_suspended` | 利用停止中アカウント |
| 403 | `user_deleted` | 退会済みアカウント |
| 429 | `rate_limited` | レート制限超過 |
| 503 | `auth0_unavailable` | Auth0 JWKS 取得不可 |

---

## 5. 初回ユーザー登録を完了する

`pending_registration` 状態のユーザーに表示名・アバター色・利用規約同意を登録し、`active` に遷移させる。

```
POST /api/v1/auth/register
```

認証: `RequireAuth`

リクエスト:

```json
{
  "name": "すなお",
  "color": "mint",
  "avatarUrl": null,
  "termsVersion": "2026-12-01",
  "termsAgreed": true
}
```

- `name`（必須）: 表示名（前後空白除去後 1〜24 文字）
- `color`（任意）: 省略時は `"mint"`
- `avatarUrl`（任意）: 省略時は `null`
- `termsVersion`（必須）: `REQUIRED_TERMS_VERSION` と一致すること
- `termsAgreed`（必須）: `true` 必須

処理:

1. `authUser.Status == "active"` なら `409 already_registered` を返す。
2. 入力を検証する。`termsVersion != REQUIRED_TERMS_VERSION` は `400 terms_version_mismatch`。
3. 単一トランザクション内で `UserRepository.CompleteRegistration` と監査ログ `auth.user.registered` を実行する。同時競合時は先着 1 件のみ成功し、後続は `409 already_registered`。監査ログ書き込み失敗時はロールバックして `500 internal_error`。
4. `status: "active"` を反映した新しいアプリ Access Token を再発行する（Refresh Token は現行セッションのものを継続利用）。

成功: `200`

```json
{
  "tokenType": "Bearer",
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "expiresIn": 900,
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "すなお",
    "color": "mint",
    "avatarUrl": null,
    "role": "member",
    "status": "active",
    "termsVersion": "2026-12-01",
    "termsAcceptedAt": "2026-12-18T05:31:00Z",
    "createdAt": "2026-12-18T05:30:00Z",
    "updatedAt": "2026-12-18T05:31:00Z"
  }
}
```

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 400 | `invalid_request` | 入力検証エラー |
| 400 | `terms_version_mismatch` | 利用規約バージョン不一致 |
| 409 | `already_registered` | すでに登録完了済み |

---

## 6. トークンを更新する（リフレッシュ）

Refresh Token を検証・ローテーションし、新しい Access Token と Refresh Token のペアを発行する。

```
POST /api/v1/auth/refresh
```

認証: 不要（未認証レート制限対象）

リクエスト:

```json
{
  "refreshToken": "k9F2xP8qL1mN4vR7wZ0cB3dH6jS5tY8uA2eG9iK1oP4"
}
```

処理:

1. `refreshToken` の形式（Base64URL 43 文字）を検証する。不正時は `401 refresh_token_invalid`。
2. SHA-256 ハッシュを算出し、`AuthSessionRepository.Rotate` を実行する（`SlidingTTL = REFRESH_TOKEN_TTL`）。
   - `ErrNotFound` → `401 refresh_token_invalid`
   - `ErrRefreshTokenReused` → 監査ログ `auth.session.reuse_detected` を記録して `401 refresh_token_reused`（監査ログ記録が失敗してもファミリー失効は確定させ、構造化エラーログ出力の上で `401 refresh_token_reused` を返す）
   - `ErrSessionRevoked` → `401 refresh_token_revoked`
   - `ErrSessionExpired` → `401 refresh_token_expired`
3. `UserRepository.FindByID` で対象ユーザーを取得する。
   - 未存在 → 新セッションを失効して `401 refresh_token_invalid`
   - `suspended` → 全セッションを `user_suspended` で失効して `403 user_suspended`
   - `deleted` → 全セッションを `user_deleted` で失効して `403 user_deleted`
4. 新規 `session.ID` と最新 `user` 情報で Access Token を発行し、監査ログ `auth.session.refreshed` を記録する。

成功: `200`

```json
{
  "tokenType": "Bearer",
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "expiresIn": 900,
  "refreshToken": "m2Q8vL4nK7pW9xC1zB5fH3jR6tY0uD8eA4gS2iM9oV1",
  "refreshExpiresAt": "2027-01-17T06:00:00Z",
  "sessionId": "8c1402a1-6b12-49e0-a211-94c1d2e3f4a5",
  "needsRegistration": false,
  "requiredTermsVersion": "2026-12-01",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "すなお",
    "color": "mint",
    "avatarUrl": null,
    "role": "member",
    "status": "active",
    "termsVersion": "2026-12-01",
    "termsAcceptedAt": "2026-12-18T05:31:00Z",
    "createdAt": "2026-12-18T05:30:00Z",
    "updatedAt": "2026-12-18T05:31:00Z"
  }
}
```

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 400 | `invalid_request` | JSON 不正 |
| 401 | `refresh_token_invalid` | トークン形式不正または未存在 |
| 401 | `refresh_token_expired` | 有効期限または絶対有効期限切れ |
| 401 | `refresh_token_revoked` | 失効済みセッション |
| 401 | `refresh_token_reused` | ローテーション済みトークンの再利用検知（ファミリー全失効） |
| 403 | `user_suspended` / `user_deleted` | アカウント利用不可 |
| 429 | `rate_limited` | レート制限超過 |

---

## 7. ログアウトする

現在のセッション、または全端末のセッションを失効させる。

```
POST /api/v1/auth/logout
```

認証: `RequireAuth`

リクエスト:

ボディが空（`Content-Length == 0` または `io.EOF`）の場合は `allDevices: false` として扱う。非空ボディが不正な JSON なら `400 invalid_request`。

```json
{
  "allDevices": false
}
```

処理:

1. `allDevices == true` の場合は `RevokeAllByUserID(userId, "logout_all", now)`、`false` の場合は `RevokeByID(sessionId, userId, "logout", now)` を実行する。
2. 監査ログ `auth.session.revoked` を記録する。

成功: `204`（ボディなし）

クライアントは通信結果にかかわらず端末セキュアストレージから Access Token / Refresh Token を削除し、必要に応じて Auth0 側のログアウトも行う。

---

## 8. 自分の情報を取得する（セッション確認）

アプリ起動時のセッション復元および現在ユーザー情報の取得に使う。

```
GET /api/v1/users/me
```

認証: `RequireAuth`

成功: `200`

```json
{
  "sessionId": "8c1402a1-6b12-49e0-a211-94c1d2e3f4a5",
  "needsRegistration": false,
  "requiredTermsVersion": "2026-12-01",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "すなお",
    "color": "mint",
    "avatarUrl": null,
    "role": "member",
    "status": "active",
    "termsVersion": "2026-12-01",
    "termsAcceptedAt": "2026-12-18T05:31:00Z",
    "createdAt": "2026-12-18T05:30:00Z",
    "updatedAt": "2026-12-18T05:31:00Z"
  }
}
```

---

## 9. プロフィールを更新する

登録完了済み（`active`）ユーザーの表示名・アバター色・画像 URL を部分更新する。

```
PATCH /api/v1/users/me
```

認証: `RequireAuth` + `RequireActiveUser`

リクエスト:

最低 1 つ以上の更新対象フィールドを指定すること（空オブジェクト `{}` や対象フィールド 0 件は `400 invalid_request`）。既存値と同一値の送信は冪等に許可する。

```json
{
  "name": "すなお改",
  "color": "lavender",
  "avatarUrl": "https://cdn.example.com/avatars/u1.jpg"
}
```

- `name`（任意）: 指定時は 1〜24 文字
- `color`（任意）: 指定時は `mint` / `peach` / `yellow` / `lavender` / `blue`
- `avatarUrl`（任意）: 省略時は変更なし、`null` は削除、文字列は `https://` URL 検証

処理:

1. 入力を検証し、単一トランザクション内で `UserRepository.UpdateProfile` と監査ログ `auth.user.profile_updated` を実行する。

成功: `200`

```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "すなお改",
    "color": "lavender",
    "avatarUrl": "https://cdn.example.com/avatars/u1.jpg",
    "role": "member",
    "status": "active",
    "termsVersion": "2026-12-01",
    "termsAcceptedAt": "2026-12-18T05:31:00Z",
    "createdAt": "2026-12-18T05:30:00Z",
    "updatedAt": "2026-12-18T06:10:00Z"
  }
}
```

エラー:

| HTTP | `code` | 条件 |
| --- | --- | --- |
| 400 | `invalid_request` | 更新フィールド 0 件または各フィールド検証失敗 |
| 403 | `registration_required` | 初回登録未完了（`pending_registration`） |

---

## 10. 退会する

要件定義書 FR-A04 に基づきアカウントを匿名化・論理削除し、全セッションを即時失効する。

```
DELETE /api/v1/users/me
```

認証: `RequireAuth`（`pending_registration` / `active` の両方で実行可能）

リクエスト:

誤操作防止のため `Content-Type: application/json` で `confirm: true` の送信を必須とする。

```json
{
  "confirm": true,
  "reason": "利用終了のため"
}
```

- `confirm`（必須）: `true` 必須
- `reason`（任意）: 退会理由（前後空白除去後 最大 200 文字、監査メタデータへ記録）

処理（単一トランザクション）:

1. `UserRepository.MarkDeleted(userId, "退会済みユーザー", now)` を実行し、`status = "deleted"`, `name = "退会済みユーザー"`, `avatar_url = NULL`, `deleted_at = now` に更新する。
2. `AuthSessionRepository.RevokeAllByUserID(userId, "user_deleted", now)` で全端末のセッションを即時失効する。
3. 監査ログ `auth.user.deleted` を記録する。

補足:

- 過去のゲーム・作品との参照整合性を保つため物理削除は行わず匿名化する。位置情報・投稿の完全削除期限は運用要件（要件定義書 D-08）に従う。
- `status = "deleted"` の `auth0_sub` からの再ログインは `403 user_deleted` で遮断する。Auth0 Management API による IdP 側削除は MVP では同期必須とせず、後続の非同期処理または運用手順で対応可能な構成とする。

成功: `204`（ボディなし）

---

## 11. セキュリティ・クライアント連携・受入テスト

### 11.1 セキュリティ・運用

- `auth0AccessToken`, `accessToken`, `refreshToken`, `Authorization` ヘッダー, `APP_JWT_SECRET`, `DATABASE_URL` を一切ログ出力しない。
- 未認証エンドポイント（`POST /api/v1/auth/session`, `POST /api/v1/auth/refresh`）は IP ごとに `AUTH_RATE_LIMIT_PER_MIN`（既定 30 回/分）で制限し、超過時は `429 rate_limited` と `Retry-After` を返す。
- CORS: `CORS_ALLOWED_ORIGINS` が `*` の場合は `*`、カンマ区切り指定時は一致した `Origin` のみ返し `Vary: Origin` を付与する。許可ヘッダーは `Content-Type, Authorization, X-Request-Id`、公開ヘッダーは `X-Request-Id, Retry-After`。
- HTTP サーバーのタイムアウト: `ReadHeaderTimeout: 5s`, `ReadTimeout: 10s`, `WriteTimeout: 15s`, `IdleTimeout: 60s`。

### 11.2 モバイルアプリとの接続契約

- 本 API の `user` は `{ id, name, color }` を含むため、`TeamMapFlow`（`docs/spec/providers/team-map-flow.md`）へそのまま渡せる。
- `refreshToken` は必ず端末のセキュアストレージ（`expo-secure-store` 等）に保存し、`AsyncStorage` 等の平文領域に保存しない。
- 複数リクエストが同時に `401 token_expired` を受けた場合、クライアントは `/api/v1/auth/refresh` を同時 1 本のみ実行（Single-Flight）し、完了後に保留リクエストを新 `accessToken` で 1 回だけ再送する。並列リフレッシュすると再利用検知（`refresh_token_reused`）が発火するため必須とする。
- `401 token_expired` に対する 1 回の更新再送を除き、自動リトライは行わない（`docs/spec/repositories/team-game.md` と統一）。

### 11.3 受入テスト観点（`go test -race ./...`）

| ID | 検証内容 |
| --- | --- |
| T-01 | 有効な Auth0 JWT で `POST /api/v1/auth/session` → `needsRegistration: true` → `POST /api/v1/auth/register` で `status: active` と新 Access Token 取得 |
| T-02 | 登録済み `auth0_sub` で再ログイン → 同一 `user.id` かつ `needsRegistration: false` |
| T-03 | 同一初回 `auth0_sub` の並列ログイン → ユーザー重複せず両リクエストが同一 `user.id` を返す |
| T-04 | `pending_registration` で `PATCH /api/v1/users/me` や業務 API を呼ぶと `403 registration_required` |
| T-05 | `POST /api/v1/auth/refresh` で新ペア発行後、旧セッションの Access Token が `401 session_revoked` になる |
| T-06 | ローテーション済み旧 `refreshToken` を再送 → `401 refresh_token_reused` となり、新発行済みを含む同ファミリー全セッションが失効する |
| T-07 | スライディング更新を繰り返しても `absolute_expires_at` を超えず、到達後は `401 refresh_token_expired` |
| T-08 | `POST /api/v1/auth/logout`（単一 / `allDevices: true`）直後に対象 Access Token・Refresh Token が即時拒否される |
| T-09 | `PATCH /api/v1/users/me` の部分更新・`avatarUrl: null` クリア・検証エラー（0 文字 / 25 文字 / 不正色 / 非 HTTPS URL） |
| T-10 | `DELETE /api/v1/users/me` で匿名化・全セッション失効され、同一 `auth0_sub` の再ログインが `403 user_deleted` になる |
| T-11 | Auth0 JWT の不正署名・`HS256` 偽造・`iss` 不一致・`aud` 不一致・期限切れ・`sub` 空文字がすべて `401 auth0_token_invalid` |
| T-12 | 全エラー応答が `error.code`, `error.message`, `error.traceId` を含み、レスポンスの `X-Request-Id` と一致する |

## 12. 決定事項と要確認事項

### 12.1 決定事項

| 内容 | 決定 |
| --- | --- |
| 認証・セッション方式 | モバイルで Auth0（PKCE）認証後、Go API が Auth0 Access Token を JWKS 検証してアプリ独自 Access/Refresh Token を発行・管理するハイブリッド方式 |
| 共通認証ミドルウェア | バック①が `RequireAuth` / `RequireActiveUser` を全 API 共通ミドルウェアとして提供し、Gin コンテキストの `userId` 等へ設定する（`game-api.md` 8.2 章への回答） |
| エラー形式 | `game-api.md` 2.1 章と同じ `{ error: { code, message, traceId, details? } }`、小文字スネークケースの `code` で API 全体を統一する |
| 永続化 | PostgreSQL 前提でスキーマ・Repository 抽象を定義し、テスト・MVP 向けにインメモリ実装も用意する |

### 12.2 要確認事項

| 相手 | 内容 |
| --- | --- |
| フロント | モバイルの Auth0 連携ライブラリ（`expo-auth-session` か `react-native-auth0` か）と Auth0 テナントの Callback URL 設定 |
| フロント | 認証系 API の日時表現（RFC 3339 文字列）と、`game-api.md` の測位時刻（Unix ミリ秒）の使い分けで問題ないか |
| 運用・法務 | 退会時の Auth0 Management API による IdP 側アカウント削除の要否とタイミング（要件定義書 D-08） |

## 13. 自己レビュー

- 10 人が読んで同じ API を作れるか: URL、メソッド、入力、出力、エラーコード、処理順、競合・再利用検知時の振る舞い、共通ミドルウェアの Gin Context キー、環境変数をすべて確定した。96/100。
- `game-api.md` 8.2 章の要確認事項（共通ミドルウェアの提供とエラー形式の統一）を本仕様へ反映済み。残りは 12.2 章の要確認事項のみ。
