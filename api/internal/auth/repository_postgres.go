package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const pgUniqueViolationCode = "23505"

type pgTxContextKey struct{}

type pgQuerier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PostgresAuthStore は PostgreSQL（pgxpool）を用いた永続化実装。
// TransactionManager を満たし、Users() / Sessions() / AuditLogs() で各 Repository を提供する。
type PostgresAuthStore struct {
	pool *pgxpool.Pool
}

// NewPostgresAuthStore は pgxpool.Pool から PostgresAuthStore を生成する。
func NewPostgresAuthStore(pool *pgxpool.Pool) *PostgresAuthStore {
	return &PostgresAuthStore{pool: pool}
}

// Users は UserRepository 実装を返す。
func (s *PostgresAuthStore) Users() UserRepository { return pgUserRepo{store: s} }

// Sessions は AuthSessionRepository 実装を返す。
func (s *PostgresAuthStore) Sessions() AuthSessionRepository { return pgSessionRepo{store: s} }

// AuditLogs は AuditLogRepository 実装を返す。
func (s *PostgresAuthStore) AuditLogs() AuditLogRepository { return pgAuditRepo{store: s} }

type pgUserRepo struct{ store *PostgresAuthStore }
type pgSessionRepo struct{ store *PostgresAuthStore }
type pgAuditRepo struct{ store *PostgresAuthStore }

func (s *PostgresAuthStore) querier(ctx context.Context) pgQuerier {
	if tx, ok := ctx.Value(pgTxContextKey{}).(pgx.Tx); ok && tx != nil {
		return tx
	}
	return s.pool
}

// WithinTransaction は READ COMMITTED のトランザクションを開始し、txCtx 経由で配下 Repository に共有する。
func (s *PostgresAuthStore) WithinTransaction(ctx context.Context, fn func(txCtx context.Context) error) (err error) {
	if tx, ok := ctx.Value(pgTxContextKey{}).(pgx.Tx); ok && tx != nil {
		return fn(ctx)
	}

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return fmt.Errorf("auth pg: begin tx: %w", err)
	}
	committed := false
	defer func() {
		if r := recover(); r != nil {
			_ = tx.Rollback(ctx)
			panic(r)
		}
		if !committed {
			_ = tx.Rollback(ctx)
		}
	}()

	txCtx := context.WithValue(ctx, pgTxContextKey{}, tx)
	if err = fn(txCtx); err != nil {
		// 再利用検知時は同一ファミリーの失効を確定させてから ErrRefreshTokenReused を返す。
		if errors.Is(err, ErrRefreshTokenReused) {
			if commitErr := tx.Commit(ctx); commitErr != nil {
				return fmt.Errorf("auth pg: commit reuse revocation tx: %w", commitErr)
			}
			committed = true
		}
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return fmt.Errorf("auth pg: commit tx: %w", err)
	}
	committed = true
	return nil
}

// FindByID はユーザー ID で 1 件取得する（deleted 行も返却する）。
func (r pgUserRepo) FindByID(ctx context.Context, id uuid.UUID) (*User, error) {
	s := r.store
	const query = `
SELECT id, auth0_sub, name, color, avatar_url, role, status,
       terms_version, terms_accepted_at, created_at, updated_at, deleted_at
FROM users
WHERE id = $1
`
	u, err := scanUser(s.querier(ctx).QueryRow(ctx, query, id))
	if err != nil {
		return nil, mapPGError(err)
	}
	return u, nil
}

// FindByAuth0Sub は auth0_sub で 1 件取得する。
func (r pgUserRepo) FindByAuth0Sub(ctx context.Context, auth0Sub string) (*User, error) {
	s := r.store
	const query = `
SELECT id, auth0_sub, name, color, avatar_url, role, status,
       terms_version, terms_accepted_at, created_at, updated_at, deleted_at
FROM users
WHERE auth0_sub = $1
`
	u, err := scanUser(s.querier(ctx).QueryRow(ctx, query, auth0Sub))
	if err != nil {
		return nil, mapPGError(err)
	}
	return u, nil
}

