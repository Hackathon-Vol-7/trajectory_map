// Package checkin は、チェックインしたメンバーがピンに到達したかを判定する。
// 名前はアプリ側の arrivalState（mobile/src/domain.mjs）にそろえる。
// 仕様: docs/spec/services/checkin.md
package checkin

import (
	"errors"
	"math"
	"time"

	"track-mapping/api/internal/geo"
)

var ErrInvalidCoordinate = errors.New("checkin: invalid coordinate")

// Reason は判定結果のコード。アプリは日本語の文を使うが、サーバーはコードで返す。
type Reason string

const (
	ReasonOK             Reason = "ok"
	ReasonStalePosition  Reason = "stale_position"
	ReasonFuturePosition Reason = "future_position"
	ReasonLowAccuracy    Reason = "low_accuracy"
	ReasonOutOfRange     Reason = "out_of_range"
)

// Position は端末が測った現在地。アプリの Position モデルと同じ項目。
type Position struct {
	Latitude  float64
	Longitude float64
	Accuracy  float64   // 位置の精度（m）。小さいほど正確
	Timestamp time.Time // 端末が位置を測った時刻
}

// Point は Position の緯度・経度を返す。
func (p Position) Point() geo.Point {
	return geo.Point{Latitude: p.Latitude, Longitude: p.Longitude}
}

// Input は判定の入力。
type Input struct {
	Pin      geo.Point
	Position Position
	Now      time.Time // サーバーが受け取った時刻
}

// Config は判定のしきい値。アプリの rules と同じ名前（時間は Go の time.Duration で持つ）。
type Config struct {
	ArrivalRadiusMeters float64       // ピンからこの距離以内なら到達
	MaxAccuracyMeters   float64       // 精度がこれより悪いと再測位
	MaxPositionAge      time.Duration // 測位からこれ以上たつと古い
	AllowedClockSkew    time.Duration // 端末の時刻がこれ以上未来だとおかしい
}

// DefaultConfig は仕様書 3 章の初期値を返す。
func DefaultConfig() Config {
	return Config{
		ArrivalRadiusMeters: 50,
		MaxAccuracyMeters:   50,
		MaxPositionAge:      30 * time.Second,
		AllowedClockSkew:    5 * time.Second,
	}
}

// Result は判定結果。アプリの arrivalState の戻り値と同じ項目。
type Result struct {
	Eligible bool    // 到達と認めるなら true
	Reason   Reason  // 判定結果のコード
	Distance float64 // ピンまでの距離（m）
}

// Judge は仕様書 3 章の順番で到達を判定する。
func Judge(in Input, cfg Config) (Result, error) {
	position := in.Position.Point()
	if !geo.IsCoordinate(in.Pin) || !geo.IsCoordinate(position) {
		return Result{}, ErrInvalidCoordinate
	}
	distance := geo.DistanceMeters(in.Pin, position)
	fail := func(r Reason) (Result, error) {
		return Result{Eligible: false, Reason: r, Distance: round1(distance)}, nil
	}

	// 「どれだけ古いか」と「どれだけ未来か」は、それぞれ引き算の向きを変えて求める。
	// time.Duration は約 292 年までしか表せず、超えると最大値・最小値に張り付く。
	// 片方を求めて符号を反転すると、最小値の反転があふれて負のままになり、チェックをすり抜ける。
	if age := in.Now.Sub(in.Position.Timestamp); age > cfg.MaxPositionAge {
		return fail(ReasonStalePosition)
	}
	if ahead := in.Position.Timestamp.Sub(in.Now); ahead > cfg.AllowedClockSkew {
		return fail(ReasonFuturePosition)
	}

	acc := in.Position.Accuracy
	if math.IsNaN(acc) || math.IsInf(acc, 0) || acc < 0 || acc > cfg.MaxAccuracyMeters {
		return fail(ReasonLowAccuracy)
	}

	if distance > cfg.ArrivalRadiusMeters {
		return fail(ReasonOutOfRange)
	}
	return Result{Eligible: true, Reason: ReasonOK, Distance: round1(distance)}, nil
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }
