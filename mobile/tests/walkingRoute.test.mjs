import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReachable, createWalkingRouter, detourRatios, validateRoutePayload } from '../src/services/walkingRoute.mjs';
import { mapConfig } from '../src/config.mjs';
const points = [{ latitude: 35, longitude: 139 }, { latitude: 35.001, longitude: 139.002 }];
const payload = { code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: [[139, 35], [139.002, 35], [139.002, 35.001]] }, legs: [{ distance: 293.4 }] }], waypoints: points.map(p => ({ location: [p.longitude, p.latitude] })) };
test('route parses longitude first and uses a pedestrian endpoint with serialized throttling', async () => {
  let now = 0, calls = 0;
  const router = createWalkingRouter({ now: () => now, wait: async ms => { now += ms; }, fetcher: async url => {
    calls++;
    assert.ok(url.startsWith(mapConfig.routeUrl)); assert.match(url, /139,35;139.002,35.001/);
    return { ok: true, json: async () => payload };
  } });
  const [one] = await Promise.all([router.route(points), router.route(points)]);
  assert.deepEqual(one.path[1], { latitude: 35, longitude: 139.002 });
  assert.equal(calls, 2); assert.equal(now, mapConfig.requestIntervalMs);
  assert.deepEqual(one.legMeters, [293.4]);
});
test('legs must match the waypoints and be finite non-negative distances', () => {
  for (const legs of [undefined, [], [{ distance: -1 }], [{ distance: Number.NaN }], [{ distance: 1 }, { distance: 2 }]]) {
    assert.throws(() => validateRoutePayload({ ...payload, routes: [{ ...payload.routes[0], legs }] }, 2), /徒歩経路が見つかりません/);
  }
});
test('detour ratios divide each closed-loop leg by its straight side; sides under 1 m count as 1', () => {
  const square = [{ latitude: 35, longitude: 139 }, { latitude: 35, longitude: 139.001 }, { latitude: 35.001, longitude: 139.001 }, { latitude: 35.001, longitude: 139 }];
  const straight = square.map((pin, index) => { const next = square[(index + 1) % 4]; return Math.hypot((next.longitude - pin.longitude) * 111194.9 * Math.cos(35 * Math.PI / 180), (next.latitude - pin.latitude) * 111194.9); });
  const ratios = detourRatios(square, straight.map((side, index) => side * [1, 1.2, 1.5, 1][index]));
  ratios.forEach((ratio, index) => assert.ok(Math.abs(ratio - [1, 1.2, 1.5, 1][index]) < 0.01, `side ${index}: ${ratio}`));
  assert.deepEqual(detourRatios([square[0], square[0]], [5, 5]), [1, 1]);
});
test('bad geometry, no route and remote pins fail closed', () => {
  assert.throws(() => validateRoutePayload({ code: 'NoRoute' }, 2));
  assert.throws(() => validateRoutePayload({ ...payload, routes: [{ geometry: { type: 'LineString', coordinates: [[null, 0], [139, 35]] } }] }, 2));
  assert.throws(() => assertReachable(points, [{ latitude: 0, longitude: 0 }, points[1]]), /ピン1/);
  assertReachable(points, points);
});
test('aborted queued requests never start network work', async () => {
  const controller = new AbortController(); controller.abort();
  const router = createWalkingRouter({ fetcher: async () => { assert.fail('must not fetch'); } });
  await assert.rejects(router.route(points, { signal: controller.signal }), { name: 'AbortError' });
});