// FindOrCreateByAuth0Sub は ON CONFLICT DO NOTHING を用いて競合安全にユーザーを作成・取得する。
func (r pgUserRepo) FindOrCreateByAuth0Sub(ctx context.Context, newUser *User) (*User, bool, error) {
	s := r.store
	const insertQuery = `
INSERT INTO users (
    id, auth0_sub, name, color, avatar_url, role, status,
    terms_version, terms_accepted_at, created_at, updated_at, deleted_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
ON CONFLICT (auth0_sub) DO NOTHING
RETURNING id, auth0_sub, name, color, avatar_url, role, status,
          terms_version, terms_accepted_at, created_at, updated_at, deleted_at
`
	u, err := scanUser(s.querier(ctx).QueryRow(
		ctx,
		insertQuery,
		newUser.ID,
		newUser.Auth0Sub,
		newUser.Name,
		string(newUser.Color),
		newUser.AvatarURL,
		string(newUser.Role),
		string(newUser.Status),
		newUser.TermsVersion,
		newUser.TermsAcceptedAt,
		newUser.CreatedAt.UTC(),
		newUser.UpdatedAt.UTC(),
		newUser.DeletedAt,
	))
	if err == nil {
		return u, true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, false, mapPGError(err)
	}

	existing, err := r.FindByAuth0Sub(ctx, newUser.Auth0Sub)
	if err != nil {
		return nil, false, err
	}
	return existing, false, nil
}

// CompleteRegistration は pending_registration 状態のユーザーを active に更新する。
func (r pgUserRepo) CompleteRegistration(ctx context.Context, params CompleteRegistrationParams) (*User, error) {
	s := r.store
	const query = `
UPDATE users
SET name = $2,
    color = $3,
    avatar_url = $4,
    terms_version = $5,
    terms_accepted_at = $6,
    status = 'active',
    updated_at = $7
WHERE id = $1 AND status = 'pending_registration'
RETURNING id, auth0_sub, name, color, avatar_url, role, status,
          terms_version, terms_accepted_at, created_at, updated_at, deleted_at
`
	u, err := scanUser(s.querier(ctx).QueryRow(
		ctx,
		query,
		params.UserID,
		params.Name,
		string(params.Color),
		params.AvatarURL,
		params.TermsVersion,
		params.TermsAcceptedAt.UTC(),
		params.UpdatedAt.UTC(),
	))
	if err == nil {
		return u, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, mapPGError(err)
	}
	if _, findErr := r.FindByID(ctx, params.UserID); findErr != nil {
		return nil, findErr
	}
	return nil, ErrConflict
}

// UpdateProfile は active 状態のユーザーのプロフィールを部分更新する。
func (r pgUserRepo) UpdateProfile(ctx context.Context, params UpdateProfileParams) (*User, error) {
	s := r.store
	var colorParam *string
	if params.Color != nil {
		v := string(*params.Color)
		colorParam = &v
	}

	const query = `
UPDATE users
SET name = COALESCE($2, name),
    color = COALESCE($3, color),
    avatar_url = CASE WHEN $4 THEN $5 ELSE avatar_url END,
    updated_at = $6
WHERE id = $1 AND status = 'active'
RETURNING id, auth0_sub, name, color, avatar_url, role, status,
          terms_version, terms_accepted_at, created_at, updated_at, deleted_at
`
	u, err := scanUser(s.querier(ctx).QueryRow(
		ctx,
		query,
		params.UserID,
		params.Name,
		colorParam,
		params.SetAvatarURL,
		params.AvatarURL,
		params.UpdatedAt.UTC(),
	))
	if err == nil {
		return u, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, mapPGError(err)
	}
	if _, findErr := r.FindByID(ctx, params.UserID); findErr != nil {
		return nil, findErr
	}
	return nil, ErrConflict
}

