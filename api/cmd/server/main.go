package main

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"track-mapping/api/internal/auth"
	"track-mapping/api/internal/db"
	"track-mapping/api/migrations"
)

const healthPingTimeout = 2 * time.Second

type messageResponse struct {
	Message string `json:"message"`
}

type routerDeps struct {
	corsAllowedOrigins []string
	trustedProxies     []string
	pingDB             func(context.Context) error
	authHandler        *auth.Handler
}

func main() {
	cfg, err := auth.LoadConfigFromEnv()
	if err != nil {
		log.Fatalf("invalid configuration: %v", err)
	}

	var (
		txManager auth.TransactionManager
		users     auth.UserRepository
		sessions  auth.AuthSessionRepository
		auditLogs auth.AuditLogRepository
		pingDB    func(context.Context) error
	)

	if cfg.DatabaseURL != "" {
		ctx := context.Background()
		pool, err := db.OpenPool(ctx, cfg.DatabaseURL)
		if err != nil {
			log.Fatalf("failed to connect to PostgreSQL: %v", err)
		}
		defer pool.Close()

		if err := db.ApplyMigrations(ctx, pool, migrations.FS); err != nil {
			log.Fatalf("failed to apply PostgreSQL migrations: %v", err)
		}
		log.Printf("Connected to PostgreSQL and ensured schema")

		pgStore := auth.NewPostgresAuthStore(pool)
		txManager = pgStore
		users = pgStore.Users()
		sessions = pgStore.Sessions()
		auditLogs = pgStore.AuditLogs()
		pingDB = pool.Ping
	} else {
		log.Printf("DATABASE_URL is not set; using in-memory auth store")
		memStore := auth.NewMemoryAuthStore()
		txManager = memStore
		users = memStore.Users()
		sessions = memStore.Sessions()
		auditLogs = memStore.AuditLogsRepo()
	}

	verifier, err := auth.NewAuth0Verifier(cfg)
	if err != nil {
		log.Fatalf("failed to initialize Auth0 verifier: %v", err)
	}

	authService, err := auth.NewService(auth.ServiceDeps{
		Config:        cfg,
		TxManager:     txManager,
		Users:         users,
		Sessions:      sessions,
		AuditLogs:     auditLogs,
		Auth0Verifier: verifier,
	})
	if err != nil {
		log.Fatalf("failed to initialize auth service: %v", err)
	}

	cleanupCtx, cancelCleanup := context.WithCancel(context.Background())
	defer cancelCleanup()
	rateLimiter := auth.NewIPRateLimiter(cfg.AuthRateLimitPerMin, nil)
	rateLimiter.StartCleanup(cleanupCtx, time.Minute)

	authHandler := auth.NewHandler(authService, rateLimiter)
	router, err := newRouter(routerDeps{
		corsAllowedOrigins: cfg.CORSAllowedOrigins,
		trustedProxies:     cfg.TrustedProxies,
		pingDB:             pingDB,
		authHandler:        authHandler,
	})
	if err != nil {
		log.Fatalf("failed to initialize router: %v", err)
	}

	server := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: auth.ServerReadHeaderTimeout,
		ReadTimeout:       auth.ServerReadTimeout,
		WriteTimeout:      auth.ServerWriteTimeout,
		IdleTimeout:       auth.ServerIdleTimeout,
	}

	log.Printf("API server listening on http://localhost:%s", cfg.Port)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func newRouter(deps routerDeps) (*gin.Engine, error) {
	router := gin.Default()
	if err := auth.ConfigureTrustedProxies(router, deps.trustedProxies); err != nil {
		return nil, err
	}
	router.Use(auth.CORSMiddleware(deps.corsAllowedOrigins))

	router.GET("/health", func(c *gin.Context) {
		if deps.pingDB != nil {
			ctx, cancel := context.WithTimeout(c.Request.Context(), healthPingTimeout)
			defer cancel()
			if err := deps.pingDB(ctx); err != nil {
				c.JSON(http.StatusServiceUnavailable, messageResponse{Message: "database unavailable"})
				return
			}
		}
		c.JSON(http.StatusOK, messageResponse{Message: "ok"})
	})

	router.GET("/api/hello", func(c *gin.Context) {
		c.JSON(http.StatusOK, messageResponse{Message: "Hello from Go API!"})
	})

	if deps.authHandler != nil {
		deps.authHandler.RegisterRoutes(router)
	}

	return router, nil
}
