import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockRepository } from '../src/repositories/mockRepository.mjs';
import { demoChallenge, demoUser } from '../src/config.mjs';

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
});
