package auth

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

type fakeAuth0Verifier struct {
	mu     sync.RWMutex
	tokens map[string]*Auth0VerifiedIdentity
	err    error
}

func newFakeAuth0Verifier() *fakeAuth0Verifier {
	return &fakeAuth0Verifier{tokens: make(map[string]*Auth0VerifiedIdentity)}
}

func (f *fakeAuth0Verifier) allow(token, sub string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.tokens[token] = &Auth0VerifiedIdentity{
		Sub:       sub,
		Issuer:    "https://example.jp.auth0.com/",
		Audience:  []string{"https://api.track-mapping.example"},
		IssuedAt:  time.Now().UTC(),
		ExpiresAt: time.Now().UTC().Add(time.Hour),
	}
}

func (f *fakeAuth0Verifier) VerifyAccessToken(_ context.Context, token string) (*Auth0VerifiedIdentity, error) {
	f.mu.RLock()
	defer f.mu.RUnlock()
	if f.err != nil {
		return nil, f.err
	}
	id, ok := f.tokens[token]
	if !ok {
		return nil, ErrAuth0TokenInvalid
	}
	return id, nil
}

type testClock struct {
	mu  sync.Mutex
	now time.Time
}

func newTestClock(t time.Time) *testClock {
	return &testClock{now: t.UTC()}
}

func (c *testClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *testClock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

func testConfig() Config {
	return Config{
		Port:                    "8080",
		Auth0Domain:             "example.jp.auth0.com",
		Auth0Audience:           "https://api.track-mapping.example",
		Auth0JWKSCacheTTL:       5 * time.Minute,
		Auth0ClockSkew:          60 * time.Second,
		AppJWTSecret:            "0123456789abcdef0123456789abcdef",
		AppJWTIssuer:            "track-mapping-api",
		AppJWTAudience:          "track-mapping-mobile",
		AppJWTClockSkew:         5 * time.Second,
		AccessTokenTTL:          15 * time.Minute,
		RefreshTokenTTL:         720 * time.Hour,
		RefreshTokenAbsoluteTTL: 2160 * time.Hour,
		RequiredTermsVersion:    "2026-12-01",
		CORSAllowedOrigins:      []string{"*"},
		AuthRateLimitPerMin:     100,
	}
}

type testEnv struct {
	cfg      Config
	store    *MemoryAuthStore
	verifier *fakeAuth0Verifier
	clock    *testClock
	service  *Service
	router   *gin.Engine
}

func newTestEnv(t *testing.T, modifyCfg func(*Config)) *testEnv {
	t.Helper()
	gin.SetMode(gin.TestMode)

	cfg := testConfig()
	if modifyCfg != nil {
		modifyCfg(&cfg)
	}
	store := NewMemoryAuthStore()
	verifier := newFakeAuth0Verifier()
	clock := newTestClock(time.Date(2026, 12, 18, 5, 30, 0, 0, time.UTC))

	svc, err := NewService(ServiceDeps{
		Config:        cfg,
		TxManager:     store,
		Users:         store.Users(),
		Sessions:      store.Sessions(),
		AuditLogs:     store.AuditLogsRepo(),
		Auth0Verifier: verifier,
		Now:           clock.Now,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}

	router := gin.New()
	if err := ConfigureTrustedProxies(router, cfg.TrustedProxies); err != nil {
		t.Fatalf("ConfigureTrustedProxies failed: %v", err)
	}
	router.Use(CORSMiddleware(cfg.CORSAllowedOrigins))
	handler := NewHandler(svc, NewIPRateLimiter(cfg.AuthRateLimitPerMin, clock.Now))
	handler.RegisterRoutes(router)

	// 業務 API 相当の保護ルート（T-04 検証用）
	router.GET("/api/v1/protected-sample", RequestIDMiddleware(), RequireAuth(svc), RequireActiveUser(), func(c *gin.Context) {
		uid, _ := UserID(c)
		sid, _ := SessionID(c)
		role, _ := UserRoleFromContext(c)
		c.JSON(http.StatusOK, gin.H{"userId": uid, "sessionId": sid, "role": role})
	})

	return &testEnv{
		cfg:      cfg,
		store:    store,
		verifier: verifier,
		clock:    clock,
		service:  svc,
		router:   router,
	}
}

func (e *testEnv) doJSON(t *testing.T, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		switch v := body.(type) {
		case string:
			buf.WriteString(v)
		default:
			if err := json.NewEncoder(&buf).Encode(v); err != nil {
				t.Fatalf("encode request body: %v", err)
			}
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	e.router.ServeHTTP(rec, req)
	return rec
}

func decodeError(t *testing.T, rec *httptest.ResponseRecorder) ErrorResponse {
	t.Helper()
	var resp ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode error response (%s): %v", rec.Body.String(), err)
	}
	return resp
}

func (e *testEnv) login(t *testing.T, auth0Token, sub string) SessionResponse {
	t.Helper()
	e.verifier.allow(auth0Token, sub)
	rec := e.doJSON(t, http.MethodPost, "/api/v1/auth/session", map[string]any{
		"auth0AccessToken": auth0Token,
		"device": map[string]any{
			"deviceId":   "ios-device-001",
			"deviceName": "iPhone 16",
			"platform":   "ios",
		},
	}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on login, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp SessionResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode session response: %v", err)
	}
	return resp
}

func (e *testEnv) register(t *testing.T, accessToken, name string) RegisterResponse {
	t.Helper()
	rec := e.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"name":         name,
		"color":        "mint",
		"avatarUrl":    nil,
		"termsVersion": e.cfg.RequiredTermsVersion,
		"termsAgreed":  true,
	}, map[string]string{"Authorization": "Bearer " + accessToken})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on register, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp RegisterResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode register response: %v", err)
	}
	return resp
}

