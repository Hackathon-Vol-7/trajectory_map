import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockRepository } from '../src/repositories/mockRepository.mjs';
import { challengeCatalog, demoChallenge, demoMembers, demoUser, scoringConfig } from '../src/config.mjs';
import { scoreShape } from '../src/scoring.mjs';

const now = 1_000_000;
const setup = async () => {
  const repository = createMockRepository({ now: () => now });
  const team = await repository.createTeam({ name: ' よりみち部 ', user: demoUser });
  const payload = { teamId: team.id, userId: demoUser.id, challenge: demoChallenge, pins: demoChallenge.initialPins };
  return { repository, team, payload };
};

test('create establishes leadership; snapshots cannot mutate stored team data', async () => {
  const { repository, team } = await setup();
  assert.equal(team.name, 'よりみち部');
  assert.equal(team.members[0].role, 'leader');
  team.members.length = 0;
  assert.equal((await repository.getTeam(team.id)).members.length, 1);
});

test('preview is read only, invalid invitations fail and joining is idempotent', async () => {
  const repository = createMockRepository();
  const preview = await repository.previewInvite('k7px42');
  assert.equal(preview.members.length, 3);
  await assert.rejects(repository.previewInvite('ZZZZZZ'), /見つかりません/);
  const joined = await repository.joinTeam({ code: 'K7PX42', user: demoUser });
  assert.equal(joined.members.length, 4);
  assert.equal(joined.members.find(member => member.id === demoUser.id).role, 'member');
  assert.equal((await repository.joinTeam({ code: 'K7PX42', user: demoUser })).members.length, 4);
});

test('only members with leadership can confirm a plan', async () => {
  const { repository, team, payload } = await setup();
  const other = { id: 'other', name: 'メンバー', color: 'peach' };
  await repository.joinTeam({ code: team.inviteCode, user: other });
  await assert.rejects(repository.confirmPlan({ ...payload, userId: 'outsider' }), /参加/);
  await assert.rejects(repository.confirmPlan({ ...payload, userId: other.id }), /リーダー/);
  await assert.rejects(repository.confirmPlan({ ...payload, pins: [] }), /ピン/);
});

test('confirmation is idempotent and a confirmed route cannot be edited', async () => {
  const { repository, payload, team } = await setup();
  const game = await repository.confirmPlan(payload);
  const again = await repository.confirmPlan({ ...payload, pins: [...payload.pins].reverse() });
  assert.deepEqual(again, game);
  game.pins[0].latitude = 0;
  assert.notEqual((await repository.getGame(game.id)).pins[0].latitude, 0);
  assert.equal((await repository.getGameForTeam(team.id)).id, game.id);
});

test('failed check-ins do not change progress, valid duplicate submissions count once', async () => {
  const { repository, payload } = await setup();
  const game = await repository.confirmPlan(payload);
  const pin = game.pins[0];
  const input = { gameId: game.id, userId: demoUser.id, pinId: pin.id, position: { ...pin, accuracy: 8, timestamp: now } };
  await assert.rejects(repository.checkIn({ ...input, userId: 'outsider' }), /参加/);
  await assert.rejects(repository.checkIn({ ...input, position: { ...input.position, latitude: 0 } }), /範囲外/);
  await assert.rejects(repository.checkIn({ ...input, position: { ...input.position, accuracy: null } }), /精度/);
  assert.equal((await repository.getGame(game.id)).checkedPinIds.length, 0);
  assert.deepEqual((await repository.getGame(game.id)).checkedBy, {}, 'failed check-ins are not recorded');
  await Promise.all([repository.checkIn(input), repository.checkIn(input)]);
  assert.equal((await repository.getGame(game.id)).checkedPinIds.length, 1);
});

test('completion is returned only after every required pin has been accepted', async () => {
  const { repository, payload } = await setup();
  let game = await repository.confirmPlan(payload);
  for (let index = 0; index < game.pins.length; index += 1) {
    const pin = game.pins[index];
    game = await repository.checkIn({ gameId: game.id, userId: demoUser.id, pinId: pin.id, position: { ...pin, accuracy: 8, timestamp: now } });
    assert.equal(game.status, index === game.pins.length - 1 ? 'completed' : 'active');
  }
  assert.equal(game.checkedPinIds.length, game.pins.length);
  assert.deepEqual(game.checkedBy, Object.fromEntries(game.pins.map(pin => [pin.id, demoUser.id])), 'checkedBy records who checked in each pin');
});