// MarkDeleted はユーザーを匿名化・論理削除する。
func (r pgUserRepo) MarkDeleted(ctx context.Context, userID uuid.UUID, anonymizedName string, now time.Time) error {
	s := r.store
	const query = `
UPDATE users
SET status = 'deleted',
    name = $1,
    avatar_url = NULL,
    deleted_at = $2,
    updated_at = $2
WHERE id = $3 AND status <> 'deleted'
`
	tag, err := s.querier(ctx).Exec(ctx, query, anonymizedName, now.UTC(), userID)
	if err != nil {
		return mapPGError(err)
	}
	if tag.RowsAffected() == 0 {
		if _, findErr := r.FindByID(ctx, userID); findErr != nil {
			return findErr
		}
		return ErrConflict
	}
	return nil
}

// Create は新規セッション行を挿入する。
func (r pgSessionRepo) Create(ctx context.Context, session *AuthSession) error {
	s := r.store
	const query = `
INSERT INTO auth_sessions (
    id, user_id, token_family_id, token_hash, device_id, device_name, platform,
    ip_address, user_agent, expires_at, absolute_expires_at, last_used_at,
    rotated_at, revoked_at, revoked_reason, created_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
`
	var revokedReason *string
	if session.RevokedReason != nil {
		rr := string(*session.RevokedReason)
		revokedReason = &rr
	}
	_, err := s.querier(ctx).Exec(
		ctx,
		query,
		session.ID,
		session.UserID,
		session.TokenFamilyID,
		session.TokenHash,
		session.DeviceID,
		session.DeviceName,
		string(session.Platform),
		session.IPAddress,
		session.UserAgent,
		session.ExpiresAt.UTC(),
		session.AbsoluteExpiresAt.UTC(),
		session.LastUsedAt.UTC(),
		session.RotatedAt,
		session.RevokedAt,
		revokedReason,
		session.CreatedAt.UTC(),
	)
	return mapPGError(err)
}

// FindByID はセッション ID で検索する。
func (r pgSessionRepo) FindByID(ctx context.Context, id uuid.UUID) (*AuthSession, error) {
	s := r.store
	const query = `
SELECT id, user_id, token_family_id, token_hash, device_id, device_name, platform,
       host(ip_address), user_agent, expires_at, absolute_expires_at, last_used_at,
       rotated_at, revoked_at, revoked_reason, created_at
FROM auth_sessions
WHERE id = $1
`
	sess, err := scanSession(s.querier(ctx).QueryRow(ctx, query, id))
	if err != nil {
		return nil, mapPGError(err)
	}
	return sess, nil
}

// FindByTokenHash はトークンハッシュで検索する。
func (r pgSessionRepo) FindByTokenHash(ctx context.Context, tokenHash string) (*AuthSession, error) {
	s := r.store
	const query = `
SELECT id, user_id, token_family_id, token_hash, device_id, device_name, platform,
       host(ip_address), user_agent, expires_at, absolute_expires_at, last_used_at,
       rotated_at, revoked_at, revoked_reason, created_at
FROM auth_sessions
WHERE token_hash = $1
`
	sess, err := scanSession(s.querier(ctx).QueryRow(ctx, query, tokenHash))
	if err != nil {
		return nil, mapPGError(err)
	}
	return sess, nil
}

