package auth

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// MaxAuthJSONBodyBytes は認証・ユーザー API が受け付ける JSON リクエストボディの上限（64 KiB）。
const MaxAuthJSONBodyBytes int64 = 64 * 1024

// Handler は認証・ユーザー API の Gin HTTP ハンドラ群。
type Handler struct {
	service     *Service
	rateLimiter *IPRateLimiter
}

// NewHandler は Handler を生成する。
func NewHandler(service *Service, rateLimiter *IPRateLimiter) *Handler {
	if rateLimiter == nil && service != nil {
		rateLimiter = NewIPRateLimiter(service.cfg.AuthRateLimitPerMin, service.now)
	}
	return &Handler{
		service:     service,
		rateLimiter: rateLimiter,
	}
}

// RegisterRoutes は仕様書 4〜10 章のエンドポイントを Gin ルーターに登録する。
func (h *Handler) RegisterRoutes(router *gin.Engine) {
	v1 := router.Group("/api/v1")
	v1.Use(RequestIDMiddleware())

	authGroup := v1.Group("/auth")
	authGroup.Use(NoStoreMiddleware(), MaxBodyBytesMiddleware(MaxAuthJSONBodyBytes))
	{
		authGroup.POST("/session", RateLimitMiddleware(h.rateLimiter), h.CreateSession)
		authGroup.POST("/refresh", RateLimitMiddleware(h.rateLimiter), h.Refresh)
		authGroup.POST("/register", RequireAuth(h.service), h.Register)
		authGroup.POST("/logout", RequireAuth(h.service), h.Logout)
	}

	usersGroup := v1.Group("/users")
	usersGroup.Use(NoStoreMiddleware(), MaxBodyBytesMiddleware(MaxAuthJSONBodyBytes), RequireAuth(h.service))
	{
		usersGroup.GET("/me", h.GetMe)
		usersGroup.PATCH("/me", RequireActiveUser(), h.UpdateProfile)
		usersGroup.DELETE("/me", h.DeleteMe)
	}
}

// CreateSession は POST /api/v1/auth/session を処理する。
func (h *Handler) CreateSession(c *gin.Context) {
	var req CreateSessionInput
	if err := decodeJSONBody(c, &req); err != nil {
		writeDecodeError(c, err)
		return
	}

	resp, err := h.service.CreateSession(c.Request.Context(), req, requestMetaFromGin(c))
	if err != nil {
		writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, resp)
}

// Register は POST /api/v1/auth/register を処理する。
func (h *Handler) Register(c *gin.Context) {
	authUser, ok := AuthUser(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}
	sessionIDStr, ok := SessionID(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}
	sessionID, err := uuid.Parse(sessionIDStr)
	if err != nil {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}

	var req RegisterInput
	if err := decodeJSONBody(c, &req); err != nil {
		writeDecodeError(c, err)
		return
	}

	resp, err := h.service.Register(c.Request.Context(), authUser, sessionID, req, requestMetaFromGin(c))
	if err != nil {
		writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, resp)
}

// Refresh は POST /api/v1/auth/refresh を処理する。
func (h *Handler) Refresh(c *gin.Context) {
	var req RefreshInput
	if err := decodeJSONBody(c, &req); err != nil {
		writeDecodeError(c, err)
		return
	}

	resp, err := h.service.Refresh(c.Request.Context(), req, requestMetaFromGin(c))
	if err != nil {
		writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, resp)
}

// Logout は POST /api/v1/auth/logout を処理する。
func (h *Handler) Logout(c *gin.Context) {
	userID, sessionID, ok := extractAuthIDs(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}

	var req LogoutInput
	if c.Request.Body != nil {
		bodyBytes, err := readLimitedBody(c, MaxAuthJSONBodyBytes)
		if err != nil {
			writeDecodeError(c, err)
			return
		}
		if len(bytes.TrimSpace(bodyBytes)) > 0 {
			if err := decodeJSONBytes(bodyBytes, &req); err != nil {
				writeDecodeError(c, err)
				return
			}
		}
	}

	if err := h.service.Logout(c.Request.Context(), userID, sessionID, req.AllDevices, requestMetaFromGin(c)); err != nil {
		writeError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// GetMe は GET /api/v1/users/me を処理する。
func (h *Handler) GetMe(c *gin.Context) {
	authUser, ok := AuthUser(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}
	_, sessionID, ok := extractAuthIDs(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}
	c.JSON(http.StatusOK, h.service.GetMe(authUser, sessionID))
}

type optionalNullableString struct {
	Set   bool
	Value *string
}

func (o *optionalNullableString) UnmarshalJSON(data []byte) error {
	o.Set = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		o.Value = nil
		return nil
	}
	var s string
	if err := json.Unmarshal(data, &s); err != nil {
		return err
	}
	o.Value = &s
	return nil
}

type patchProfileRequest struct {
	Name      optionalNullableString `json:"name"`
	Color     optionalNullableString `json:"color"`
	AvatarURL optionalNullableString `json:"avatarUrl"`
}

// UpdateProfile は PATCH /api/v1/users/me を処理する。
func (h *Handler) UpdateProfile(c *gin.Context) {
	userID, _, ok := extractAuthIDs(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}

	var raw patchProfileRequest
	if err := decodeJSONBody(c, &raw); err != nil {
		writeDecodeError(c, err)
		return
	}

	var fieldErrors []FieldError
	input := UpdateProfileInput{}
	if raw.Name.Set {
		if raw.Name.Value == nil {
			fieldErrors = append(fieldErrors, FieldError{Field: "name", Reason: "文字列で指定してください。"})
		} else {
			input.HasName = true
			input.Name = *raw.Name.Value
		}
	}
	if raw.Color.Set {
		if raw.Color.Value == nil {
			fieldErrors = append(fieldErrors, FieldError{Field: "color", Reason: "文字列で指定してください。"})
		} else {
			input.HasColor = true
			input.Color = AvatarColor(*raw.Color.Value)
		}
	}
	if raw.AvatarURL.Set {
		input.HasAvatarURL = true
		input.AvatarURL = raw.AvatarURL.Value
	}
	if len(fieldErrors) > 0 {
		writeAppError(c, newValidationError(fieldErrors))
		return
	}

	resp, err := h.service.UpdateProfile(c.Request.Context(), userID, input, requestMetaFromGin(c))
	if err != nil {
		writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, resp)
}

// DeleteMe は DELETE /api/v1/users/me を処理する。
func (h *Handler) DeleteMe(c *gin.Context) {
	userID, _, ok := extractAuthIDs(c)
	if !ok {
		writeAppError(c, newAppError(http.StatusUnauthorized, ErrCodeUnauthorized, "認証が必要です。"))
		return
	}

	var req DeleteMeInput
	if err := decodeJSONBody(c, &req); err != nil {
		writeDecodeError(c, err)
		return
	}

	if err := h.service.DeleteMe(c.Request.Context(), userID, req, requestMetaFromGin(c)); err != nil {
		writeError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func extractAuthIDs(c *gin.Context) (uuid.UUID, uuid.UUID, bool) {
	userIDStr, ok := UserID(c)
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	sessionIDStr, ok := SessionID(c)
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	userID, err := uuid.Parse(userIDStr)
	if err != nil {
		return uuid.Nil, uuid.Nil, false
	}
	sessionID, err := uuid.Parse(sessionIDStr)
	if err != nil {
		return uuid.Nil, uuid.Nil, false
	}
	return userID, sessionID, true
}

func requestMetaFromGin(c *gin.Context) RequestMeta {
	ip := c.ClientIP()
	var ipPtr *string
	if ip != "" {
		ipPtr = &ip
	}
	return RequestMeta{
		IPAddress: ipPtr,
		UserAgent: TruncateUserAgent(c.Request.UserAgent()),
		TraceID:   TraceID(c),
	}
}

func readLimitedBody(c *gin.Context, maxBytes int64) ([]byte, error) {
	if c.Request.Body == nil {
		return nil, errors.New("empty body")
	}
	limited := http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
	return io.ReadAll(limited)
}

func decodeJSONBody(c *gin.Context, dst any) error {
	raw, err := readLimitedBody(c, MaxAuthJSONBodyBytes)
	if err != nil {
		return err
	}
	return decodeJSONBytes(raw, dst)
}

func writeDecodeError(c *gin.Context, err error) {
	var maxBytesErr *http.MaxBytesError
	if errors.As(err, &maxBytesErr) {
		writeAppError(c, newAppError(http.StatusRequestEntityTooLarge, ErrCodePayloadTooLarge, "リクエストサイズが大きすぎます。"))
		return
	}
	writeAppError(c, newAppError(http.StatusBadRequest, ErrCodeInvalidRequest, "入力内容を確認してください。"))
}

func decodeJSONBytes(raw []byte, dst any) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return errors.New("empty json")
	}
	// 未知フィールドは前方互換性のため無視する（仕様書 2 章）。
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	if err := dec.Decode(dst); err != nil {
		return err
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		return errors.New("trailing json data")
	}
	return nil
}
