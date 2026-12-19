import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockLocationService } from '../src/services/mockLocation.mjs';
import { demoChallenge, simulationConfig } from '../src/config.mjs';
import { distanceMeters } from '../src/domain.mjs';

function fixture(customRouter) {
  let time = 1000, tick, running = false, calls = 0;
  const router = customRouter ?? { async route([start, end]) {
    calls++;
    return { path: [start, { latitude: start.latitude, longitude: end.longitude }, end], waypoints: [start, end] };
  } };
  const service = createMockLocationService({ router, now: () => time, schedule: fn => { tick = fn; running = true; return 1; }, cancel: () => { running = false; } });
  return { service, active: () => running, calls: () => calls, advance: (count = 1) => { for (let n = 0; n < count; n++) { time += simulationConfig.tickMs; if (running) tick(); } } };
}
test('walk follows a corner instead of the diagonal, pauses and resumes without fetching again', async () => {
  const f = fixture(), service = f.service, target = demoChallenge.initialPins[0];
  const unsubscribe = await service.watchPosition(() => {});
  const start = await service.getPosition();
  assert.ok(distanceMeters(start, target) > 50);
  await service.walkTo(target); f.advance();
  const moved = await service.getPosition();
  assert.equal(moved.latitude, start.latitude, 'must follow horizontal road before turning north');
  assert.ok(moved.longitude > start.longitude);
  service.stop(); f.advance(5);
  assert.equal((await service.getPosition()).longitude, moved.longitude);
  service.cycleSpeed(); assert.equal(service.getSnapshot().speed, 400);
  await service.walkTo(target); f.advance(100);
  assert.equal(f.calls(), 1);
  const end = await service.getPosition();
  assert.equal(end.latitude, target.latitude); assert.equal(end.longitude, target.longitude);
  assert.ok(service.getSnapshot().trail.some(point => point.latitude === start.latitude && point.longitude === target.longitude), 'trail must contain the corner');
  assert.equal(service.getSnapshot().walking, false);
  unsubscribe(); assert.equal(f.active(), false);
});
test('cancel discards late route responses and removes the timer', async () => {
  let resolve;
  const f = fixture({ route: () => new Promise(done => { resolve = done; }) }), service = f.service;
  const unsubscribe = await service.watchPosition(() => {});
  const start = await service.getPosition();
  const pending = service.walkTo(demoChallenge.initialPins[1]);
  assert.equal(service.getSnapshot().loading, true);
  unsubscribe();
  resolve({ path: [start, demoChallenge.initialPins[1]], waypoints: [start, demoChallenge.initialPins[1]] });
  await pending;
  assert.equal(service.getSnapshot().walking, false); assert.equal(service.getSnapshot().loading, false);
  assert.equal(f.active(), false); assert.equal((await service.getPosition()).latitude, start.latitude);
  service.dispose();
});
test('route failure never falls back to straight walking', async () => {
  const f = fixture({ route: async () => { throw new Error('経路なし'); } });
  const off = await f.service.watchPosition(() => {}), start = await f.service.getPosition();
  await f.service.walkTo(demoChallenge.initialPins[0]); f.advance(100);
  assert.equal(f.service.getSnapshot().error, '経路なし');
  assert.equal((await f.service.getPosition()).latitude, start.latitude);
  await f.service.walkTo({ latitude: NaN, longitude: 0 });
  assert.match(f.service.getSnapshot().error, /座標が不正/); off();
});
test('road endpoint outside arrival radius is rejected without moving', async () => {
  const f = fixture({ route: async ([start]) => ({ path: [start, { latitude: 0, longitude: 0 }] }) });
  const off = await f.service.watchPosition(() => {});
  await f.service.walkTo(demoChallenge.initialPins[0]);
  assert.match(f.service.getSnapshot().error, /徒歩経路から離れ/);
  assert.equal(f.service.getSnapshot().walking, false); off();
});

test('pins snap to the road waypoints of one closed-loop request, keeping ids and other fields', async () => {
  const requests = [];
  const road = point => ({ latitude: point.latitude + 0.0001, longitude: point.longitude });
  const { service } = fixture({ async route(points) { requests.push(points); return { path: points, waypoints: points.map(road) }; } });
  const pins = demoChallenge.initialPins.slice(0, 3).map((pin, index) => ({ ...pin, assigneeId: index === 0 ? 'me' : null }));
  const snapped = await service.snapToRoads(pins);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], [...pins, pins[0]], 'closed loop: pin 1 … pin N, pin 1');
  assert.deepEqual(snapped, pins.map(pin => ({ ...pin, ...road(pin) })));
  assert.deepEqual(await service.snapToRoads(pins.slice(0, 1)), pins.slice(0, 1), 'fewer than two pins are returned unchanged');
  assert.equal(requests.length, 1, 'no request for fewer than two pins');
});

test('snap failures propagate so the planner can keep the old positions', async () => {
  const { service } = fixture({ async route() { throw new Error('徒歩経路が見つかりません。'); } });
  await assert.rejects(service.snapToRoads(demoChallenge.initialPins), { message: '徒歩経路が見つかりません。' });
});
