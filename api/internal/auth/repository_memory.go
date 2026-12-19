package auth

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/google/uuid"
)

type memoryTxContextKey struct{}

// MemoryAuthStore はテストおよび DB 未接続 MVP 向けのインメモリ永続化実装。
// TransactionManager を満たし、Users() / Sessions() / AuditLogs() で各 Repository を提供する。
type MemoryAuthStore struct {
	txMu         sync.Mutex
	mu           sync.RWMutex
	users        map[uuid.UUID]*User
	usersBySub   map[string]uuid.UUID
	sessions     map[uuid.UUID]*AuthSession
	sessionByHsh map[string]uuid.UUID
	auditLogs    []*AuditLog
}

type memorySnapshot struct {
	users        map[uuid.UUID]*User
	usersBySub   map[string]uuid.UUID
	sessions     map[uuid.UUID]*AuthSession
	sessionByHsh map[string]uuid.UUID
	auditLogs    []*AuditLog
}

// NewMemoryAuthStore は空の MemoryAuthStore を生成する。
func NewMemoryAuthStore() *MemoryAuthStore {
	return &MemoryAuthStore{
		users:        make(map[uuid.UUID]*User),
		usersBySub:   make(map[string]uuid.UUID),
		sessions:     make(map[uuid.UUID]*AuthSession),
		sessionByHsh: make(map[string]uuid.UUID),
	}
}

func (s *MemoryAuthStore) snapshotLocked() memorySnapshot {
	snap := memorySnapshot{
		users:        make(map[uuid.UUID]*User, len(s.users)),
		usersBySub:   make(map[string]uuid.UUID, len(s.usersBySub)),
		sessions:     make(map[uuid.UUID]*AuthSession, len(s.sessions)),
		sessionByHsh: make(map[string]uuid.UUID, len(s.sessionByHsh)),
		auditLogs:    make([]*AuditLog, len(s.auditLogs)),
	}
	for k, v := range s.users {
		snap.users[k] = cloneUser(v)
	}
	for k, v := range s.usersBySub {
		snap.usersBySub[k] = v
	}
	for k, v := range s.sessions {
		snap.sessions[k] = cloneSession(v)
	}
	for k, v := range s.sessionByHsh {
		snap.sessionByHsh[k] = v
	}
	for i, v := range s.auditLogs {
		snap.auditLogs[i] = cloneAuditLog(v)
	}
	return snap
}

func (s *MemoryAuthStore) restoreLocked(snap memorySnapshot) {
	s.users = snap.users
	s.usersBySub = snap.usersBySub
	s.sessions = snap.sessions
	s.sessionByHsh = snap.sessionByHsh
	s.auditLogs = snap.auditLogs
}

// WithinTransaction はスナップショットによりロールバックを再現した原子的実行を行う。
func (s *MemoryAuthStore) WithinTransaction(ctx context.Context, fn func(txCtx context.Context) error) (err error) {
	if ctx.Value(memoryTxContextKey{}) != nil {
		return fn(ctx)
	}
	s.txMu.Lock()
	defer s.txMu.Unlock()

	s.mu.RLock()
	snap := s.snapshotLocked()
	s.mu.RUnlock()

	committed := false
	defer func() {
		if r := recover(); r != nil {
			s.mu.Lock()
			s.restoreLocked(snap)
			s.mu.Unlock()
			panic(r)
		}
		if !committed && err != nil && !errors.Is(err, ErrRefreshTokenReused) {
			s.mu.Lock()
			s.restoreLocked(snap)
			s.mu.Unlock()
		}
	}()

	txCtx := context.WithValue(ctx, memoryTxContextKey{}, true)
	if err = fn(txCtx); err != nil {
		return err
	}
	committed = true
	return nil
}

// Users は UserRepository 実装を返す。
func (s *MemoryAuthStore) Users() UserRepository { return memoryUserRepo{store: s} }

// Sessions は AuthSessionRepository 実装を返す。
func (s *MemoryAuthStore) Sessions() AuthSessionRepository { return memorySessionRepo{store: s} }

// AuditLogsRepo は AuditLogRepository 実装を返す。
func (s *MemoryAuthStore) AuditLogsRepo() AuditLogRepository { return memoryAuditRepo{store: s} }

type memoryUserRepo struct{ store *MemoryAuthStore }
type memorySessionRepo struct{ store *MemoryAuthStore }
type memoryAuditRepo struct{ store *MemoryAuthStore }

// FindByID はユーザー ID で 1 件取得する。
func (r memoryUserRepo) FindByID(_ context.Context, id uuid.UUID) (*User, error) {
	s := r.store
	s.mu.RLock()
	defer s.mu.RUnlock()

	u, ok := s.users[id]
	if !ok {
		return nil, ErrNotFound
	}
	return cloneUser(u), nil
}

