package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/auth0/go-jwt-middleware/v2/jwks"
	"github.com/auth0/go-jwt-middleware/v2/validator"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

const auth0JWKSHTTPTimeout = 5 * time.Second

var (
	// ErrAuth0TokenInvalid は Auth0 Access Token の署名・クレーム・形式が不正であることを示す。
	ErrAuth0TokenInvalid = errors.New("auth: invalid auth0 access token")
	// ErrAuth0Unavailable は Auth0 JWKS 取得に失敗したことを示す。
	ErrAuth0Unavailable = errors.New("auth: auth0 jwks unavailable")
	// ErrTokenExpired はアプリ発行 Access Token の期限切れを示す。
	ErrTokenExpired = errors.New("auth: access token expired")
	// ErrTokenInvalid はアプリ発行 Access Token の形式・署名・クレーム不正を示す。
	ErrTokenInvalid = errors.New("auth: access token invalid")
)

// Auth0Verifier は Auth0 Access Token を検証してユーザー識別情報を返すインターフェース。
type Auth0Verifier interface {
	VerifyAccessToken(ctx context.Context, token string) (*Auth0VerifiedIdentity, error)
}

type auth0JWKSVerifier struct {
	jwtValidator *validator.Validator
}

// NewAuth0Verifier は仕様書 3.2 章に基づき Auth0 JWKS キャッシュ付きの検証器を生成する。
func NewAuth0Verifier(cfg Config) (Auth0Verifier, error) {
	issuerRaw := fmt.Sprintf("https://%s/", cfg.Auth0Domain)
	issuerURL, err := url.Parse(issuerRaw)
	if err != nil {
		return nil, fmt.Errorf("auth: parse auth0 issuer url: %w", err)
	}
	return newAuth0VerifierWithIssuer(issuerURL, cfg.Auth0Audience, cfg.Auth0JWKSCacheTTL, cfg.Auth0ClockSkew, nil)
}

func newAuth0VerifierWithIssuer(
	issuerURL *url.URL,
	audience string,
	cacheTTL time.Duration,
	clockSkew time.Duration,
	httpClient *http.Client,
) (Auth0Verifier, error) {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: auth0JWKSHTTPTimeout}
	}
	jwksURL := issuerURL.JoinPath(".well-known", "jwks.json")
	provider := jwks.NewCachingProvider(
		issuerURL,
		cacheTTL,
		jwks.WithCustomClient(httpClient),
		jwks.WithCustomJWKSURI(jwksURL),
	)

	keyFunc := func(ctx context.Context) (any, error) {
		keySet, err := provider.KeyFunc(ctx)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrAuth0Unavailable, err)
		}
		return keySet, nil
	}

	jwtValidator, err := validator.New(
		keyFunc,
		validator.RS256,
		issuerURL.String(),
		[]string{audience},
		validator.WithAllowedClockSkew(clockSkew),
	)
	if err != nil {
		return nil, fmt.Errorf("auth: create auth0 validator: %w", err)
	}
	return &auth0JWKSVerifier{jwtValidator: jwtValidator}, nil
}

func (v *auth0JWKSVerifier) VerifyAccessToken(ctx context.Context, token string) (*Auth0VerifiedIdentity, error) {
	if !ValidateAuth0AccessTokenFormat(token) {
		return nil, ErrAuth0TokenInvalid
	}
	rawClaims, err := v.jwtValidator.ValidateToken(ctx, token)
	if err != nil {
		if errors.Is(err, ErrAuth0Unavailable) {
			return nil, ErrAuth0Unavailable
		}
		return nil, ErrAuth0TokenInvalid
	}
	validated, ok := rawClaims.(*validator.ValidatedClaims)
	if !ok || validated == nil {
		return nil, ErrAuth0TokenInvalid
	}
	sub := strings.TrimSpace(validated.RegisteredClaims.Subject)
	if sub == "" {
		return nil, ErrAuth0TokenInvalid
	}
	return &Auth0VerifiedIdentity{
		Sub:       sub,
		Issuer:    validated.RegisteredClaims.Issuer,
		Audience:  append([]string(nil), validated.RegisteredClaims.Audience...),
		ExpiresAt: time.Unix(validated.RegisteredClaims.Expiry, 0).UTC(),
		IssuedAt:  time.Unix(validated.RegisteredClaims.IssuedAt, 0).UTC(),
	}, nil
}

