package scoring

import (
	"errors"
	"math"
	"testing"

	"track-mapping/api/internal/geo"
)

// 東京駅付近を基準に、東へ dx m・北へ dy m 進んだ地点を返す。
func offset(dx, dy float64) geo.Point {
	const baseLat, baseLng = 35.681236, 139.767125
	lat := baseLat + dy/geo.EarthRadiusMeters*180/math.Pi
	lng := baseLng + dx/(geo.EarthRadiusMeters*math.Cos(baseLat*math.Pi/180))*180/math.Pi
	return geo.Point{Latitude: lat, Longitude: lng}
}

func near(t *testing.T, name string, got, want, tol float64) {
	t.Helper()
	if math.Abs(got-want) > tol {
		t.Errorf("%s = %v, want %v (±%v)", name, got, want, tol)
	}
}

func TestScorePerfectSquare(t *testing.T) {
	in := Input{
		Shape:        ShapeSquare,
		Points:       []geo.Point{offset(0, 0), offset(500, 0), offset(500, 500), offset(0, 500)},
		TargetMeters: 2000,
	}
	got, err := Score(in, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	near(t, "Total", got.Total, 100, 0.5)
	near(t, "PerimeterMeters", got.Distance.PerimeterMeters, 2000, 1)
	for _, a := range got.Shape.AnglesDeg {
		near(t, "AnglesDeg", a, 90, 0.2)
	}
}

func TestScorePerfectTriangle(t *testing.T) {
	h := 600 * math.Sqrt(3) / 2
	in := Input{
		Shape:        ShapeTriangle,
		Points:       []geo.Point{offset(0, 0), offset(600, 0), offset(300, h)},
		TargetMeters: 1800,
	}
	got, err := Score(in, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	near(t, "Total", got.Total, 100, 0.5)
}

// 500m×400m の長方形: 角度は完璧、辺の比 1.25、周 1800m（目標 2000m から 10% 不足）。
func TestScoreRectangleBreakdown(t *testing.T) {
	in := Input{
		Shape:        ShapeSquare,
		Points:       []geo.Point{offset(0, 0), offset(500, 0), offset(500, 400), offset(0, 400)},
		TargetMeters: 2000,
	}
	got, err := Score(in, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	near(t, "AngleAccuracy", got.Shape.AngleAccuracy, 100, 0.5)
	near(t, "SideAccuracy", got.Shape.SideAccuracy, 75, 0.5)
	near(t, "Shape.Points", got.Shape.Points, 61.25, 0.5)
	near(t, "Distance.Accuracy", got.Distance.Accuracy, 90, 0.5)
	near(t, "Distance.Points", got.Distance.Points, 27, 0.5)
	near(t, "Total", got.Total, 88.25, 0.5)
	if len(got.Shape.SideLengthsMeters) != 4 {
		t.Fatalf("SideLengthsMeters has %d items, want 4", len(got.Shape.SideLengthsMeters))
	}
	near(t, "SideLengthsMeters[0]", got.Shape.SideLengthsMeters[0], 500, 1)
	near(t, "SideLengthsMeters[1]", got.Shape.SideLengthsMeters[1], 400, 1)
}

// 接続順が交差した「8 の字」は内角が 45° になり、角度の点が大きく下がる。
func TestScoreCrossedOrderIsPenalized(t *testing.T) {
	in := Input{
		Shape:        ShapeSquare,
		Points:       []geo.Point{offset(0, 0), offset(500, 500), offset(500, 0), offset(0, 500)},
		TargetMeters: 2000,
	}
	got, err := Score(in, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	near(t, "AngleAccuracy", got.Shape.AngleAccuracy, 10, 0.5)
}

func TestScoreDistanceFarOffIsZero(t *testing.T) {
	in := Input{
		Shape:        ShapeSquare,
		Points:       []geo.Point{offset(0, 0), offset(500, 0), offset(500, 500), offset(0, 500)},
		TargetMeters: 500,
	}
	got, err := Score(in, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	if got.Distance.Accuracy != 0 || got.Distance.Points != 0 {
		t.Errorf("distance = %+v, want zero", got.Distance)
	}
}

func TestScoreUsesConfig(t *testing.T) {
	in := Input{
		Shape:        ShapeSquare,
		Points:       []geo.Point{offset(0, 0), offset(500, 0), offset(500, 500), offset(0, 500)},
		TargetMeters: 2000,
	}
	cfg := DefaultConfig()
	cfg.ShapeMaxPoints = 50
	cfg.DistanceMaxPoints = 50
	got, err := Score(in, cfg)
	if err != nil {
		t.Fatal(err)
	}
	near(t, "Shape.Points", got.Shape.Points, 50, 0.5)
	near(t, "Distance.Points", got.Distance.Points, 50, 0.5)
}

// 半径 r m の円に内接する正 n 角形の頂点を、反時計回りに返す。
func polygon(n int, r float64) []geo.Point {
	pts := make([]geo.Point, n)
	for i := range n {
		theta := 2 * math.Pi * float64(i) / float64(n)
		pts[i] = offset(r*math.Cos(theta), r*math.Sin(theta))
	}
	return pts
}

func perimeterOf(pts []geo.Point) float64 {
	var sum float64
	for _, s := range sideLengths(pts) {
		sum += s
	}
	return sum
}

// 理想どおりの図形は、どの図形でもほぼ満点になる。
// 長方形とひし形は、短い辺・広い角から始める並びや逆回りでも満点になることを確かめる。
func TestScorePerfectShapes(t *testing.T) {
	pent := polygon(5, 400)
	tests := []struct {
		name   string
		shape  Shape
		points []geo.Point
	}{
		{"pentagon", ShapePentagon, pent},
		{"hexagon", ShapeHexagon, polygon(6, 400)},
		{"star (one stroke)", ShapeStar, []geo.Point{pent[0], pent[2], pent[4], pent[1], pent[3]}},
		{"rectangle", ShapeRectangle, []geo.Point{offset(0, 0), offset(1000, 0), offset(1000, 500), offset(0, 500)}},
		{"rectangle starting at short side", ShapeRectangle, []geo.Point{offset(1000, 0), offset(1000, 500), offset(0, 500), offset(0, 0)}},
		{"rectangle reversed", ShapeRectangle, []geo.Point{offset(0, 0), offset(0, 500), offset(1000, 500), offset(1000, 0)}},
		{"rhombus", ShapeRhombus, []geo.Point{offset(0, 0), offset(600, 0), offset(900, 600*math.Sqrt(3)/2), offset(300, 600*math.Sqrt(3)/2)}},
		{"rhombus starting at wide angle", ShapeRhombus, []geo.Point{offset(600, 0), offset(900, 600*math.Sqrt(3)/2), offset(300, 600*math.Sqrt(3)/2), offset(0, 0)}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := Input{Shape: tt.shape, Points: tt.points, TargetMeters: perimeterOf(tt.points)}
			got, err := Score(in, DefaultConfig())
			if err != nil {
				t.Fatal(err)
			}
			near(t, "Total", got.Total, 100, 0.5)
		})
	}
}

// 星のお題で、五角形の順番に歩いてしまうと角度の点が大きく下がる（108° vs 36°）。
func TestScoreStarInPentagonOrderIsPenalized(t *testing.T) {
	pent := polygon(5, 400)
	got, err := Score(Input{Shape: ShapeStar, Points: pent, TargetMeters: 2000}, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	if got.Shape.AngleAccuracy > 0 {
		t.Errorf("AngleAccuracy = %v, want 0", got.Shape.AngleAccuracy)
	}
}

// 長方形（2:1）のお題に正方形を描くと、辺の点が下がる。
func TestScoreSquareForRectangleIsPenalized(t *testing.T) {
	square := []geo.Point{offset(0, 0), offset(500, 0), offset(500, 500), offset(0, 500)}
	got, err := Score(Input{Shape: ShapeRectangle, Points: square, TargetMeters: 2000}, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	near(t, "AngleAccuracy", got.Shape.AngleAccuracy, 100, 0.5)
	near(t, "SideAccuracy", got.Shape.SideAccuracy, 0, 0.5)
}

func TestScoreErrors(t *testing.T) {
	square := []geo.Point{offset(0, 0), offset(500, 0), offset(500, 500), offset(0, 500)}
	tests := []struct {
		name string
		in   Input
		want error
	}{
		{"unknown shape", Input{Shape: "heart", Points: square, TargetMeters: 2000}, ErrUnknownShape},
		{"too few points", Input{Shape: ShapeSquare, Points: square[:3], TargetMeters: 2000}, ErrPointCount},
		{"zero target", Input{Shape: ShapeSquare, Points: square, TargetMeters: 0}, ErrInvalidTarget},
		{"NaN target", Input{Shape: ShapeSquare, Points: square, TargetMeters: math.NaN()}, ErrInvalidTarget},
		{"latitude out of range", Input{Shape: ShapeTriangle, Points: []geo.Point{{Latitude: 91, Longitude: 0}, square[1], square[2]}, TargetMeters: 2000}, ErrInvalidCoordinate},
		{"NaN longitude", Input{Shape: ShapeTriangle, Points: []geo.Point{{Latitude: 35, Longitude: math.NaN()}, square[1], square[2]}, TargetMeters: 2000}, ErrInvalidCoordinate},
		{"duplicate pin", Input{Shape: ShapeTriangle, Points: []geo.Point{square[0], square[0], square[2]}, TargetMeters: 2000}, ErrDegenerateShape},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Score(tt.in, DefaultConfig())
			if !errors.Is(err, tt.want) {
				t.Errorf("err = %v, want %v", err, tt.want)
			}
		})
	}
}