// T-01, T-02: 初回ログイン → 登録完了 → 再ログインで同一 user.id かつ needsRegistration: false
func TestAuthSessionAndRegisterFlow(t *testing.T) {
	env := newTestEnv(t, nil)

	// T-01: 初回ログイン
	sess := env.login(t, "aaa.bbb.ccc", "auth0|user-1")
	if !sess.NeedsRegistration {
		t.Fatalf("expected needsRegistration=true on first login")
	}
	if sess.User.Status != UserStatusPendingRegistration {
		t.Fatalf("expected status pending_registration, got %s", sess.User.Status)
	}
	if sess.TokenType != "Bearer" || sess.ExpiresIn != 900 {
		t.Fatalf("unexpected token metadata: type=%s expiresIn=%d", sess.TokenType, sess.ExpiresIn)
	}

	// 利用規約バージョン不一致は 400 terms_version_mismatch
	mismatchRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"name":         "すなお",
		"termsVersion": "2020-01-01",
		"termsAgreed":  true,
	}, map[string]string{"Authorization": "Bearer " + sess.AccessToken})
	if mismatchRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", mismatchRec.Code)
	}
	if errResp := decodeError(t, mismatchRec); errResp.Error.Code != ErrCodeTermsVersionMismatch {
		t.Fatalf("expected %s, got %s", ErrCodeTermsVersionMismatch, errResp.Error.Code)
	}

	// 登録完了
	reg := env.register(t, sess.AccessToken, " すなお ")
	if reg.User.Status != UserStatusActive || reg.User.Name != "すなお" {
		t.Fatalf("unexpected registered user: %+v", reg.User)
	}
	if reg.User.TermsVersion == nil || *reg.User.TermsVersion != env.cfg.RequiredTermsVersion {
		t.Fatalf("expected termsVersion %s, got %v", env.cfg.RequiredTermsVersion, reg.User.TermsVersion)
	}

	// 再登録は 409 already_registered
	dupRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/register", map[string]any{
		"name":         "すなお2",
		"termsVersion": env.cfg.RequiredTermsVersion,
		"termsAgreed":  true,
	}, map[string]string{"Authorization": "Bearer " + reg.AccessToken})
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d", dupRec.Code)
	}
	if errResp := decodeError(t, dupRec); errResp.Error.Code != ErrCodeAlreadyRegistered {
		t.Fatalf("expected %s, got %s", ErrCodeAlreadyRegistered, errResp.Error.Code)
	}

	// T-02: 登録済みユーザーで再ログイン
	sess2 := env.login(t, "aaa.bbb.ccc", "auth0|user-1")
	if sess2.User.ID != sess.User.ID {
		t.Fatalf("expected same user id %s, got %s", sess.User.ID, sess2.User.ID)
	}
	if sess2.NeedsRegistration {
		t.Fatalf("expected needsRegistration=false on re-login")
	}

	// GET /api/v1/users/me + Cache-Control: no-store 確認
	meRec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"Authorization": "Bearer " + sess2.AccessToken,
	})
	if meRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on GET /me, got %d", meRec.Code)
	}
	if meRec.Header().Get("Cache-Control") != "no-store" || meRec.Header().Get("Pragma") != "no-cache" {
		t.Fatalf("expected no-store/no-cache headers, got %q / %q", meRec.Header().Get("Cache-Control"), meRec.Header().Get("Pragma"))
	}
}

// T-03: 同一初回 auth0_sub の並列ログインで重複せず同一 user.id を返す
func TestParallelFirstLoginDeduplicatesUser(t *testing.T) {
	env := newTestEnv(t, nil)
	env.verifier.allow("par.tok.en", "auth0|parallel-user")

	const workers = 8
	ids := make([]string, workers)
	errs := make([]error, workers)
	var wg sync.WaitGroup
	wg.Add(workers)
	for i := 0; i < workers; i++ {
		go func(idx int) {
			defer wg.Done()
			rec := env.doJSON(t, http.MethodPost, "/api/v1/auth/session", map[string]any{
				"auth0AccessToken": "par.tok.en",
			}, nil)
			if rec.Code != http.StatusOK {
				errs[idx] = errors.New(rec.Body.String())
				return
			}
			var resp SessionResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				errs[idx] = err
				return
			}
			ids[idx] = resp.User.ID.String()
		}(i)
	}
	wg.Wait()

	for i, err := range errs {
		if err != nil {
			t.Fatalf("worker %d failed: %v", i, err)
		}
	}
	for i := 1; i < workers; i++ {
		if ids[i] != ids[0] {
			t.Fatalf("expected all parallel logins to share user id %s, worker %d got %s", ids[0], i, ids[i])
		}
	}
}

