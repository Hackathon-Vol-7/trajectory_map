import { demoChallenge, simulationConfig } from '../config.mjs';
import { distanceMeters, isCoordinate } from '../domain.mjs';

export function createMockLocationService({ now = Date.now, schedule = setInterval, cancel = clearInterval } = {}) {
  const first = demoChallenge.initialPins[0];
  let coordinate = { latitude: first.latitude - simulationConfig.startOffset, longitude: first.longitude - simulationConfig.startOffset };
  let target = null, timer = null, previous = now(), speed = simulationConfig.initialSpeed;
  const watchers = new Set(), listeners = new Set();
  const sample = () => ({ ...coordinate, accuracy: simulationConfig.accuracy, timestamp: now() });
  const snapshot = () => ({ walking: target !== null, speed });
  const notify = () => { for (const listener of listeners) listener(snapshot()); };
  function stop() { target = null; notify(); }
  function tick() {
    const elapsed = Math.max(0, Math.min(now() - previous, simulationConfig.tickMs * 2)) / 1000;
    previous = now();
    if (target) {
      const distance = distanceMeters(coordinate, target);
      const ratio = distance === 0 ? 1 : Math.min(1, simulationConfig.baseSpeed * speed * elapsed / distance);
      coordinate = { latitude: coordinate.latitude + (target.latitude - coordinate.latitude) * ratio,
        longitude: coordinate.longitude + (target.longitude - coordinate.longitude) * ratio };
      if (ratio === 1) stop();
    }
    for (const watcher of watchers) watcher(sample());
  }
  const permission = async () => ({ status: 'granted', canAskAgain: false });
  return {
    getPermission: permission, requestPermission: permission, getPosition: async () => sample(),
    async watchPosition(receive) {
      watchers.add(receive); receive(sample());
      if (timer === null) { previous = now(); timer = schedule(tick, simulationConfig.tickMs); }
      return () => {
        watchers.delete(receive);
        if (!watchers.size) { if (timer !== null) cancel(timer); timer = null; stop(); }
      };
    },
    getSnapshot: snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    walkTo(next) {
      if (!isCoordinate(next)) throw new Error('移動先の座標が不正です。');
      if (!watchers.size) return;
      target = { latitude: next.latitude, longitude: next.longitude }; previous = now(); notify();
    },
    stop,
    cycleSpeed() { speed = simulationConfig.speeds[(simulationConfig.speeds.indexOf(speed) + 1) % simulationConfig.speeds.length]; notify(); },
    dispose() { if (timer !== null) cancel(timer); timer = null; target = null; watchers.clear(); listeners.clear(); },
  };
}