// FindByAuth0Sub は auth0_sub で 1 件取得する。
func (r memoryUserRepo) FindByAuth0Sub(_ context.Context, auth0Sub string) (*User, error) {
	s := r.store
	s.mu.RLock()
	defer s.mu.RUnlock()

	id, ok := s.usersBySub[auth0Sub]
	if !ok {
		return nil, ErrNotFound
	}
	return cloneUser(s.users[id]), nil
}

// FindOrCreateByAuth0Sub は auth0_sub が未登録なら作成し、登録済みなら既存ユーザーを返す。
func (r memoryUserRepo) FindOrCreateByAuth0Sub(_ context.Context, newUser *User) (*User, bool, error) {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	if id, exists := s.usersBySub[newUser.Auth0Sub]; exists {
		return cloneUser(s.users[id]), false, nil
	}
	stored := cloneUser(newUser)
	s.users[stored.ID] = stored
	s.usersBySub[stored.Auth0Sub] = stored.ID
	return cloneUser(stored), true, nil
}

// CompleteRegistration は pending_registration 状態のユーザーを active へ遷移させる。
func (r memoryUserRepo) CompleteRegistration(_ context.Context, params CompleteRegistrationParams) (*User, error) {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	u, ok := s.users[params.UserID]
	if !ok {
		return nil, ErrNotFound
	}
	if u.Status != UserStatusPendingRegistration {
		return nil, ErrConflict
	}
	u.Name = params.Name
	u.Color = params.Color
	u.AvatarURL = cloneStringPtr(params.AvatarURL)
	tv := params.TermsVersion
	u.TermsVersion = &tv
	acceptedAt := params.TermsAcceptedAt.UTC()
	u.TermsAcceptedAt = &acceptedAt
	u.Status = UserStatusActive
	u.UpdatedAt = params.UpdatedAt.UTC()
	return cloneUser(u), nil
}

// UpdateProfile は active 状態のユーザーのプロフィールを部分更新する。
func (r memoryUserRepo) UpdateProfile(_ context.Context, params UpdateProfileParams) (*User, error) {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	u, ok := s.users[params.UserID]
	if !ok {
		return nil, ErrNotFound
	}
	if u.Status != UserStatusActive {
		return nil, ErrConflict
	}
	if params.Name != nil {
		u.Name = *params.Name
	}
	if params.Color != nil {
		u.Color = *params.Color
	}
	if params.SetAvatarURL {
		u.AvatarURL = cloneStringPtr(params.AvatarURL)
	}
	u.UpdatedAt = params.UpdatedAt.UTC()
	return cloneUser(u), nil
}

// MarkDeleted はユーザーを匿名化・論理削除する。
func (r memoryUserRepo) MarkDeleted(_ context.Context, userID uuid.UUID, anonymizedName string, now time.Time) error {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	u, ok := s.users[userID]
	if !ok {
		return ErrNotFound
	}
	if u.Status == UserStatusDeleted {
		return ErrConflict
	}
	ts := now.UTC()
	u.Status = UserStatusDeleted
	u.Name = anonymizedName
	u.AvatarURL = nil
	u.DeletedAt = &ts
	u.UpdatedAt = ts
	return nil
}

// Create は新規セッションを保存する。
func (r memorySessionRepo) Create(_ context.Context, session *AuthSession) error {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	if _, exists := s.sessionByHsh[session.TokenHash]; exists {
		return ErrConflict
	}
	if _, exists := s.sessions[session.ID]; exists {
		return ErrConflict
	}
	stored := cloneSession(session)
	s.sessions[stored.ID] = stored
	s.sessionByHsh[stored.TokenHash] = stored.ID
	return nil
}

// FindByID はセッション ID で検索する。
func (r memorySessionRepo) FindByID(_ context.Context, id uuid.UUID) (*AuthSession, error) {
	s := r.store
	s.mu.RLock()
	defer s.mu.RUnlock()

	sess, ok := s.sessions[id]
	if !ok {
		return nil, ErrNotFound
	}
	return cloneSession(sess), nil
}

// FindByTokenHash はトークンハッシュで検索する。
func (r memorySessionRepo) FindByTokenHash(_ context.Context, tokenHash string) (*AuthSession, error) {
	s := r.store
	s.mu.RLock()
	defer s.mu.RUnlock()

	id, ok := s.sessionByHsh[tokenHash]
	if !ok {
		return nil, ErrNotFound
	}
	return cloneSession(s.sessions[id]), nil
}

