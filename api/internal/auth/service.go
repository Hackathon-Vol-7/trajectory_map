package auth

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Error codes defined by docs/spec/services/auth-api.md.
const (
	ErrCodeInvalidRequest       = "invalid_request"
	ErrCodePayloadTooLarge      = "payload_too_large"
	ErrCodeUnauthorized         = "unauthorized"
	ErrCodeForbidden            = "forbidden"
	ErrCodeNotFound             = "not_found"
	ErrCodeRateLimited          = "rate_limited"
	ErrCodeInternalError        = "internal_error"
	ErrCodeTermsVersionMismatch = "terms_version_mismatch"
	ErrCodeTokenExpired         = "token_expired"
	ErrCodeSessionRevoked       = "session_revoked"
	ErrCodeAuth0TokenInvalid    = "auth0_token_invalid"
	ErrCodeRefreshTokenInvalid  = "refresh_token_invalid"
	ErrCodeRefreshTokenExpired  = "refresh_token_expired"
	ErrCodeRefreshTokenRevoked  = "refresh_token_revoked"
	ErrCodeRefreshTokenReused   = "refresh_token_reused"
	ErrCodeRegistrationRequired = "registration_required"
	ErrCodeUserSuspended        = "user_suspended"
	ErrCodeUserDeleted          = "user_deleted"
	ErrCodeAlreadyRegistered    = "already_registered"
	ErrCodeAuth0Unavailable     = "auth0_unavailable"
)

// AppError は HTTP ステータス・機械判定コード・利用者向け日本語メッセージを保持する業務エラー。
type AppError struct {
	HTTPStatus int
	Code       string
	Message    string
	Details    any
	Err        error
}

func (e *AppError) Error() string {
	if e.Err != nil {
		return e.Code + ": " + e.Err.Error()
	}
	return e.Code + ": " + e.Message
}

func (e *AppError) Unwrap() error {
	return e.Err
}

func newAppError(status int, code, message string) *AppError {
	return &AppError{HTTPStatus: status, Code: code, Message: message}
}

func newValidationError(fields []FieldError) *AppError {
	return &AppError{
		HTTPStatus: http.StatusBadRequest,
		Code:       ErrCodeInvalidRequest,
		Message:    "入力内容を確認してください。",
		Details:    map[string]any{"fields": fields},
	}
}

func newInternalError(err error) *AppError {
	return &AppError{
		HTTPStatus: http.StatusInternalServerError,
		Code:       ErrCodeInternalError,
		Message:    "サーバー内部エラーが発生しました。時間をおいて再度お試しください。",
		Err:        err,
	}
}

// RequestMeta は監査ログやセッションに記録するリクエスト付帯情報。
type RequestMeta struct {
	IPAddress *string
	UserAgent *string
	TraceID   string
}

// DeviceInput はログイン時の任意端末情報。
type DeviceInput struct {
	DeviceID   *string `json:"deviceId"`
	DeviceName *string `json:"deviceName"`
	Platform   *string `json:"platform"`
}

// CreateSessionInput は POST /api/v1/auth/session の入力。
type CreateSessionInput struct {
	Auth0AccessToken string       `json:"auth0AccessToken"`
	Device           *DeviceInput `json:"device"`
}

// SessionResponse は POST /api/v1/auth/session・POST /api/v1/auth/refresh の成功レスポンス。
type SessionResponse struct {
	TokenType            string    `json:"tokenType"`
	AccessToken          string    `json:"accessToken"`
	ExpiresIn            int       `json:"expiresIn"`
	RefreshToken         string    `json:"refreshToken"`
	RefreshExpiresAt     time.Time `json:"refreshExpiresAt"`
	SessionID            uuid.UUID `json:"sessionId"`
	NeedsRegistration    bool      `json:"needsRegistration"`
	RequiredTermsVersion string    `json:"requiredTermsVersion"`
	User                 *User     `json:"user"`
}

// RegisterInput は POST /api/v1/auth/register の入力。
type RegisterInput struct {
	Name         string       `json:"name"`
	Color        *AvatarColor `json:"color"`
	AvatarURL    *string      `json:"avatarUrl"`
	TermsVersion string       `json:"termsVersion"`
	TermsAgreed  *bool        `json:"termsAgreed"`
}

