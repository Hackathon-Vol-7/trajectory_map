// Mirrors api/internal/scoring/scoring_test.go so the JS port and the Go version stay in step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreShape, scoringErrors } from '../src/scoring.mjs';
import { EARTH_RADIUS_METERS, perimeterMeters } from '../src/domain.mjs';
import { scoringConfig } from '../src/config.mjs';

// Point dx m east and dy m north of Tokyo Station (same base as the Go test).
function offset(dx, dy) {
  const baseLat = 35.681236, baseLng = 139.767125;
  return {
    latitude: baseLat + dy / EARTH_RADIUS_METERS * 180 / Math.PI,
    longitude: baseLng + dx / (EARTH_RADIUS_METERS * Math.cos(baseLat * Math.PI / 180)) * 180 / Math.PI,
  };
}
const near = (name, got, want, tolerance) => assert.ok(Math.abs(got - want) <= tolerance, `${name} = ${got}, want ${want} (±${tolerance})`);
const polygon = (n, r) => Array.from({ length: n }, (_, i) => offset(r * Math.cos(2 * Math.PI * i / n), r * Math.sin(2 * Math.PI * i / n)));
const square = [offset(0, 0), offset(500, 0), offset(500, 500), offset(0, 500)];

test('perfect square scores 100 with right angles', () => {
  const got = scoreShape({ shape: 'square', points: square, targetMeters: 2000 });
  near('total', got.total, 100, 0.5);
  near('perimeterMeters', got.distance.perimeterMeters, 2000, 1);
  for (const angle of got.shape.anglesDeg) near('anglesDeg', angle, 90, 0.2);
});

test('edge tracing counts check points within the tolerance of any trail', () => {
  // A trail along the bottom side and up the right side 20 m outside the square; nothing on the other two sides.
  const trail = [offset(0, -20), offset(520, -20), offset(520, 500)];
  const got = scoreShape({ shape: 'square', points: square, targetMeters: 2000, trails: [trail] });
  // Only the check point 5 m from each shared corner (25 m from the trail) counts on the untouched sides: 1 of 50.
  assert.deepEqual(got.shape.edgeTraces, [100, 100, 2, 2]);
  assert.equal(got.shape.traceAccuracy, 51);
  near('accuracy', got.shape.accuracy, (100 + 100 + 51) / 3, 0.2);
  const far = [offset(0, -40), offset(500, -40)];
  assert.deepEqual(scoreShape({ shape: 'square', points: square, targetMeters: 2000, trails: [far] }).shape.edgeTraces, [0, 0, 0, 0], 'beyond 30 m does not count');
  const split = [[offset(0, 0), offset(250, 0)], [offset(250, 0), offset(500, 0)], [offset(0, 250)]];
  const parts = scoreShape({ shape: 'square', points: square, targetMeters: 2000, trails: split }).shape.edgeTraces;
  assert.equal(parts[0], 100, 'several members\' trails combine');
  // 6 check points around the single point plus 3 near the corner the bottom trail touches: 9 of 50.
  near('a single-point trail covers only nearby check points', parts[3], 18, 0.1);
  const none = scoreShape({ shape: 'square', points: square, targetMeters: 2000, trails: [] });
  assert.equal(none.shape.traceAccuracy, 0);
  const plain = scoreShape({ shape: 'square', points: square, targetMeters: 2000 });
  assert.equal(plain.shape.traceAccuracy, null);
  assert.equal(plain.shape.edgeTraces, null);
  near('accuracy without trails', plain.shape.accuracy, 100, 0.2);
});

test('perfect triangle scores 100', () => {
  const h = 600 * Math.sqrt(3) / 2;
  near('total', scoreShape({ shape: 'triangle', points: [offset(0, 0), offset(600, 0), offset(300, h)], targetMeters: 1800 }).total, 100, 0.5);
});

test('500m x 400m square breakdown matches the Go expectations', () => {
  const got = scoreShape({ shape: 'square', points: [offset(0, 0), offset(500, 0), offset(500, 400), offset(0, 400)], targetMeters: 2000 });
  near('angleAccuracy', got.shape.angleAccuracy, 100, 0.5);
  near('sideAccuracy', got.shape.sideAccuracy, 75, 0.5);
  near('shape.points', got.shape.points, 61.25, 0.5);
  near('distance.accuracy', got.distance.accuracy, 90, 0.5);
  near('distance.points', got.distance.points, 27, 0.5);
  near('total', got.total, 88.25, 0.5);
  assert.equal(got.shape.sideLengthsMeters.length, 4);
  near('sideLengthsMeters[0]', got.shape.sideLengthsMeters[0], 500, 1);
  near('sideLengthsMeters[1]', got.shape.sideLengthsMeters[1], 400, 1);
});

test('crossed (figure-eight) order is penalized', () => {
  const got = scoreShape({ shape: 'square', points: [offset(0, 0), offset(500, 500), offset(500, 0), offset(0, 500)], targetMeters: 2000 });
  near('angleAccuracy', got.shape.angleAccuracy, 10, 0.5);
});