// Rotate はリフレッシュトークンを原子的にローテーションし、再利用時は同ファミリーを全失効して確定させる。
func (r memorySessionRepo) Rotate(ctx context.Context, params RotateSessionParams) (*AuthSession, error) {
	s := r.store
	if ctx.Value(memoryTxContextKey{}) == nil {
		s.txMu.Lock()
		defer s.txMu.Unlock()
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	id, ok := s.sessionByHsh[params.CurrentTokenHash]
	if !ok {
		return nil, ErrNotFound
	}
	current := s.sessions[id]
	now := params.Now.UTC()

	if current.RotatedAt != nil {
		reason := RevokedReasonTokenReuse
		for _, sess := range s.sessions {
			if sess.TokenFamilyID == current.TokenFamilyID && sess.RevokedAt == nil {
				ts := now
				rr := reason
				sess.RevokedAt = &ts
				sess.RevokedReason = &rr
			}
		}
		return nil, ErrRefreshTokenReused
	}
	if current.RevokedAt != nil {
		return nil, ErrSessionRevoked
	}
	if !now.Before(current.ExpiresAt) || !now.Before(current.AbsoluteExpiresAt) {
		return nil, ErrSessionExpired
	}
	if _, exists := s.sessionByHsh[params.NewTokenHash]; exists {
		return nil, ErrConflict
	}

	rotatedAt := now
	current.RotatedAt = &rotatedAt
	current.LastUsedAt = now

	newExpiresAt := now.Add(params.SlidingTTL)
	if newExpiresAt.After(current.AbsoluteExpiresAt) {
		newExpiresAt = current.AbsoluteExpiresAt
	}

	next := &AuthSession{
		ID:                params.NewSessionID,
		UserID:            current.UserID,
		TokenFamilyID:     current.TokenFamilyID,
		TokenHash:         params.NewTokenHash,
		DeviceID:          cloneStringPtr(current.DeviceID),
		DeviceName:        cloneStringPtr(current.DeviceName),
		Platform:          current.Platform,
		IPAddress:         cloneStringPtr(params.IPAddress),
		UserAgent:         cloneStringPtr(params.UserAgent),
		ExpiresAt:         newExpiresAt.UTC(),
		AbsoluteExpiresAt: current.AbsoluteExpiresAt.UTC(),
		LastUsedAt:        now,
		CreatedAt:         now,
	}
	s.sessions[next.ID] = next
	s.sessionByHsh[next.TokenHash] = next.ID
	return cloneSession(next), nil
}

// RevokeByID は指定ユーザーの指定セッションを冪等に失効させる。
func (r memorySessionRepo) RevokeByID(_ context.Context, sessionID uuid.UUID, userID uuid.UUID, reason RevokedReason, now time.Time) error {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	sess, ok := s.sessions[sessionID]
	if !ok || sess.UserID != userID || sess.RevokedAt != nil {
		return nil
	}
	ts := now.UTC()
	rr := reason
	sess.RevokedAt = &ts
	sess.RevokedReason = &rr
	return nil
}

// RevokeFamily は同一ファミリーの未失効セッションをすべて失効させる。
func (r memorySessionRepo) RevokeFamily(_ context.Context, familyID uuid.UUID, reason RevokedReason, now time.Time) error {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	ts := now.UTC()
	for _, sess := range s.sessions {
		if sess.TokenFamilyID == familyID && sess.RevokedAt == nil {
			t := ts
			rr := reason
			sess.RevokedAt = &t
			sess.RevokedReason = &rr
		}
	}
	return nil
}

// RevokeAllByUserID は指定ユーザーの未失効セッションをすべて失効させる。
func (r memorySessionRepo) RevokeAllByUserID(_ context.Context, userID uuid.UUID, reason RevokedReason, now time.Time) error {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	ts := now.UTC()
	for _, sess := range s.sessions {
		if sess.UserID == userID && sess.RevokedAt == nil {
			t := ts
			rr := reason
			sess.RevokedAt = &t
			sess.RevokedReason = &rr
		}
	}
	return nil
}

// DeleteExpired は期限切れ・失効から指定時刻より前のセッションを削除する。
func (r memorySessionRepo) DeleteExpired(_ context.Context, before time.Time) (int64, error) {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	var deleted int64
	cutoff := before.UTC()
	for id, sess := range s.sessions {
		if sess.ExpiresAt.Before(cutoff) || (sess.RevokedAt != nil && sess.RevokedAt.Before(cutoff)) {
			delete(s.sessionByHsh, sess.TokenHash)
			delete(s.sessions, id)
			deleted++
		}
	}
	return deleted, nil
}

// Record は監査ログを追記する。
func (r memoryAuditRepo) Record(_ context.Context, entry *AuditLog) error {
	s := r.store
	s.mu.Lock()
	defer s.mu.Unlock()

	s.auditLogs = append(s.auditLogs, cloneAuditLog(entry))
	return nil
}

// AuditLogs は記録済み監査ログのコピーを返す（テスト・検証用）。
func (s *MemoryAuthStore) AuditLogs() []*AuditLog {
	s.mu.RLock()
	defer s.mu.RUnlock()

	out := make([]*AuditLog, len(s.auditLogs))
	for i, entry := range s.auditLogs {
		out[i] = cloneAuditLog(entry)
	}
	return out
}

// SetUserStatus はテスト等でユーザー状態（suspended 等）を直接変更するためのヘルパー。
func (s *MemoryAuthStore) SetUserStatus(userID uuid.UUID, status UserStatus) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	u, ok := s.users[userID]
	if !ok {
		return ErrNotFound
	}
	u.Status = status
	return nil
}