// RegisterResponse は POST /api/v1/auth/register の成功レスポンス。
type RegisterResponse struct {
	TokenType   string `json:"tokenType"`
	AccessToken string `json:"accessToken"`
	ExpiresIn   int    `json:"expiresIn"`
	User        *User  `json:"user"`
}

// RefreshInput は POST /api/v1/auth/refresh の入力。
type RefreshInput struct {
	RefreshToken string `json:"refreshToken"`
}

// LogoutInput は POST /api/v1/auth/logout の入力。
type LogoutInput struct {
	AllDevices bool `json:"allDevices"`
}

// MeResponse は GET /api/v1/users/me の成功レスポンス。
type MeResponse struct {
	SessionID            uuid.UUID `json:"sessionId"`
	NeedsRegistration    bool      `json:"needsRegistration"`
	RequiredTermsVersion string    `json:"requiredTermsVersion"`
	User                 *User     `json:"user"`
}

// UpdateProfileInput は PATCH /api/v1/users/me のサービス入力。
type UpdateProfileInput struct {
	HasName      bool
	Name         string
	HasColor     bool
	Color        AvatarColor
	HasAvatarURL bool
	AvatarURL    *string
}

// UserResponse は PATCH /api/v1/users/me の成功レスポンス。
type UserResponse struct {
	User *User `json:"user"`
}

// DeleteMeInput は DELETE /api/v1/users/me の入力。
type DeleteMeInput struct {
	Confirm *bool   `json:"confirm"`
	Reason  *string `json:"reason"`
}

// AuthenticatedContext は RequireAuth ミドルウェアが検証後に得る認証済み情報。
type AuthenticatedContext struct {
	User      *User
	SessionID uuid.UUID
}

// ServiceDeps は Service 生成時の依存性。
type ServiceDeps struct {
	Config        Config
	TxManager     TransactionManager
	Users         UserRepository
	Sessions      AuthSessionRepository
	AuditLogs     AuditLogRepository
	Auth0Verifier Auth0Verifier
	TokenManager  *TokenManager
	Now           func() time.Time
}

// Service は認証・セッション・ユーザー管理のビジネスロジックを提供する。
type Service struct {
	cfg           Config
	tx            TransactionManager
	users         UserRepository
	sessions      AuthSessionRepository
	auditLogs     AuditLogRepository
	auth0Verifier Auth0Verifier
	tokens        *TokenManager
	now           func() time.Time
}

// NewService は Service を生成する。
func NewService(deps ServiceDeps) (*Service, error) {
	if err := deps.Config.Validate(); err != nil {
		return nil, err
	}
	if deps.TxManager == nil || deps.Users == nil || deps.Sessions == nil || deps.AuditLogs == nil {
		return nil, errors.New("auth service: repository dependencies are required")
	}
	if deps.Auth0Verifier == nil {
		return nil, errors.New("auth service: Auth0Verifier is required")
	}
	tokens := deps.TokenManager
	if tokens == nil {
		tokens = NewTokenManager(deps.Config)
	}
	nowFn := deps.Now
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	return &Service{
		cfg:           deps.Config,
		tx:            deps.TxManager,
		users:         deps.Users,
		sessions:      deps.Sessions,
		auditLogs:     deps.AuditLogs,
		auth0Verifier: deps.Auth0Verifier,
		tokens:        tokens,
		now:           nowFn,
	}, nil
}

