// Package checkin は、チェックインしたメンバーがピンに到達したかを判定する。
// 仕様: docs/spec/services/checkin.md
package checkin

import (
	"errors"
	"math"
	"time"

	"track-mapping/api/internal/geo"
)

var ErrInvalidCoordinate = errors.New("checkin: invalid coordinate")

// Reason は判定結果のコード。
type Reason string

const (
	ReasonOK             Reason = "ok"
	ReasonStalePosition  Reason = "stale_position"
	ReasonFuturePosition Reason = "future_position"
	ReasonLowAccuracy    Reason = "low_accuracy"
	ReasonOutOfRange     Reason = "out_of_range"
)

// Position は端末が測った現在地。
type Position struct {
	Point      geo.Point
	AccuracyM  float64   // 位置の精度（m）。小さいほど正確
	MeasuredAt time.Time // 端末が位置を測った時刻
}

// Input は判定の入力。
type Input struct {
	Pin      geo.Point
	Position Position
	Now      time.Time // サーバーが受け取った時刻
}

// Config は判定のしきい値。
type Config struct {
	ArrivalRadiusM   float64       // ピンからこの距離以内なら到達
	MaxAccuracyM     float64       // 精度がこれより悪いと再測位
	MaxPositionAge   time.Duration // 測位からこれ以上たつと古い
	AllowedClockSkew time.Duration // 端末の時刻がこれ以上未来だとおかしい
}

// DefaultConfig は仕様書 3 章の初期値を返す。
func DefaultConfig() Config {
	return Config{
		ArrivalRadiusM:   50,
		MaxAccuracyM:     50,
		MaxPositionAge:   30 * time.Second,
		AllowedClockSkew: 5 * time.Second,
	}
}

// Result は判定結果。
type Result struct {
	Arrived   bool
	Reason    Reason
	DistanceM float64
}

// Judge は仕様書 3 章の順番で到達を判定する。
func Judge(in Input, cfg Config) (Result, error) {
	if !in.Pin.Valid() || !in.Position.Point.Valid() {
		return Result{}, ErrInvalidCoordinate
	}
	distance := geo.DistanceM(in.Pin, in.Position.Point)
	fail := func(r Reason) (Result, error) {
		return Result{Arrived: false, Reason: r, DistanceM: round1(distance)}, nil
	}

	// 「どれだけ古いか」と「どれだけ未来か」は、それぞれ引き算の向きを変えて求める。
	// time.Duration は約 292 年までしか表せず、超えると最大値・最小値に張り付く。
	// 片方を求めて符号を反転すると、最小値の反転があふれて負のままになり、チェックをすり抜ける。
	if age := in.Now.Sub(in.Position.MeasuredAt); age > cfg.MaxPositionAge {
		return fail(ReasonStalePosition)
	}
	if ahead := in.Position.MeasuredAt.Sub(in.Now); ahead > cfg.AllowedClockSkew {
		return fail(ReasonFuturePosition)
	}

	acc := in.Position.AccuracyM
	if math.IsNaN(acc) || math.IsInf(acc, 0) || acc < 0 || acc > cfg.MaxAccuracyM {
		return fail(ReasonLowAccuracy)
	}

	if distance > cfg.ArrivalRadiusM {
		return fail(ReasonOutOfRange)
	}
	return Result{Arrived: true, Reason: ReasonOK, DistanceM: round1(distance)}, nil
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }
