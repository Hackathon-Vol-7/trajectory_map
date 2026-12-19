// Package auth は、Auth0 を用いたユーザー認証・アプリ独自セッション管理・ユーザープロフィール API を提供する。
// 仕様: docs/spec/services/auth-api.md, docs/spec/models/auth.md, docs/spec/repositories/auth.md
package auth

import (
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// AvatarColor はユーザーのアバター色。
type AvatarColor string

const (
	AvatarColorMint     AvatarColor = "mint"
	AvatarColorPeach    AvatarColor = "peach"
	AvatarColorYellow   AvatarColor = "yellow"
	AvatarColorLavender AvatarColor = "lavender"
	AvatarColorBlue     AvatarColor = "blue"
)

// UserRole はユーザー権限。
type UserRole string

const (
	UserRoleMember UserRole = "member"
	UserRoleAdmin  UserRole = "admin"
)

// UserStatus はアカウント状態。
type UserStatus string

const (
	UserStatusPendingRegistration UserStatus = "pending_registration"
	UserStatusActive              UserStatus = "active"
	UserStatusSuspended           UserStatus = "suspended"
	UserStatusDeleted             UserStatus = "deleted"
)

// ClientPlatform はクライアントのプラットフォーム種別。
type ClientPlatform string

const (
	ClientPlatformIOS     ClientPlatform = "ios"
	ClientPlatformAndroid ClientPlatform = "android"
	ClientPlatformWeb     ClientPlatform = "web"
	ClientPlatformUnknown ClientPlatform = "unknown"
)

// RevokedReason はセッション失効理由。
type RevokedReason string

const (
	RevokedReasonLogout        RevokedReason = "logout"
	RevokedReasonLogoutAll     RevokedReason = "logout_all"
	RevokedReasonTokenReuse    RevokedReason = "token_reuse"
	RevokedReasonUserDeleted   RevokedReason = "user_deleted"
	RevokedReasonUserSuspended RevokedReason = "user_suspended"
	RevokedReasonAdminRevoke   RevokedReason = "admin_revoke"
)

// AuditAction は監査ログの操作種別。
type AuditAction string

const (
	AuditActionSessionCreated     AuditAction = "auth.session.created"
	AuditActionUserRegistered     AuditAction = "auth.user.registered"
	AuditActionSessionRefreshed   AuditAction = "auth.session.refreshed"
	AuditActionSessionReuseDetect AuditAction = "auth.session.reuse_detected"
	AuditActionSessionRevoked     AuditAction = "auth.session.revoked"
	AuditActionUserProfileUpdated AuditAction = "auth.user.profile_updated"
	AuditActionUserDeleted        AuditAction = "auth.user.deleted"
)

// AnonymizedUserName は退会済みユーザーの表示名。
const AnonymizedUserName = "退会済みユーザー"

// User はアプリ内部のユーザーモデル。
type User struct {
	ID              uuid.UUID   `json:"id"`
	Auth0Sub        string      `json:"-"`
	Name            string      `json:"name"`
	Color           AvatarColor `json:"color"`
	AvatarURL       *string     `json:"avatarUrl"`
	Role            UserRole    `json:"role"`
	Status          UserStatus  `json:"status"`
	TermsVersion    *string     `json:"termsVersion"`
	TermsAcceptedAt *time.Time  `json:"termsAcceptedAt"`
	CreatedAt       time.Time   `json:"createdAt"`
	UpdatedAt       time.Time   `json:"updatedAt"`
	DeletedAt       *time.Time  `json:"-"`
}

// AuthSession はサーバー側で保持するセッション・リフレッシュトークン情報。
type AuthSession struct {
	ID                uuid.UUID
	UserID            uuid.UUID
	TokenFamilyID     uuid.UUID
	TokenHash         string
	DeviceID          *string
	DeviceName        *string
	Platform          ClientPlatform
	IPAddress         *string
	UserAgent         *string
	ExpiresAt         time.Time
	AbsoluteExpiresAt time.Time
	LastUsedAt        time.Time
	RotatedAt         *time.Time
	RevokedAt         *time.Time
	RevokedReason     *RevokedReason
	CreatedAt         time.Time
}

// AccessTokenClaims はアプリ独自 Access Token（HS256）の JWT クレーム。
type AccessTokenClaims struct {
	SessionID string     `json:"sid"`
	Role      UserRole   `json:"role"`
	Status    UserStatus `json:"status"`
	jwt.RegisteredClaims
}

// Auth0VerifiedIdentity は Auth0 Access Token 検証後のユーザー識別情報。
type Auth0VerifiedIdentity struct {
	Sub       string
	Issuer    string
	Audience  []string
	ExpiresAt time.Time
	IssuedAt  time.Time
}

// AuditLog は認証・アカウント操作の監査記録。
type AuditLog struct {
	ID          uuid.UUID
	ActorUserID *uuid.UUID
	Action      AuditAction
	TargetType  string
	TargetID    string
	Metadata    map[string]string
	IPAddress   *string
	TraceID     string
	CreatedAt   time.Time
}

// FieldError はフィールド単位のバリデーションエラー。
type FieldError struct {
	Field  string `json:"field"`
	Reason string `json:"reason"`
}

// ErrorBody は API 共通エラーの本体。
type ErrorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	TraceID string `json:"traceId"`
	Details any    `json:"details,omitempty"`
}