// T-04: pending_registration は PATCH /users/me および業務 API で 403 registration_required
func TestPendingRegistrationBlockedByRequireActiveUser(t *testing.T) {
	env := newTestEnv(t, nil)
	sess := env.login(t, "pend.tok.en", "auth0|pending-1")

	patchRec := env.doJSON(t, http.MethodPatch, "/api/v1/users/me", map[string]any{
		"name": "テスト",
	}, map[string]string{"Authorization": "Bearer " + sess.AccessToken})
	if patchRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on PATCH /me, got %d", patchRec.Code)
	}
	if errResp := decodeError(t, patchRec); errResp.Error.Code != ErrCodeRegistrationRequired {
		t.Fatalf("expected %s, got %s", ErrCodeRegistrationRequired, errResp.Error.Code)
	}

	bizRec := env.doJSON(t, http.MethodGet, "/api/v1/protected-sample", nil, map[string]string{
		"Authorization": "Bearer " + sess.AccessToken,
	})
	if bizRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on business endpoint, got %d", bizRec.Code)
	}
	if errResp := decodeError(t, bizRec); errResp.Error.Code != ErrCodeRegistrationRequired {
		t.Fatalf("expected %s, got %s", ErrCodeRegistrationRequired, errResp.Error.Code)
	}

	// 登録後は通過し、Gin Context の userId/sessionId/role が取得できる
	reg := env.register(t, sess.AccessToken, "アクティブ太郎")
	okRec := env.doJSON(t, http.MethodGet, "/api/v1/protected-sample", nil, map[string]string{
		"Authorization": "Bearer " + reg.AccessToken,
	})
	if okRec.Code != http.StatusOK {
		t.Fatalf("expected 200 after registration, got %d: %s", okRec.Code, okRec.Body.String())
	}
}

// T-05, T-06: リフレッシュ後の旧 Access Token 失効と、旧 Refresh Token 再利用によるファミリー全失効
func TestRefreshRotationAndReuseDetection(t *testing.T) {
	env := newTestEnv(t, nil)
	sess1 := env.login(t, "rot.tok.en", "auth0|rotate-1")
	reg := env.register(t, sess1.AccessToken, "ローテ太郎")

	// リフレッシュで新ペア発行
	refRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess1.RefreshToken,
	}, nil)
	if refRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on refresh, got %d: %s", refRec.Code, refRec.Body.String())
	}
	var sess2 SessionResponse
	if err := json.Unmarshal(refRec.Body.Bytes(), &sess2); err != nil {
		t.Fatalf("decode refresh response: %v", err)
	}

	// T-05: 旧セッションの Access Token が 401 session_revoked
	oldAccessRec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"Authorization": "Bearer " + reg.AccessToken,
	})
	if oldAccessRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for old access token, got %d", oldAccessRec.Code)
	}
	if errResp := decodeError(t, oldAccessRec); errResp.Error.Code != ErrCodeSessionRevoked {
		t.Fatalf("expected %s, got %s", ErrCodeSessionRevoked, errResp.Error.Code)
	}

	// 新 Access Token は有効
	newAccessRec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"Authorization": "Bearer " + sess2.AccessToken,
	})
	if newAccessRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for new access token, got %d", newAccessRec.Code)
	}

	// T-06: ローテーション済みの旧 Refresh Token を再送 → 401 refresh_token_reused
	reuseRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess1.RefreshToken,
	}, nil)
	if reuseRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on reuse, got %d", reuseRec.Code)
	}
	if errResp := decodeError(t, reuseRec); errResp.Error.Code != ErrCodeRefreshTokenReused {
		t.Fatalf("expected %s, got %s", ErrCodeRefreshTokenReused, errResp.Error.Code)
	}

	// ファミリー全失効により新セッションの Access Token も Refresh Token も即時拒否
	revokedAccessRec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"Authorization": "Bearer " + sess2.AccessToken,
	})
	if revokedAccessRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for family-revoked access token, got %d", revokedAccessRec.Code)
	}
	if errResp := decodeError(t, revokedAccessRec); errResp.Error.Code != ErrCodeSessionRevoked {
		t.Fatalf("expected %s, got %s", ErrCodeSessionRevoked, errResp.Error.Code)
	}

	revokedRefreshRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess2.RefreshToken,
	}, nil)
	if revokedRefreshRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for family-revoked refresh token, got %d", revokedRefreshRec.Code)
	}
	if errResp := decodeError(t, revokedRefreshRec); errResp.Error.Code != ErrCodeRefreshTokenRevoked {
		t.Fatalf("expected %s, got %s", ErrCodeRefreshTokenRevoked, errResp.Error.Code)
	}

	// 監査ログに reuse_detected が記録されていること
	foundReuseAudit := false
	for _, entry := range env.store.AuditLogs() {
		if entry.Action == AuditActionSessionReuseDetect {
			foundReuseAudit = true
			break
		}
	}
	if !foundReuseAudit {
		t.Fatalf("expected audit log %s to be recorded", AuditActionSessionReuseDetect)
	}
}

