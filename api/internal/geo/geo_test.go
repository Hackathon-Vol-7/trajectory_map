package geo

import (
	"math"
	"testing"
)

func TestDistanceMeters(t *testing.T) {
	// 緯度 1° は約 111.2km。
	got := DistanceMeters(Point{Latitude: 35, Longitude: 139}, Point{Latitude: 36, Longitude: 139})
	if math.Abs(got-111195) > 10 {
		t.Errorf("DistanceMeters = %v, want about 111195", got)
	}
	same := Point{Latitude: 35, Longitude: 139}
	if d := DistanceMeters(same, same); d != 0 {
		t.Errorf("same point distance = %v, want 0", d)
	}
}

func TestIsCoordinate(t *testing.T) {
	tests := []struct {
		p    Point
		want bool
	}{
		{Point{Latitude: 35, Longitude: 139}, true},
		{Point{Latitude: 90, Longitude: 180}, true},
		{Point{Latitude: 91, Longitude: 0}, false},
		{Point{Latitude: 0, Longitude: -181}, false},
		{Point{Latitude: math.NaN(), Longitude: 0}, false},
	}
	for _, tt := range tests {
		if got := IsCoordinate(tt.p); got != tt.want {
			t.Errorf("IsCoordinate(%+v) = %v, want %v", tt.p, got, tt.want)
		}
	}
}
