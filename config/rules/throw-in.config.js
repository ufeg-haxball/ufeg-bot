module.exports = Object.freeze({
  enabled: true,
  ticksPerSecond: 60,
  takeTimeoutSeconds: 20,
  takeWarningSeconds: 5,
  // Verilen saha olculeri su an ana mac haritasina aittir. Kucuk mac
  // haritasinin sinirlari ayri oldugu icin yanlis tac vermemesi adina burada
  // yalnizca ana mac fazi izlenir.
  trackedPhases: Object.freeze(["match"]),
  ballDiscId: 0,
  field: Object.freeze({
    left: -1400,
    right: 1400,
    top: -750,
    bottom: 750,
  }),
  restartY: Object.freeze({
    top: -792,
    bottom: 792,
  }),
  maxEntryOffsetX: 400,
  ballColors: Object.freeze({
    default: 0xffffff,
    red: 0xcc0033,
    blue: 0x3333cc,
  }),
  announcementColor: 0xd7d7d7,
  defenderBarrier: Object.freeze({
    enabled: true,
    topSegmentColor: 0x000001,
    bottomSegmentColor: 0x000002,
    topY: -590,
    bottomY: 590,
    // node-haxball CollisionFlags: red=2, blue=4, c0=2^28.
    // Segmentler harita yuklenirken iki takim grubuna hazirlanir; tac aninda
    // yalnizca savunan oyuncuya c0 eklenerek ilgili bariyer etkinlesir.
    redFlag: 2,
    blueFlag: 4,
    c0Flag: 268435456,
  }),
  kickDistance: 4,
  positionTolerance: 0.01,
  historyLimit: 32,
});
