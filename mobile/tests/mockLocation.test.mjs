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

const flush = () => new Promise(resolve => setImmediate(resolve));
const teamPins = demoChallenge.initialPins.map((pin, index) => ({ ...pin, assigneeId: ['yui', 'yui', 'riku', null, 'me'][index] }));
const teamMembers = [{ id: 'me', name: 'あなた', color: 'mint' }, { id: 'yui', name: 'ユイ', color: 'peach' }, { id: 'riku', name: 'リク', color: 'yellow' }];
async function walkUntil(f, done, rounds = 400) {
  for (let round = 0; round < rounds && !done(); round++) { f.advance(); await flush(); }
}

test('teammates walk their own pins in pin order and check in as themselves', async () => {
  const f = fixture(), checked = new Set(['star-3']), calls = [], games = [];
  const off = await f.service.watchPosition(() => {});
  f.service.startTeammates({ members: teamMembers, pins: teamPins, userId: 'me', isChecked: id => checked.has(id),
    async checkIn(request) { calls.push(request); checked.add(request.pinId); return { checkedPinIds: [...checked] }; }, onCheckIn: game => games.push(game) });
  const initial = f.service.getSnapshot().teammates;
  assert.deepEqual(initial.map(item => item.name), ['ユイ'], 'only members with unchecked assigned pins walk; riku\'s pin 3 is already checked');
  assert.equal(initial[0].status, 'loading');
  const meeting = await f.service.getPosition();
  assert.deepEqual([initial[0].position.latitude, initial[0].position.longitude], [meeting.latitude, meeting.longitude], 'teammates leave from the user\'s start (meeting point)');
  await walkUntil(f, () => f.service.getSnapshot().teammates[0].status === 'done');
  assert.deepEqual(calls.map(call => [call.userId, call.pinId]), [['yui', 'star-1'], ['yui', 'star-2']]);
  for (const call of calls) {
    const pin = teamPins.find(item => item.id === call.pinId);
    assert.ok(distanceMeters(call.position, pin) < 0.01, 'checks in at the pin');
    assert.equal(call.position.accuracy, simulationConfig.accuracy);
  }
  assert.equal(games.length, 2);
  const yui = f.service.getSnapshot().teammates[0];
  assert.equal(yui.targetPinId, null);
  assert.ok(yui.trail.length > 2, 'trail is recorded');
  assert.equal(f.service.getSnapshot().walking, false, 'the user does not move');
  off();
});

test('teammate speed follows the shared speed setting', async () => {
  const distanceAfter = async cycles => {
    const f = fixture();
    const off = await f.service.watchPosition(() => {});
    for (let n = 0; n < cycles; n++) f.service.cycleSpeed();
    f.service.startTeammates({ members: teamMembers, pins: teamPins, userId: 'me', isChecked: () => false, checkIn: async () => ({}) });
    await flush();
    const start = f.service.getSnapshot().teammates[0].position;
    f.advance(); await flush();
    const moved = distanceMeters(start, f.service.getSnapshot().teammates[0].position);
    off();
    return moved;
  };
  const normal = await distanceAfter(0), fast = await distanceAfter(1);
  assert.ok(Math.abs(normal - simulationConfig.baseSpeed * simulationConfig.initialSpeed * simulationConfig.tickMs / 1000) < 0.01);
  assert.ok(Math.abs(fast / normal - simulationConfig.speeds[2] / simulationConfig.initialSpeed) < 0.01);
});

