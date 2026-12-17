// Package scoring は、到達地点を結んでできた図形を採点する。
// 仕様: docs/spec/services/scoring.md
package scoring

import (
	"errors"
	"math"
)

// earthRadiusM は地球の半径（メートル）。
const earthRadiusM = 6371000.0

// minSideLengthM より短い辺があると、図形として採点できないとみなす。
const minSideLengthM = 1.0

// Shape はお題の図形の種類。
type Shape string

const (
	ShapeTriangle  Shape = "triangle"
	ShapeSquare    Shape = "square"
	ShapePentagon  Shape = "pentagon"
	ShapeHexagon   Shape = "hexagon"
	ShapeStar      Shape = "star"
	ShapeRectangle Shape = "rectangle"
	ShapeRhombus   Shape = "rhombus"
)

// shapeSpec は理想の図形を、ある頂点から一方向に回ったときの値で表す。
// angles[i] は頂点 i の内角（度）、sideRatios[i] は頂点 i → i+1 の辺の長さの比。
// 頂点の数は len(angles)。
type shapeSpec struct {
	angles     []float64
	sideRatios []float64
}

// regular は「角も辺もすべて同じ」図形を作る。
func regular(vertices int, angleDeg float64) shapeSpec {
	s := shapeSpec{angles: make([]float64, vertices), sideRatios: make([]float64, vertices)}
	for i := range vertices {
		s.angles[i] = angleDeg
		s.sideRatios[i] = 1
	}
	return s
}

var shapeSpecs = map[Shape]shapeSpec{
	ShapeTriangle: regular(3, 60),
	ShapeSquare:   regular(4, 90),
	ShapePentagon: regular(5, 108),
	ShapeHexagon:  regular(6, 120),
	// 一筆書きの星。正五角形の頂点を 1 つ飛ばしで結ぶため、どの角も 36°。
	ShapeStar: regular(5, 36),
	// 横:縦 = 2:1 の長方形。
	ShapeRectangle: {angles: []float64{90, 90, 90, 90}, sideRatios: []float64{2, 1, 2, 1}},
	// 角が 60° と 120° のひし形。
	ShapeRhombus: {angles: []float64{60, 120, 60, 120}, sideRatios: []float64{1, 1, 1, 1}},
}

var (
	ErrUnknownShape      = errors.New("scoring: unknown shape")
	ErrPointCount        = errors.New("scoring: point count does not match shape")
	ErrInvalidTarget     = errors.New("scoring: target distance must be positive")
	ErrInvalidCoordinate = errors.New("scoring: invalid coordinate")
	ErrDegenerateShape   = errors.New("scoring: side is too short")
)

// Point は緯度・経度。
type Point struct {
	Lat float64
	Lng float64
}

// Input は採点の入力。Points は接続順に並べる。
type Input struct {
	Shape           Shape
	Points          []Point
	TargetDistanceM float64
}

// Config は採点の係数と配点。
type Config struct {
	AnglePenaltyPerDeg   float64 // 内角が 1° ずれるごとに引く点
	SidePenaltyPerRatio  float64 // 最長辺÷最短辺 が 1 増えるごとに引く点
	DistancePenaltyRatio float64 // 距離のずれ率に掛ける倍率
	ShapeMaxPoints       float64 // 形の配点
	DistanceMaxPoints    float64 // 距離の配点
}

// DefaultConfig は仕様書 4 章の初期値を返す。
func DefaultConfig() Config {
	return Config{
		AnglePenaltyPerDeg:   2,
		SidePenaltyPerRatio:  100,
		DistancePenaltyRatio: 1,
		ShapeMaxPoints:       70,
		DistanceMaxPoints:    30,
	}
}

// ShapeResult は形の採点の内訳。
type ShapeResult struct {
	Points        float64
	Accuracy      float64
	AngleAccuracy float64
	SideAccuracy  float64
	AnglesDeg     []float64
	SideLengthsM  []float64
}

// DistanceResult は距離の採点の内訳。
type DistanceResult struct {
	Points     float64
	Accuracy   float64
	PerimeterM float64
	TargetM    float64
}

// Result は採点結果。
type Result struct {
	Total    float64
	Shape    ShapeResult
	Distance DistanceResult
}