// TokenManager はアプリ独自の Access Token（HS256 JWT）および Refresh Token の生成・検証を行う。
type TokenManager struct {
	secret    []byte
	issuer    string
	audience  string
	clockSkew time.Duration
	accessTTL time.Duration
}

// NewTokenManager は Config から TokenManager を生成する。
func NewTokenManager(cfg Config) *TokenManager {
	return &TokenManager{
		secret:    []byte(cfg.AppJWTSecret),
		issuer:    cfg.AppJWTIssuer,
		audience:  cfg.AppJWTAudience,
		clockSkew: cfg.AppJWTClockSkew,
		accessTTL: cfg.AccessTokenTTL,
	}
}

// IssueAccessToken は仕様書 2.3 章・3.3 章のクレームを持つ HS256 JWT を発行する。
func (m *TokenManager) IssueAccessToken(user *User, sessionID uuid.UUID, now time.Time) (string, int, error) {
	issuedAt := now.UTC()
	expiresAt := issuedAt.Add(m.accessTTL)
	claims := AccessTokenClaims{
		SessionID: sessionID.String(),
		Role:      user.Role,
		Status:    user.Status,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    m.issuer,
			Audience:  jwt.ClaimStrings{m.audience},
			Subject:   user.ID.String(),
			IssuedAt:  jwt.NewNumericDate(issuedAt),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
			ID:        uuid.NewString(),
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(m.secret)
	if err != nil {
		return "", 0, fmt.Errorf("auth: sign access token: %w", err)
	}
	return signed, int(m.accessTTL / time.Second), nil
}

// ParseAccessToken は HS256 署名・iss・aud・exp・sub・sid を検証してクレームを返す。
func (m *TokenManager) ParseAccessToken(tokenString string, now time.Time) (*AccessTokenClaims, error) {
	if tokenString == "" {
		return nil, ErrTokenInvalid
	}
	claims := &AccessTokenClaims{}
	parsed, err := jwt.ParseWithClaims(
		tokenString,
		claims,
		func(t *jwt.Token) (any, error) {
			return m.secret, nil
		},
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(m.issuer),
		jwt.WithAudience(m.audience),
		jwt.WithLeeway(m.clockSkew),
		jwt.WithTimeFunc(func() time.Time { return now.UTC() }),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		if errors.Is(err, jwt.ErrTokenExpired) {
			return nil, ErrTokenExpired
		}
		return nil, ErrTokenInvalid
	}
	if !parsed.Valid || claims.Subject == "" || claims.SessionID == "" {
		return nil, ErrTokenInvalid
	}
	if _, err := uuid.Parse(claims.Subject); err != nil {
		return nil, ErrTokenInvalid
	}
	if _, err := uuid.Parse(claims.SessionID); err != nil {
		return nil, ErrTokenInvalid
	}
	return claims, nil
}

// GenerateRefreshToken は 32 バイト乱数の Base64URL 平文（43 文字）と SHA-256 小文字 hex（64 文字）を返す。
func GenerateRefreshToken() (plain string, hash string, err error) {
	buf := make([]byte, refreshTokenRawBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", "", fmt.Errorf("auth: generate refresh token: %w", err)
	}
	plain = base64.RawURLEncoding.EncodeToString(buf)
	return plain, HashRefreshToken(plain), nil
}

// HashRefreshToken は Refresh Token 平文の SHA-256 小文字 hex（64 文字）を返す。
func HashRefreshToken(plain string) string {
	sum := sha256.Sum256([]byte(plain))
	return hex.EncodeToString(sum[:])
}
