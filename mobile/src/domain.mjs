export const EARTH_RADIUS_METERS = 6_371_000;
const rad = value => value * Math.PI / 180;

export function isCoordinate(value) {
  return Boolean(value && Number.isFinite(value.latitude) && Number.isFinite(value.longitude)
    && Math.abs(value.latitude) <= 90 && Math.abs(value.longitude) <= 180);
}

export function distanceMeters(a, b) {
  if (!isCoordinate(a) || !isCoordinate(b)) return null;
  const lat = rad(b.latitude - a.latitude);
  const lng = rad(b.longitude - a.longitude);
  const h = Math.sin(lat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(lng / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function perimeterMeters(pins) {
  if (pins.length < 2 || !pins.every(isCoordinate)) return 0;
  return pins.reduce((sum, pin, index) => sum + distanceMeters(pin, pins[(index + 1) % pins.length]), 0);
}

// Display name of a pin's assignee: the current user is「あなた」; null, missing or departed members are「未定」.
export function assigneeLabel(pin, members, userId) {
  if (!pin?.assigneeId) return '未定';
  if (pin.assigneeId === userId) return 'あなた';
  return members.find(member => member.id === pin.assigneeId)?.name ?? '未定';
}

export function pathMeters(points) {
  if (!Array.isArray(points) || points.length < 2 || !points.every(isCoordinate)) return 0;
  return points.slice(1).reduce((sum, point, index) => sum + distanceMeters(points[index], point), 0);
}

export const formatKm = meters => `${(meters / 1000).toFixed(2)} km`;
export const normalizeCode = text => text.normalize('NFKC').replace(/[\s-]/g, '').toUpperCase();
export const validCode = (code, config) => new RegExp(`^[A-Z0-9]{${config.inviteLength}}$`).test(code);

export function nameError(name, config) {
  const length = Array.from(name.trim()).length;
  return length >= config.teamNameMin && length <= config.teamNameMax
    ? '' : `チーム名は${config.teamNameMin}〜${config.teamNameMax}文字で入力してください。`;
}

export function planError(pins, challenge) {
  if (pins.length !== challenge.pinCount) return `${challenge.pinCount}個のピンを配置してください。`;
  if (!pins.every(isCoordinate)) return 'ピンの位置を確認してください。';
  if (new Set(pins.map(pin => pin.id)).size !== pins.length) return 'ピンの識別子が重複しています。';
  for (let i = 0; i < pins.length; i += 1) {
    for (let j = i + 1; j < pins.length; j += 1) {
      if (distanceMeters(pins[i], pins[j]) < 1) return 'ピンはそれぞれ異なる場所に配置してください。';
    }
  }
  return '';
}

export function arrivalState(pin, position, config, now = Date.now()) {
  const distance = distanceMeters(pin, position);
  const result = (eligible, reason) => ({ eligible, reason, distance });
  if (distance === null) return result(false, '現在地を取得してください');
  if (!Number.isFinite(position.timestamp) || now - position.timestamp > config.maxPositionAgeMs
    || position.timestamp - now > config.allowedClockSkewMs) return result(false, '位置情報が古くなりました。再測位してください');
  if (!Number.isFinite(position.accuracy) || position.accuracy < 0 || position.accuracy > config.maxAccuracyMeters) {
    return result(false, '位置の精度が足りません。再測位してください');
  }
  if (distance > config.arrivalRadiusMeters) return result(false, '到達範囲外');
  return result(true, '到達圏内');
}

// Pin the user should head to next: their own unchecked pin first, then any unchecked pin, else null.
export function nextPinFor(game, userId) {
  const open = game.pins.filter(pin => !game.checkedPinIds.includes(pin.id));
  return open.find(pin => pin.assigneeId === userId) ?? open[0] ?? null;
}
