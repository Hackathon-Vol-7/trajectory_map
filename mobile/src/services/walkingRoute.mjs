import { mapConfig, rules } from '../config.mjs';
import { distanceMeters, isCoordinate } from '../domain.mjs';

function abortError() { const error = new Error('経路の取得をキャンセルしました。'); error.name = 'AbortError'; return error; }
function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const abort = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}
export function validateRoutePayload(payload, count) {
  const geometry = payload?.routes?.[0]?.geometry;
  if (payload?.code !== 'Ok' || geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2 || !Array.isArray(payload.waypoints) || payload.waypoints.length !== count) {
    throw new Error('徒歩経路が見つかりません。ピンを道路の近くへ移動してください。');
  }
  function coordinate(pair) {
    if (!Array.isArray(pair) || pair.length < 2) throw new Error('徒歩経路の座標が不正です。');
    const point = { longitude: pair[0], latitude: pair[1] };
    if (!isCoordinate(point)) throw new Error('徒歩経路の座標が不正です。');
    return point;
  }
  const legs = payload.routes[0].legs;
  if (!Array.isArray(legs) || legs.length !== count - 1 || !legs.every(leg => Number.isFinite(leg?.distance) && leg.distance >= 0)) {
    throw new Error('徒歩経路が見つかりません。ピンを道路の近くへ移動してください。');
  }
  return { path: geometry.coordinates.map(coordinate), waypoints: payload.waypoints.map(item => coordinate(item.location)), legMeters: legs.map(leg => leg.distance) };
}
// Road length ÷ straight length for each side of the closed loop (pin N -> pin 1 last); sides under 1 m count as 1.
export function detourRatios(pins, legMeters) {
  return pins.map((pin, index) => {
    const straight = distanceMeters(pin, pins[(index + 1) % pins.length]);
    return straight === null || straight < 1 ? 1 : legMeters[index] / straight;
  });
}
export function assertReachable(pins, waypoints) {
  pins.forEach((pin, index) => {
    const distance = distanceMeters(pin, waypoints[index]);
    if (distance === null || distance > rules.arrivalRadiusMeters) throw new Error(`ピン${index + 1}が徒歩経路から離れています。道路から${rules.arrivalRadiusMeters}m以内へ配置してください。`);
  });
}
export function createWalkingRouter({ fetcher = (...args) => fetch(...args), now = Date.now, wait = delay, headers = {} } = {}) {
  let tail = Promise.resolve(), lastStarted = -Infinity;
  function route(coordinates, { signal } = {}) {
    if (coordinates.length < 2 || coordinates.some(point => !isCoordinate(point))) return Promise.reject(new Error('経路の座標が不正です。'));
    const task = tail.then(async () => {
      if (signal?.aborted) throw abortError();
      const remaining = mapConfig.requestIntervalMs - (now() - lastStarted);
      if (remaining > 0) await wait(remaining, signal);
      if (signal?.aborted) throw abortError();
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, mapConfig.routeTimeoutMs);
      lastStarted = now();
      try {
        const points = coordinates.map(point => `${point.longitude},${point.latitude}`).join(';');
        const response = await fetcher(`${mapConfig.routeUrl}${points}?overview=full&geometries=geojson&steps=false`, { signal: controller.signal, headers });
        if (!response.ok) throw new Error('徒歩経路を取得できませんでした。通信を確認して再試行してください。');
        const result = validateRoutePayload(await response.json(), coordinates.length);
        if (controller.signal.aborted) throw abortError();
        return result;
      } catch (error) {
        if (signal?.aborted) throw abortError();
        if (controller.signal.aborted) throw new Error('徒歩経路の取得がタイムアウトしました。もう一度お試しください。');
        throw new Error(error.message || '徒歩経路を取得できませんでした。');
      } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
    });
    tail = task.catch(() => {});
    return task;
  }
  return { route };
}