test('score is refused before completion and uses actual arrival positions, not planned pins', async () => {
  const { repository, payload } = await setup();
  let game = await repository.confirmPlan(payload);
  await assert.rejects(repository.getScore(game.id), { message: 'まだ全ピンに到達していません。' });
  // Arrive 20 m north of every pin (inside the 50 m radius), so actual and planned shapes differ in position.
  const north = 20 / 111_195;
  const arrive = pin => ({ latitude: pin.latitude + north, longitude: pin.longitude, accuracy: 8, timestamp: now });
  for (const pin of game.pins) {
    game = await repository.checkIn({ gameId: game.id, userId: demoUser.id, pinId: pin.id, position: arrive(pin) });
  }
  // A duplicate submission from elsewhere in range must not overwrite the first arrival.
  await repository.checkIn({ gameId: game.id, userId: demoUser.id, pinId: game.pins[0].id, position: { ...game.pins[0], accuracy: 8, timestamp: now } });
  assert.equal(Object.hasOwn(game, 'arrivals'), false, 'Arrival positions stay inside the repository');
  const score = await repository.getScore(game.id);
  const expected = scoreShape({ shape: demoChallenge.shape, points: game.pins.map(arrive), targetMeters: demoChallenge.targetMeters });
  assert.deepEqual(score, { gameId: game.id, logicVersion: scoringConfig.logicVersion, ...expected });
  assert.equal(score.shape.roadAccuracy, null, 'no detour ratios, no road fit');
});

test('detour ratios from the plan feed the road fit; invalid ones are stored as null', async () => {
  const { repository, payload } = await setup();
  const ratios = payload.pins.map((_, index) => index === 0 ? 1.2 : 1);
  let game = await repository.confirmPlan({ ...payload, detourRatios: ratios });
  assert.deepEqual(game.detourRatios, ratios);
  for (const pin of game.pins) game = await repository.checkIn({ gameId: game.id, userId: demoUser.id, pinId: pin.id, position: { ...pin, accuracy: 8, timestamp: now } });
  const score = await repository.getScore(game.id);
  assert.deepEqual(score.shape, scoreShape({ shape: demoChallenge.shape, points: game.pins, targetMeters: demoChallenge.targetMeters, detourRatios: ratios }).shape);
  const other = await setup();
  assert.equal((await other.repository.confirmPlan({ ...other.payload, detourRatios: [1, 1] })).detourRatios, null);
});

test('the challenge is drawn uniformly, fixed per team, and only by the leader', async () => {
  const draws = [0, 0.999, 0.5];
  const repository = createMockRepository({ now: () => now, random: () => draws.shift() });
  const first = await repository.createTeam({ name: 'A', user: demoUser });
  const second = await repository.createTeam({ name: 'B', user: demoUser });
  const drawnA = await repository.drawChallenge({ teamId: first.id, userId: demoUser.id });
  assert.deepEqual(drawnA, JSON.parse(JSON.stringify(challengeCatalog[0])));
  drawnA.name = 'changed';
  assert.equal((await repository.drawChallenge({ teamId: first.id, userId: demoUser.id })).id, challengeCatalog[0].id, 'Redraw returns the same challenge');
  assert.equal((await repository.drawChallenge({ teamId: second.id, userId: demoUser.id })).id, challengeCatalog.at(-1).id);
  assert.equal(draws.length, 1, 'random is called once per team');
  const custom = createMockRepository({ challenges: [challengeCatalog[1]], random: () => 0.7 });
  const team = await custom.createTeam({ name: 'C', user: demoUser });
  assert.equal((await custom.drawChallenge({ teamId: team.id, userId: demoUser.id })).id, challengeCatalog[1].id);
  await custom.addDemoMember({ teamId: team.id, userId: demoUser.id });
  await assert.rejects(custom.drawChallenge({ teamId: team.id, userId: demoMembers[0].id }), { message: 'お題を引けるのはリーダーだけです。' });
});

test('assignees must be team members; missing assignees are stored as unassigned', async () => {
  const { repository, team, payload } = await setup();
  const bad = payload.pins.map((pin, index) => ({ ...pin, assigneeId: index === 0 ? 'stranger' : null }));
  await assert.rejects(repository.confirmPlan({ ...payload, pins: bad }), { message: 'ピンの担当者がチームに参加していません。' });
  await repository.addDemoMember({ teamId: team.id, userId: demoUser.id });
  const pins = payload.pins.map((pin, index) => (index === 0 ? { ...pin, assigneeId: demoMembers[0].id } : index === 1 ? { ...pin, assigneeId: demoUser.id } : { ...pin }));
  const game = await repository.confirmPlan({ ...payload, pins });
  assert.deepEqual(game.pins.map(pin => pin.assigneeId), [demoMembers[0].id, demoUser.id, null, null, null]);
});

test('sample members are added in order by the leader only, until none are left', async () => {
  const { repository, team } = await setup();
  let current = team;
  for (const sample of demoMembers) {
    current = await repository.addDemoMember({ teamId: team.id, userId: demoUser.id });
    assert.deepEqual(current.members.at(-1), { ...sample, role: 'member' });
  }
  assert.equal(current.members.length, 1 + demoMembers.length);
  await assert.rejects(repository.addDemoMember({ teamId: team.id, userId: demoUser.id }), { message: '追加できるサンプルメンバーがいません。' });
  await assert.rejects(repository.addDemoMember({ teamId: team.id, userId: demoMembers[0].id }), { message: 'メンバーを追加できるのはリーダーだけです。' });
});
