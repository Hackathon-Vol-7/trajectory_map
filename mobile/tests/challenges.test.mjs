import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChallenge, choosePlacement, formatDistanceOption, placementCandidates, formatPeriod, pinCountOf, unitVertices } from '../src/challenges.mjs';
import { challengeCatalog, challengeConfig, placementConfig } from '../src/config.mjs';
import { perimeterMeters, planError } from '../src/domain.mjs';
import { scoreShape, shapeSpecs } from '../src/scoring.mjs';

test('catalog lists the seven scorable shapes in the specified order', () => {
  assert.deepEqual(challengeCatalog.map(entry => entry.shape), ['triangle', 'square', 'rectangle', 'rhombus', 'pentagon', 'hexagon', 'star']);
  for (const entry of challengeCatalog) {
    assert.ok(Object.hasOwn(shapeSpecs, entry.shape));
    assert.equal(unitVertices(entry.shape).length, pinCountOf(entry.shape));
  }
  assert.equal(new Set(challengeCatalog.map(entry => entry.id)).size, challengeCatalog.length);
});

test('every generated challenge is the ideal shape at the chosen size, inside its region', () => {
  for (const entry of challengeCatalog) {
    for (const targetMeters of challengeConfig.distanceOptions) {
      const challenge = buildChallenge(entry, targetMeters);
      const label = `${entry.shape} ${targetMeters}`;
      assert.equal(challenge.id, `${entry.id}-${targetMeters}`, label);
      assert.equal(challenge.shape, entry.shape, label);
      assert.equal(challenge.pinCount, pinCountOf(entry.shape), label);
      assert.equal(challenge.initialPins.length, challenge.pinCount, label);
      assert.deepEqual(challenge.initialPins.map(pin => pin.id), challenge.initialPins.map((_, i) => `${entry.id}-pin-${i + 1}`), label);
      assert.ok(Math.abs(perimeterMeters(challenge.initialPins) - targetMeters) <= 1, `${label} perimeter`);
      assert.ok(scoreShape({ shape: entry.shape, points: challenge.initialPins, targetMeters }).total >= 99.5, `${label} score`);
      assert.equal(planError(challenge.initialPins, challenge), '', `${label} plan is valid`);
      const { initialRegion: r } = challenge;
      assert.equal(r.latitude, challengeConfig.center.latitude);
      assert.equal(r.longitude, challengeConfig.center.longitude);
      for (const pin of challenge.initialPins) {
        assert.ok(Math.abs(pin.latitude - r.latitude) <= r.latitudeDelta / 2, `${label} pin within latitude span`);
        assert.ok(Math.abs(pin.longitude - r.longitude) <= r.longitudeDelta / 2, `${label} pin within longitude span`);
      }
      assert.ok(r.latitudeDelta >= challengeConfig.minRegionDelta && r.longitudeDelta >= challengeConfig.minRegionDelta);
      assert.equal(challenge.locationName, challengeConfig.areaName);
    }
  }
});

test('invalid distance or shape is rejected', () => {
  assert.throws(() => buildChallenge(challengeCatalog[0], 1500), { message: '目標距離を選び直してください。' });
  assert.throws(() => buildChallenge({ ...challengeCatalog[0], shape: 'heart' }, challengeConfig.defaultDistance), { message: 'このお題は採点に対応していません。' });
  assert.deepEqual(unitVertices('heart'), []);
  assert.deepEqual(unitVertices('toString'), []);
});

test('period and distance labels', () => {
  assert.equal(formatPeriod({ startsOn: '2026-12-05', endsOn: '2027-01-09' }), '12/5〜1/9');
  assert.equal(formatDistanceOption(1000), '1 km');
  assert.equal(formatDistanceOption(3000), '3 km');
});

test('placement candidates scale and rotate about the centroid, original first', () => {
  const challenge = buildChallenge(challengeCatalog.find(entry => entry.shape === 'square'), 1000);
  const pins = challenge.initialPins.map((pin, index) => ({ ...pin, assigneeId: index === 0 ? 'me' : null }));
  const candidates = placementCandidates(pins, placementConfig);
  assert.equal(candidates.length, placementConfig.scales.length * placementConfig.rotationsDeg.length);
  candidates[0].forEach((pin, index) => {
    assert.ok(Math.abs(pin.latitude - pins[index].latitude) < 1e-12 && Math.abs(pin.longitude - pins[index].longitude) < 1e-12, 'first candidate is the original');
  });
  const centroid = list => [list.reduce((sum, pin) => sum + pin.latitude, 0) / list.length, list.reduce((sum, pin) => sum + pin.longitude, 0) / list.length];
  for (const candidate of candidates) {
    assert.deepEqual(candidate.map(pin => [pin.id, pin.assigneeId]), pins.map(pin => [pin.id, pin.assigneeId]));
    centroid(candidate).forEach((value, axis) => assert.ok(Math.abs(value - centroid(pins)[axis]) < 1e-9, 'centroid is kept'));
  }
  const rotations = placementConfig.rotationsDeg.length;
  for (let index = 0; index < rotations; index++) {
    assert.ok(Math.abs(perimeterMeters(candidates[index]) - perimeterMeters(pins)) < 0.5, 'rotation keeps the size');
    assert.ok(Math.abs(perimeterMeters(candidates[rotations + index]) / perimeterMeters(pins) - placementConfig.scales[1]) < 0.001, 'scale grows the perimeter');
  }
});

test('choosePlacement keeps the best-scoring candidate and the earlier one on ties', () => {
  const challenge = buildChallenge(challengeCatalog.find(entry => entry.shape === 'triangle'), 1000);
  const ideal = challenge.initialPins;
  const squashed = ideal.map((pin, index) => index === 0 ? { ...pin, latitude: pin.latitude - 0.001 } : pin);
  const straight = [1, 1, 1];
  assert.equal(choosePlacement([{ pins: squashed, detourRatios: straight }, { pins: ideal, detourRatios: straight }], challenge), ideal);
  assert.equal(choosePlacement([{ pins: ideal, detourRatios: straight }, { pins: ideal.map(pin => ({ ...pin })), detourRatios: straight }], challenge), ideal, 'ties keep the first');
  const slightly = ideal.map((pin, index) => index === 0 ? { ...pin, latitude: pin.latitude - 0.0003 } : pin);
  assert.equal(choosePlacement([{ pins: ideal, detourRatios: [1.6, 1.6, 1.6] }, { pins: slightly, detourRatios: straight }], challenge), slightly, 'a long detour along the roads loses');
});
