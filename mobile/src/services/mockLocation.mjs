import { demoChallenge, mapConfig, rules, simulationConfig } from '../config.mjs';
import { distanceMeters, isCoordinate } from '../domain.mjs';
import { assertReachable, createWalkingRouter, detourRatios } from './walkingRoute.mjs';

const closed = pins => pins.length > 2 ? [...pins, pins[0]] : pins;
const outlineKey = points => points.map(point => `${point.latitude.toFixed(6)},${point.longitude.toFixed(6)}`).join(';');

const offRouteMessage = 'ピンが徒歩経路から離れています。計画時に道路の近くへ配置してください。';
const noRoadMessage = '現在地の近くに徒歩経路がありません。計画を見直してください。';

// Move `meters` along `path` starting at `point` heading to path[cursor]; returns the new point, cursor and visited points.
function advanceAlong(point, path, cursor, meters) {
  let budget = meters;
  const visited = [];
  while (cursor < path.length && budget > 0) {
    const next = path[cursor], distance = distanceMeters(point, next);
    if (distance <= budget) { point = next; budget -= distance; cursor++; }
    else {
      const ratio = budget / distance;
      point = { latitude: point.latitude + (next.latitude - point.latitude) * ratio, longitude: point.longitude + (next.longitude - point.longitude) * ratio };
      budget = 0;
    }
    visited.push({ ...point });
  }
  return { point, cursor, visited };
}

// Validate a route leg the same way for the user and teammates; returns the road start to move onto.
function legStart(result, from, target, onRoad) {
  const start = result.path[0], end = result.path[result.path.length - 1];
  if (distanceMeters(end, target) > rules.arrivalRadiusMeters) throw new Error(offRouteMessage);
  if (distanceMeters(from, start) > (onRoad ? mapConfig.subsequentSnapMeters : mapConfig.initialSnapMeters)) throw new Error(noRoadMessage);
  return start;
}

const southWestOf = point => ({ latitude: point.latitude - simulationConfig.startOffset, longitude: point.longitude - simulationConfig.startOffset });