// Rotate は SELECT ... FOR UPDATE で原子的ローテーションを実行し、再利用検知時はファミリー全失効を確定した上で ErrRefreshTokenReused を返す。
// 呼び出し元の ctx にトランザクションが含まれる場合はそのトランザクション上で実行する。
func (r pgSessionRepo) Rotate(ctx context.Context, params RotateSessionParams) (*AuthSession, error) {
	s := r.store
	tx, hasOuterTx := ctx.Value(pgTxContextKey{}).(pgx.Tx)
	ownedTx := !hasOuterTx || tx == nil
	committed := false
	if ownedTx {
		var err error
		tx, err = s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
		if err != nil {
			return nil, fmt.Errorf("auth pg: begin rotate tx: %w", err)
		}
		defer func() {
			if !committed {
				_ = tx.Rollback(ctx)
			}
		}()
	}

	const selectForUpdate = `
SELECT id, user_id, token_family_id, token_hash, device_id, device_name, platform,
       host(ip_address), user_agent, expires_at, absolute_expires_at, last_used_at,
       rotated_at, revoked_at, revoked_reason, created_at
FROM auth_sessions
WHERE token_hash = $1
FOR UPDATE
`
	current, err := scanSession(tx.QueryRow(ctx, selectForUpdate, params.CurrentTokenHash))
	if err != nil {
		return nil, mapPGError(err)
	}

	now := params.Now.UTC()
	if current.RotatedAt != nil {
		const revokeFamily = `
UPDATE auth_sessions
SET revoked_at = $1, revoked_reason = $2
WHERE token_family_id = $3 AND revoked_at IS NULL
`
		if _, err := tx.Exec(ctx, revokeFamily, now, string(RevokedReasonTokenReuse), current.TokenFamilyID); err != nil {
			return nil, mapPGError(err)
		}
		if ownedTx {
			if err := tx.Commit(ctx); err != nil {
				return nil, fmt.Errorf("auth pg: commit reuse revocation: %w", err)
			}
			committed = true
		}
		return nil, ErrRefreshTokenReused
	}
	if current.RevokedAt != nil {
		return nil, ErrSessionRevoked
	}
	if !now.Before(current.ExpiresAt) || !now.Before(current.AbsoluteExpiresAt) {
		return nil, ErrSessionExpired
	}

	const markRotated = `
UPDATE auth_sessions
SET rotated_at = $1, last_used_at = $1
WHERE id = $2
`
	if _, err := tx.Exec(ctx, markRotated, now, current.ID); err != nil {
		return nil, mapPGError(err)
	}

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

	const insertNext = `
INSERT INTO auth_sessions (
    id, user_id, token_family_id, token_hash, device_id, device_name, platform,
    ip_address, user_agent, expires_at, absolute_expires_at, last_used_at,
    rotated_at, revoked_at, revoked_reason, created_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, NULL, NULL, $13)
`
	if _, err := tx.Exec(
		ctx,
		insertNext,
		next.ID,
		next.UserID,
		next.TokenFamilyID,
		next.TokenHash,
		next.DeviceID,
		next.DeviceName,
		string(next.Platform),
		next.IPAddress,
		next.UserAgent,
		next.ExpiresAt,
		next.AbsoluteExpiresAt,
		next.LastUsedAt,
		next.CreatedAt,
	); err != nil {
		return nil, mapPGError(err)
	}

	if ownedTx {
		if err := tx.Commit(ctx); err != nil {
			return nil, fmt.Errorf("auth pg: commit rotate tx: %w", err)
		}
		committed = true
	}
	return next, nil
}

// RevokeByID は指定ユーザーの指定セッションを冪等に失効させる。
func (r pgSessionRepo) RevokeByID(ctx context.Context, sessionID uuid.UUID, userID uuid.UUID, reason RevokedReason, now time.Time) error {
	s := r.store
	const query = `
UPDATE auth_sessions
SET revoked_at = $3, revoked_reason = $4
WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
`
	_, err := s.querier(ctx).Exec(ctx, query, sessionID, userID, now.UTC(), string(reason))
	return mapPGError(err)
}

// RevokeFamily は同一ファミリーの未失効セッションをすべて失効させる。
func (r pgSessionRepo) RevokeFamily(ctx context.Context, familyID uuid.UUID, reason RevokedReason, now time.Time) error {
	s := r.store
	const query = `
UPDATE auth_sessions
SET revoked_at = $2, revoked_reason = $3
WHERE token_family_id = $1 AND revoked_at IS NULL
`
	_, err := s.querier(ctx).Exec(ctx, query, familyID, now.UTC(), string(reason))
	return mapPGError(err)
}

