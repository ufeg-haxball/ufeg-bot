module.exports = Object.freeze({
  enabled: true,
  ticksPerSecond: 60,
  takeTimeoutSeconds: 20,
  takeWarningSeconds: 5,
  trackedPhases: Object.freeze(["match"]),
  ballDiscId: 0,
  field: Object.freeze({
    left: -1400,
    right: 1400,
    top: -750,
    goalTop: -130,
    goalBottom: 130,
    bottom: 750,
  }),
  spots: Object.freeze({
    leftTop: Object.freeze({ x: -1272, y: -180 }),
    leftBottom: Object.freeze({ x: -1272, y: 180 }),
    rightTop: Object.freeze({ x: 1272, y: -180 }),
    rightBottom: Object.freeze({ x: 1272, y: 180 }),
  }),
  areas: Object.freeze({
    left: Object.freeze({ minX: -1530, maxX: -980, minY: -480, maxY: 480 }),
    right: Object.freeze({ minX: 980, maxX: 1530, minY: -480, maxY: 480 }),
  }),
  kickDistance: 4,
  kickMask: 16,
  chargedKick: Object.freeze({
    enabled: true,
    // Only goal kicks with an open charge bar use this range profile.
    // Field progress: own goal = 0, halfway = 0.5, opposite goal = 1.
    // Referans replay'deki 7 kale vuruşu: çıkış hızı temas süresiyle doğrusal artıyor
    // (ct=25 -> 13.8, ct=120 -> 18.6; tavan 20.72). Hedef ilerleme şarj oranına
    // doğrusal bağlı: p = 0.5651 + 0.2678 * r  (r = 0 -> 0.5651, 1 -> 0.8329).
    // r < 0 (bar açılmadan vuruş) aynı doğruyla aşağı uzar: ct=0 -> ~12.5.
    minTargetProgress: 0.5651,
    halfTargetProgress: 0.6990,
    fullTargetProgress: 0.8329,
    // A small bar must not become weaker than the native uncharged kick.
    minSpeedMultiplier: 1.25,
    // Goal-kick cap measured in the replay (two kicks saturated at 20.72).
    maxBallSpeed: 20.72,
    // Serbest vuruş = kale vuruşu aralık hızı x 0.70; normal şarjlı hız alt sınırdır.
    freeKickScale: 0.70,
  }),
  defenderBarrier: Object.freeze({
    enabled: true,
    redSegmentColors: Object.freeze([0x100000, 0x200000, 0x300000]),
    blueSegmentColors: Object.freeze([0x500000, 0x600000, 0x700000]),
    redFlag: 2,
    blueFlag: 4,
    // Sol kale bariyeri c2, sag kale bariyeri c3 ile ayrilir. Boylece gecici
    // oyuncu biti yalnizca aktif kale alanindaki segmentlerle carpisir.
    redGoalDefenderFlag: 1073741824,
    blueGoalDefenderFlag: -2147483648,
  }),
  announcementColor: 0xd7d7d7,
  historyLimit: 32,
});