// T-07: スライディング更新を繰り返しても absolute_expires_at を超えず、到達後は 401 refresh_token_expired
func TestRefreshAbsoluteExpiryCap(t *testing.T) {
	env := newTestEnv(t, func(c *Config) {
		c.RefreshTokenTTL = 24 * time.Hour
		c.RefreshTokenAbsoluteTTL = 48 * time.Hour
	})

	sess := env.login(t, "abs.tok.en", "auth0|abs-1")
	absLimit := env.clock.Now().Add(48 * time.Hour)

	// 20時間進めて更新 → expiresAt は now+24h = +44h (<= 48h)
	env.clock.Advance(20 * time.Hour)
	rec1 := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess.RefreshToken,
	}, nil)
	if rec1.Code != http.StatusOK {
		t.Fatalf("expected 200 on first refresh, got %d: %s", rec1.Code, rec1.Body.String())
	}
	var sess2 SessionResponse
	_ = json.Unmarshal(rec1.Body.Bytes(), &sess2)

	// さらに 20時間進めて更新（計40時間） → スライディングなら +64h だが絶対期限 +48h でキャップされる
	env.clock.Advance(20 * time.Hour)
	rec2 := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess2.RefreshToken,
	}, nil)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 on second refresh, got %d: %s", rec2.Code, rec2.Body.String())
	}
	var sess3 SessionResponse
	_ = json.Unmarshal(rec2.Body.Bytes(), &sess3)
	if !sess3.RefreshExpiresAt.Equal(absLimit) {
		t.Fatalf("expected refreshExpiresAt capped at %s, got %s", absLimit, sess3.RefreshExpiresAt)
	}

	// さらに 8時間進めて絶対期限ちょうどに到達 → 401 refresh_token_expired
	env.clock.Advance(8 * time.Hour)
	rec3 := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess3.RefreshToken,
	}, nil)
	if rec3.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 at absolute expiry, got %d", rec3.Code)
	}
	if errResp := decodeError(t, rec3); errResp.Error.Code != ErrCodeRefreshTokenExpired {
		t.Fatalf("expected %s, got %s", ErrCodeRefreshTokenExpired, errResp.Error.Code)
	}
}

// T-08: ログアウト（単一・空ボディ / allDevices: true）直後に対象トークンが即時拒否される
func TestLogoutSingleAndAllDevices(t *testing.T) {
	env := newTestEnv(t, nil)
	sessA := env.login(t, "log.tok.en", "auth0|logout-1")
	sessB := env.login(t, "log.tok.en", "auth0|logout-1")
	sessC := env.login(t, "log.tok.en", "auth0|logout-1")

	// 単一ログアウト（ボディ空）
	logoutARec := env.doJSON(t, http.MethodPost, "/api/v1/auth/logout", nil, map[string]string{
		"Authorization": "Bearer " + sessA.AccessToken,
	})
	if logoutARec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on single logout, got %d: %s", logoutARec.Code, logoutARec.Body.String())
	}

	// sessA は即時拒否、sessB はまだ有効
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{"Authorization": "Bearer " + sessA.AccessToken}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for logged out session A, got %d", rec.Code)
	}
	if rec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{"refreshToken": sessA.RefreshToken}, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for logged out refresh token A, got %d", rec.Code)
	}
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{"Authorization": "Bearer " + sessB.AccessToken}); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for session B, got %d", rec.Code)
	}

	// allDevices: true で残りの sessB・sessC を一括失効
	logoutAllRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/logout", map[string]any{
		"allDevices": true,
	}, map[string]string{"Authorization": "Bearer " + sessB.AccessToken})
	if logoutAllRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on logout all, got %d", logoutAllRec.Code)
	}
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{"Authorization": "Bearer " + sessC.AccessToken}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for session C after logout all, got %d", rec.Code)
	}
}

