import test from 'node:test';
import assert from 'node:assert/strict';
import { arrivalState, assigneeLabel, distanceMeters, nameError, nextPinFor, normalizeCode, pathMeters, perimeterMeters, planError, validCode } from '../src/domain.mjs';
import { demoChallenge, rules } from '../src/config.mjs';

const point = { latitude: 35, longitude: 139 };
const now = 1_000_000;

test('distance uses meters and closes the polygon including its last edge', () => {
  assert.equal(distanceMeters(point, point), 0);
  const vertices = [{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }, { latitude: 1, longitude: 0 }];
  assert.ok(Math.abs(distanceMeters(vertices[0], vertices[1]) - 111195) < 1);
  assert.ok(perimeterMeters(vertices) > 379000 && perimeterMeters(vertices) < 380000);
  assert.equal(distanceMeters({ latitude: NaN, longitude: 0 }, point), null);
});

test('walked path length is open, unlike the closed perimeter', () => {
  const vertices = [{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }, { latitude: 1, longitude: 0 }];
  const open = distanceMeters(vertices[0], vertices[1]) + distanceMeters(vertices[1], vertices[2]);
  assert.equal(pathMeters(vertices), open);
  assert.ok(pathMeters(vertices) < perimeterMeters(vertices));
  assert.equal(pathMeters([point]), 0);
  assert.equal(pathMeters([]), 0);
  assert.equal(pathMeters(null), 0);
  assert.equal(pathMeters([point, { latitude: NaN, longitude: 0 }]), 0);
});

test('code normalization preserves invalid input so it cannot silently join a different team', () => {
  assert.equal(normalizeCode(' ｋ７-ｐｘ４２ '), 'K7PX42');
  assert.equal(validCode(normalizeCode('K7PX42!'), rules), false);
  assert.equal(validCode('K7PX42X', rules), false);
  assert.equal(validCode('K7PX42', rules), true);
});

test('name validation trims input and counts unicode characters', () => {
  assert.notEqual(nameError('  ', rules), '');
  assert.equal(nameError(' よりみち部 ', rules), '');
  assert.equal(nameError('🌟'.repeat(rules.teamNameMax), rules), '');
  assert.notEqual(nameError('あ'.repeat(rules.teamNameMax + 1), rules), '');
});

test('a star may cross itself but pins cannot coincide or have duplicate identifiers', () => {
  assert.equal(planError(demoChallenge.initialPins, demoChallenge), '');
  assert.notEqual(planError(demoChallenge.initialPins.slice(1), demoChallenge), '');
  const pins = demoChallenge.initialPins.map(pin => ({ ...pin }));
  pins[1] = { ...pins[0], id: pins[1].id };
  assert.match(planError(pins, demoChallenge), /異なる場所/);
  pins[1] = { ...demoChallenge.initialPins[1], id: pins[0].id };
  assert.match(planError(pins, demoChallenge), /識別子/);
});

test('arrival requires range, accuracy, freshness and a plausible timestamp', () => {
  const position = { ...point, accuracy: 8, timestamp: now };
  assert.equal(arrivalState(point, position, rules, now).eligible, true);
  assert.equal(arrivalState(point, { ...position, latitude: 36 }, rules, now).eligible, false);
  for (const accuracy of [null, NaN, -1, rules.maxAccuracyMeters + 1]) {
    assert.equal(arrivalState(point, { ...position, accuracy }, rules, now).eligible, false);
  }
  assert.equal(arrivalState(point, { ...position, timestamp: now - rules.maxPositionAgeMs - 1 }, rules, now).eligible, false);
  assert.equal(arrivalState(point, { ...position, timestamp: now + rules.allowedClockSkewMs + 1 }, rules, now).eligible, false);
  assert.equal(arrivalState(point, null, rules, now).eligible, false);
});

test('assignee label is あなた for self, the member name, or 未定', () => {
  const members = [{ id: 'me', name: 'すなお' }, { id: 'yui', name: 'ユイ' }];
  assert.equal(assigneeLabel({ assigneeId: 'me' }, members, 'me'), 'あなた');
  assert.equal(assigneeLabel({ assigneeId: 'yui' }, members, 'me'), 'ユイ');
  assert.equal(assigneeLabel({ assigneeId: null }, members, 'me'), '未定');
  assert.equal(assigneeLabel({}, members, 'me'), '未定');
  assert.equal(assigneeLabel({ assigneeId: 'gone' }, members, 'me'), '未定');
});

test('nextPinFor prefers the user\'s own unchecked pin, then any unchecked pin, else null', () => {
  const pins = ['a', 'b', 'c', 'd'].map((id, index) => ({ id, latitude: 35, longitude: 139 + index * 0.001, assigneeId: ['yui', 'me', null, 'me'][index] }));
  assert.equal(nextPinFor({ pins, checkedPinIds: [] }, 'me').id, 'b');
  assert.equal(nextPinFor({ pins, checkedPinIds: ['b'] }, 'me').id, 'd');
  assert.equal(nextPinFor({ pins, checkedPinIds: ['b', 'd'] }, 'me').id, 'a', 'falls back to the first unchecked pin');
  assert.equal(nextPinFor({ pins, checkedPinIds: ['a', 'b', 'c', 'd'] }, 'me'), null);
});