// AuthenticateAccessToken は仕様書 3.4 章の手順で Bearer Access Token と DB セッション・ユーザー状態を検証する。
func (s *Service) AuthenticateAccessToken(ctx context.Context, rawToken string) (*AuthenticatedContext, error) {
	now := s.now().UTC()
	claims, err := s.tokens.ParseAccessToken(rawToken, now)
	if err != nil {
		if errors.Is(err, ErrTokenExpired) {
			return nil, newAppError(http.StatusUnauthorized, ErrCodeTokenExpired, "セッションの有効期限が切れました。")
		}
		return nil, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。")
	}

	userID, err := uuid.Parse(claims.Subject)
	if err != nil {
		return nil, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。")
	}
	sessionID, err := uuid.Parse(claims.SessionID)
	if err != nil {
		return nil, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。")
	}

	session, err := s.sessions.FindByID(ctx, sessionID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, newAppError(http.StatusUnauthorized, ErrCodeSessionRevoked, "セッションが無効になりました。再度ログインしてください。")
		}
		return nil, newInternalError(err)
	}
	if session.UserID != userID || session.RevokedAt != nil || session.RotatedAt != nil {
		return nil, newAppError(http.StatusUnauthorized, ErrCodeSessionRevoked, "セッションが無効になりました。再度ログインしてください。")
	}
	if !now.Before(session.ExpiresAt) || !now.Before(session.AbsoluteExpiresAt) {
		return nil, newAppError(http.StatusUnauthorized, ErrCodeTokenExpired, "セッションの有効期限が切れました。")
	}

	user, err := s.users.FindByID(ctx, userID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return nil, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。")
		}
		return nil, newInternalError(err)
	}
	if err := checkUserActiveForAuth(user); err != nil {
		return nil, err
	}

	return &AuthenticatedContext{
		User:      user,
		SessionID: sessionID,
	}, nil
}

// CreateSession は仕様書 4 章に従い Auth0 トークンを検証してアプリセッションを作成する。
func (s *Service) CreateSession(ctx context.Context, in CreateSessionInput, meta RequestMeta) (*SessionResponse, error) {
	var fieldErrors []FieldError
	if in.Auth0AccessToken == "" {
		fieldErrors = append(fieldErrors, FieldError{Field: "auth0AccessToken", Reason: "必須項目です。"})
	} else if !ValidateAuth0AccessTokenFormat(in.Auth0AccessToken) {
		fieldErrors = append(fieldErrors, FieldError{Field: "auth0AccessToken", Reason: "有効な JWT 形式で指定してください。"})
	}

	var deviceID, deviceName *string
	platform := ClientPlatformUnknown
	if in.Device != nil {
		var reason string
		if deviceID, reason = ValidateDeviceID(in.Device.DeviceID); reason != "" {
			fieldErrors = append(fieldErrors, FieldError{Field: "device.deviceId", Reason: reason})
		}
		if deviceName, reason = ValidateDeviceName(in.Device.DeviceName); reason != "" {
			fieldErrors = append(fieldErrors, FieldError{Field: "device.deviceName", Reason: reason})
		}
		if platform, reason = ValidatePlatform(in.Device.Platform); reason != "" {
			fieldErrors = append(fieldErrors, FieldError{Field: "device.platform", Reason: reason})
		}
	}
	if len(fieldErrors) > 0 {
		return nil, newValidationError(fieldErrors)
	}

	identity, err := s.auth0Verifier.VerifyAccessToken(ctx, in.Auth0AccessToken)
	if err != nil {
		if errors.Is(err, ErrAuth0Unavailable) {
			return nil, newAppError(http.StatusServiceUnavailable, ErrCodeAuth0Unavailable, "認証サービスに接続できません。時間をおいて再度お試しください。")
		}
		return nil, newAppError(http.StatusUnauthorized, ErrCodeAuth0TokenInvalid, "認証に失敗しました。もう一度ログインしてください。")
	}

	now := s.now().UTC()
	candidate := &User{
		ID:        uuid.New(),
		Auth0Sub:  identity.Sub,
		Name:      "",
		Color:     AvatarColorMint,
		Role:      UserRoleMember,
		Status:    UserStatusPendingRegistration,
		CreatedAt: now,
		UpdatedAt: now,
	}
	user, created, err := s.users.FindOrCreateByAuth0Sub(ctx, candidate)
	if err != nil {
		return nil, newInternalError(err)
	}
	if err := checkUserActiveForAuth(user); err != nil {
		return nil, err
	}

	plainRefresh, refreshHash, err := GenerateRefreshToken()
	if err != nil {
		return nil, newInternalError(err)
	}
	sessionID := uuid.New()
	familyID := uuid.New()
	expiresAt := now.Add(s.cfg.RefreshTokenTTL)
	absoluteExpiresAt := now.Add(s.cfg.RefreshTokenAbsoluteTTL)
	if expiresAt.After(absoluteExpiresAt) {
		expiresAt = absoluteExpiresAt
	}

	session := &AuthSession{
		ID:                sessionID,
		UserID:            user.ID,
		TokenFamilyID:     familyID,
		TokenHash:         refreshHash,
		DeviceID:          deviceID,
		DeviceName:        deviceName,
		Platform:          platform,
		IPAddress:         normalizeIPPtr(meta.IPAddress),
		UserAgent:         cloneStringPtr(meta.UserAgent),
		ExpiresAt:         expiresAt,
		AbsoluteExpiresAt: absoluteExpiresAt,
		LastUsedAt:        now,
		CreatedAt:         now,
	}

	accessToken, expiresIn, err := s.tokens.IssueAccessToken(user, sessionID, now)
	if err != nil {
		return nil, newInternalError(err)
	}

	actorID := user.ID
	auditEntry := &AuditLog{
		ID:          uuid.New(),
		ActorUserID: &actorID,
		Action:      AuditActionSessionCreated,
		TargetType:  "auth_session",
		TargetID:    sessionID.String(),
		Metadata: map[string]string{
			"platform": string(platform),
			"created":  boolToString(created),
		},
		IPAddress: normalizeIPPtr(meta.IPAddress),
		TraceID:   meta.TraceID,
		CreatedAt: now,
	}

	if err := s.tx.WithinTransaction(ctx, func(txCtx context.Context) error {
		if err := s.sessions.Create(txCtx, session); err != nil {
			return err
		}
		return s.auditLogs.Record(txCtx, auditEntry)
	}); err != nil {
		return nil, newInternalError(err)
	}

	return &SessionResponse{
		TokenType:            "Bearer",
		AccessToken:          accessToken,
		ExpiresIn:            expiresIn,
		RefreshToken:         plainRefresh,
		RefreshExpiresAt:     expiresAt,
		SessionID:            sessionID,
		NeedsRegistration:    user.Status == UserStatusPendingRegistration,
		RequiredTermsVersion: s.cfg.RequiredTermsVersion,
		User:                 user,
	}, nil
}