// T-09: PATCH /api/v1/users/me の部分更新・avatarUrl: null クリア・各種バリデーションエラー
func TestUpdateProfileValidationAndPartialUpdate(t *testing.T) {
	env := newTestEnv(t, nil)
	sess := env.login(t, "prof.tok.en", "auth0|profile-1")
	reg := env.register(t, sess.AccessToken, "初期名")
	authHeader := map[string]string{"Authorization": "Bearer " + reg.AccessToken}

	// 空オブジェクトは 400
	if rec := env.doJSON(t, http.MethodPatch, "/api/v1/users/me", `{}`, authHeader); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty patch, got %d", rec.Code)
	}

	// 正常な部分更新（name + color + avatarUrl）
	okRec := env.doJSON(t, http.MethodPatch, "/api/v1/users/me", map[string]any{
		"name":      "すなお改",
		"color":     "lavender",
		"avatarUrl": "https://cdn.example.com/avatars/u1.jpg",
	}, authHeader)
	if okRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid patch, got %d: %s", okRec.Code, okRec.Body.String())
	}
	var updated UserResponse
	_ = json.Unmarshal(okRec.Body.Bytes(), &updated)
	if updated.User.Name != "すなお改" || updated.User.Color != AvatarColorLavender || updated.User.AvatarURL == nil || *updated.User.AvatarURL != "https://cdn.example.com/avatars/u1.jpg" {
		t.Fatalf("unexpected updated user: %+v", updated.User)
	}

	// avatarUrl: null でクリアしつつ他フィールド維持
	clearRec := env.doJSON(t, http.MethodPatch, "/api/v1/users/me", `{"avatarUrl": null}`, authHeader)
	if clearRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on avatarUrl clear, got %d: %s", clearRec.Code, clearRec.Body.String())
	}
	var cleared UserResponse
	_ = json.Unmarshal(clearRec.Body.Bytes(), &cleared)
	if cleared.User.AvatarURL != nil || cleared.User.Name != "すなお改" || cleared.User.Color != AvatarColorLavender {
		t.Fatalf("expected avatarUrl cleared and other fields preserved: %+v", cleared.User)
	}

	// 検証エラーケース（0文字・25文字・不正色・非HTTPS・localhost）
	invalidPayloads := []string{
		`{"name": "   "}`,
		`{"name": "` + strings.Repeat("あ", 25) + `"}`,
		`{"color": "red"}`,
		`{"avatarUrl": "http://cdn.example.com/a.png"}`,
		`{"avatarUrl": "https://localhost/a.png"}`,
		`{"avatarUrl": ""}`,
	}
	for _, payload := range invalidPayloads {
		rec := env.doJSON(t, http.MethodPatch, "/api/v1/users/me", payload, authHeader)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for payload %s, got %d: %s", payload, rec.Code, rec.Body.String())
		}
		if errResp := decodeError(t, rec); errResp.Error.Code != ErrCodeInvalidRequest {
			t.Fatalf("expected %s for payload %s, got %s", ErrCodeInvalidRequest, payload, errResp.Error.Code)
		}
	}
}

// T-10: DELETE /api/v1/users/me で匿名化・全セッション失効され、同一 auth0_sub の再ログインが 403 user_deleted
func TestDeleteMeAnonymizesAndBlocksRelogin(t *testing.T) {
	env := newTestEnv(t, nil)
	sess := env.login(t, "del.tok.en", "auth0|delete-1")
	reg := env.register(t, sess.AccessToken, "退会予定ユーザー")
	authHeader := map[string]string{"Authorization": "Bearer " + reg.AccessToken}

	// confirm: false は 400
	if rec := env.doJSON(t, http.MethodDelete, "/api/v1/users/me", map[string]any{"confirm": false}, authHeader); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when confirm=false, got %d", rec.Code)
	}

	// 退会実行
	delRec := env.doJSON(t, http.MethodDelete, "/api/v1/users/me", map[string]any{
		"confirm": true,
		"reason":  "利用終了のため",
	}, authHeader)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on delete, got %d: %s", delRec.Code, delRec.Body.String())
	}

	// DB 上で匿名化・論理削除されていること
	storedUser, err := env.store.Users().FindByID(context.Background(), sess.User.ID)
	if err != nil {
		t.Fatalf("FindByID failed: %v", err)
	}
	if storedUser.Status != UserStatusDeleted || storedUser.Name != AnonymizedUserName || storedUser.AvatarURL != nil || storedUser.DeletedAt == nil {
		t.Fatalf("user was not anonymized properly: %+v", storedUser)
	}

	// 旧 Access Token は即時拒否（セッション失効）
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, authHeader); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after deletion, got %d", rec.Code)
	}

	// 同一 auth0_sub の再ログインは 403 user_deleted
	reloginRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/session", map[string]any{
		"auth0AccessToken": "del.tok.en",
	}, nil)
	if reloginRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on relogin after delete, got %d", reloginRec.Code)
	}
	if errResp := decodeError(t, reloginRec); errResp.Error.Code != ErrCodeUserDeleted {
		t.Fatalf("expected %s, got %s", ErrCodeUserDeleted, errResp.Error.Code)
	}
}

// T-11: Auth0 JWT の不正署名・HS256偽造・iss不一致・aud不一致・期限切れ・sub空文字がすべて 401 auth0_token_invalid、JWKS 障害は 503
func TestAuth0JWKSRealVerificationCases(t *testing.T) {
	privKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	wrongKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate second rsa key: %v", err)
	}
	const kid = "test-kid-1"

	jwk := map[string]any{
		"keys": []map[string]any{
			{
				"kty": "RSA",
				"use": "sig",
				"alg": "RS256",
				"kid": kid,
				"n":   base64.RawURLEncoding.EncodeToString(privKey.PublicKey.N.Bytes()),
				"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(privKey.PublicKey.E)).Bytes()),
			},
		},
	}

	var failJWKS bool
	var mu sync.RWMutex
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.RLock()
		shouldFail := failJWKS
		mu.RUnlock()
		if shouldFail {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		if r.URL.Path != "/.well-known/jwks.json" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(jwk)
	}))
	defer server.Close()

	issuerURL, _ := url.Parse(server.URL + "/")
	const audience = "https://api.track-mapping.example"
	verifier, err := newAuth0VerifierWithIssuer(issuerURL, audience, 5*time.Minute, 5*time.Second, server.Client())
	if err != nil {
		t.Fatalf("newAuth0VerifierWithIssuer: %v", err)
	}

	signRS256 := func(key *rsa.PrivateKey, claims jwt.RegisteredClaims) string {
		tok := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
		tok.Header["kid"] = kid
		s, err := tok.SignedString(key)
		if err != nil {
			t.Fatalf("sign rs256: %v", err)
		}
		return s
	}

	now := time.Now().UTC()
	validToken := signRS256(privKey, jwt.RegisteredClaims{
		Issuer:    issuerURL.String(),
		Audience:  jwt.ClaimStrings{audience},
		Subject:   "auth0|real-rs256",
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(10 * time.Minute)),
	})
	id, err := verifier.VerifyAccessToken(context.Background(), validToken)
	if err != nil || id.Sub != "auth0|real-rs256" {
		t.Fatalf("expected valid RS256 token to succeed, got id=%+v err=%v", id, err)
	}

	// HS256 偽造
	hsTok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Issuer:    issuerURL.String(),
		Audience:  jwt.ClaimStrings{audience},
		Subject:   "auth0|forged",
		ExpiresAt: jwt.NewNumericDate(now.Add(10 * time.Minute)),
	})
	hsSigned, _ := hsTok.SignedString([]byte("secret-key-at-least-32-bytes-long"))

	badCases := map[string]string{
		"wrong_signature": signRS256(wrongKey, jwt.RegisteredClaims{
			Issuer: issuerURL.String(), Audience: jwt.ClaimStrings{audience}, Subject: "auth0|u", ExpiresAt: jwt.NewNumericDate(now.Add(10 * time.Minute)),
		}),
		"hs256_forged": hsSigned,
		"wrong_iss": signRS256(privKey, jwt.RegisteredClaims{
			Issuer: "https://evil.example.com/", Audience: jwt.ClaimStrings{audience}, Subject: "auth0|u", ExpiresAt: jwt.NewNumericDate(now.Add(10 * time.Minute)),
		}),
		"wrong_aud": signRS256(privKey, jwt.RegisteredClaims{
			Issuer: issuerURL.String(), Audience: jwt.ClaimStrings{"https://other-api"}, Subject: "auth0|u", ExpiresAt: jwt.NewNumericDate(now.Add(10 * time.Minute)),
		}),
		"expired": signRS256(privKey, jwt.RegisteredClaims{
			Issuer: issuerURL.String(), Audience: jwt.ClaimStrings{audience}, Subject: "auth0|u", ExpiresAt: jwt.NewNumericDate(now.Add(-5 * time.Minute)),
		}),
		"empty_sub": signRS256(privKey, jwt.RegisteredClaims{
			Issuer: issuerURL.String(), Audience: jwt.ClaimStrings{audience}, Subject: "", ExpiresAt: jwt.NewNumericDate(now.Add(10 * time.Minute)),
		}),
	}

	for name, tok := range badCases {
		_, err := verifier.VerifyAccessToken(context.Background(), tok)
		if !errors.Is(err, ErrAuth0TokenInvalid) {
			t.Fatalf("case %s: expected ErrAuth0TokenInvalid, got %v", name, err)
		}
	}

	// JWKS 取得不可時は ErrAuth0Unavailable（キャッシュ未ヒットの新しい検証器で確認）
	mu.Lock()
	failJWKS = true
	mu.Unlock()
	freshVerifier, err := newAuth0VerifierWithIssuer(issuerURL, audience, 5*time.Minute, 5*time.Second, server.Client())
	if err != nil {
		t.Fatalf("fresh verifier: %v", err)
	}
	if _, err := freshVerifier.VerifyAccessToken(context.Background(), validToken); !errors.Is(err, ErrAuth0Unavailable) {
		t.Fatalf("expected ErrAuth0Unavailable when JWKS fails, got %v", err)
	}
}

// T-12: 全エラー応答が error.code / error.message / error.traceId を含み、X-Request-Id と一致する
func TestErrorTraceIDMatchesRequestIDAndRateLimit(t *testing.T) {
	env := newTestEnv(t, func(c *Config) {
		c.AuthRateLimitPerMin = 2
	})

	// クライアント指定の有効な X-Request-Id がそのまま返ること
	const customTrace = "req_trace-123.abc"
	rec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"X-Request-Id": customTrace,
	})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
	if gotHeader := rec.Header().Get("X-Request-Id"); gotHeader != customTrace {
		t.Fatalf("expected X-Request-Id=%q, got %q", customTrace, gotHeader)
	}
	errResp := decodeError(t, rec)
	if errResp.Error.Code != ErrCodeUnauthorized || errResp.Error.Message == "" || errResp.Error.TraceID != customTrace {
		t.Fatalf("unexpected error body: %+v", errResp)
	}

	// 無効な X-Request-Id は無視されて新規 UUID が生成されること
	invalidTraceRec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"X-Request-Id": "bad header with spaces!",
	})
	genHeader := invalidTraceRec.Header().Get("X-Request-Id")
	errResp2 := decodeError(t, invalidTraceRec)
	if genHeader == "" || genHeader == "bad header with spaces!" || errResp2.Error.TraceID != genHeader {
		t.Fatalf("expected generated traceId matching X-Request-Id, header=%q body=%+v", genHeader, errResp2)
	}

	// レート制限（2回まで許可、3回目で 429 + Retry-After）
	for i := 0; i < 2; i++ {
		r := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{"refreshToken": "invalid"}, nil)
		if r.Code != http.StatusUnauthorized {
			t.Fatalf("call %d: expected 401, got %d", i+1, r.Code)
		}
	}
	rateRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{"refreshToken": "invalid"}, nil)
	if rateRec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 rate_limited, got %d", rateRec.Code)
	}
	if rateRec.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on 429")
	}
	if errResp := decodeError(t, rateRec); errResp.Error.Code != ErrCodeRateLimited || errResp.Error.TraceID != rateRec.Header().Get("X-Request-Id") {
		t.Fatalf("unexpected 429 body: %+v", errResp)
	}
}

