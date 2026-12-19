// Package geo は緯度・経度の共通処理をまとめる。
// 名前はアプリ側（mobile/src/domain.mjs）にそろえる。
package geo

import "math"

// EarthRadiusMeters は地球の半径（メートル）。アプリの EARTH_RADIUS_METERS と同じ値。
const EarthRadiusMeters = 6371000.0

// Point は緯度・経度。
type Point struct {
	Latitude  float64
	Longitude float64
}

// IsCoordinate は緯度・経度が範囲内なら true を返す。NaN は false。アプリの isCoordinate と同じ。
func IsCoordinate(p Point) bool {
	return p.Latitude >= -90 && p.Latitude <= 90 && p.Longitude >= -180 && p.Longitude <= 180
}

// DistanceMeters は 2 点間の距離（m）をハバーサイン式で求める。アプリの distanceMeters と同じ。
func DistanceMeters(a, b Point) float64 {
	lat1, lat2 := ToRadians(a.Latitude), ToRadians(b.Latitude)
	dLat := lat2 - lat1
	dLng := ToRadians(b.Longitude - a.Longitude)
	h := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1)*math.Cos(lat2)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * EarthRadiusMeters * math.Asin(math.Min(1, math.Sqrt(h)))
}

// ToRadians は度をラジアンに変換する。
func ToRadians(deg float64) float64 { return deg * math.Pi / 180 }