// Register は仕様書 5 章に従い初回ユーザー登録を完了し、新しい Access Token を返す。
func (s *Service) Register(ctx context.Context, authUser *User, sessionID uuid.UUID, in RegisterInput, meta RequestMeta) (*RegisterResponse, error) {
	if authUser.Status == UserStatusActive {
		return nil, newAppError(http.StatusConflict, ErrCodeAlreadyRegistered, "すでに登録が完了しています。")
	}

	var fieldErrors []FieldError
	normalizedName, nameReason := ValidateDisplayName(in.Name)
	if nameReason != "" {
		fieldErrors = append(fieldErrors, FieldError{Field: "name", Reason: nameReason})
	}

	color := AvatarColorMint
	if in.Color != nil {
		if !ValidateAvatarColor(*in.Color) {
			fieldErrors = append(fieldErrors, FieldError{Field: "color", Reason: "アバター色は mint / peach / yellow / lavender / blue のいずれかを指定してください。"})
		} else {
			color = *in.Color
		}
	}

	var avatarURL *string
	if in.AvatarURL != nil {
		if reason := ValidateAvatarURL(*in.AvatarURL, s.cfg.AllowPrivateAvatarURL); reason != "" {
			fieldErrors = append(fieldErrors, FieldError{Field: "avatarUrl", Reason: reason})
		} else {
			avatarURL = cloneStringPtr(in.AvatarURL)
		}
	}

	if in.TermsAgreed == nil || !*in.TermsAgreed {
		fieldErrors = append(fieldErrors, FieldError{Field: "termsAgreed", Reason: "利用規約への同意が必要です。"})
	}

	termsMismatch := false
	if reason := ValidateTermsVersion(in.TermsVersion); reason != "" {
		fieldErrors = append(fieldErrors, FieldError{Field: "termsVersion", Reason: reason})
	} else if in.TermsVersion != s.cfg.RequiredTermsVersion {
		termsMismatch = true
	}

	if len(fieldErrors) > 0 {
		return nil, newValidationError(fieldErrors)
	}
	if termsMismatch {
		return nil, newAppError(http.StatusBadRequest, ErrCodeTermsVersionMismatch, "最新の利用規約への同意が必要です。")
	}

	now := s.now().UTC()
	var updatedUser *User
	actorID := authUser.ID

	err := s.tx.WithinTransaction(ctx, func(txCtx context.Context) error {
		u, err := s.users.CompleteRegistration(txCtx, CompleteRegistrationParams{
			UserID:          authUser.ID,
			Name:            normalizedName,
			Color:           color,
			AvatarURL:       avatarURL,
			TermsVersion:    in.TermsVersion,
			TermsAcceptedAt: now,
			UpdatedAt:       now,
		})
		if err != nil {
			return err
		}
		updatedUser = u
		return s.auditLogs.Record(txCtx, &AuditLog{
			ID:          uuid.New(),
			ActorUserID: &actorID,
			Action:      AuditActionUserRegistered,
			TargetType:  "user",
			TargetID:    authUser.ID.String(),
			Metadata: map[string]string{
				"termsVersion": in.TermsVersion,
			},
			IPAddress: normalizeIPPtr(meta.IPAddress),
			TraceID:   meta.TraceID,
			CreatedAt: now,
		})
	})
	if err != nil {
		if errors.Is(err, ErrConflict) {
			return nil, newAppError(http.StatusConflict, ErrCodeAlreadyRegistered, "すでに登録が完了しています。")
		}
		if errors.Is(err, ErrNotFound) {
			return nil, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。")
		}
		return nil, newInternalError(err)
	}

	accessToken, expiresIn, err := s.tokens.IssueAccessToken(updatedUser, sessionID, now)
	if err != nil {
		return nil, newInternalError(err)
	}

	return &RegisterResponse{
		TokenType:   "Bearer",
		AccessToken: accessToken,
		ExpiresIn:   expiresIn,
		User:        updatedUser,
	}, nil
}

