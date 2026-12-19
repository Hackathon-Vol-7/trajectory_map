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

// Road fit (0-100): penalises each side by how far the walking route detours from the straight side.
// Preview-only for now (docs/spec/services/scoring.md 8章). Returns null when the ratios are missing or invalid.
export function roadAccuracy(detourRatios, sideCount, config = scoringConfig) {
  if (!Array.isArray(detourRatios) || detourRatios.length !== sideCount || !detourRatios.every(ratio => Number.isFinite(ratio) && ratio > 0)) return null;
  const fits = detourRatios.map(ratio => clamp(100 - (Math.max(ratio, 1) - 1) * 100 * config.detourPenaltyRatio));
  return fits.reduce((sum, value) => sum + value, 0) / fits.length;
}

// points: actual arrival positions in connection order. Returns the Score breakdown without gameId/logicVersion.
export function scoreShape({ shape, points, targetMeters, detourRatios }, config = scoringConfig) {
  const spec = Object.hasOwn(shapeSpecs, shape) ? shapeSpecs[shape] : null;
  if (!spec) throw new Error(scoringErrors.unknownShape);
  if (!Array.isArray(points) || points.length !== spec.angles.length) throw new Error(scoringErrors.pointCount);
  if (typeof targetMeters !== 'number' || !(targetMeters > 0) || !Number.isFinite(targetMeters)) throw new Error(scoringErrors.invalidTarget);
  if (!points.every(isCoordinate)) throw new Error(scoringErrors.invalidCoordinate);
  const sides = sideLengths(points);
  if (sides.some(side => side < config.minSideLengthMeters)) throw new Error(scoringErrors.degenerateShape);
  const angles = interiorAngles(points);
  const road = roadAccuracy(detourRatios, points.length, config);

  // Try every start vertex in both directions; keep the first best shape accuracy (ties keep the earlier one).
  let best = null;
  for (let start = 0; start < points.length; start++) {
    for (const reverse of [false, true]) {
      const [angleAccuracy, sideAccuracy] = compareShape(angles, sides, spec, start, reverse, config);
      const accuracy = road === null ? (angleAccuracy + sideAccuracy) / 2 : (angleAccuracy + sideAccuracy + road) / 3;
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
      angleAccuracy: round1(best.angleAccuracy), sideAccuracy: round1(best.sideAccuracy), roadAccuracy: road === null ? null : round1(road),
      anglesDeg: angles.map(round1), sideLengthsMeters: sides.map(round1),
    },
    distance: {
      points: round1(distancePoints), accuracy: round1(distanceAccuracy),
      perimeterMeters: round1(perimeter), targetMeters: round1(targetMeters),
    },
  };
}
