import { demoChallenge, mapConfig, rules, simulationConfig } from '../config.mjs';
import { distanceMeters, isCoordinate } from '../domain.mjs';
import { assertReachable, createWalkingRouter } from './walkingRoute.mjs';

export function createMockLocationService({ now = Date.now, schedule = setInterval, cancel = clearInterval, router = createWalkingRouter() } = {}) {
  const first = demoChallenge.initialPins[0];
  let coordinate = { latitude: first.latitude - simulationConfig.startOffset, longitude: first.longitude - simulationConfig.startOffset };
  let timer = null, previous = now(), speed = simulationConfig.initialSpeed;
  let path = [], trail = [], cursor = 0, destination = null;
  let walking = false, loading = false, error = '', notice = '', onRoad = false, controller = null, generation = 0;
  const watchers = new Set(), listeners = new Set();
  const sample = () => ({ ...coordinate, accuracy: simulationConfig.accuracy, timestamp: now() });
  const snapshot = () => ({ walking, loading, error, notice, speed, path, trail });
  const notify = () => { for (const listener of listeners) listener(snapshot()); };
  const publish = () => { for (const watcher of watchers) watcher(sample()); };
  function stop() { generation++; controller?.abort(); controller = null; walking = false; loading = false; notify(); }
  function tick() {
    const elapsed = Math.max(0, Math.min(now() - previous, simulationConfig.tickMs * 2)) / 1000;
    previous = now();
    if (walking) {
      let budget = simulationConfig.baseSpeed * speed * elapsed;
      const visited = [];
      while (cursor < path.length && budget > 0) {
        const next = path[cursor], distance = distanceMeters(coordinate, next);
        if (distance <= budget) { coordinate = next; budget -= distance; cursor++; }
        else {
          const ratio = budget / distance;
          coordinate = { latitude: coordinate.latitude + (next.latitude - coordinate.latitude) * ratio,
            longitude: coordinate.longitude + (next.longitude - coordinate.longitude) * ratio };
          budget = 0;
        }
        visited.push({ ...coordinate });
      }
      trail = [...trail, ...visited];
      if (cursor >= path.length) walking = false;
      notify();
    }
    publish();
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
    },
    // Move each pin onto the nearest walkable road with one closed-loop route request (waypoints are road-snapped inputs).
    async snapToRoads(pins) {
      if (pins.length < 2) return pins.map(pin => ({ ...pin }));
      const result = await router.route([...pins, pins[0]]);
      return pins.map((pin, index) => ({ ...pin, latitude: result.waypoints[index].latitude, longitude: result.waypoints[index].longitude }));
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
        const start = result.path[0], end = result.path[result.path.length - 1];
        if (distanceMeters(end, next) > rules.arrivalRadiusMeters) throw new Error('ピンが徒歩経路から離れています。計画時に道路の近くへ配置してください。');
        if (distanceMeters(coordinate, start) > (onRoad ? mapConfig.subsequentSnapMeters : mapConfig.initialSnapMeters)) throw new Error('現在地の近くに徒歩経路がありません。計画を見直してください。');
        // Start on the returned road; never draw a connector through a building.
        coordinate = start;
        if (!onRoad) { trail = [{ ...start }]; notice = '開始位置を近くの道路上へ補正しました。'; }
        onRoad = true; path = result.path; cursor = 1; destination = { ...next };
        walking = true; loading = false; previous = now(); controller = null; publish(); notify();
      } catch (failure) {
        if (current !== generation) return;
        loading = false; walking = false; controller = null; error = failure.message; notify();
      }
    },
    stop,
    cycleSpeed() { speed = simulationConfig.speeds[(simulationConfig.speeds.indexOf(speed) + 1) % simulationConfig.speeds.length]; notify(); },
    dispose() { stop(); if (timer !== null) cancel(timer); timer = null; watchers.clear(); listeners.clear(); },
  };
}
