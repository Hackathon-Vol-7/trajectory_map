package auth

import (
	"encoding/base64"
	"net"
	"net/url"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	minDisplayNameRunes     = 1
	maxDisplayNameRunes     = 24
	maxAvatarURLBytes       = 2048
	maxTermsVersionLen      = 32
	maxAuth0AccessTokenByte = 8192
	refreshTokenPlainLen    = 43
	refreshTokenRawBytes    = 32
	maxDeviceIDLen          = 128
	maxDeviceNameRunes      = 128
	maxDeleteReasonRunes    = 200
	maxUserAgentRunes       = 512
	maxRequestIDLen         = 64
)

var (
	requestIDPattern    = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)
	refreshTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
)

// ValidateDisplayName は表示名を正規化・検証し、正規化後の名前とエラー理由を返す。
func ValidateDisplayName(raw string) (string, string) {
	trimmed := strings.TrimSpace(raw)
	count := utf8.RuneCountInString(trimmed)
	if count < minDisplayNameRunes || count > maxDisplayNameRunes {
		return "", "1文字以上24文字以下で入力してください。"
	}
	for _, r := range trimmed {
		if isControlChar(r) {
			return "", "制御文字や改行は使用できません。"
		}
	}
	return trimmed, ""
}

// ValidateAvatarColor はアバター色が仕様定義の値かを検証する。
func ValidateAvatarColor(color AvatarColor) bool {
	switch color {
	case AvatarColorMint, AvatarColorPeach, AvatarColorYellow, AvatarColorLavender, AvatarColorBlue:
		return true
	default:
		return false
	}
}

// ValidateAvatarURL はプロフィール画像 URL を検証する。空文字は不可。
func ValidateAvatarURL(raw string, allowPrivate bool) string {
	if raw == "" {
		return "空文字は指定できません。削除する場合は null を指定してください。"
	}
	if len(raw) > maxAvatarURLBytes {
		return "URL は2048バイト以内で入力してください。"
	}
	for _, r := range raw {
		if unicode.IsSpace(r) || isControlChar(r) {
			return "URL に空白や制御文字を含めることはできません。"
		}
	}
	parsed, err := url.Parse(raw)
	if err != nil || !parsed.IsAbs() || parsed.Scheme != "https" {
		return "https:// で始まる有効な URL を入力してください。"
	}
	host := parsed.Hostname()
	if host == "" {
		return "https:// で始まる有効な URL を入力してください。"
	}
	if !allowPrivate && isDisallowedAvatarHost(host) {
		return "利用できないホストの URL です。"
	}
	return ""
}

func isDisallowedAvatarHost(host string) bool {
	lower := strings.ToLower(strings.TrimSuffix(host, "."))
	if lower == "localhost" || strings.HasSuffix(lower, ".localhost") || strings.HasSuffix(lower, ".local") {
		return true
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	return !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified()
}

// ValidateTermsVersion は利用規約バージョンの形式を検証する。
func ValidateTermsVersion(raw string) string {
	if raw == "" || utf8.RuneCountInString(raw) > maxTermsVersionLen {
		return "利用規約バージョンは1文字以上32文字以下で指定してください。"
	}
	for _, r := range raw {
		if isControlChar(r) {
			return "利用規約バージョンに制御文字は使用できません。"
		}
	}
	return ""
}

// ValidateAuth0AccessTokenFormat は Auth0 Access Token の基本構造（3セグメント JWT）を検証する。
func ValidateAuth0AccessTokenFormat(raw string) bool {
	if raw == "" || len(raw) > maxAuth0AccessTokenByte {
		return false
	}
	parts := strings.Split(raw, ".")
	if len(parts) != 3 {
		return false
	}
	for _, part := range parts {
		if part == "" {
			return false
		}
	}
	return true
}

// ValidateRefreshTokenFormat は Refresh Token が Base64URL（パディングなし）43 文字（32 バイト）か検証する。
func ValidateRefreshTokenFormat(raw string) bool {
	if len(raw) != refreshTokenPlainLen || !refreshTokenPattern.MatchString(raw) {
		return false
	}
	decoded, err := base64.RawURLEncoding.DecodeString(raw)
	return err == nil && len(decoded) == refreshTokenRawBytes
}

// ValidateDeviceID は端末識別子を正規化・検証する。
func ValidateDeviceID(raw *string) (*string, string) {
	if raw == nil {
		return nil, ""
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, ""
	}
	if len(trimmed) > maxDeviceIDLen {
		return nil, "端末IDは128文字以内で指定してください。"
	}
	for i := 0; i < len(trimmed); i++ {
		if trimmed[i] < 0x21 || trimmed[i] > 0x7E {
			return nil, "端末IDには印字可能な半角ASCII文字のみ使用できます。"
		}
	}
	return &trimmed, ""
}

// ValidateDeviceName は端末表示名を正規化・検証する。
func ValidateDeviceName(raw *string) (*string, string) {
	if raw == nil {
		return nil, ""
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, ""
	}
	if utf8.RuneCountInString(trimmed) > maxDeviceNameRunes {
		return nil, "端末名は128文字以内で指定してください。"
	}
	for _, r := range trimmed {
		if isControlChar(r) {
			return nil, "端末名に制御文字や改行は使用できません。"
		}
	}
	return &trimmed, ""
}

// ValidatePlatform はプラットフォーム種別を正規化・検証する。
func ValidatePlatform(raw *string) (ClientPlatform, string) {
	if raw == nil {
		return ClientPlatformUnknown, ""
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return ClientPlatformUnknown, ""
	}
	switch ClientPlatform(trimmed) {
	case ClientPlatformIOS, ClientPlatformAndroid, ClientPlatformWeb, ClientPlatformUnknown:
		return ClientPlatform(trimmed), ""
	default:
		return "", "プラットフォームは ios / android / web / unknown のいずれかを指定してください。"
	}
}

// ValidateDeleteReason は退会理由を正規化・検証する。
func ValidateDeleteReason(raw *string) (*string, string) {
	if raw == nil {
		return nil, ""
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, ""
	}
	if utf8.RuneCountInString(trimmed) > maxDeleteReasonRunes {
		return nil, "退会理由は200文字以内で入力してください。"
	}
	for _, r := range trimmed {
		if isControlCharExceptNewline(r) {
			return nil, "退会理由に制御文字は使用できません。"
		}
	}
	return &trimmed, ""
}

// TruncateUserAgent は User-Agent を最大 512 文字で切り詰める。
func TruncateUserAgent(raw string) *string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	runes := []rune(trimmed)
	if len(runes) > maxUserAgentRunes {
		trimmed = string(runes[:maxUserAgentRunes])
	}
	return &trimmed
}

// IsValidRequestID は X-Request-Id の形式を検証する。
func IsValidRequestID(raw string) bool {
	return len(raw) >= 1 && len(raw) <= maxRequestIDLen && requestIDPattern.MatchString(raw)
}

func isControlChar(r rune) bool {
	return (r >= 0x00 && r <= 0x1F) || r == 0x7F
}

func isControlCharExceptNewline(r rune) bool {
	if r == '\n' || r == '\r' {
		return false
	}
	return isControlChar(r)
}
