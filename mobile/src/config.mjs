// Preview defaults. Replace with the agreed API rules when integrating.
export const rules = Object.freeze({
  teamNameMin: 1,
  teamNameMax: 24,
  inviteLength: 6,
  arrivalRadiusMeters: 50,
  maxAccuracyMeters: 50,
  maxPositionAgeMs: 30_000,
  allowedClockSkewMs: 5_000,
  locationTimeoutMs: 15_000,
  pollIntervalMs: 5_000,
  arrivalClockMs: 1_000,
  inviteDebounceMs: 300,
  undoLimit: 30,
});

export const demoUser = { id: 'preview-user', name: 'すなお', color: 'mint' };
export const demoChallenge = {
  id: 'preview-star',
  name: '星を描こう',
  symbol: '★',
  pinCount: 5,
  targetMeters: 3000,
  initialRegion: { latitude: 35.6812, longitude: 139.7671, latitudeDelta: 0.016, longitudeDelta: 0.016 },
  initialPins: [
    { id: 'star-1', latitude: 35.68404, longitude: 139.7671 },
    { id: 'star-2', latitude: 35.6789, longitude: 139.76916 },
    { id: 'star-3', latitude: 35.68208, longitude: 139.76376 },
    { id: 'star-4', latitude: 35.68208, longitude: 139.77044 },
    { id: 'star-5', latitude: 35.6789, longitude: 139.76504 },
  ],
};

export const demoTeams = [{
  id: 'preview-team', name: 'よりみち部', inviteCode: 'K7PX42',
  members: [
    { id: 'host', name: 'ユイ', color: 'peach', role: 'leader' },
    { id: 'riku', name: 'リク', color: 'yellow', role: 'member' },
    { id: 'mina', name: 'ミナ', color: 'lavender', role: 'member' },
  ],
}];

export const simulationConfig = Object.freeze({
  baseSpeed: 1.4, speeds: [20, 100, 400], initialSpeed: 100,
  tickMs: 100, accuracy: 8, startOffset: 0.001,
});
