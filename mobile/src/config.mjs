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

export const demoUser = { id: 'preview-user', name: 'あなた', color: 'mint' };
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
  // Road-following shape outlines kept per pin layout (docs/spec/services/walking-route.md).
  outlineCacheSize: 20,
  initialSnapMeters: 100, subsequentSnapMeters: 5,
  controls: Object.freeze({ size: 44, gap: 12, attributionHeight: 38 }),
});

// Initial pin placement tries these variants of the ideal shape and keeps the best-scoring one after road snapping.
export const placementConfig = Object.freeze({ scales: Object.freeze([1, 1.1]), rotationsDeg: Object.freeze([0, -10, 10, -20, 20]) });

// Port of api/internal/scoring DefaultConfig (docs/spec/services/scoring.md 4章). Provisional values.
export const scoringConfig = Object.freeze({
  logicVersion: 'v1',
  anglePenaltyPerDeg: 2,
  sidePenaltyPerRatio: 100,
  distancePenaltyRatio: 1,
  // Preview-only road fit (docs/spec/services/scoring.md 4.3): points lost per 1% of detour.
  detourPenaltyRatio: 1,
  shapeMaxPoints: 70,
  distanceMaxPoints: 30,
  minSideLengthMeters: 1,
});

// Preview challenge catalog (docs/spec/services/challenge-catalog.md). pinCount comes from scoring shapeSpecs.
const previewPeriod = { startsOn: '2026-12-15', endsOn: '2026-12-31' };
export const challengeCatalog = Object.freeze([
  { id: 'ch-triangle', shape: 'triangle', name: '三角形を描こう', symbol: '▲', difficulty: 'かんたん', ...previewPeriod },
  { id: 'ch-square', shape: 'square', name: '四角形を描こう', symbol: '■', difficulty: 'かんたん', ...previewPeriod },
  { id: 'ch-rectangle', shape: 'rectangle', name: '長方形を描こう', symbol: '▬', difficulty: 'ふつう', ...previewPeriod },
  { id: 'ch-rhombus', shape: 'rhombus', name: 'ひし形を描こう', symbol: '◆', difficulty: 'ふつう', ...previewPeriod },
  { id: 'ch-pentagon', shape: 'pentagon', name: '五角形を描こう', symbol: '⬟', difficulty: 'ふつう', ...previewPeriod },
  { id: 'ch-hexagon', shape: 'hexagon', name: '六角形を描こう', symbol: '⬢', difficulty: 'むずかしい', ...previewPeriod },
  { id: 'ch-star', shape: 'star', name: '星を描こう', symbol: '★', difficulty: 'むずかしい', ...previewPeriod },
].map(entry => Object.freeze(entry)));

export const challengeConfig = Object.freeze({
  areaName: '代々木公園',
  center: Object.freeze({ latitude: 35.6735, longitude: 139.6935 }),
  distanceOptions: Object.freeze([1000, 2000, 3000]),
  defaultDistance: 1000,
  regionPadding: 1.6,
  minRegionDelta: 0.004,
});

// Preview-only teammates that the leader can add from the team room (addDemoMember).
export const demoMembers = Object.freeze([
  Object.freeze({ id: 'sample-yui', name: 'ユイ', color: 'peach' }),
  Object.freeze({ id: 'sample-riku', name: 'リク', color: 'yellow' }),
  Object.freeze({ id: 'sample-mina', name: 'ミナ', color: 'lavender' }),
]);