// Score は入力を検証し、図形を採点する。
func Score(in Input, cfg Config) (Result, error) {
	spec, ok := shapeSpecs[in.Shape]
	if !ok {
		return Result{}, ErrUnknownShape
	}
	if len(in.Points) != len(spec.angles) {
		return Result{}, ErrPointCount
	}
	if !(in.TargetDistanceM > 0) || math.IsInf(in.TargetDistanceM, 0) {
		return Result{}, ErrInvalidTarget
	}
	for _, p := range in.Points {
		if !validPoint(p) {
			return Result{}, ErrInvalidCoordinate
		}
	}

	sides := sideLengths(in.Points)
	for _, s := range sides {
		if s < minSideLengthM {
			return Result{}, ErrDegenerateShape
		}
	}
	angles := interiorAngles(in.Points)

	// どのピンから歩き始めても、どちら回りでも採点できるように、
	// 理想の図形との重ね方をすべて試し、形の正確さが一番高いものを使う。
	n := len(in.Points)
	var angleAcc, sideAcc, shapeAcc float64
	first := true
	for start := range n {
		for _, reverse := range []bool{false, true} {
			a, s := compareShape(angles, sides, spec, start, reverse, cfg)
			if first || (a+s)/2 > shapeAcc {
				angleAcc, sideAcc, shapeAcc = a, s, (a+s)/2
				first = false
			}
		}
	}
	shapePoints := shapeAcc * cfg.ShapeMaxPoints / 100

	var perimeter float64
	for _, s := range sides {
		perimeter += s
	}

	// 距離の正確さ
	diffRate := math.Abs(perimeter-in.TargetDistanceM) / in.TargetDistanceM
	distAcc := clamp(100 - diffRate*100*cfg.DistancePenaltyRatio)
	distPoints := distAcc * cfg.DistanceMaxPoints / 100

	return Result{
		Total: round1(shapePoints + distPoints),
		Shape: ShapeResult{
			Points:        round1(shapePoints),
			Accuracy:      round1(shapeAcc),
			AngleAccuracy: round1(angleAcc),
			SideAccuracy:  round1(sideAcc),
			AnglesDeg:     roundAll(angles),
			SideLengthsM:  roundAll(sides),
		},
		Distance: DistanceResult{
			Points:     round1(distPoints),
			Accuracy:   round1(distAcc),
			PerimeterM: round1(perimeter),
			TargetM:    round1(in.TargetDistanceM),
		},
	}, nil
}

func validPoint(p Point) bool {
	return p.Lat >= -90 && p.Lat <= 90 && p.Lng >= -180 && p.Lng <= 180
}

// compareShape は、入力の点 start を理想の図形の頂点 0 に重ねたときの
// 角度の正確さと辺の正確さ（どちらも 0〜100）を返す。
// reverse が true なら入力を逆回りにたどる。
func compareShape(angles, sides []float64, spec shapeSpec, start int, reverse bool, cfg Config) (float64, float64) {
	n := len(angles)
	var angleDiffSum float64
	minRatio, maxRatio := math.Inf(1), math.Inf(-1)
	for k := range n {
		var vertex, side int
		if reverse {
			vertex = (start - k + n) % n
			side = (start - k - 1 + n) % n // 点 vertex → 点 vertex-1 の辺
		} else {
			vertex = (start + k) % n
			side = vertex // 点 vertex → 点 vertex+1 の辺
		}
		angleDiffSum += math.Abs(angles[vertex] - spec.angles[k])

		// 理想の比で割ると、きれいな形ならすべて同じ値になる。
		r := sides[side] / spec.sideRatios[k]
		minRatio = math.Min(minRatio, r)
		maxRatio = math.Max(maxRatio, r)
	}
	angleAcc := clamp(100 - angleDiffSum/float64(n)*cfg.AnglePenaltyPerDeg)
	sideAcc := clamp(100 - (maxRatio/minRatio-1)*cfg.SidePenaltyPerRatio)
	return angleAcc, sideAcc
}

// sideLengths は各辺の長さ（m）を返す。i 番目は点 i → 点 i+1（最後は最初の点へ戻る）。
func sideLengths(pts []Point) []float64 {
	sides := make([]float64, len(pts))
	for i := range pts {
		sides[i] = haversineM(pts[i], pts[(i+1)%len(pts)])
	}
	return sides
}

// haversineM は 2 点間の距離（m）をハバーサイン式で求める。
func haversineM(a, b Point) float64 {
	lat1, lat2 := toRad(a.Lat), toRad(b.Lat)
	dLat := lat2 - lat1
	dLng := toRad(b.Lng - a.Lng)
	h := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1)*math.Cos(lat2)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * earthRadiusM * math.Asin(math.Min(1, math.Sqrt(h)))
}

// interiorAngles は各頂点の内角（度）を返す。点は平面座標（m）に変換してから計算する。
func interiorAngles(pts []Point) []float64 {
	var latSum, lngSum float64
	for _, p := range pts {
		latSum += p.Lat
		lngSum += p.Lng
	}
	n := float64(len(pts))
	lat0, lng0 := latSum/n, lngSum/n
	cosLat0 := math.Cos(toRad(lat0))

	xs := make([]float64, len(pts))
	ys := make([]float64, len(pts))
	for i, p := range pts {
		xs[i] = toRad(p.Lng-lng0) * cosLat0 * earthRadiusM
		ys[i] = toRad(p.Lat-lat0) * earthRadiusM
	}

	angles := make([]float64, len(pts))
	for i := range pts {
		prev := (i - 1 + len(pts)) % len(pts)
		next := (i + 1) % len(pts)
		ax, ay := xs[prev]-xs[i], ys[prev]-ys[i]
		bx, by := xs[next]-xs[i], ys[next]-ys[i]
		cos := (ax*bx + ay*by) / (math.Hypot(ax, ay) * math.Hypot(bx, by))
		angles[i] = math.Acos(math.Max(-1, math.Min(1, cos))) * 180 / math.Pi
	}
	return angles
}

func toRad(deg float64) float64 { return deg * math.Pi / 180 }

func clamp(v float64) float64 { return math.Max(0, math.Min(100, v)) }

func round1(v float64) float64 { return math.Round(v*10) / 10 }

func roundAll(vs []float64) []float64 {
	out := make([]float64, len(vs))
	for i, v := range vs {
		out[i] = round1(v)
	}
	return out
}
