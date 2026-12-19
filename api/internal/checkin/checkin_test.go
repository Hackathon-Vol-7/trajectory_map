package checkin

import (
	"errors"
	"math"
	"testing"
	"time"

	"track-mapping/api/internal/geo"
)

var (
	pin = geo.Point{Latitude: 35.681236, Longitude: 139.767125} // 東京駅付近
	now = time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC)
)

// ピンから北へ dy m 進んだ地点。
func north(dy float64) geo.Point {
	return geo.Point{Latitude: pin.Latitude + dy/geo.EarthRadiusMeters*180/math.Pi, Longitude: pin.Longitude}
}

// 指定した地点・精度・測位時刻の Position を作る。
func at(p geo.Point, accuracy float64, ts time.Time) Position {
	return Position{Latitude: p.Latitude, Longitude: p.Longitude, Accuracy: accuracy, Timestamp: ts}
}

func setPoint(pos *Position, p geo.Point) {
	pos.Latitude, pos.Longitude = p.Latitude, p.Longitude
}

// 基本は「ピンから 20m、精度 10m、5 秒前に測位」。
func input(mod func(*Input)) Input {
	in := Input{
		Pin:      pin,
		Position: at(north(20), 10, now.Add(-5*time.Second)),
		Now:      now,
	}
	if mod != nil {
		mod(&in)
	}
	return in
}

func TestJudge(t *testing.T) {
	tests := []struct {
		name     string
		mod      func(*Input)
		eligible bool
		reason   Reason
	}{
		{"inside radius", nil, true, ReasonOK},
		{"exactly on pin", func(in *Input) { setPoint(&in.Position, pin) }, true, ReasonOK},
		{"49m away", func(in *Input) { setPoint(&in.Position, north(49)) }, true, ReasonOK},
		{"51m away", func(in *Input) { setPoint(&in.Position, north(51)) }, false, ReasonOutOfRange},
		{"accuracy 50m is ok", func(in *Input) { in.Position.Accuracy = 50 }, true, ReasonOK},
		{"accuracy 51m", func(in *Input) { in.Position.Accuracy = 51 }, false, ReasonLowAccuracy},
		{"negative accuracy", func(in *Input) { in.Position.Accuracy = -1 }, false, ReasonLowAccuracy},
		{"NaN accuracy", func(in *Input) { in.Position.Accuracy = math.NaN() }, false, ReasonLowAccuracy},
		{"measured 30s ago is ok", func(in *Input) { in.Position.Timestamp = now.Add(-30 * time.Second) }, true, ReasonOK},
		{"measured 31s ago", func(in *Input) { in.Position.Timestamp = now.Add(-31 * time.Second) }, false, ReasonStalePosition},
		{"device clock 5s ahead is ok", func(in *Input) { in.Position.Timestamp = now.Add(5 * time.Second) }, true, ReasonOK},
		{"device clock 6s ahead", func(in *Input) { in.Position.Timestamp = now.Add(6 * time.Second) }, false, ReasonFuturePosition},
		// Go の time.Duration は約 292 年までしか表せない。それを超える異常な時刻でも正しく拒否する。
		{"device clock in year 3000", func(in *Input) {
			in.Position.Timestamp = time.Date(3000, 1, 1, 0, 0, 0, 0, time.UTC)
		}, false, ReasonFuturePosition},
		{"device clock in year 1", func(in *Input) {
			in.Position.Timestamp = time.Date(1, 1, 1, 0, 0, 0, 0, time.UTC)
		}, false, ReasonStalePosition},
		{"stale is checked before accuracy and range", func(in *Input) {
			in.Position.Timestamp = now.Add(-time.Minute)
			in.Position.Accuracy = 100
			setPoint(&in.Position, north(500))
		}, false, ReasonStalePosition},
		{"accuracy is checked before range", func(in *Input) {
			in.Position.Accuracy = 100
			setPoint(&in.Position, north(500))
		}, false, ReasonLowAccuracy},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Judge(input(tt.mod), DefaultConfig())
			if err != nil {
				t.Fatal(err)
			}
			if got.Eligible != tt.eligible || got.Reason != tt.reason {
				t.Errorf("got (%v, %s), want (%v, %s)", got.Eligible, got.Reason, tt.eligible, tt.reason)
			}
		})
	}
}

func TestJudgeReturnsDistanceEvenWhenRejected(t *testing.T) {
	got, err := Judge(input(func(in *Input) {
		setPoint(&in.Position, north(120))
		in.Position.Accuracy = 80
	}), DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	if math.Abs(got.Distance-120) > 0.5 {
		t.Errorf("Distance = %v, want 120", got.Distance)
	}
}

func TestJudgeUsesConfig(t *testing.T) {
	cfg := DefaultConfig()
	cfg.ArrivalRadiusMeters = 100
	got, err := Judge(input(func(in *Input) { setPoint(&in.Position, north(80)) }), cfg)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Eligible {
		t.Errorf("80m should be inside a 100m radius, got %+v", got)
	}
}

func TestJudgeInvalidCoordinate(t *testing.T) {
	for _, mod := range []func(*Input){
		func(in *Input) { in.Pin = geo.Point{Latitude: 91, Longitude: 0} },
		func(in *Input) { setPoint(&in.Position, geo.Point{Latitude: 0, Longitude: math.NaN()}) },
	} {
		if _, err := Judge(input(mod), DefaultConfig()); !errors.Is(err, ErrInvalidCoordinate) {
			t.Errorf("err = %v, want ErrInvalidCoordinate", err)
		}
	}
}
