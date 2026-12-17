// Package plan は、リーダーが確定しようとしている計画（ピンの並び）が正しいかを確かめる。
// 名前はアプリ側の planError（mobile/src/domain.mjs）にそろえる。
// 仕様: docs/spec/services/plan.md
package plan

import (
	"errors"
	"fmt"

	"track-mapping/api/internal/geo"
)

// ErrInvalidPinCount はお題のピン数が 1 未満のとき返す。利用者ではなくデータの問題。
var ErrInvalidPinCount = errors.New("plan: challenge pin count must be positive")

// Reason は計画が正しくない理由のコード。
type Reason string

const (
	ReasonPinCount          Reason = "pin_count"
	ReasonInvalidCoordinate Reason = "invalid_coordinate"
	ReasonMissingID         Reason = "missing_id"
	ReasonDuplicateID       Reason = "duplicate_id"
	ReasonTooClose          Reason = "too_close"
)

// Error は計画が正しくないことを表す。Message は利用者にそのまま見せられる日本語。
type Error struct {
	Reason  Reason
	Message string
}

func (e *Error) Error() string { return "plan: " + string(e.Reason) }

// Pin は計画のピン。アプリの Pin モデル（id, latitude, longitude）と同じ項目。
type Pin struct {
	ID        string
	Latitude  float64
	Longitude float64
}

// Point は Pin の緯度・経度を返す。
func (p Pin) Point() geo.Point {
	return geo.Point{Latitude: p.Latitude, Longitude: p.Longitude}
}

// Config はチェックのしきい値。
type Config struct {
	MinPinSpacingMeters float64 // ピン同士はこの距離以上離す
}

// DefaultConfig は仕様書 3 章の初期値を返す。
func DefaultConfig() Config {
	return Config{MinPinSpacingMeters: 1}
}

// Validate は仕様書 3 章の順番でピンを調べる。問題がなければ nil を返す。
func Validate(pins []Pin, pinCount int, cfg Config) error {
	if pinCount < 1 {
		return ErrInvalidPinCount
	}
	if len(pins) != pinCount {
		return &Error{ReasonPinCount, fmt.Sprintf("%d個のピンを配置してください。", pinCount)}
	}
	for _, p := range pins {
		if !geo.IsCoordinate(p.Point()) {
			return &Error{ReasonInvalidCoordinate, "ピンの位置を確認してください。"}
		}
	}
	for _, p := range pins {
		if p.ID == "" {
			return &Error{ReasonMissingID, "ピンの識別子を確認してください。"}
		}
	}
	seen := make(map[string]bool, len(pins))
	for _, p := range pins {
		if seen[p.ID] {
			return &Error{ReasonDuplicateID, "ピンの識別子が重複しています。"}
		}
		seen[p.ID] = true
	}
	for i := range pins {
		for j := i + 1; j < len(pins); j++ {
			if geo.DistanceMeters(pins[i].Point(), pins[j].Point()) < cfg.MinPinSpacingMeters {
				return &Error{ReasonTooClose, "ピンはそれぞれ異なる場所に配置してください。"}
			}
		}
	}
	return nil
}