func TestLoadConfigValidation(t *testing.T) {
	validEnv := map[string]string{
		"AUTH0_DOMAIN":           "example.jp.auth0.com",
		"AUTH0_AUDIENCE":         "https://api.track-mapping.example",
		"APP_JWT_SECRET":         "0123456789abcdef0123456789abcdef",
		"REQUIRED_TERMS_VERSION": "2026-12-01",
	}
	cfg, err := LoadConfig(func(k string) string { return validEnv[k] })
	if err != nil {
		t.Fatalf("expected valid config, got %v", err)
	}
	if cfg.AccessTokenTTL != 15*time.Minute || cfg.RefreshTokenTTL != 720*time.Hour || cfg.RefreshTokenAbsoluteTTL != 2160*time.Hour {
		t.Fatalf("unexpected default TTLs: %+v", cfg)
	}

	// 秘密鍵 32 バイト未満はエラー
	shortSecret := map[string]string{
		"AUTH0_DOMAIN":           "example.jp.auth0.com",
		"AUTH0_AUDIENCE":         "https://api.track-mapping.example",
		"APP_JWT_SECRET":         "short",
		"REQUIRED_TERMS_VERSION": "2026-12-01",
	}
	if _, err := LoadConfig(func(k string) string { return shortSecret[k] }); err == nil {
		t.Fatalf("expected error for short APP_JWT_SECRET")
	}

	// TRUSTED_PROXIES の CIDR / IP 検証
	withProxies := map[string]string{
		"AUTH0_DOMAIN":           "example.jp.auth0.com",
		"AUTH0_AUDIENCE":         "https://api.track-mapping.example",
		"APP_JWT_SECRET":         "0123456789abcdef0123456789abcdef",
		"REQUIRED_TERMS_VERSION": "2026-12-01",
		"TRUSTED_PROXIES":        "127.0.0.1, 10.0.0.0/8",
	}
	cfgProxies, err := LoadConfig(func(k string) string { return withProxies[k] })
	if err != nil || len(cfgProxies.TrustedProxies) != 2 {
		t.Fatalf("expected valid TRUSTED_PROXIES, got cfg=%+v err=%v", cfgProxies.TrustedProxies, err)
	}
	badProxy := map[string]string{
		"AUTH0_DOMAIN":           "example.jp.auth0.com",
		"AUTH0_AUDIENCE":         "https://api.track-mapping.example",
		"APP_JWT_SECRET":         "0123456789abcdef0123456789abcdef",
		"REQUIRED_TERMS_VERSION": "2026-12-01",
		"TRUSTED_PROXIES":        "not-an-ip",
	}
	if _, err := LoadConfig(func(k string) string { return badProxy[k] }); err == nil {
		t.Fatalf("expected error for invalid TRUSTED_PROXIES")
	}
}

func TestJSONBodySizeLimit(t *testing.T) {
	env := newTestEnv(t, nil)
	oversized := `{"auth0AccessToken":"` + strings.Repeat("a", int(MaxAuthJSONBodyBytes)+128) + `"}`

	rec := env.doJSON(t, http.MethodPost, "/api/v1/auth/session", oversized, nil)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized session body, got %d: %s", rec.Code, rec.Body.String())
	}
	errResp := decodeError(t, rec)
	if errResp.Error.Code != ErrCodePayloadTooLarge || errResp.Error.TraceID != rec.Header().Get("X-Request-Id") {
		t.Fatalf("unexpected 413 error response: %+v", errResp)
	}

	// Logout も同様にサイズ上限が効くこと
	sess := env.login(t, "size.tok.en", "auth0|size-1")
	oversizedLogout := `{"pad":"` + strings.Repeat("b", int(MaxAuthJSONBodyBytes)+128) + `"}`
	logoutRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/logout", oversizedLogout, map[string]string{
		"Authorization": "Bearer " + sess.AccessToken,
	})
	if logoutRec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized logout body, got %d: %s", logoutRec.Code, logoutRec.Body.String())
	}
}

type failingAuditRepo struct {
	mu       sync.Mutex
	inner    AuditLogRepository
	failOn   AuditAction
	failOnce bool
}

func (r *failingAuditRepo) Record(ctx context.Context, entry *AuditLog) error {
	r.mu.Lock()
	shouldFail := r.failOnce && entry.Action == r.failOn
	if shouldFail {
		r.failOnce = false
	}
	r.mu.Unlock()
	if shouldFail {
		return errors.New("simulated audit log write failure")
	}
	return r.inner.Record(ctx, entry)
}