test('distance far from the target scores zero distance points', () => {
  const got = scoreShape({ shape: 'square', points: square, targetMeters: 500 });
  assert.equal(got.distance.accuracy, 0);
  assert.equal(got.distance.points, 0);
});

test('config changes the allocation', () => {
  const got = scoreShape({ shape: 'square', points: square, targetMeters: 2000 }, { ...scoringConfig, shapeMaxPoints: 50, distanceMaxPoints: 50 });
  near('shape.points', got.shape.points, 50, 0.5);
  near('distance.points', got.distance.points, 50, 0.5);
});

test('ideal shapes score 100 from any start vertex and direction', () => {
  const pent = polygon(5, 400);
  const h = 600 * Math.sqrt(3) / 2;
  const cases = [
    ['pentagon', 'pentagon', pent],
    ['hexagon', 'hexagon', polygon(6, 400)],
    ['star (one stroke)', 'star', [pent[0], pent[2], pent[4], pent[1], pent[3]]],
    ['rectangle', 'rectangle', [offset(0, 0), offset(1000, 0), offset(1000, 500), offset(0, 500)]],
    ['rectangle starting at short side', 'rectangle', [offset(1000, 0), offset(1000, 500), offset(0, 500), offset(0, 0)]],
    ['rectangle reversed', 'rectangle', [offset(0, 0), offset(0, 500), offset(1000, 500), offset(1000, 0)]],
    ['rhombus', 'rhombus', [offset(0, 0), offset(600, 0), offset(900, h), offset(300, h)]],
    ['rhombus starting at wide angle', 'rhombus', [offset(600, 0), offset(900, h), offset(300, h), offset(0, 0)]],
  ];
  for (const [name, shape, points] of cases) {
    near(`${name} total`, scoreShape({ shape, points, targetMeters: perimeterMeters(points) }).total, 100, 0.5);
  }
});

test('walking a star challenge in pentagon order gets no angle accuracy', () => {
  assert.equal(scoreShape({ shape: 'star', points: polygon(5, 400), targetMeters: 2000 }).shape.angleAccuracy, 0);
});

test('a square drawn for the 2:1 rectangle loses side accuracy', () => {
  const got = scoreShape({ shape: 'rectangle', points: square, targetMeters: 2000 });
  near('angleAccuracy', got.shape.angleAccuracy, 100, 0.5);
  near('sideAccuracy', got.shape.sideAccuracy, 0, 0.5);
});

test('invalid input is rejected with the same conditions as Go', () => {
  const cases = [
    ['unknown shape', { shape: 'heart', points: square, targetMeters: 2000 }, scoringErrors.unknownShape],
    ['inherited key is not a shape', { shape: 'toString', points: square, targetMeters: 2000 }, scoringErrors.unknownShape],
    ['too few points', { shape: 'square', points: square.slice(0, 3), targetMeters: 2000 }, scoringErrors.pointCount],
    ['zero target', { shape: 'square', points: square, targetMeters: 0 }, scoringErrors.invalidTarget],
    ['NaN target', { shape: 'square', points: square, targetMeters: NaN }, scoringErrors.invalidTarget],
    ['latitude out of range', { shape: 'triangle', points: [{ latitude: 91, longitude: 0 }, square[1], square[2]], targetMeters: 2000 }, scoringErrors.invalidCoordinate],
    ['NaN longitude', { shape: 'triangle', points: [{ latitude: 35, longitude: NaN }, square[1], square[2]], targetMeters: 2000 }, scoringErrors.invalidCoordinate],
    ['missing point', { shape: 'triangle', points: [undefined, square[1], square[2]], targetMeters: 2000 }, scoringErrors.invalidCoordinate],
    ['duplicate pin', { shape: 'triangle', points: [square[0], square[0], square[2]], targetMeters: 2000 }, scoringErrors.degenerateShape],
  ];
  for (const [name, input, message] of cases) {
    assert.throws(() => scoreShape(input), { message }, name);
  }
});

// Expected values were produced by the Go Score() on the same coordinates (DefaultConfig).
test('an irregular star in Yoyogi Park matches the Go result exactly', () => {
  const points = [
    { latitude: 35.674446, longitude: 139.693685 }, { latitude: 35.673178, longitude: 139.694068 },
    { latitude: 35.673575, longitude: 139.692023 }, { latitude: 35.673611, longitude: 139.694998 },
    { latitude: 35.672510, longitude: 139.692567 },
  ];
  const got = scoreShape({ shape: 'star', points, targetMeters: 1000 });
  assert.deepEqual(got, {
    total: 59.1,
    // traceAccuracy / edgeTraces are preview-only (null without trails); the Go result has no such fields yet.
    shape: { points: 31.9, accuracy: 45.6, angleAccuracy: 76.2, sideAccuracy: 14.9, traceAccuracy: null, edgeTraces: null,
      anglesDeg: [38.9, 62.8, 14.3, 28.3, 35.7], sideLengthsMeters: [145.2, 189.9, 268.8, 251.4, 237.8] },
    distance: { points: 27.2, accuracy: 90.7, perimeterMeters: 1093.1, targetMeters: 1000 },
  });
});
