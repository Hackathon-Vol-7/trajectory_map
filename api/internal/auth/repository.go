package auth

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
)

var (
	// ErrNotFound は対象レコードが存在しないことを示す。
	ErrNotFound = errors.New("auth repo: not found")
	// ErrConflict は一意制約違反または状態不整合を示す。
	ErrConflict = errors.New("auth repo: conflict")
	// ErrRefreshTokenReused はローテーション済みリフレッシュトークンの再利用検知を示す。
	ErrRefreshTokenReused = errors.New("auth repo: refresh token reused")
	// ErrSessionRevoked は失効済みセッションであることを示す。
	ErrSessionRevoked = errors.New("auth repo: session revoked")
	// ErrSessionExpired は有効期限切れセッションであることを示す。
	ErrSessionExpired = errors.New("auth repo: session expired")
)

// TransactionManager は複数リポジトリ操作を単一トランザクションで原子的に実行する。
type TransactionManager interface {
	WithinTransaction(ctx context.Context, fn func(txCtx context.Context) error) error
}

// CompleteRegistrationParams は初回登録完了の更新パラメータ。
type CompleteRegistrationParams struct {
	UserID          uuid.UUID
	Name            string
	Color           AvatarColor
	AvatarURL       *string
	TermsVersion    string
	TermsAcceptedAt time.Time
	UpdatedAt       time.Time
}

// UpdateProfileParams はプロフィール部分更新パラメータ。
type UpdateProfileParams struct {
	UserID       uuid.UUID
	Name         *string
	Color        *AvatarColor
	SetAvatarURL bool
	AvatarURL    *string
	UpdatedAt    time.Time
}

// UserRepository はユーザー永続化層の抽象インターフェース。
type UserRepository interface {
	FindByID(ctx context.Context, id uuid.UUID) (*User, error)
	FindByAuth0Sub(ctx context.Context, auth0Sub string) (*User, error)
	FindOrCreateByAuth0Sub(ctx context.Context, newUser *User) (user *User, created bool, err error)
	CompleteRegistration(ctx context.Context, params CompleteRegistrationParams) (*User, error)
	UpdateProfile(ctx context.Context, params UpdateProfileParams) (*User, error)
	MarkDeleted(ctx context.Context, userID uuid.UUID, anonymizedName string, now time.Time) error
}

// RotateSessionParams はリフレッシュトークンの原子的ローテーション用パラメータ。
type RotateSessionParams struct {
	CurrentTokenHash string
	NewSessionID     uuid.UUID
	NewTokenHash     string
	IPAddress        *string
	UserAgent        *string
	SlidingTTL       time.Duration
	Now              time.Time
}

// AuthSessionRepository はセッション永続化層の抽象インターフェース。
type AuthSessionRepository interface {
	Create(ctx context.Context, session *AuthSession) error
	FindByID(ctx context.Context, id uuid.UUID) (*AuthSession, error)
	FindByTokenHash(ctx context.Context, tokenHash string) (*AuthSession, error)
	Rotate(ctx context.Context, params RotateSessionParams) (*AuthSession, error)
	RevokeByID(ctx context.Context, sessionID uuid.UUID, userID uuid.UUID, reason RevokedReason, now time.Time) error
	RevokeFamily(ctx context.Context, familyID uuid.UUID, reason RevokedReason, now time.Time) error
	RevokeAllByUserID(ctx context.Context, userID uuid.UUID, reason RevokedReason, now time.Time) error
	DeleteExpired(ctx context.Context, before time.Time) (int64, error)
}

// AuditLogRepository は監査ログ追記専用の抽象インターフェース。
type AuditLogRepository interface {
	Record(ctx context.Context, entry *AuditLog) error
}