func TestRefreshAtomicRollbackOnAuditLogFailure(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cfg := testConfig()
	store := NewMemoryAuthStore()
	auditWrapper := &failingAuditRepo{
		inner:    store.AuditLogsRepo(),
		failOn:   AuditActionSessionRefreshed,
		failOnce: true,
	}
	verifier := newFakeAuth0Verifier()
	clock := newTestClock(time.Date(2026, 12, 18, 5, 30, 0, 0, time.UTC))

	svc, err := NewService(ServiceDeps{
		Config:        cfg,
		TxManager:     store,
		Users:         store.Users(),
		Sessions:      store.Sessions(),
		AuditLogs:     auditWrapper,
		Auth0Verifier: verifier,
		Now:           clock.Now,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	router := gin.New()
	if err := ConfigureTrustedProxies(router, nil); err != nil {
		t.Fatalf("ConfigureTrustedProxies: %v", err)
	}
	NewHandler(svc, NewIPRateLimiter(100, clock.Now)).RegisterRoutes(router)
	env := &testEnv{cfg: cfg, store: store, verifier: verifier, clock: clock, service: svc, router: router}

	sess := env.login(t, "atomic.tok.en", "auth0|atomic-1")

	// 1回目のリフレッシュは監査ログ書き込み失敗で 500
	failRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess.RefreshToken,
	}, nil)
	if failRec.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 when audit log fails, got %d: %s", failRec.Code, failRec.Body.String())
	}

	// トークンローテーションもロールバックされているため、旧 Access Token はまだ有効で、
	// 同じ Refresh Token でリトライすると 200（refresh_token_reused にならない）
	if meRec := env.doJSON(t, http.MethodGet, "/api/v1/users/me", nil, map[string]string{
		"Authorization": "Bearer " + sess.AccessToken,
	}); meRec.Code != http.StatusOK {
		t.Fatalf("expected original access token to remain valid after rollback, got %d", meRec.Code)
	}

	retryRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{
		"refreshToken": sess.RefreshToken,
	}, nil)
	if retryRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on retry after rollback, got %d: %s", retryRec.Code, retryRec.Body.String())
	}
}

func TestRateLimiterExpiredBucketCleanupAndTrustedProxies(t *testing.T) {
	clock := newTestClock(time.Date(2026, 12, 18, 5, 30, 0, 0, time.UTC))
	limiter := NewIPRateLimiter(2, clock.Now)

	for _, ip := range []string{"198.51.100.1", "198.51.100.2", "198.51.100.3"} {
		if ok, _ := limiter.Allow(ip); !ok {
			t.Fatalf("expected first request for %s to pass", ip)
		}
	}
	if limiter.BucketCount() != 3 {
		t.Fatalf("expected 3 buckets, got %d", limiter.BucketCount())
	}

	// 1分経過後に別 IP で Allow すると期限切れの 3 バケットが自動削除されること
	clock.Advance(61 * time.Second)
	if ok, _ := limiter.Allow("198.51.100.99"); !ok {
		t.Fatalf("expected request after window to pass")
	}
	if limiter.BucketCount() != 1 {
		t.Fatalf("expected expired buckets cleaned up leaving 1 bucket, got %d", limiter.BucketCount())
	}

	// さらに1分経過後に Cleanup() で 0 件になること
	clock.Advance(61 * time.Second)
	if removed := limiter.Cleanup(); removed != 1 || limiter.BucketCount() != 0 {
		t.Fatalf("expected Cleanup to remove 1 bucket, removed=%d remaining=%d", removed, limiter.BucketCount())
	}

	// TRUSTED_PROXIES 未設定（nil）では X-Forwarded-For 偽装でレート制限を回避できないこと
	envUntrusted := newTestEnv(t, func(c *Config) {
		c.AuthRateLimitPerMin = 2
		c.TrustedProxies = nil
	})
	for i, spoofIP := range []string{"203.0.113.10", "203.0.113.11", "203.0.113.12"} {
		rec := envUntrusted.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{"refreshToken": "invalid"}, map[string]string{
			"X-Forwarded-For": spoofIP,
		})
		if i < 2 && rec.Code != http.StatusUnauthorized {
			t.Fatalf("request %d: expected 401, got %d", i+1, rec.Code)
		}
		if i == 2 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("request 3 with spoofed X-Forwarded-For must be rate limited (429), got %d", rec.Code)
		}
	}

	// TRUSTED_PROXIES にプロキシ IP (httptest の既定 RemoteAddr 192.0.2.1) を明示設定した場合は X-Forwarded-For が使われること
	envTrusted := newTestEnv(t, func(c *Config) {
		c.AuthRateLimitPerMin = 1
		c.TrustedProxies = []string{"192.0.2.1"}
	})
	for _, clientIP := range []string{"203.0.113.20", "203.0.113.21"} {
		rec := envTrusted.doJSON(t, http.MethodPost, "/api/v1/auth/refresh", map[string]any{"refreshToken": "invalid"}, map[string]string{
			"X-Forwarded-For": clientIP,
		})
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected trusted proxy client %s to pass rate limit, got %d", clientIP, rec.Code)
		}
	}
}
