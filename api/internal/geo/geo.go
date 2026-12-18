// Package geo は緯度・経度の共通処理をまとめる。
package geo

import "math"

// EarthRadiusM は地球の半径（メートル）。
const EarthRadiusM = 6371000.0

// Point は緯度・経度。
type Point struct {
	Lat float64
	Lng float64
}

// Valid は緯度・経度が範囲内なら true を返す。NaN は false。
func (p Point) Valid() bool {
	return p.Lat >= -90 && p.Lat <= 90 && p.Lng >= -180 && p.Lng <= 180
}

// DistanceM は 2 点間の距離（m）をハバーサイン式で求める。
func DistanceM(a, b Point) float64 {
	lat1, lat2 := toRad(a.Lat), toRad(b.Lat)
	dLat := lat2 - lat1
	dLng := toRad(b.Lng - a.Lng)
	h := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1)*math.Cos(lat2)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * EarthRadiusM * math.Asin(math.Min(1, math.Sqrt(h)))
}

func toRad(deg float64) float64 { return deg * math.Pi / 180 }