export function createMockLocationService({ now = Date.now, schedule = setInterval, cancel = clearInterval, router = createWalkingRouter() } = {}) {
  // The user's start doubles as the meeting point every demo teammate leaves from.
  const meetingPoint = southWestOf(demoChallenge.initialPins[0]);
  let coordinate = { ...meetingPoint };
  let timer = null, previous = now(), speed = simulationConfig.initialSpeed;
  let path = [], trail = [], cursor = 0, destination = null;
  let walking = false, loading = false, error = '', onRoad = false, controller = null, generation = 0;
  const watchers = new Set(), listeners = new Set();
  const sample = () => ({ ...coordinate, accuracy: simulationConfig.accuracy, timestamp: now() });
  let team = null;
  const teammates = () => team ? team.walkers.map(walker => ({ id: walker.id, name: walker.name, color: walker.color, status: walker.status,
    targetPinId: walker.status === 'done' ? null : walker.targets[0]?.id ?? null, position: { ...walker.position }, trail: walker.trail, error: walker.error })) : [];
  const snapshot = () => ({ walking, loading, error, speed, path, trail, teammates: teammates() });
  const notify = () => { for (const listener of listeners) listener(snapshot()); };
  const publish = () => { for (const watcher of watchers) watcher(sample()); };
  function stop() { generation++; controller?.abort(); controller = null; walking = false; loading = false; notify(); }
  function tick() {
    const elapsed = Math.max(0, Math.min(now() - previous, simulationConfig.tickMs * 2)) / 1000;
    previous = now();
    const meters = simulationConfig.baseSpeed * speed * elapsed;
    let changed = false;
    if (walking) {
      const step = advanceAlong(coordinate, path, cursor, meters);
      coordinate = step.point; cursor = step.cursor;
      trail = [...trail, ...step.visited];
      if (cursor >= path.length) walking = false;
      changed = true;
    }
    const run = team?.active ? team : null;
    for (const walker of run?.walkers ?? []) {
      if (walker.status !== 'walking') continue;
      const step = advanceAlong(walker.position, walker.path, walker.cursor, meters);
      walker.position = step.point; walker.cursor = step.cursor;
      walker.trail = [...walker.trail, ...step.visited];
      if (walker.cursor >= walker.path.length) arrive(walker, run);
      changed = true;
    }
    if (changed) notify();
    publish();
  }
  const fail = (walker, failure) => { walker.status = 'error'; walker.error = failure instanceof Error ? failure.message : '移動できませんでした。'; notify(); };
  async function nextLeg(walker, run) {
    while (walker.targets.length && run.isChecked(walker.targets[0].id)) walker.targets.shift();
    if (!walker.targets.length) { walker.status = 'done'; walker.error = ''; notify(); return; }
    const target = walker.targets[0];
    walker.status = 'loading'; walker.error = ''; notify();
    const request = new AbortController();
    run.controllers.add(request);
    try {
      const result = await router.route([walker.position, target], { signal: request.signal });
      if (!live(run)) return;
      const start = legStart(result, walker.position, target, walker.onRoad);
      walker.position = start;
      if (!walker.onRoad) walker.trail = [{ ...start }];
      walker.onRoad = true; walker.path = result.path; walker.cursor = 1; walker.status = 'walking';
      notify();
    } catch (failure) {
      if (live(run)) fail(walker, failure);
    } finally { run.controllers.delete(request); }
  }
  async function arrive(walker, run) {
    walker.status = 'checking';
    try {
      const game = await run.checkIn({ userId: walker.id, pinId: walker.targets[0].id, position: { ...walker.position, accuracy: simulationConfig.accuracy, timestamp: now() } });
      if (!live(run)) return;
      walker.targets.shift();
      run.onCheckIn?.(game);
      await nextLeg(walker, run);
    } catch (failure) {
      if (live(run)) fail(walker, failure);
    }
  }
  const live = run => team === run && run.active;
  // Stopping freezes the walkers but keeps their trails for the result screen; `clear` empties them.
  function stopTeammates(clear = false) {
    if (!team) return;
    team.active = false;
    for (const request of team.controllers) request.abort();
    if (clear) team = null;
    notify();
  }
  const outlines = new Map();
  function remember(key, path) {
    outlines.delete(key); outlines.set(key, path);
    while (outlines.size > mapConfig.outlineCacheSize) outlines.delete(outlines.keys().next().value);
  }
  const permission = async () => ({ status: 'granted', canAskAgain: false });
  return {
    getPermission: permission, requestPermission: permission, getPosition: async () => sample(),
    async watchPosition(receive) {
      watchers.add(receive); receive(sample());
      if (timer === null) { previous = now(); timer = schedule(tick, simulationConfig.tickMs); }
      return () => { watchers.delete(receive); if (!watchers.size) { if (timer !== null) cancel(timer); timer = null; stop(); } };
    },
    getSnapshot: snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async validatePlan(pins) {
      const result = await router.route([...pins, pins[0]]);
      assertReachable(pins, result.waypoints);
      return { detourRatios: detourRatios(pins, result.legMeters) };
    },
    // Road-following outline of the shape, cached per pin layout.
    async roadOutline(pins) {
      if (pins.length < 2) return pins.map(pin => ({ latitude: pin.latitude, longitude: pin.longitude }));
      const points = closed(pins), key = outlineKey(points);
      if (outlines.has(key)) return outlines.get(key);
      const result = await router.route(points);
      remember(key, result.path);
      return result.path;
    },
    // Move each pin onto the nearest walkable road with one closed-loop route request (waypoints are road-snapped inputs).
    async snapToRoads(pins) {
      if (pins.length < 2) return pins.map(pin => ({ ...pin }));
      const result = await router.route([...pins, pins[0]]);
      const snapped = pins.map((pin, index) => ({ ...pin, latitude: result.waypoints[index].latitude, longitude: result.waypoints[index].longitude }));
      // The route through the inputs passes their road points, so it is also the snapped layout's outline.
      remember(outlineKey(closed(snapped)), result.path);
      return snapped;
    },
    // Snap several candidate layouts with one request: each closed loop is concatenated in order and split back.
    async snapCandidates(candidates) {
      const result = await router.route(candidates.flatMap(pins => [...pins, pins[0]]));
      let offset = 0;
      return candidates.map(pins => {
        const start = offset;
        offset += pins.length + 1;
        const snapped = pins.map((pin, index) => {
          const road = result.waypoints[start + index];
          return { ...pin, latitude: road.latitude, longitude: road.longitude };
        });
        return { pins: snapped, detourRatios: detourRatios(snapped, result.legMeters.slice(start, start + pins.length)) };
      });
    },
    async walkTo(next) {
      if (!isCoordinate(next)) { error = '移動先の座標が不正です。'; notify(); return; }
      if (!watchers.size || loading || walking) return;
      error = '';
      if (destination && distanceMeters(destination, next) < 0.01 && cursor < path.length) {
        walking = true; previous = now(); notify(); return;
      }
      stop(); const current = generation;
      const request = new AbortController(); controller = request; loading = true; path = []; notify();
      try {
        const result = await router.route([coordinate, next], { signal: request.signal });
        if (current !== generation || !watchers.size) return;
        const start = legStart(result, coordinate, next, onRoad);
        // Start on the returned road; never draw a connector through a building.
        coordinate = start;
        if (!onRoad) trail = [{ ...start }];
        onRoad = true; path = result.path; cursor = 1; destination = { ...next };
        walking = true; loading = false; previous = now(); controller = null; publish(); notify();
      } catch (failure) {
        if (current !== generation) return;
        loading = false; walking = false; controller = null; error = failure.message; notify();
      }
    },
    stop,
    // Demo teammates walk to their assigned pins and check in as themselves (docs/spec/services/mock-teammates.md).
    startTeammates({ members, pins, userId, isChecked, checkIn, onCheckIn }) {
      stopTeammates();
      const run = { isChecked, checkIn, onCheckIn, controllers: new Set(), walkers: [], active: true };
      for (const member of members) {
        if (member.id === userId) continue;
        const targets = pins.filter(pin => pin.assigneeId === member.id && !isChecked(pin.id)).map(pin => ({ id: pin.id, latitude: pin.latitude, longitude: pin.longitude }));
        if (!targets.length) continue;
        run.walkers.push({ id: member.id, name: member.name, color: member.color, targets, status: 'loading', position: { ...meetingPoint },
          trail: [], path: [], cursor: 0, error: '', onRoad: false });
      }
      team = run; notify();
      for (const walker of run.walkers) nextLeg(walker, run);
      return () => { if (live(run)) stopTeammates(); };
    },
    retryTeammates() {
      const run = team?.active ? team : null;
      for (const walker of run?.walkers ?? []) if (walker.status === 'error') nextLeg(walker, run);
    },
    cycleSpeed() { speed = simulationConfig.speeds[(simulationConfig.speeds.indexOf(speed) + 1) % simulationConfig.speeds.length]; notify(); },
    dispose() { stop(); stopTeammates(true); if (timer !== null) cancel(timer); timer = null; watchers.clear(); listeners.clear(); },
  };
}
