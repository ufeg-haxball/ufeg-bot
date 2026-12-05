module.exports = Object.freeze({
  enabled: true,
  trackedPhases: Object.freeze(["match"]),
  ballDiscId: 0,
  ticksPerSecond: 60,
  takeTimeoutSeconds: 20,
  takeWarningSeconds: 5,
  // Goal-line separation is 2800 map units, representing a 105-metre pitch.
  pitchLengthMetres: 105,
  kickDistance: 4,
  kickMask: 16,
  // Nearly infinite mass without zero/zero collision division between wall players.
  lockedInvMass: 0.00000001,
  defensiveReset: Object.freeze({ enabled: true, seconds: 0.75,
    ticksPerSecond: 60, keeperInset: 25, defenderInset: 160, defenderSpacing: 180 }),
  penaltyAreas: Object.freeze({
    left: Object.freeze({ minX: -1530, maxX: -980, minY: -480, maxY: 480 }),
    right: Object.freeze({ minX: 980, maxX: 1530, minY: -480, maxY: 480 }),
  }),
  goalLines: Object.freeze({
    left: Object.freeze({ x: -1400, minY: -130, maxY: 130 }),
    right: Object.freeze({ x: 1400, minY: -130, maxY: 130 }),
  }),
  exclusionArea: Object.freeze({
    radius: 250,
    exclusiveDistance: 300,
    wallGap: 50,
    hiddenPosition: Object.freeze({ x: 0, y: -2000 }),
    // Haritada kullanilmayan free18, serbest vurus alanina giremeyecek
    // oyunculara gecici olarak eklenir.
    blockedFlag: 33554432,
    redFlag: 2,
    blueFlag: 4,
    markerColor: 0x000004,
  }),
  wall: Object.freeze({
    firstBand: 100,
    secondBand: 200,
    thirdBand: 300,
    firstCount: 4,
    secondCount: 3,
    thirdCount: 2,
    spacingPadding: 0,
  }),
  announcementColor: 0xd7d7d7,
  historyLimit: 32,
});
