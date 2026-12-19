package auth

import (
	"context"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Gin Context キー（docs/spec/services/auth-api.md 3.4 章）。
const (
	ContextKeyUserID    = "userId"
	ContextKeySessionID = "sessionId"
	ContextKeyUserRole  = "userRole"
	ContextKeyAuthUser  = "authUser"
	ContextKeyTraceID   = "traceId"
)

// UserID は Gin コンテキストから認証済みユーザー ID（UUID 文字列）を取得する。
func UserID(c *gin.Context) (string, bool) {
	v, ok := c.Get(ContextKeyUserID)
	if !ok {
		return "", false
	}
	s, ok := v.(string)
	return s, ok && s != ""
}

// SessionID は Gin コンテキストから現在のセッション ID（UUID 文字列）を取得する。
func SessionID(c *gin.Context) (string, bool) {
	v, ok := c.Get(ContextKeySessionID)
	if !ok {
		return "", false
	}
	s, ok := v.(string)
	return s, ok && s != ""
}

// UserRoleFromContext は Gin コンテキストからユーザー権限文字列を取得する。
func UserRoleFromContext(c *gin.Context) (string, bool) {
	v, ok := c.Get(ContextKeyUserRole)
	if !ok {
		return "", false
	}
	s, ok := v.(string)
	return s, ok && s != ""
}

// AuthUser は Gin コンテキストから検証済みユーザー情報全体を取得する。
func AuthUser(c *gin.Context) (*User, bool) {
	v, ok := c.Get(ContextKeyAuthUser)
	if !ok {
		return nil, false
	}
	u, ok := v.(*User)
	return u, ok && u != nil
}

// TraceID は Gin コンテキストから追跡 ID を取得する。未設定時は新規 UUID v4 を生成する。
func TraceID(c *gin.Context) string {
	if v, ok := c.Get(ContextKeyTraceID); ok {
		if s, ok := v.(string); ok && s != "" {
			return s
		}
	}
	id := uuid.NewString()
	c.Set(ContextKeyTraceID, id)
	c.Header("X-Request-Id", id)
	return id
}

// RequestIDMiddleware は X-Request-Id を検証・生成し、レスポンスヘッダーおよびコンテキストに設定する。
func RequestIDMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		traceID := strings.TrimSpace(c.GetHeader("X-Request-Id"))
		if !IsValidRequestID(traceID) {
			traceID = uuid.NewString()
		}
		c.Set(ContextKeyTraceID, traceID)
		c.Header("X-Request-Id", traceID)
		c.Next()
	}
}

// NoStoreMiddleware は認証・ユーザー系レスポンスに Cache-Control: no-store / Pragma: no-cache を付与する。
func NoStoreMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Header("Pragma", "no-cache")
		c.Next()
	}
}

// CORSMiddleware は仕様書 11.1 章に従う CORS ヘッダーを設定する。
func CORSMiddleware(allowedOrigins []string) gin.HandlerFunc {
	allowAll := len(allowedOrigins) == 0
	allowedSet := make(map[string]struct{}, len(allowedOrigins))
	for _, origin := range allowedOrigins {
		if origin == "*" {
			allowAll = true
		}
		allowedSet[origin] = struct{}{}
	}

	return func(c *gin.Context) {
		if allowAll {
			c.Header("Access-Control-Allow-Origin", "*")
		} else {
			origin := c.GetHeader("Origin")
			if _, ok := allowedSet[origin]; ok {
				c.Header("Access-Control-Allow-Origin", origin)
				c.Header("Vary", "Origin")
			}
		}
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id")
		c.Header("Access-Control-Expose-Headers", "X-Request-Id, Retry-After")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

// RequireAuth は仕様書 3.4 章（1）に基づき Access Token・セッション・ユーザー状態を検証する共通ミドルウェア。
func RequireAuth(svc *Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		token, ok := extractBearerToken(c.GetHeader("Authorization"))
		if !ok {
			writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
			c.Abort()
			return
		}

		authCtx, err := svc.AuthenticateAccessToken(c.Request.Context(), token)
		if err != nil {
			writeError(c, err)
			c.Abort()
			return
		}

		c.Set(ContextKeyUserID, authCtx.User.ID.String())
		c.Set(ContextKeySessionID, authCtx.SessionID.String())
		c.Set(ContextKeyUserRole, string(authCtx.User.Role))
		c.Set(ContextKeyAuthUser, authCtx.User)
		c.Next()
	}
}

// RequireActiveUser は仕様書 3.4 章（2）に基づき active 状態以外のユーザーを 403 registration_required で拒否する。
func RequireActiveUser() gin.HandlerFunc {
	return func(c *gin.Context) {
		u, ok := AuthUser(c)
		if !ok {
			writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
			c.Abort()
			return
		}
		if u.Status != UserStatusActive {
			writeAppError(c, newAppError(http.StatusForbidden, ErrCodeRegistrationRequired, "プロフィール登録を完了してください。"))
			c.Abort()
			return
		}
		c.Next()
	}
}

func extractBearerToken(header string) (string, bool) {
	if header == "" {
		return "", false
	}
	parts := strings.SplitN(header, " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return "", false
	}
	token := strings.TrimSpace(parts[1])
	if token == "" || strings.ContainsAny(token, " \t\r\n") {
		return "", false
	}
	return token, true
}

// ConfigureTrustedProxies は Gin の信頼プロキシを明示設定する。
// trustedProxies が空の場合はプロキシヘッダーを一切信頼しない（SetTrustedProxies(nil)）。
func ConfigureTrustedProxies(router *gin.Engine, trustedProxies []string) error {
	if len(trustedProxies) == 0 {
		return router.SetTrustedProxies(nil)
	}
	return router.SetTrustedProxies(trustedProxies)
}

// MaxBodyBytesMiddleware はリクエストボディの読み込み上限を http.MaxBytesReader で制限する。
func MaxBodyBytesMiddleware(maxBytes int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body != nil && maxBytes > 0 {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
		}
		c.Next()
	}
}