type refreshUserBlockedError struct {
	userID  uuid.UUID
	status  UserStatus
	missing bool
}

func (e *refreshUserBlockedError) Error() string {
	return "auth: refresh user blocked"
}

// Refresh は仕様書 6 章に従い Refresh Token をローテーションし新ペアを発行する。
// ローテーション・ユーザー状態確認・監査ログ記録を単一トランザクションで原子的に実行する。
func (s *Service) Refresh(ctx context.Context, in RefreshInput, meta RequestMeta) (*SessionResponse, error) {
	if !ValidateRefreshTokenFormat(in.RefreshToken) {
		return nil, newAppError(http.StatusUnauthorized, ErrCodeRefreshTokenInvalid, "セッションが無効です。再度ログインしてください。")
	}

	currentHash := HashRefreshToken(in.RefreshToken)
	newPlainRefresh, newRefreshHash, err := GenerateRefreshToken()
	if err != nil {
		return nil, newInternalError(err)
	}
	now := s.now().UTC()
	newSessionID := uuid.New()

	var (
		newSession  *AuthSession
		user        *User
		accessToken string
		expiresIn   int
	)

	txErr := s.tx.WithinTransaction(ctx, func(txCtx context.Context) error {
		rotated, err := s.sessions.Rotate(txCtx, RotateSessionParams{
			CurrentTokenHash: currentHash,
			NewSessionID:     newSessionID,
			NewTokenHash:     newRefreshHash,
			IPAddress:        normalizeIPPtr(meta.IPAddress),
			UserAgent:        cloneStringPtr(meta.UserAgent),
			SlidingTTL:       s.cfg.RefreshTokenTTL,
			Now:              now,
		})
		if err != nil {
			return err
		}

		u, err := s.users.FindByID(txCtx, rotated.UserID)
		if err != nil {
			if errors.Is(err, ErrNotFound) {
				return &refreshUserBlockedError{userID: rotated.UserID, missing: true}
			}
			return err
		}

		if u.Status == UserStatusSuspended || u.Status == UserStatusDeleted {
			return &refreshUserBlockedError{userID: u.ID, status: u.Status}
		}

		tok, expIn, err := s.tokens.IssueAccessToken(u, rotated.ID, now)
		if err != nil {
			return err
		}

		actorID := u.ID
		if err := s.auditLogs.Record(txCtx, &AuditLog{
			ID:          uuid.New(),
			ActorUserID: &actorID,
			Action:      AuditActionSessionRefreshed,
			TargetType:  "auth_session",
			TargetID:    rotated.ID.String(),
			Metadata: map[string]string{
				"tokenFamilyId": rotated.TokenFamilyID.String(),
			},
			IPAddress: normalizeIPPtr(meta.IPAddress),
			TraceID:   meta.TraceID,
			CreatedAt: now,
		}); err != nil {
			return err
		}

		newSession = rotated
		user = u
		accessToken = tok
		expiresIn = expIn
		return nil
	})
	if txErr != nil {
		var blocked *refreshUserBlockedError
		if errors.As(txErr, &blocked) {
			if blocked.missing {
				return nil, newAppError(http.StatusUnauthorized, ErrCodeRefreshTokenInvalid, "セッションが無効です。再度ログインしてください。")
			}
			if blocked.status == UserStatusSuspended {
				_ = s.sessions.RevokeAllByUserID(ctx, blocked.userID, RevokedReasonUserSuspended, now)
				return nil, newAppError(http.StatusForbidden, ErrCodeUserSuspended, "このアカウントは現在利用停止中です。")
			}
			_ = s.sessions.RevokeAllByUserID(ctx, blocked.userID, RevokedReasonUserDeleted, now)
			return nil, newAppError(http.StatusForbidden, ErrCodeUserDeleted, "このアカウントは退会済みです。")
		}
		switch {
		case errors.Is(txErr, ErrNotFound):
			return nil, newAppError(http.StatusUnauthorized, ErrCodeRefreshTokenInvalid, "セッションが無効です。再度ログインしてください。")
		case errors.Is(txErr, ErrRefreshTokenReused):
			s.recordReuseDetected(ctx, currentHash, meta, now)
			return nil, newAppError(http.StatusUnauthorized, ErrCodeRefreshTokenReused, "セキュリティ保護のためセッションを終了しました。再度ログインしてください。")
		case errors.Is(txErr, ErrSessionRevoked):
			return nil, newAppError(http.StatusUnauthorized, ErrCodeRefreshTokenRevoked, "ログアウトされたか、セッションが無効になりました。再度ログインしてください。")
		case errors.Is(txErr, ErrSessionExpired):
			return nil, newAppError(http.StatusUnauthorized, ErrCodeRefreshTokenExpired, "セッションの有効期限が切れました。再度ログインしてください。")
		default:
			return nil, newInternalError(txErr)
		}
	}

	return &SessionResponse{
		TokenType:            "Bearer",
		AccessToken:          accessToken,
		ExpiresIn:            expiresIn,
		RefreshToken:         newPlainRefresh,
		RefreshExpiresAt:     newSession.ExpiresAt,
		SessionID:            newSession.ID,
		NeedsRegistration:    user.Status == UserStatusPendingRegistration,
		RequiredTermsVersion: s.cfg.RequiredTermsVersion,
		User:                 user,
	}, nil
}

