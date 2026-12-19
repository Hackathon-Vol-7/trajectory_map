import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockLocationService } from '../src/services/mockLocation.mjs';
import { demoChallenge, simulationConfig } from '../src/config.mjs';
import { distanceMeters } from '../src/domain.mjs';

function fixture() {
  let time = 1000, tick, running = false;
  const service = createMockLocationService({ now: () => time, schedule: fn => { tick = fn; running = true; return 1; }, cancel: () => { running = false; } });
  return { service, active: () => running, advance: (count = 1) => { for (let n = 0; n < count; n++) { time += simulationConfig.tickMs; if (running) tick(); } } };
}
test('mock walking advances, pauses, accelerates and stops exactly at target', async () => {
  const f = fixture(), service = f.service, target = demoChallenge.initialPins[0];
  const unsubscribe = await service.watchPosition(() => {});
  const start = await service.getPosition();
  assert.ok(distanceMeters(start, target) > 50);
  service.walkTo(target); f.advance();
  const moved = await service.getPosition();
  assert.ok(distanceMeters(moved, target) < distanceMeters(start, target));
  service.stop(); f.advance(5);
  assert.equal((await service.getPosition()).latitude, moved.latitude);
  service.cycleSpeed(); assert.equal(service.getSnapshot().speed, 400);
  service.walkTo(target); f.advance(100);
  const end = await service.getPosition();
  assert.equal(end.latitude, target.latitude); assert.equal(end.longitude, target.longitude);
  assert.equal(service.getSnapshot().walking, false);
  unsubscribe(); assert.equal(f.active(), false);
});
test('unsubscribe stops a walk and invalid coordinates are rejected', async () => {
  const f = fixture(), service = f.service;
  assert.equal((await service.getPermission()).status, 'granted');
  const unsubscribe = await service.watchPosition(() => {});
  assert.throws(() => service.walkTo({ latitude: NaN, longitude: 0 }));
  service.walkTo(demoChallenge.initialPins[1]); unsubscribe();
  assert.equal(service.getSnapshot().walking, false); assert.equal(f.active(), false);
  service.dispose();
});