// ErrorResponse は API 共通エラーレスポンス。
type ErrorResponse struct {
	Error ErrorBody `json:"error"`
}

func cloneStringPtr(v *string) *string {
	if v == nil {
		return nil
	}
	cp := *v
	return &cp
}

func cloneTimePtr(v *time.Time) *time.Time {
	if v == nil {
		return nil
	}
	cp := v.UTC()
	return &cp
}

func cloneUUIDPtr(v *uuid.UUID) *uuid.UUID {
	if v == nil {
		return nil
	}
	cp := *v
	return &cp
}

func cloneRevokedReasonPtr(v *RevokedReason) *RevokedReason {
	if v == nil {
		return nil
	}
	cp := *v
	return &cp
}

func cloneUser(u *User) *User {
	if u == nil {
		return nil
	}
	return &User{
		ID:              u.ID,
		Auth0Sub:        u.Auth0Sub,
		Name:            u.Name,
		Color:           u.Color,
		AvatarURL:       cloneStringPtr(u.AvatarURL),
		Role:            u.Role,
		Status:          u.Status,
		TermsVersion:    cloneStringPtr(u.TermsVersion),
		TermsAcceptedAt: cloneTimePtr(u.TermsAcceptedAt),
		CreatedAt:       u.CreatedAt.UTC(),
		UpdatedAt:       u.UpdatedAt.UTC(),
		DeletedAt:       cloneTimePtr(u.DeletedAt),
	}
}

func cloneSession(s *AuthSession) *AuthSession {
	if s == nil {
		return nil
	}
	return &AuthSession{
		ID:                s.ID,
		UserID:            s.UserID,
		TokenFamilyID:     s.TokenFamilyID,
		TokenHash:         s.TokenHash,
		DeviceID:          cloneStringPtr(s.DeviceID),
		DeviceName:        cloneStringPtr(s.DeviceName),
		Platform:          s.Platform,
		IPAddress:         cloneStringPtr(s.IPAddress),
		UserAgent:         cloneStringPtr(s.UserAgent),
		ExpiresAt:         s.ExpiresAt.UTC(),
		AbsoluteExpiresAt: s.AbsoluteExpiresAt.UTC(),
		LastUsedAt:        s.LastUsedAt.UTC(),
		RotatedAt:         cloneTimePtr(s.RotatedAt),
		RevokedAt:         cloneTimePtr(s.RevokedAt),
		RevokedReason:     cloneRevokedReasonPtr(s.RevokedReason),
		CreatedAt:         s.CreatedAt.UTC(),
	}
}

func cloneAuditLog(entry *AuditLog) *AuditLog {
	if entry == nil {
		return nil
	}
	var meta map[string]string
	if entry.Metadata != nil {
		meta = make(map[string]string, len(entry.Metadata))
		for k, v := range entry.Metadata {
			meta[k] = v
		}
	}
	return &AuditLog{
		ID:          entry.ID,
		ActorUserID: cloneUUIDPtr(entry.ActorUserID),
		Action:      entry.Action,
		TargetType:  entry.TargetType,
		TargetID:    entry.TargetID,
		Metadata:    meta,
		IPAddress:   cloneStringPtr(entry.IPAddress),
		TraceID:     entry.TraceID,
		CreatedAt:   entry.CreatedAt.UTC(),
	}
}
