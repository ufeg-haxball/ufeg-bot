const formation231 = require("../formations/2-3-1");

module.exports = Object.freeze({
  enabled: true,
  defaultFormation: formation231.id,
  formations: Object.freeze({
    [formation231.id]: formation231,
  }),
  kickMask: 16,
  c1Flag: 536870912,
  lockedInvMass: 0.00000001,
  lockedPositionTolerance: 0.5,
  intersectionTolerance: 0.25,
  positionTolerance: 0.01,
  selectionSeconds: 15,
  // Warn when this many seconds remain, not this many seconds after selection opens.
  selectionWarningSeconds: 10,
  hiddenOrigin: Object.freeze({ x: 10000, y: 10000 }),
  hiddenSpacing: 40,
});