func (s *Service) recordReuseDetected(ctx context.Context, currentHash string, meta RequestMeta, now time.Time) {
	var actorID *uuid.UUID
	targetID := "unknown"
	metadata := map[string]string{}
	if sess, err := s.sessions.FindByTokenHash(ctx, currentHash); err == nil && sess != nil {
		uid := sess.UserID
		actorID = &uid
		targetID = sess.ID.String()
		metadata["tokenFamilyId"] = sess.TokenFamilyID.String()
	}
	if err := s.auditLogs.Record(ctx, &AuditLog{
		ID:          uuid.New(),
		ActorUserID: actorID,
		Action:      AuditActionSessionReuseDetect,
		TargetType:  "auth_session",
		TargetID:    targetID,
		Metadata:    metadata,
		IPAddress:   normalizeIPPtr(meta.IPAddress),
		TraceID:     meta.TraceID,
		CreatedAt:   now,
	}); err != nil {
		log.Printf("auth: failed to record reuse_detected audit log traceId=%s err=%v", meta.TraceID, err)
	}
}

// Logout は仕様書 7 章に従い現在セッションまたは全端末セッションを失効させる。
func (s *Service) Logout(ctx context.Context, userID uuid.UUID, sessionID uuid.UUID, allDevices bool, meta RequestMeta) error {
	now := s.now().UTC()
	actorID := userID
	reason := RevokedReasonLogout
	targetType := "auth_session"
	targetID := sessionID.String()
	if allDevices {
		reason = RevokedReasonLogoutAll
		targetType = "user"
		targetID = userID.String()
	}

	err := s.tx.WithinTransaction(ctx, func(txCtx context.Context) error {
		if allDevices {
			if err := s.sessions.RevokeAllByUserID(txCtx, userID, reason, now); err != nil {
				return err
			}
		} else {
			if err := s.sessions.RevokeByID(txCtx, sessionID, userID, reason, now); err != nil {
				return err
			}
		}
		return s.auditLogs.Record(txCtx, &AuditLog{
			ID:          uuid.New(),
			ActorUserID: &actorID,
			Action:      AuditActionSessionRevoked,
			TargetType:  targetType,
			TargetID:    targetID,
			Metadata: map[string]string{
				"reason":     string(reason),
				"allDevices": boolToString(allDevices),
			},
			IPAddress: normalizeIPPtr(meta.IPAddress),
			TraceID:   meta.TraceID,
			CreatedAt: now,
		})
	})
	if err != nil {
		return newInternalError(err)
	}
	return nil
}

