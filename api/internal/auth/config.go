package auth

import (
	"errors"
	"fmt"
	"net"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	defaultPort                    = "8080"
	defaultAuth0JWKSCacheTTL       = 5 * time.Minute
	minAuth0JWKSCacheTTL           = 1 * time.Minute
	defaultAuth0ClockSkew          = 60 * time.Second
	defaultAppJWTIssuer            = "track-mapping-api"
	defaultAppJWTAudience          = "track-mapping-mobile"
	defaultAppJWTClockSkew         = 5 * time.Second
	defaultAccessTokenTTL          = 15 * time.Minute
	defaultRefreshTokenTTL         = 720 * time.Hour
	defaultRefreshTokenAbsoluteTTL = 2160 * time.Hour
	defaultAuthRateLimitPerMin     = 30
	minAppJWTSecretBytes           = 32

	// ServerReadHeaderTimeout 等は仕様書 11.1 章の HTTP サーバータイムアウト規定値。
	ServerReadHeaderTimeout = 5 * time.Second
	ServerReadTimeout       = 10 * time.Second
	ServerWriteTimeout      = 15 * time.Second
	ServerIdleTimeout       = 60 * time.Second
)

// Config は認証 API の動作設定。
type Config struct {
	Port                    string
	Auth0Domain             string
	Auth0Audience           string
	Auth0JWKSCacheTTL       time.Duration
	Auth0ClockSkew          time.Duration
	AppJWTSecret            string
	AppJWTIssuer            string
	AppJWTAudience          string
	AppJWTClockSkew         time.Duration
	AccessTokenTTL          time.Duration
	RefreshTokenTTL         time.Duration
	RefreshTokenAbsoluteTTL time.Duration
	RequiredTermsVersion    string
	DatabaseURL             string
	CORSAllowedOrigins      []string
	TrustedProxies          []string
	AuthRateLimitPerMin     int
	AllowPrivateAvatarURL   bool
}

// LoadConfigFromEnv は環境変数から設定を読み込み、仕様書 3.1 章に従って検証する。
func LoadConfigFromEnv() (Config, error) {
	return LoadConfig(os.Getenv)
}

