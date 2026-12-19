// Challenge geometry for the preview catalog (docs/spec/services/challenge-catalog.md).
import { EARTH_RADIUS_METERS } from './domain.mjs';
import { challengeConfig, placementConfig as defaultPlacement, scoringConfig } from './config.mjs';
import { scoreShape, shapeSpecs } from './scoring.mjs';

const regularPolygon = n => Array.from({ length: n }, (_, k) => {
  const angle = (90 - 360 * k / n) * Math.PI / 180; // pin 1 at the top, clockwise
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

const h = Math.sqrt(3) / 4;
const unitShapes = {
  triangle: () => regularPolygon(3),
  square: () => [{ x: -1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: -1 }],
  rectangle: () => [{ x: -2, y: 1 }, { x: 2, y: 1 }, { x: 2, y: -1 }, { x: -2, y: -1 }],
  rhombus: () => [{ x: -0.75, y: -h }, { x: 0.25, y: -h }, { x: 0.75, y: h }, { x: -0.25, y: h }],
  pentagon: () => regularPolygon(5),
  hexagon: () => regularPolygon(6),
  star: () => { const p = regularPolygon(5); return [p[0], p[2], p[4], p[1], p[3]]; },
};

// Vertices in connection order, in an arbitrary planar unit (x east, y north). [] for unknown shapes.
export function unitVertices(shape) {
  return Object.hasOwn(unitShapes, shape) ? unitShapes[shape]() : [];
}

export const isSupportedShape = shape => Object.hasOwn(shapeSpecs, shape) && Object.hasOwn(unitShapes, shape);
export const pinCountOf = shape => (Object.hasOwn(shapeSpecs, shape) ? shapeSpecs[shape].angles.length : 0);

const dayLabel = iso => { const [, month, day] = iso.split('-').map(Number); return `${month}/${day}`; };
export const formatPeriod = ({ startsOn, endsOn }) => `${dayLabel(startsOn)}〜${dayLabel(endsOn)}`;
export const formatDistanceOption = meters => `${meters / 1000} km`;

export function buildChallenge(summary, targetMeters, config = challengeConfig) {
  if (!config.distanceOptions.includes(targetMeters)) throw new Error('目標距離を選び直してください。');
  if (!isSupportedShape(summary.shape)) throw new Error('このお題は採点に対応していません。');
  const vertices = unitVertices(summary.shape);
  const unitPerimeter = vertices.reduce((sum, v, i) => {
    const next = vertices[(i + 1) % vertices.length];
    return sum + Math.hypot(next.x - v.x, next.y - v.y);
  }, 0);
  const scale = targetMeters / unitPerimeter;
  const { latitude: lat0, longitude: lng0 } = config.center;
  const toDegrees = 180 / Math.PI;
  const initialPins = vertices.map((v, index) => ({
    id: `${summary.id}-pin-${index + 1}`,
    latitude: lat0 + (v.y * scale) / EARTH_RADIUS_METERS * toDegrees,
    longitude: lng0 + (v.x * scale) / (EARTH_RADIUS_METERS * Math.cos(lat0 * Math.PI / 180)) * toDegrees,
  }));
  const span = key => Math.max(...initialPins.map(pin => pin[key])) - Math.min(...initialPins.map(pin => pin[key]));
  return {
    id: `${summary.id}-${targetMeters}`,
    name: summary.name,
    symbol: summary.symbol,
    shape: summary.shape,
    pinCount: vertices.length,
    targetMeters,
    initialRegion: {
      latitude: lat0, longitude: lng0,
      latitudeDelta: Math.max(span('latitude') * config.regionPadding, config.minRegionDelta),
      longitudeDelta: Math.max(span('longitude') * config.regionPadding, config.minRegionDelta),
    },
    initialPins,
    locationName: config.areaName,
  };
}

// Variants of `pins` scaled and rotated about their centroid, scale-major; the first is the original layout.
export function placementCandidates(pins, config = defaultPlacement) {
  const center = { latitude: pins.reduce((sum, pin) => sum + pin.latitude, 0) / pins.length, longitude: pins.reduce((sum, pin) => sum + pin.longitude, 0) / pins.length };
  const squash = Math.cos(center.latitude * Math.PI / 180);
  return config.scales.flatMap(scale => config.rotationsDeg.map(degrees => {
    const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    return pins.map(pin => {
      const x = (pin.longitude - center.longitude) * squash * scale, y = (pin.latitude - center.latitude) * scale;
      return { ...pin, latitude: center.latitude + x * sin + y * cos, longitude: center.longitude + (x * cos - y * sin) / squash };
    });
  }));
}

// The snapped candidate with the highest total score; ties keep the earlier candidate.
// candidates: { pins, detourRatios }[] from snapCandidates; returns the winning pins.
export function choosePlacement(candidates, challenge, config = scoringConfig) {
  let best = candidates[0], bestTotal = -Infinity;
  for (const candidate of candidates) {
    const { total } = scoreShape({ shape: challenge.shape, points: candidate.pins, targetMeters: challenge.targetMeters, detourRatios: candidate.detourRatios }, config);
    if (total > bestTotal) { best = candidate; bestTotal = total; }
  }
  return best.pins;
}