// GetMe は仕様書 8 章に従い現在ユーザーとセッション情報を組み立てて返す。
func (s *Service) GetMe(user *User, sessionID uuid.UUID) *MeResponse {
	return &MeResponse{
		SessionID:            sessionID,
		NeedsRegistration:    user.Status == UserStatusPendingRegistration,
		RequiredTermsVersion: s.cfg.RequiredTermsVersion,
		User:                 cloneUser(user),
	}
}

// UpdateProfile は仕様書 9 章に従い active ユーザーのプロフィールを部分更新する。
func (s *Service) UpdateProfile(ctx context.Context, userID uuid.UUID, in UpdateProfileInput, meta RequestMeta) (*UserResponse, error) {
	if !in.HasName && !in.HasColor && !in.HasAvatarURL {
		return nil, newAppError(http.StatusBadRequest, ErrCodeInvalidRequest, "更新する項目を1つ以上指定してください。")
	}

	var fieldErrors []FieldError
	params := UpdateProfileParams{
		UserID:    userID,
		UpdatedAt: s.now().UTC(),
	}

	if in.HasName {
		normalized, reason := ValidateDisplayName(in.Name)
		if reason != "" {
			fieldErrors = append(fieldErrors, FieldError{Field: "name", Reason: reason})
		} else {
			params.Name = &normalized
		}
	}
	if in.HasColor {
		if !ValidateAvatarColor(in.Color) {
			fieldErrors = append(fieldErrors, FieldError{Field: "color", Reason: "アバター色は mint / peach / yellow / lavender / blue のいずれかを指定してください。"})
		} else {
			c := in.Color
			params.Color = &c
		}
	}
	if in.HasAvatarURL {
		params.SetAvatarURL = true
		if in.AvatarURL != nil {
			if reason := ValidateAvatarURL(*in.AvatarURL, s.cfg.AllowPrivateAvatarURL); reason != "" {
				fieldErrors = append(fieldErrors, FieldError{Field: "avatarUrl", Reason: reason})
			} else {
				params.AvatarURL = cloneStringPtr(in.AvatarURL)
			}
		}
	}

	if len(fieldErrors) > 0 {
		return nil, newValidationError(fieldErrors)
	}

	var updated *User
	actorID := userID
	err := s.tx.WithinTransaction(ctx, func(txCtx context.Context) error {
		u, err := s.users.UpdateProfile(txCtx, params)
		if err != nil {
			return err
		}
		updated = u
		return s.auditLogs.Record(txCtx, &AuditLog{
			ID:          uuid.New(),
			ActorUserID: &actorID,
			Action:      AuditActionUserProfileUpdated,
			TargetType:  "user",
			TargetID:    userID.String(),
			Metadata: map[string]string{
				"updatedName":      boolToString(in.HasName),
				"updatedColor":     boolToString(in.HasColor),
				"updatedAvatarUrl": boolToString(in.HasAvatarURL),
			},
			IPAddress: normalizeIPPtr(meta.IPAddress),
			TraceID:   meta.TraceID,
			CreatedAt: params.UpdatedAt,
		})
	})
	if err != nil {
		if errors.Is(err, ErrConflict) {
			return nil, newAppError(http.StatusForbidden, ErrCodeRegistrationRequired, "プロフィール登録を完了してください。")
		}
		if errors.Is(err, ErrNotFound) {
			return nil, newAppError(http.StatusNotFound, ErrCodeNotFound, "対象のリソースが見つかりません。")
		}
		return nil, newInternalError(err)
	}
	return &UserResponse{User: updated}, nil
}

// DeleteMe は仕様書 10 章に従いアカウントを匿名化・論理削除し、全セッションを即時失効させる。
func (s *Service) DeleteMe(ctx context.Context, userID uuid.UUID, in DeleteMeInput, meta RequestMeta) error {
	var fieldErrors []FieldError
	if in.Confirm == nil || !*in.Confirm {
		fieldErrors = append(fieldErrors, FieldError{Field: "confirm", Reason: "退会を確認するため confirm に true を指定してください。"})
	}
	reason, reasonErr := ValidateDeleteReason(in.Reason)
	if reasonErr != "" {
		fieldErrors = append(fieldErrors, FieldError{Field: "reason", Reason: reasonErr})
	}
	if len(fieldErrors) > 0 {
		return newValidationError(fieldErrors)
	}

	now := s.now().UTC()
	actorID := userID
	auditMeta := map[string]string{}
	if reason != nil {
		auditMeta["reason"] = *reason
	}

	err := s.tx.WithinTransaction(ctx, func(txCtx context.Context) error {
		if err := s.users.MarkDeleted(txCtx, userID, AnonymizedUserName, now); err != nil {
			return err
		}
		if err := s.sessions.RevokeAllByUserID(txCtx, userID, RevokedReasonUserDeleted, now); err != nil {
			return err
		}
		return s.auditLogs.Record(txCtx, &AuditLog{
			ID:          uuid.New(),
			ActorUserID: &actorID,
			Action:      AuditActionUserDeleted,
			TargetType:  "user",
			TargetID:    userID.String(),
			Metadata:    auditMeta,
			IPAddress:   normalizeIPPtr(meta.IPAddress),
			TraceID:     meta.TraceID,
			CreatedAt:   now,
		})
	})
	if err != nil {
		if errors.Is(err, ErrConflict) {
			return newAppError(http.StatusForbidden, ErrCodeUserDeleted, "このアカウントは退会済みです。")
		}
		if errors.Is(err, ErrNotFound) {
			return newAppError(http.StatusNotFound, ErrCodeNotFound, "対象のリソースが見つかりません。")
		}
		return newInternalError(err)
	}
	return nil
}

func checkUserActiveForAuth(user *User) error {
	switch user.Status {
	case UserStatusSuspended:
		return newAppError(http.StatusForbidden, ErrCodeUserSuspended, "このアカウントは現在利用停止中です。")
	case UserStatusDeleted:
		return newAppError(http.StatusForbidden, ErrCodeUserDeleted, "このアカウントは退会済みです。")
	default:
		return nil
	}
}

func normalizeIPPtr(raw *string) *string {
	if raw == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil
	}
	if ip := net.ParseIP(trimmed); ip != nil {
		s := ip.String()
		return &s
	}
	return nil
}

func boolToString(v bool) string {
	if v {
		return "true"
	}
	return "false"
}
