package plan

import (
	"errors"
	"math"
	"testing"

	"track-mapping/api/internal/geo"
)

// フロントの見本の星（mobile/src/config.mjs の demoChallenge）。
func starPins() []Pin {
	return []Pin{
		{"star-1", 35.68404, 139.7671},
		{"star-2", 35.6789, 139.76916},
		{"star-3", 35.68208, 139.76376},
		{"star-4", 35.68208, 139.77044},
		{"star-5", 35.6789, 139.76504},
	}
}

// ピン p から北へ dy m 進んだ地点に、id のピンを置く。
func north(id string, p Pin, dy float64) Pin {
	return Pin{ID: id, Latitude: p.Latitude + dy/geo.EarthRadiusMeters*180/math.Pi, Longitude: p.Longitude}
}

func TestValidateOK(t *testing.T) {
	if err := Validate(starPins(), 5, DefaultConfig()); err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
}

func TestValidateErrors(t *testing.T) {
	tests := []struct {
		name    string
		mod     func([]Pin) []Pin
		reason  Reason
		message string
	}{
		{"too few pins", func(p []Pin) []Pin { return p[:4] }, ReasonPinCount, "5個のピンを配置してください。"},
		{"too many pins", func(p []Pin) []Pin { return append(p, north("star-6", p[0], 300)) }, ReasonPinCount, "5個のピンを配置してください。"},
		{"latitude out of range", func(p []Pin) []Pin { p[2].Latitude = 91; return p }, ReasonInvalidCoordinate, "ピンの位置を確認してください。"},
		{"NaN longitude", func(p []Pin) []Pin { p[2].Longitude = math.NaN(); return p }, ReasonInvalidCoordinate, "ピンの位置を確認してください。"},
		{"empty id", func(p []Pin) []Pin { p[1].ID = ""; return p }, ReasonMissingID, "ピンの識別子を確認してください。"},
		{"duplicate id", func(p []Pin) []Pin { p[4].ID = "star-1"; return p }, ReasonDuplicateID, "ピンの識別子が重複しています。"},
		{"same place", func(p []Pin) []Pin { p[3].Latitude, p[3].Longitude = p[0].Latitude, p[0].Longitude; return p }, ReasonTooClose, "ピンはそれぞれ異なる場所に配置してください。"},
		{"0.5m apart (not neighbors)", func(p []Pin) []Pin { p[2] = north("star-3", p[0], 0.5); return p }, ReasonTooClose, "ピンはそれぞれ異なる場所に配置してください。"},
		{"count is checked first", func(p []Pin) []Pin { p[0].ID = ""; return p[:3] }, ReasonPinCount, "5個のピンを配置してください。"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := Validate(tt.mod(starPins()), 5, DefaultConfig())
			var pe *Error
			if !errors.As(err, &pe) {
				t.Fatalf("err = %v, want *plan.Error", err)
			}
			if pe.Reason != tt.reason || pe.Message != tt.message {
				t.Errorf("got (%s, %q), want (%s, %q)", pe.Reason, pe.Message, tt.reason, tt.message)
			}
		})
	}
}

func TestValidate2mApartIsOK(t *testing.T) {
	pins := starPins()
	pins[2] = north("star-3", pins[0], 2)
	if err := Validate(pins, 5, DefaultConfig()); err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
}

func TestValidateUsesConfig(t *testing.T) {
	cfg := DefaultConfig()
	cfg.MinPinSpacingMeters = 1000 // 見本の星の辺は約 600m
	var pe *Error
	if err := Validate(starPins(), 5, cfg); !errors.As(err, &pe) || pe.Reason != ReasonTooClose {
		t.Fatalf("err = %v, want too_close", err)
	}
}

func TestValidateInvalidPinCount(t *testing.T) {
	if err := Validate(nil, 0, DefaultConfig()); !errors.Is(err, ErrInvalidPinCount) {
		t.Fatalf("err = %v, want ErrInvalidPinCount", err)
	}
}
