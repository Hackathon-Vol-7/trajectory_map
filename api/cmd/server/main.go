package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/gin-gonic/gin"

	"track-mapping/api/internal/db"
	"track-mapping/api/migrations"
)

const (
	defaultPort       = "8080"
	readHeaderTimeout = 5 * time.Second
	readTimeout       = 10 * time.Second
	writeTimeout      = 15 * time.Second
	idleTimeout       = 60 * time.Second
	healthPingTimeout = 2 * time.Second
)

type messageResponse struct {
	Message string `json:"message"`
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = defaultPort
	}

	var pingDB func(context.Context) error
	if databaseURL := os.Getenv("DATABASE_URL"); databaseURL != "" {
		ctx := context.Background()
		pool, err := db.OpenPool(ctx, databaseURL)
		if err != nil {
			log.Fatalf("failed to connect to PostgreSQL: %v", err)
		}
		defer pool.Close()

		if err := db.ApplyMigrations(ctx, pool, migrations.FS); err != nil {
			log.Fatalf("failed to apply PostgreSQL migrations: %v", err)
		}
		log.Printf("Connected to PostgreSQL and ensured schema")
		pingDB = pool.Ping
	}

	router := newRouterWithDB(pingDB)

	server := &http.Server{
		Addr:              ":" + port,
		Handler:           router,
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
	}

	log.Printf("API server listening on http://localhost:%s", port)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func newRouter() *gin.Engine {
	return newRouterWithDB(nil)
}

func newRouterWithDB(pingDB func(context.Context) error) *gin.Engine {
	router := gin.Default()
	router.Use(corsMiddleware())

	router.GET("/health", func(c *gin.Context) {
		if pingDB != nil {
			ctx, cancel := context.WithTimeout(c.Request.Context(), healthPingTimeout)
			defer cancel()
			if err := pingDB(ctx); err != nil {
				c.JSON(http.StatusServiceUnavailable, messageResponse{Message: "database unavailable"})
				return
			}
		}
		c.JSON(http.StatusOK, messageResponse{Message: "ok"})
	})

	api := router.Group("/api")
	{
		api.GET("/hello", func(c *gin.Context) {
			c.JSON(http.StatusOK, messageResponse{Message: "Hello from Go API!"})
		})

		api.POST("/register", func(c *gin.Context) {
			c.JSON(http.StatusOK, gin.H{
				"data": "register endpoint",
			})
		})
	}

	return router
}

func corsMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}

		c.Next()
	}
}