// RevokeAllByUserID は指定ユーザーの未失効セッションをすべて失効させる。
func (r pgSessionRepo) RevokeAllByUserID(ctx context.Context, userID uuid.UUID, reason RevokedReason, now time.Time) error {
	s := r.store
	const query = `
UPDATE auth_sessions
SET revoked_at = $2, revoked_reason = $3
WHERE user_id = $1 AND revoked_at IS NULL
`
	_, err := s.querier(ctx).Exec(ctx, query, userID, now.UTC(), string(reason))
	return mapPGError(err)
}

// DeleteExpired は期限切れまたは失効済みの古いセッションを削除する。
func (r pgSessionRepo) DeleteExpired(ctx context.Context, before time.Time) (int64, error) {
	s := r.store
	const query = `
DELETE FROM auth_sessions
WHERE expires_at < $1 OR revoked_at < $1
`
	tag, err := s.querier(ctx).Exec(ctx, query, before.UTC())
	if err != nil {
		return 0, mapPGError(err)
	}
	return tag.RowsAffected(), nil
}

// Record は監査ログを追記する。
func (r pgAuditRepo) Record(ctx context.Context, entry *AuditLog) error {
	s := r.store
	meta := entry.Metadata
	if meta == nil {
		meta = map[string]string{}
	}
	metaJSON, err := json.Marshal(meta)
	if err != nil {
		return fmt.Errorf("auth pg: marshal audit metadata: %w", err)
	}

	const query = `
INSERT INTO audit_logs (
    id, actor_user_id, action, target_type, target_id, metadata, ip_address, trace_id, created_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
`
	_, err = s.querier(ctx).Exec(
		ctx,
		query,
		entry.ID,
		entry.ActorUserID,
		string(entry.Action),
		entry.TargetType,
		entry.TargetID,
		metaJSON,
		entry.IPAddress,
		entry.TraceID,
		entry.CreatedAt.UTC(),
	)
	return mapPGError(err)
}

func scanUser(row pgx.Row) (*User, error) {
	var u User
	var color, role, status string
	if err := row.Scan(
		&u.ID,
		&u.Auth0Sub,
		&u.Name,
		&color,
		&u.AvatarURL,
		&role,
		&status,
		&u.TermsVersion,
		&u.TermsAcceptedAt,
		&u.CreatedAt,
		&u.UpdatedAt,
		&u.DeletedAt,
	); err != nil {
		return nil, err
	}
	u.Color = AvatarColor(color)
	u.Role = UserRole(role)
	u.Status = UserStatus(status)
	u.CreatedAt = u.CreatedAt.UTC()
	u.UpdatedAt = u.UpdatedAt.UTC()
	u.TermsAcceptedAt = cloneTimePtr(u.TermsAcceptedAt)
	u.DeletedAt = cloneTimePtr(u.DeletedAt)
	return &u, nil
}

func scanSession(row pgx.Row) (*AuthSession, error) {
	var s AuthSession
	var platform string
	var revokedReason *string
	if err := row.Scan(
		&s.ID,
		&s.UserID,
		&s.TokenFamilyID,
		&s.TokenHash,
		&s.DeviceID,
		&s.DeviceName,
		&platform,
		&s.IPAddress,
		&s.UserAgent,
		&s.ExpiresAt,
		&s.AbsoluteExpiresAt,
		&s.LastUsedAt,
		&s.RotatedAt,
		&s.RevokedAt,
		&revokedReason,
		&s.CreatedAt,
	); err != nil {
		return nil, err
	}
	s.Platform = ClientPlatform(platform)
	if revokedReason != nil {
		r := RevokedReason(*revokedReason)
		s.RevokedReason = &r
	}
	s.ExpiresAt = s.ExpiresAt.UTC()
	s.AbsoluteExpiresAt = s.AbsoluteExpiresAt.UTC()
	s.LastUsedAt = s.LastUsedAt.UTC()
	s.RotatedAt = cloneTimePtr(s.RotatedAt)
	s.RevokedAt = cloneTimePtr(s.RevokedAt)
	s.CreatedAt = s.CreatedAt.UTC()
	return &s, nil
}

func mapPGError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolationCode {
		return ErrConflict
	}
	return err
}
