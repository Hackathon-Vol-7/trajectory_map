import test from 'node:test';
import assert from 'node:assert/strict';
import { assertReachable, createWalkingRouter, validateRoutePayload } from '../src/services/walkingRoute.mjs';
import { mapConfig } from '../src/config.mjs';
const points = [{ latitude: 35, longitude: 139 }, { latitude: 35.001, longitude: 139.002 }];
const payload = { code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: [[139, 35], [139.002, 35], [139.002, 35.001]] } }], waypoints: points.map(p => ({ location: [p.longitude, p.latitude] })) };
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