// IPRateLimiter は IP ごとの 1 分間固定ウィンドウ方式のレート制限器。
type IPRateLimiter struct {
	mu              sync.Mutex
	limitPerMin     int
	window          time.Duration
	cleanupInterval time.Duration
	maxBuckets      int
	lastCleanup     time.Time
	now             func() time.Time
	buckets         map[string]rateBucket
}

const (
	defaultRateLimitCleanupInterval = time.Minute
	defaultRateLimitMaxBuckets      = 10_000
)

type rateBucket struct {
	count   int
	resetAt time.Time
}

// NewIPRateLimiter は IP 単位のレート制限器を生成する。
func NewIPRateLimiter(limitPerMin int, now func() time.Time) *IPRateLimiter {
	if now == nil {
		now = func() time.Time { return time.Now().UTC() }
	}
	return &IPRateLimiter{
		limitPerMin:     limitPerMin,
		window:          time.Minute,
		cleanupInterval: defaultRateLimitCleanupInterval,
		maxBuckets:      defaultRateLimitMaxBuckets,
		lastCleanup:     now().UTC(),
		now:             now,
		buckets:         make(map[string]rateBucket),
	}
}

// Allow は指定 IP のリクエスト可否と、超過時の Retry-After 秒数を返す。
// 期限切れバケットは一定間隔または上限到達時に自動削除する。
func (l *IPRateLimiter) Allow(ip string) (bool, int) {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now().UTC()
	if now.Sub(l.lastCleanup) >= l.cleanupInterval || len(l.buckets) >= l.maxBuckets {
		l.cleanupLocked(now)
	}

	b, exists := l.buckets[ip]
	if !exists || !now.Before(b.resetAt) {
		l.buckets[ip] = rateBucket{
			count:   1,
			resetAt: now.Add(l.window),
		}
		return true, 0
	}
	if b.count >= l.limitPerMin {
		retryAfter := int(math.Ceil(b.resetAt.Sub(now).Seconds()))
		if retryAfter < 1 {
			retryAfter = 1
		}
		return false, retryAfter
	}
	b.count++
	l.buckets[ip] = b
	return true, 0
}

// Cleanup は現在時刻時点で期限切れのバケットをすべて削除し、削除件数を返す。
func (l *IPRateLimiter) Cleanup() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.cleanupLocked(l.now().UTC())
}

// StartCleanup は ctx がキャンセルされるまで一定間隔で期限切れバケットを削除する。
func (l *IPRateLimiter) StartCleanup(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = defaultRateLimitCleanupInterval
	}
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				l.Cleanup()
			}
		}
	}()
}

// BucketCount は現在保持しているバケット数を返す。
func (l *IPRateLimiter) BucketCount() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.buckets)
}

func (l *IPRateLimiter) cleanupLocked(now time.Time) int {
	removed := 0
	for ip, b := range l.buckets {
		if !now.Before(b.resetAt) {
			delete(l.buckets, ip)
			removed++
		}
	}
	l.lastCleanup = now
	return removed
}

// RateLimitMiddleware は未認証エンドポイント向けレート制限ミドルウェア。
func RateLimitMiddleware(limiter *IPRateLimiter) gin.HandlerFunc {
	return func(c *gin.Context) {
		if limiter == nil {
			c.Next()
			return
		}
		allowed, retryAfter := limiter.Allow(c.ClientIP())
		if !allowed {
			c.Header("Retry-After", strconv.Itoa(retryAfter))
			writeAppError(c, newAppError(http.StatusTooManyRequests, ErrCodeRateLimited, "リクエストが多すぎます。時間をおいて再度お試しください。"))
			c.Abort()
			return
		}
		c.Next()
	}
}

func writeError(c *gin.Context, err error) {
	var appErr *AppError
	if errors.As(err, &appErr) {
		writeAppError(c, appErr)
		return
	}
	writeAppError(c, newInternalError(err))
}

func writeAppError(c *gin.Context, appErr *AppError) {
	traceID := TraceID(c)
	c.JSON(appErr.HTTPStatus, ErrorResponse{
		Error: ErrorBody{
			Code:    appErr.Code,
			Message: appErr.Message,
			TraceID: traceID,
			Details: appErr.Details,
		},
	})
}