test('teammate failures stay per member, retry resumes and stop discards late replies', async () => {
  let failRoute = true, pending = null;
  const route = async ([start, end]) => {
    if (failRoute) throw new Error('経路なし');
    return { path: [start, end], waypoints: [start, end] };
  };
  const f = fixture({ route: (points, options) => pending ? pending(points, options) : route(points) });
  const off = await f.service.watchPosition(() => {});
  const members = teamMembers.slice(0, 2);
  f.service.startTeammates({ members, pins: teamPins, userId: 'me', isChecked: () => false, checkIn: async () => ({}) });
  await flush();
  assert.equal(f.service.getSnapshot().teammates[0].status, 'error');
  assert.equal(f.service.getSnapshot().teammates[0].error, '経路なし');
  failRoute = false;
  f.service.retryTeammates(); await flush();
  assert.equal(f.service.getSnapshot().teammates[0].status, 'walking');
  let release;
  pending = () => new Promise(resolve => { release = resolve; });
  const stop = f.service.startTeammates({ members, pins: teamPins, userId: 'me', isChecked: () => false, checkIn: async () => ({}) });
  assert.equal(f.service.getSnapshot().teammates[0].status, 'loading', 'starting again replaces the previous walkers');
  stop(); stop();
  const frozen = f.service.getSnapshot().teammates;
  assert.equal(frozen.length, 1, 'stopping keeps the last state for the result screen');
  release({ path: [teamPins[0], teamPins[0]] }); await flush();
  f.advance(10); await flush();
  assert.deepEqual(f.service.getSnapshot().teammates, frozen, 'late replies after stop are ignored and nobody moves');
  f.service.dispose();
  assert.deepEqual(f.service.getSnapshot().teammates, [], 'dispose clears teammates');
  off();
});

test('snapCandidates snaps every candidate with one request and splits the waypoints back', async () => {
  const requests = [];
  const road = point => ({ latitude: point.latitude + 0.0001, longitude: point.longitude });
  // Every leg is reported twice its straight length, except the hop between candidates.
  const { service } = fixture({ async route(points) {
    requests.push(points);
    const legMeters = points.slice(1).map((point, index) => index === 3 ? 99999 : 2 * distanceMeters(road(points[index]), road(point)));
    return { path: points, waypoints: points.map(road), legMeters };
  } });
  const first = teamPins.slice(0, 3), second = teamPins.slice(2, 5);
  const snapped = await service.snapCandidates([first, second]);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], [...first, first[0], ...second, second[0]], 'each candidate is a closed loop');
  assert.deepEqual(snapped.map(item => item.pins), [first.map(pin => ({ ...pin, ...road(pin) })), second.map(pin => ({ ...pin, ...road(pin) }))]);
  for (const item of snapped) item.detourRatios.forEach(ratio => assert.ok(Math.abs(ratio - 2) < 1e-9, `ratio ${ratio}`));
});

test('validatePlan returns detour ratios; roadOutline follows the road and is cached, seeded by snapToRoads', async () => {
  const requests = [];
  const bend = (a, b) => ({ latitude: a.latitude, longitude: b.longitude });
  const { service } = fixture({ async route(points) {
    requests.push(points);
    const path = [points[0]];
    for (let index = 1; index < points.length; index++) path.push(bend(points[index - 1], points[index]), points[index]);
    return { path, waypoints: points, legMeters: points.slice(1).map((point, index) => 1.5 * distanceMeters(points[index], point)) };
  } });
  const pins = teamPins.slice(0, 3);
  const { detourRatios } = await service.validatePlan(pins);
  assert.equal(detourRatios.length, 3);
  detourRatios.forEach(ratio => assert.ok(Math.abs(ratio - 1.5) < 1e-9));
  const outline = await service.roadOutline(pins);
  assert.deepEqual(outline[1], bend(pins[0], pins[1]), 'the outline turns along the road instead of the straight side');
  assert.deepEqual(outline.at(-1), pins[0], 'closed loop');
  const count = requests.length;
  assert.equal(await service.roadOutline(pins.map(pin => ({ ...pin }))), outline, 'same layout is served from the cache');
  const snapped = await service.snapToRoads(teamPins);
  await service.roadOutline(snapped);
  assert.equal(requests.length, count + 1, 'snapToRoads seeds the outline cache');
  assert.deepEqual(await service.roadOutline(pins.slice(0, 1)), [{ latitude: pins[0].latitude, longitude: pins[0].longitude }]);
  assert.equal(requests.length, count + 1, 'fewer than two pins never request');
});
