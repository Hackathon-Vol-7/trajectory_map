import { challengeCatalog, demoMembers as defaultDemoMembers, demoTeams, rules as defaultRules, scoringConfig } from '../config.mjs';
import { arrivalState, nameError, normalizeCode, planError, validCode } from '../domain.mjs';
import { roadAccuracy, scoreShape } from '../scoring.mjs';

const copy = value => JSON.parse(JSON.stringify(value));

export function createMockRepository({ rules = defaultRules, now = Date.now, seedTeams = demoTeams, challenges = challengeCatalog, demoMembers = defaultDemoMembers, random = () => Math.random() } = {}) {
  const teams = new Map(seedTeams.map(team => [team.id, copy(team)]));
  const games = new Map();
  // Private like a server table: gameId -> Map(pinId -> arrival coordinate). Never copied into Game.
  const arrivals = new Map();
  const draws = new Map(); // teamId -> drawn ChallengeSummary; fixed once drawn
  let sequence = 0;
  const makeId = prefix => `${prefix}-${now()}-${++sequence}`;
  const teamById = id => {
    const team = teams.get(id);
    if (!team) throw new Error('チームが見つかりません。');
    return team;
  };
  const gameById = id => {
    const game = games.get(id);
    if (!game) throw new Error('ゲームが見つかりません。');
    return game;
  };
  const memberOf = (team, id) => {
    const member = team.members.find(item => item.id === id);
    if (!member) throw new Error('このチームへの参加が必要です。');
    return member;
  };
  const teamByCode = input => {
    const code = normalizeCode(input);
    if (!validCode(code, rules)) throw new Error('招待コードは英数字6文字で入力してください。');
    const team = [...teams.values()].find(item => item.inviteCode === code);
    if (!team) throw new Error('招待コードが見つかりません。コードや有効期限を確認してください。');
    return team;
  };

  return {
    async createTeam({ name, user }) {
      const error = nameError(name, rules);
      if (error) throw new Error(error);
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code;
      do {
        code = Array.from({ length: rules.inviteLength }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
      } while ([...teams.values()].some(team => team.inviteCode === code));
      const team = { id: makeId('team'), name: name.trim(), inviteCode: code, members: [{ ...user, role: 'leader' }] };
      teams.set(team.id, team);
      return copy(team);
    },
    async previewInvite(code) { return copy(teamByCode(code)); },
    async joinTeam({ code, user }) {
      const team = teamByCode(code);
      if (!team.members.some(member => member.id === user.id)) team.members.push({ ...user, role: 'member' });
      return copy(team);
    },
    async addDemoMember({ teamId, userId }) {
      const team = teamById(teamId);
      if (memberOf(team, userId).role !== 'leader') throw new Error('メンバーを追加できるのはリーダーだけです。');
      const next = demoMembers.find(sample => !team.members.some(member => member.id === sample.id));
      if (!next) throw new Error('追加できるサンプルメンバーがいません。');
      team.members.push({ ...copy(next), role: 'member' });
      return copy(team);
    },
    async drawChallenge({ teamId, userId }) {
      const team = teamById(teamId);
      if (memberOf(team, userId).role !== 'leader') throw new Error('お題を引けるのはリーダーだけです。');
      if (!draws.has(teamId)) draws.set(teamId, challenges[Math.floor(random() * challenges.length)]);
      return copy(draws.get(teamId));
    },
    async getTeam(id) { return copy(teamById(id)); },
    async getGameForTeam(teamId) {
      teamById(teamId);
      return copy([...games.values()].find(game => game.teamId === teamId) ?? null);
    },
    async confirmPlan({ teamId, userId, challenge, pins, detourRatios }) {
      const member = memberOf(teamById(teamId), userId);
      if (member.role !== 'leader') throw new Error('計画を確定できるのはリーダーだけです。');
      const existing = [...games.values()].find(game => game.teamId === teamId);
      if (existing) return copy(existing);
      const error = planError(pins, challenge);
      if (error) throw new Error(error);
      const team = teamById(teamId);
      if (pins.some(pin => pin.assigneeId != null && !team.members.some(item => item.id === pin.assigneeId))) {
        throw new Error('ピンの担当者がチームに参加していません。');
      }
      const stored = pins.map(pin => ({ ...copy(pin), assigneeId: pin.assigneeId ?? null }));
      const game = { id: makeId('game'), teamId, challenge: copy(challenge), pins: stored, status: 'active', checkedPinIds: [], checkedBy: {},
        detourRatios: roadAccuracy(detourRatios, stored.length) === null ? null : [...detourRatios] };
      games.set(game.id, game);
      return copy(game);
    },
    async getGame(id) { return copy(gameById(id)); },
    async checkIn({ gameId, userId, pinId, position }) {
      const game = gameById(gameId);
      memberOf(teamById(game.teamId), userId);
      const pin = game.pins.find(item => item.id === pinId);
      if (!pin) throw new Error('対象のピンが見つかりません。');
      if (game.checkedPinIds.includes(pinId)) return copy(game);
      if (game.status !== 'active') throw new Error('チェックインできる状態ではありません。');
      const state = arrivalState(pin, position, rules, now());
      if (!state.eligible) throw new Error(state.reason);
      game.checkedPinIds.push(pinId);
      game.checkedBy[pinId] = userId;
      if (!arrivals.has(game.id)) arrivals.set(game.id, new Map());
      arrivals.get(game.id).set(pinId, { latitude: position.latitude, longitude: position.longitude });
      if (game.checkedPinIds.length === game.pins.length) game.status = 'completed';
      return copy(game);
    },
    async getScore(gameId) {
      const game = gameById(gameId);
      if (game.status !== 'completed') throw new Error('まだ全ピンに到達していません。');
      const reached = arrivals.get(game.id);
      const points = game.pins.map(pin => reached.get(pin.id));
      const score = scoreShape({ shape: game.challenge.shape, points, targetMeters: game.challenge.targetMeters, detourRatios: game.detourRatios }, scoringConfig);
      return { gameId: game.id, logicVersion: scoringConfig.logicVersion, ...score };
    },
  };
}
