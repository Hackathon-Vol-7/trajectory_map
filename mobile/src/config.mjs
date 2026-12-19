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
  locationName: '代々木公園',
  symbol: '★',
  shape: 'star',
  pinCount: 5,
  targetMeters: 1000,
  initialRegion: { latitude: 35.6735, longitude: 139.6935, latitudeDelta: 0.006, longitudeDelta: 0.006 },
  initialPins: [
    { id: 'star-1', latitude: 35.674446, longitude: 139.693685 },
    { id: 'star-2', latitude: 35.673178, longitude: 139.694068 },
    { id: 'star-3', latitude: 35.673575, longitude: 139.692023 },
    { id: 'star-4', latitude: 35.673611, longitude: 139.694998 },
    { id: 'star-5', latitude: 35.672510, longitude: 139.692567 },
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

export const mapConfig = Object.freeze({
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  minZoom: 3, maxZoom: 19, initialZoom: 17,
  routeUrl: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/',
  routeTimeoutMs: 15000, requestIntervalMs: 1100,
  initialSnapMeters: 100, subsequentSnapMeters: 5,
});

// Port of api/internal/scoring DefaultConfig (docs/spec/services/scoring.md 4章). Provisional values.
export const scoringConfig = Object.freeze({
  logicVersion: 'v1',
  anglePenaltyPerDeg: 2,
  sidePenaltyPerRatio: 100,
  distancePenaltyRatio: 1,
  shapeMaxPoints: 70,
  distanceMaxPoints: 30,
  minSideLengthMeters: 1,
});