// LoadConfig は任意の getenv 関数から設定を読み込み、必須項目・制約を検証する。
func LoadConfig(getenv func(string) string) (Config, error) {
	cfg := Config{
		Port:                    defaultString(getenv("PORT"), defaultPort),
		Auth0Domain:             strings.TrimSpace(getenv("AUTH0_DOMAIN")),
		Auth0Audience:           strings.TrimSpace(getenv("AUTH0_AUDIENCE")),
		AppJWTSecret:            getenv("APP_JWT_SECRET"),
		AppJWTIssuer:            defaultString(getenv("APP_JWT_ISSUER"), defaultAppJWTIssuer),
		AppJWTAudience:          defaultString(getenv("APP_JWT_AUDIENCE"), defaultAppJWTAudience),
		RequiredTermsVersion:    strings.TrimSpace(getenv("REQUIRED_TERMS_VERSION")),
		DatabaseURL:             strings.TrimSpace(getenv("DATABASE_URL")),
		CORSAllowedOrigins:      parseOrigins(getenv("CORS_ALLOWED_ORIGINS")),
		TrustedProxies:          parseCSVList(getenv("TRUSTED_PROXIES")),
		AllowPrivateAvatarURL:   strings.EqualFold(strings.TrimSpace(getenv("ALLOW_PRIVATE_AVATAR_URL")), "true"),
		Auth0JWKSCacheTTL:       defaultAuth0JWKSCacheTTL,
		Auth0ClockSkew:          defaultAuth0ClockSkew,
		AppJWTClockSkew:         defaultAppJWTClockSkew,
		AccessTokenTTL:          defaultAccessTokenTTL,
		RefreshTokenTTL:         defaultRefreshTokenTTL,
		RefreshTokenAbsoluteTTL: defaultRefreshTokenAbsoluteTTL,
		AuthRateLimitPerMin:     defaultAuthRateLimitPerMin,
	}

	var err error
	if cfg.Auth0JWKSCacheTTL, err = parseDurationOrDefault(getenv("AUTH0_JWKS_CACHE_TTL"), defaultAuth0JWKSCacheTTL, "AUTH0_JWKS_CACHE_TTL"); err != nil {
		return Config{}, err
	}
	if cfg.Auth0ClockSkew, err = parseDurationOrDefault(getenv("AUTH0_CLOCK_SKEW"), defaultAuth0ClockSkew, "AUTH0_CLOCK_SKEW"); err != nil {
		return Config{}, err
	}
	if cfg.AppJWTClockSkew, err = parseDurationOrDefault(getenv("APP_JWT_CLOCK_SKEW"), defaultAppJWTClockSkew, "APP_JWT_CLOCK_SKEW"); err != nil {
		return Config{}, err
	}
	if cfg.AccessTokenTTL, err = parseDurationOrDefault(getenv("ACCESS_TOKEN_TTL"), defaultAccessTokenTTL, "ACCESS_TOKEN_TTL"); err != nil {
		return Config{}, err
	}
	if cfg.RefreshTokenTTL, err = parseDurationOrDefault(getenv("REFRESH_TOKEN_TTL"), defaultRefreshTokenTTL, "REFRESH_TOKEN_TTL"); err != nil {
		return Config{}, err
	}
	if cfg.RefreshTokenAbsoluteTTL, err = parseDurationOrDefault(getenv("REFRESH_TOKEN_ABSOLUTE_TTL"), defaultRefreshTokenAbsoluteTTL, "REFRESH_TOKEN_ABSOLUTE_TTL"); err != nil {
		return Config{}, err
	}
	if raw := strings.TrimSpace(getenv("AUTH_RATE_LIMIT_PER_MIN")); raw != "" {
		v, convErr := strconv.Atoi(raw)
		if convErr != nil {
			return Config{}, fmt.Errorf("auth config: invalid AUTH_RATE_LIMIT_PER_MIN: %w", convErr)
		}
		cfg.AuthRateLimitPerMin = v
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// Validate は設定値の妥当性を検証する。秘密情報の値はエラーメッセージに含めない。
func (c Config) Validate() error {
	if c.Auth0Domain == "" {
		return errors.New("auth config: AUTH0_DOMAIN is required")
	}
	if strings.Contains(c.Auth0Domain, "://") || strings.Contains(c.Auth0Domain, "/") {
		return errors.New("auth config: AUTH0_DOMAIN must not contain scheme or slash")
	}
	if c.Auth0Audience == "" {
		return errors.New("auth config: AUTH0_AUDIENCE is required")
	}
	if c.Auth0JWKSCacheTTL < minAuth0JWKSCacheTTL {
		return errors.New("auth config: AUTH0_JWKS_CACHE_TTL must be at least 1m")
	}
	if c.Auth0ClockSkew < 0 {
		return errors.New("auth config: AUTH0_CLOCK_SKEW must be non-negative")
	}
	if len(c.AppJWTSecret) < minAppJWTSecretBytes {
		return errors.New("auth config: APP_JWT_SECRET must be at least 32 bytes")
	}
	if c.AppJWTIssuer == "" {
		return errors.New("auth config: APP_JWT_ISSUER is required")
	}
	if c.AppJWTAudience == "" {
		return errors.New("auth config: APP_JWT_AUDIENCE is required")
	}
	if c.AppJWTClockSkew < 0 {
		return errors.New("auth config: APP_JWT_CLOCK_SKEW must be non-negative")
	}
	if c.AccessTokenTTL <= 0 {
		return errors.New("auth config: ACCESS_TOKEN_TTL must be positive")
	}
	if c.RefreshTokenTTL <= 0 {
		return errors.New("auth config: REFRESH_TOKEN_TTL must be positive")
	}
	if c.RefreshTokenAbsoluteTTL < c.RefreshTokenTTL {
		return errors.New("auth config: REFRESH_TOKEN_ABSOLUTE_TTL must be >= REFRESH_TOKEN_TTL")
	}
	if c.RequiredTermsVersion == "" {
		return errors.New("auth config: REQUIRED_TERMS_VERSION is required")
	}
	if len(c.RequiredTermsVersion) > maxTermsVersionLen {
		return errors.New("auth config: REQUIRED_TERMS_VERSION must be at most 32 characters")
	}
	if c.AuthRateLimitPerMin <= 0 {
		return errors.New("auth config: AUTH_RATE_LIMIT_PER_MIN must be positive")
	}
	for _, proxy := range c.TrustedProxies {
		if net.ParseIP(proxy) == nil {
			if _, _, err := net.ParseCIDR(proxy); err != nil {
				return fmt.Errorf("auth config: invalid TRUSTED_PROXIES entry %q", proxy)
			}
		}
	}
	return nil
}

func defaultString(raw, fallback string) string {
	if trimmed := strings.TrimSpace(raw); trimmed != "" {
		return trimmed
	}
	return fallback
}

func parseDurationOrDefault(raw string, fallback time.Duration, envName string) (time.Duration, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return fallback, nil
	}
	d, err := time.ParseDuration(trimmed)
	if err != nil {
		return 0, fmt.Errorf("auth config: invalid %s: %w", envName, err)
	}
	return d, nil
}

func parseOrigins(raw string) []string {
	origins := parseCSVList(raw)
	if len(origins) == 0 {
		return []string{"*"}
	}
	return origins
}

func parseCSVList(raw string) []string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	parts := strings.Split(trimmed, ",")
	items := make([]string, 0, len(parts))
	for _, part := range parts {
		if item := strings.TrimSpace(part); item != "" {
			items = append(items, item)
		}
	}
	if len(items) == 0 {
		return nil
	}
	return items
}
