package auth

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"track-mapping/api/internal/db"
	"track-mapping/api/migrations"
)

func TestPostgresAuthStoreIntegration(t *testing.T) {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		t.Skip("DATABASE_URL is not set; skipping PostgreSQL integration tests")
	}

	ctx := context.Background()
	pool, err := db.OpenPool(ctx, databaseURL)
	if err != nil {
		t.Fatalf("OpenPool failed: %v", err)
	}
	defer pool.Close()

	// マイグレーションが冪等に適用できることを確認
	if err := db.ApplyMigrations(ctx, pool, migrations.FS); err != nil {
		t.Fatalf("ApplyMigrations (1st) failed: %v", err)
	}
	if err := db.ApplyMigrations(ctx, pool, migrations.FS); err != nil {
		t.Fatalf("ApplyMigrations (2nd) failed: %v", err)
	}

	store := NewPostgresAuthStore(pool)
	sub := "auth0|pgtest-" + uuid.NewString()
	now := time.Now().UTC().Truncate(time.Microsecond)

	var createdUserID uuid.UUID
	t.Cleanup(func() {
		if createdUserID == uuid.Nil {
			return
		}
		_, _ = pool.Exec(ctx, "DELETE FROM audit_logs WHERE actor_user_id = $1", createdUserID)
		_, _ = pool.Exec(ctx, "DELETE FROM auth_sessions WHERE user_id = $1", createdUserID)
		_, _ = pool.Exec(ctx, "DELETE FROM users WHERE id = $1", createdUserID)
	})

	// 1. 並列 FindOrCreateByAuth0Sub で一意に 1 件作成されること
	const workers = 4
	results := make([]uuid.UUID, workers)
	errs := make([]error, workers)
	var wg sync.WaitGroup
	wg.Add(workers)
	for i := 0; i < workers; i++ {
		go func(idx int) {
			defer wg.Done()
			u, _, err := store.Users().FindOrCreateByAuth0Sub(ctx, &User{
				ID:        uuid.New(),
				Auth0Sub:  sub,
				Name:      "",
				Color:     AvatarColorMint,
				Role:      UserRoleMember,
				Status:    UserStatusPendingRegistration,
				CreatedAt: now,
				UpdatedAt: now,
			})
			if err != nil {
				errs[idx] = err
				return
			}
			results[idx] = u.ID
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("worker %d FindOrCreateByAuth0Sub failed: %v", i, err)
		}
	}
	createdUserID = results[0]
	for i := 1; i < workers; i++ {
		if results[i] != createdUserID {
			t.Fatalf("expected same user id %s, worker %d got %s", createdUserID, i, results[i])
		}
	}

	// 2. CompleteRegistration と再実行時の ErrConflict
	registered, err := store.Users().CompleteRegistration(ctx, CompleteRegistrationParams{
		UserID:          createdUserID,
		Name:            "PGテスト太郎",
		Color:           AvatarColorLavender,
		TermsVersion:    "2026-12-01",
		TermsAcceptedAt: now,
		UpdatedAt:       now,
	})
	if err != nil {
		t.Fatalf("CompleteRegistration failed: %v", err)
	}
	if registered.Status != UserStatusActive || registered.Name != "PGテスト太郎" {
		t.Fatalf("unexpected registered user: %+v", registered)
	}
	if _, err := store.Users().CompleteRegistration(ctx, CompleteRegistrationParams{
		UserID:          createdUserID,
		Name:            "二重登録",
		Color:           AvatarColorMint,
		TermsVersion:    "2026-12-01",
		TermsAcceptedAt: now,
		UpdatedAt:       now,
	}); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected ErrConflict on duplicate CompleteRegistration, got %v", err)
	}

	// 3. UpdateProfile（部分更新と avatarUrl null クリア）
	avatar := "https://cdn.example.com/a.png"
	updated, err := store.Users().UpdateProfile(ctx, UpdateProfileParams{
		UserID:       createdUserID,
		SetAvatarURL: true,
		AvatarURL:    &avatar,
		UpdatedAt:    now.Add(time.Minute),
	})
	if err != nil || updated.AvatarURL == nil || *updated.AvatarURL != avatar {
		t.Fatalf("UpdateProfile set avatar failed: u=%+v err=%v", updated, err)
	}
	cleared, err := store.Users().UpdateProfile(ctx, UpdateProfileParams{
		UserID:       createdUserID,
		SetAvatarURL: true,
		AvatarURL:    nil,
		UpdatedAt:    now.Add(2 * time.Minute),
	})
	if err != nil || cleared.AvatarURL != nil || cleared.Name != "PGテスト太郎" {
		t.Fatalf("UpdateProfile clear avatar failed: u=%+v err=%v", cleared, err)
	}

	// 4. セッション作成 → トランザクション内ローテーション失敗ロールバック → 正常ローテーション → 再利用検知でファミリー全失効コミット
	_, hash1, err := GenerateRefreshToken()
	if err != nil {
		t.Fatalf("GenerateRefreshToken: %v", err)
	}
	familyID := uuid.New()
	ip := "127.0.0.1"
	sess1 := &AuthSession{
		ID:                uuid.New(),
		UserID:            createdUserID,
		TokenFamilyID:     familyID,
		TokenHash:         hash1,
		Platform:          ClientPlatformIOS,
		IPAddress:         &ip,
		ExpiresAt:         now.Add(24 * time.Hour),
		AbsoluteExpiresAt: now.Add(48 * time.Hour),
		LastUsedAt:        now,
		CreatedAt:         now,
	}
	if err := store.Sessions().Create(ctx, sess1); err != nil {
		t.Fatalf("Sessions.Create failed: %v", err)
	}

	// トランザクション内で Rotate 後に失敗した場合、rotated_at と新セッション作成がロールバックされること
	_, hashAbort, _ := GenerateRefreshToken()
	abortErr := errors.New("audit write failed")
	if err := store.WithinTransaction(ctx, func(txCtx context.Context) error {
		if _, err := store.Sessions().Rotate(txCtx, RotateSessionParams{
			CurrentTokenHash: hash1,
			NewSessionID:     uuid.New(),
			NewTokenHash:     hashAbort,
			IPAddress:        &ip,
			SlidingTTL:       24 * time.Hour,
			Now:              now.Add(9 * time.Hour),
		}); err != nil {
			return err
		}
		return abortErr
	}); !errors.Is(err, abortErr) {
		t.Fatalf("expected abortErr, got %v", err)
	}
	unrotatedSess1, err := store.Sessions().FindByID(ctx, sess1.ID)
	if err != nil || unrotatedSess1.RotatedAt != nil {
		t.Fatalf("expected sess1 rotation rolled back, got sess=%+v err=%v", unrotatedSess1, err)
	}

	// 正常な原子的ローテーション（WithinTransaction 内）
	_, hash2, _ := GenerateRefreshToken()
	var sess2 *AuthSession
	if err := store.WithinTransaction(ctx, func(txCtx context.Context) error {
		var rErr error
		sess2, rErr = store.Sessions().Rotate(txCtx, RotateSessionParams{
			CurrentTokenHash: hash1,
			NewSessionID:     uuid.New(),
			NewTokenHash:     hash2,
			IPAddress:        &ip,
			SlidingTTL:       24 * time.Hour,
			Now:              now.Add(10 * time.Hour),
		})
		return rErr
	}); err != nil {
		t.Fatalf("Sessions.Rotate failed: %v", err)
	}

	// 旧トークン再利用（WithinTransaction 内） → ErrRefreshTokenReused かつ sess2 も revoked がコミットされていること
	_, hash3, _ := GenerateRefreshToken()
	if err := store.WithinTransaction(ctx, func(txCtx context.Context) error {
		_, rErr := store.Sessions().Rotate(txCtx, RotateSessionParams{
			CurrentTokenHash: hash1,
			NewSessionID:     uuid.New(),
			NewTokenHash:     hash3,
			SlidingTTL:       24 * time.Hour,
			Now:              now.Add(11 * time.Hour),
		})
		return rErr
	}); !errors.Is(err, ErrRefreshTokenReused) {
		t.Fatalf("expected ErrRefreshTokenReused, got %v", err)
	}
	reloadedSess2, err := store.Sessions().FindByID(ctx, sess2.ID)
	if err != nil {
		t.Fatalf("FindByID sess2 failed: %v", err)
	}
	if reloadedSess2.RevokedAt == nil || reloadedSess2.RevokedReason == nil || *reloadedSess2.RevokedReason != RevokedReasonTokenReuse {
		t.Fatalf("expected sess2 revoked by token_reuse, got %+v", reloadedSess2)
	}

	// 5. WithinTransaction のロールバック確認と退会トランザクション
	sentinelErr := errors.New("force rollback")
	if err := store.WithinTransaction(ctx, func(txCtx context.Context) error {
		if err := store.Users().MarkDeleted(txCtx, createdUserID, AnonymizedUserName, now.Add(3*time.Minute)); err != nil {
			return err
		}
		return sentinelErr
	}); !errors.Is(err, sentinelErr) {
		t.Fatalf("expected sentinelErr, got %v", err)
	}
	stillActive, err := store.Users().FindByID(ctx, createdUserID)
	if err != nil || stillActive.Status != UserStatusActive {
		t.Fatalf("expected rollback to preserve active user, got u=%+v err=%v", stillActive, err)
	}

	// 6. 正常退会 + 監査ログ記録
	if err := store.WithinTransaction(ctx, func(txCtx context.Context) error {
		if err := store.Users().MarkDeleted(txCtx, createdUserID, AnonymizedUserName, now.Add(4*time.Minute)); err != nil {
			return err
		}
		if err := store.Sessions().RevokeAllByUserID(txCtx, createdUserID, RevokedReasonUserDeleted, now.Add(4*time.Minute)); err != nil {
			return err
		}
		uid := createdUserID
		return store.AuditLogs().Record(txCtx, &AuditLog{
			ID:          uuid.New(),
			ActorUserID: &uid,
			Action:      AuditActionUserDeleted,
			TargetType:  "user",
			TargetID:    createdUserID.String(),
			Metadata:    map[string]string{"reason": "integration test"},
			IPAddress:   &ip,
			TraceID:     uuid.NewString(),
			CreatedAt:   now.Add(4 * time.Minute),
		})
	}); err != nil {
		t.Fatalf("delete transaction failed: %v", err)
	}

	deletedUser, err := store.Users().FindByID(ctx, createdUserID)
	if err != nil || deletedUser.Status != UserStatusDeleted || deletedUser.Name != AnonymizedUserName {
		t.Fatalf("expected deleted user, got u=%+v err=%v", deletedUser, err)
	}
}
