// Port of api/internal/scoring (docs/spec/services/scoring.md). Keep the formulas, rounding and
// error conditions identical to the Go version; tests/scoring.test.mjs mirrors its test cases.
import { EARTH_RADIUS_METERS, distanceMeters, isCoordinate } from './domain.mjs';
import { scoringConfig } from './config.mjs';

export const scoringErrors = Object.freeze({
  unknownShape: 'このお題は採点に対応していません。',
  pointCount: '到達地点の数がお題と一致しません。',
  invalidTarget: '目標距離が正しくありません。',
  invalidCoordinate: '到達位置の座標が正しくありません。',
  degenerateShape: '到達地点が近すぎるため採点できません。',
});

const regular = (vertices, angleDeg) => ({ angles: Array(vertices).fill(angleDeg), sideRatios: Array(vertices).fill(1) });

// angles[i]: interior angle at vertex i; sideRatios[i]: length ratio of side i -> i+1.
export const shapeSpecs = Object.freeze({
  triangle: regular(3, 60),
  square: regular(4, 90),
  pentagon: regular(5, 108),
  hexagon: regular(6, 120),
  star: regular(5, 36), // one-stroke pentagram: every angle is 36 degrees
  rectangle: { angles: [90, 90, 90, 90], sideRatios: [2, 1, 2, 1] },
  rhombus: { angles: [60, 120, 60, 120], sideRatios: [1, 1, 1, 1] },
});

const toRadians = degrees => degrees * Math.PI / 180;
const clamp = value => Math.max(0, Math.min(100, value));
// Go's math.Round rounds half away from zero; every rounded value here is non-negative, so Math.round matches.
const round1 = value => Math.round(value * 10) / 10;

function sideLengths(points) {
  return points.map((point, index) => distanceMeters(point, points[(index + 1) % points.length]));
}

function interiorAngles(points) {
  const n = points.length;
  const lat0 = points.reduce((sum, point) => sum + point.latitude, 0) / n;
  const lng0 = points.reduce((sum, point) => sum + point.longitude, 0) / n;
  const cosLat0 = Math.cos(toRadians(lat0));
  const xs = points.map(point => toRadians(point.longitude - lng0) * cosLat0 * EARTH_RADIUS_METERS);
  const ys = points.map(point => toRadians(point.latitude - lat0) * EARTH_RADIUS_METERS);
  return points.map((_, i) => {
    const prev = (i - 1 + n) % n, next = (i + 1) % n;
    const ax = xs[prev] - xs[i], ay = ys[prev] - ys[i];
    const bx = xs[next] - xs[i], by = ys[next] - ys[i];
    const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
    return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
  });
}

function compareShape(angles, sides, spec, start, reverse, config) {
  const n = angles.length;
  let angleDiffSum = 0, minRatio = Infinity, maxRatio = -Infinity;
  for (let k = 0; k < n; k++) {
    const vertex = reverse ? (start - k + n) % n : (start + k) % n;
    const side = reverse ? (start - k - 1 + n) % n : vertex;
    angleDiffSum += Math.abs(angles[vertex] - spec.angles[k]);
    const ratio = sides[side] / spec.sideRatios[k];
    minRatio = Math.min(minRatio, ratio);
    maxRatio = Math.max(maxRatio, ratio);
  }
  return [clamp(100 - angleDiffSum / n * config.anglePenaltyPerDeg), clamp(100 - (maxRatio / minRatio - 1) * config.sidePenaltyPerRatio)];
}

