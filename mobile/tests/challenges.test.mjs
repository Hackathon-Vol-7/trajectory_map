import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChallenge, formatDistanceOption, formatPeriod, pinCountOf, unitVertices } from '../src/challenges.mjs';
import { challengeCatalog, challengeConfig } from '../src/config.mjs';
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
