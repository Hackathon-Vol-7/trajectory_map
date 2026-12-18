package checkin

import (
	"errors"
	"math"
	"testing"
	"time"

	"track-mapping/api/internal/geo"
)

var (
	pin = geo.Point{Lat: 35.681236, Lng: 139.767125} // 東京駅付近
	now = time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC)
)

// ピンから北へ dy m 進んだ地点。
func north(dy float64) geo.Point {
	return geo.Point{Lat: pin.Lat + dy/geo.EarthRadiusM*180/math.Pi, Lng: pin.Lng}
}

// 基本は「ピンから 20m、精度 10m、5 秒前に測位」。
func input(mod func(*Input)) Input {
	in := Input{
		Pin:      pin,
		Position: Position{Point: north(20), AccuracyM: 10, MeasuredAt: now.Add(-5 * time.Second)},
		Now:      now,
	}
	if mod != nil {
		mod(&in)
	}
	return in
}

func TestJudge(t *testing.T) {
	tests := []struct {
		name    string
		mod     func(*Input)
		arrived bool
		reason  Reason
	}{
		{"inside radius", nil, true, ReasonOK},
		{"exactly on pin", func(in *Input) { in.Position.Point = pin }, true, ReasonOK},
		{"49m away", func(in *Input) { in.Position.Point = north(49) }, true, ReasonOK},
		{"51m away", func(in *Input) { in.Position.Point = north(51) }, false, ReasonOutOfRange},
		{"accuracy 50m is ok", func(in *Input) { in.Position.AccuracyM = 50 }, true, ReasonOK},
		{"accuracy 51m", func(in *Input) { in.Position.AccuracyM = 51 }, false, ReasonLowAccuracy},
		{"negative accuracy", func(in *Input) { in.Position.AccuracyM = -1 }, false, ReasonLowAccuracy},
		{"NaN accuracy", func(in *Input) { in.Position.AccuracyM = math.NaN() }, false, ReasonLowAccuracy},
		{"measured 30s ago is ok", func(in *Input) { in.Position.MeasuredAt = now.Add(-30 * time.Second) }, true, ReasonOK},
		{"measured 31s ago", func(in *Input) { in.Position.MeasuredAt = now.Add(-31 * time.Second) }, false, ReasonStalePosition},
		{"device clock 5s ahead is ok", func(in *Input) { in.Position.MeasuredAt = now.Add(5 * time.Second) }, true, ReasonOK},
		{"device clock 6s ahead", func(in *Input) { in.Position.MeasuredAt = now.Add(6 * time.Second) }, false, ReasonFuturePosition},
		// Go の time.Duration は約 292 年までしか表せない。それを超える異常な時刻でも正しく拒否する。
		{"device clock in year 3000", func(in *Input) {
			in.Position.MeasuredAt = time.Date(3000, 1, 1, 0, 0, 0, 0, time.UTC)
		}, false, ReasonFuturePosition},
		{"device clock in year 1", func(in *Input) {
			in.Position.MeasuredAt = time.Date(1, 1, 1, 0, 0, 0, 0, time.UTC)
		}, false, ReasonStalePosition},
		{"stale is checked before accuracy and range", func(in *Input) {
			in.Position.MeasuredAt = now.Add(-time.Minute)
			in.Position.AccuracyM = 100
			in.Position.Point = north(500)
		}, false, ReasonStalePosition},
		{"accuracy is checked before range", func(in *Input) {
			in.Position.AccuracyM = 100
			in.Position.Point = north(500)
		}, false, ReasonLowAccuracy},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Judge(input(tt.mod), DefaultConfig())
			if err != nil {
				t.Fatal(err)
			}
			if got.Arrived != tt.arrived || got.Reason != tt.reason {
				t.Errorf("got (%v, %s), want (%v, %s)", got.Arrived, got.Reason, tt.arrived, tt.reason)
			}
		})
	}
}

func TestJudgeReturnsDistanceEvenWhenRejected(t *testing.T) {
	got, err := Judge(input(func(in *Input) {
		in.Position.Point = north(120)
		in.Position.AccuracyM = 80
	}), DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	if math.Abs(got.DistanceM-120) > 0.5 {
		t.Errorf("DistanceM = %v, want 120", got.DistanceM)
	}
}

func TestJudgeUsesConfig(t *testing.T) {
	cfg := DefaultConfig()
	cfg.ArrivalRadiusM = 100
	got, err := Judge(input(func(in *Input) { in.Position.Point = north(80) }), cfg)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Arrived {
		t.Errorf("80m should be inside a 100m radius, got %+v", got)
	}
}

func TestJudgeInvalidCoordinate(t *testing.T) {
	for _, mod := range []func(*Input){
		func(in *Input) { in.Pin = geo.Point{Lat: 91, Lng: 0} },
		func(in *Input) { in.Position.Point = geo.Point{Lat: 0, Lng: math.NaN()} },
	} {
		if _, err := Judge(input(mod), DefaultConfig()); !errors.Is(err, ErrInvalidCoordinate) {
			t.Errorf("err = %v, want ErrInvalidCoordinate", err)
		}
	}
}