// Distance (m) from a check point to the segment a-b, on a plane centred at the check point.
function segmentDistance(point, a, b) {
  const cosLat = Math.cos(toRadians(point.latitude));
  const x = coordinate => toRadians(coordinate.longitude - point.longitude) * cosLat * EARTH_RADIUS_METERS;
  const y = coordinate => toRadians(coordinate.latitude - point.latitude) * EARTH_RADIUS_METERS;
  const ax = x(a), ay = y(a), dx = x(b) - ax, dy = y(b) - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// How much of each straight side the team's trails passed over (0-100 per side).
// Preview-only for now (docs/spec/services/scoring.md 8章). Returns null when trails are not given.
export function traceEdges(points, trails, config = scoringConfig) {
  if (!Array.isArray(trails)) return null;
  const segments = trails.filter(trail => Array.isArray(trail) && trail.length > 0 && trail.every(isCoordinate))
    .flatMap(trail => trail.length === 1 ? [[trail[0], trail[0]]] : trail.slice(1).map((point, index) => [trail[index], point]));
  return points.map((start, index) => {
    const end = points[(index + 1) % points.length];
    const count = Math.max(1, Math.ceil(distanceMeters(start, end) / config.traceSampleMeters));
    let covered = 0;
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const check = { latitude: start.latitude + (end.latitude - start.latitude) * t, longitude: start.longitude + (end.longitude - start.longitude) * t };
      if (segments.some(([a, b]) => segmentDistance(check, a, b) <= config.traceToleranceMeters)) covered++;
    }
    return covered / count * 100;
  });
}

// points: actual arrival positions in connection order. Returns the Score breakdown without gameId/logicVersion.
export function scoreShape({ shape, points, targetMeters, trails }, config = scoringConfig) {
  const spec = Object.hasOwn(shapeSpecs, shape) ? shapeSpecs[shape] : null;
  if (!spec) throw new Error(scoringErrors.unknownShape);
  if (!Array.isArray(points) || points.length !== spec.angles.length) throw new Error(scoringErrors.pointCount);
  if (typeof targetMeters !== 'number' || !(targetMeters > 0) || !Number.isFinite(targetMeters)) throw new Error(scoringErrors.invalidTarget);
  if (!points.every(isCoordinate)) throw new Error(scoringErrors.invalidCoordinate);
  const sides = sideLengths(points);
  if (sides.some(side => side < config.minSideLengthMeters)) throw new Error(scoringErrors.degenerateShape);
  const angles = interiorAngles(points);
  const edgeTraces = traceEdges(points, trails, config);
  const trace = edgeTraces === null ? null : edgeTraces.reduce((sum, value) => sum + value, 0) / edgeTraces.length;

  // Try every start vertex in both directions; keep the first best shape accuracy (ties keep the earlier one).
  let best = null;
  for (let start = 0; start < points.length; start++) {
    for (const reverse of [false, true]) {
      const [angleAccuracy, sideAccuracy] = compareShape(angles, sides, spec, start, reverse, config);
      const accuracy = trace === null ? (angleAccuracy + sideAccuracy) / 2 : (angleAccuracy + sideAccuracy + trace) / 3;
      if (!best || accuracy > best.accuracy) best = { angleAccuracy, sideAccuracy, accuracy };
    }
  }
  const shapePoints = best.accuracy * config.shapeMaxPoints / 100;
  const perimeter = sides.reduce((sum, side) => sum + side, 0);
  const distanceAccuracy = clamp(100 - Math.abs(perimeter - targetMeters) / targetMeters * 100 * config.distancePenaltyRatio);
  const distancePoints = distanceAccuracy * config.distanceMaxPoints / 100;
  return {
    total: round1(shapePoints + distancePoints),
    shape: {
      points: round1(shapePoints), accuracy: round1(best.accuracy),
      angleAccuracy: round1(best.angleAccuracy), sideAccuracy: round1(best.sideAccuracy),
      traceAccuracy: trace === null ? null : round1(trace), edgeTraces: edgeTraces === null ? null : edgeTraces.map(round1),
      anglesDeg: angles.map(round1), sideLengthsMeters: sides.map(round1),
    },
    distance: {
      points: round1(distancePoints), accuracy: round1(distanceAccuracy),
      perimeterMeters: round1(perimeter), targetMeters: round1(targetMeters),
    },
  };
}
