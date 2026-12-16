package geo

import (
	"math"
	"testing"
)

func TestDistanceM(t *testing.T) {
	// 緯度 1° は約 111.2km。
	got := DistanceM(Point{Lat: 35, Lng: 139}, Point{Lat: 36, Lng: 139})
	if math.Abs(got-111195) > 10 {
		t.Errorf("DistanceM = %v, want about 111195", got)
	}
	if d := DistanceM(Point{Lat: 35, Lng: 139}, Point{Lat: 35, Lng: 139}); d != 0 {
		t.Errorf("same point distance = %v, want 0", d)
	}
}

func TestValid(t *testing.T) {
	tests := []struct {
		p    Point
		want bool
	}{
		{Point{Lat: 35, Lng: 139}, true},
		{Point{Lat: 90, Lng: 180}, true},
		{Point{Lat: 91, Lng: 0}, false},
		{Point{Lat: 0, Lng: -181}, false},
		{Point{Lat: math.NaN(), Lng: 0}, false},
	}
	for _, tt := range tests {
		if got := tt.p.Valid(); got != tt.want {
			t.Errorf("%+v.Valid() = %v, want %v", tt.p, got, tt.want)
		}
	}
}
