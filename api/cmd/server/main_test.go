package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"track-mapping/api/internal/auth"
)

type stubAuth0Verifier struct {
	sub string
}

func (s stubAuth0Verifier) VerifyAccessToken(_ context.Context, token string) (*auth.Auth0VerifiedIdentity, error) {
	if token != "valid.auth0.token" {
		return nil, auth.ErrAuth0TokenInvalid
	}
	now := time.Now().UTC()
	return &auth.Auth0VerifiedIdentity{
		Sub:       s.sub,
		Issuer:    "https://example.jp.auth0.com/",
		Audience:  []string{"https://api.track-mapping.example"},
		IssuedAt:  now,
		ExpiresAt: now.Add(time.Hour),
	}, nil
}

func newTestRouter(t *testing.T, pingDB func(context.Context) error) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)

	cfg := auth.Config{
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
		AuthRateLimitPerMin:     30,
	}

	store := auth.NewMemoryAuthStore()
	svc, err := auth.NewService(auth.ServiceDeps{
		Config:        cfg,
		TxManager:     store,
		Users:         store.Users(),
		Sessions:      store.Sessions(),
		AuditLogs:     store.AuditLogsRepo(),
		Auth0Verifier: stubAuth0Verifier{sub: "auth0|server-test-user"},
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}

	router, err := newRouter(routerDeps{
		corsAllowedOrigins: cfg.CORSAllowedOrigins,
		trustedProxies:     cfg.TrustedProxies,
		pingDB:             pingDB,
		authHandler:        auth.NewHandler(svc, nil),
	})
	if err != nil {
		t.Fatalf("newRouter failed: %v", err)
	}
	return router
}

func TestCORSPreflight(t *testing.T) {
	router := newTestRouter(t, nil)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodOptions, "/api/v1/auth/session", nil)
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNoContent {
		t.Fatalf("expected status %d, got %d", http.StatusNoContent, recorder.Code)
	}
	if recorder.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("expected CORS origin header")
	}
	if !strings.Contains(recorder.Header().Get("Access-Control-Allow-Headers"), "X-Request-Id") {
		t.Fatalf("expected X-Request-Id in allow headers, got %q", recorder.Header().Get("Access-Control-Allow-Headers"))
	}
	if !strings.Contains(recorder.Header().Get("Access-Control-Expose-Headers"), "Retry-After") {
		t.Fatalf("expected Retry-After in expose headers, got %q", recorder.Header().Get("Access-Control-Expose-Headers"))
	}
}

func TestHealthEndpoint(t *testing.T) {
	router := newTestRouter(t, nil)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/health", nil)
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, recorder.Code)
	}
	if recorder.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("expected CORS origin header")
	}

	var body messageResponse
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatalf("failed to decode response body: %v", err)
	}
	if body.Message != "ok" {
		t.Fatalf("expected message %q, got %q", "ok", body.Message)
	}
}

func TestHealthEndpointWithDBPingFailure(t *testing.T) {
	router := newTestRouter(t, func(context.Context) error {
		return errors.New("connection refused")
	})

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/health", nil)
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected status %d, got %d", http.StatusServiceUnavailable, recorder.Code)
	}
}

func TestHelloEndpoint(t *testing.T) {
	router := newTestRouter(t, nil)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/api/hello", nil)
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, recorder.Code)
	}

	var body messageResponse
	if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
		t.Fatalf("failed to decode response body: %v", err)
	}
	if body.Message != "Hello from Go API!" {
		t.Fatalf("expected message %q, got %q", "Hello from Go API!", body.Message)
	}
}

func TestLegacyRegisterEndpointRemoved(t *testing.T) {
	router := newTestRouter(t, nil)

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/api/register", nil)
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected legacy /api/register to return 404, got %d", recorder.Code)
	}
}

func TestWiredAuthRoutesFlow(t *testing.T) {
	router := newTestRouter(t, nil)

	// 1. POST /api/v1/auth/session
	sessionReqBody := bytes.NewBufferString(`{"auth0AccessToken":"valid.auth0.token"}`)
	sessionReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/session", sessionReqBody)
	sessionReq.Header.Set("Content-Type", "application/json")
	sessionRec := httptest.NewRecorder()
	router.ServeHTTP(sessionRec, sessionReq)
	if sessionRec.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/v1/auth/session, got %d: %s", sessionRec.Code, sessionRec.Body.String())
	}
	var sess auth.SessionResponse
	if err := json.Unmarshal(sessionRec.Body.Bytes(), &sess); err != nil {
		t.Fatalf("decode session response: %v", err)
	}

	// 2. POST /api/v1/auth/register
	regReqBody := bytes.NewBufferString(`{"name":"サーバー太郎","color":"mint","termsVersion":"2026-12-01","termsAgreed":true}`)
	regReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/register", regReqBody)
	regReq.Header.Set("Content-Type", "application/json")
	regReq.Header.Set("Authorization", "Bearer "+sess.AccessToken)
	regRec := httptest.NewRecorder()
	router.ServeHTTP(regRec, regReq)
	if regRec.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/v1/auth/register, got %d: %s", regRec.Code, regRec.Body.String())
	}
	var reg auth.RegisterResponse
	if err := json.Unmarshal(regRec.Body.Bytes(), &reg); err != nil {
		t.Fatalf("decode register response: %v", err)
	}

	// 3. GET /api/v1/users/me
	meReq := httptest.NewRequest(http.MethodGet, "/api/v1/users/me", nil)
	meReq.Header.Set("Authorization", "Bearer "+reg.AccessToken)
	meRec := httptest.NewRecorder()
	router.ServeHTTP(meRec, meReq)
	if meRec.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/v1/users/me, got %d: %s", meRec.Code, meRec.Body.String())
	}

	// 4. POST /api/v1/auth/logout
	logoutReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	logoutReq.Header.Set("Authorization", "Bearer "+reg.AccessToken)
	logoutRec := httptest.NewRecorder()
	router.ServeHTTP(logoutRec, logoutReq)
	if logoutRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 from /api/v1/auth/logout, got %d: %s", logoutRec.Code, logoutRec.Body.String())
	}
}
