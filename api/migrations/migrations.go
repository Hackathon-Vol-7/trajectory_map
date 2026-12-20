// Package migrations は PostgreSQL 用マイグレーション SQL を埋め込み提供する。
package migrations

import "embed"

// FS は api/migrations 配下の SQL ファイルを保持する。
//
//go:embed *.sql
var FS embed.FS
