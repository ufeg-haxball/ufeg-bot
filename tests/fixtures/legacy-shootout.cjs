// Isolated node:test processes retain coverage of the previous scripted maps.
// New production maps/defaults are tested in shootout-map-scoring.test.js.
const path = require('node:path');
const configPath = require.resolve('../../config/rules/shootout.config');
const defaults = require(configPath);
require.cache[configPath].exports = { ...defaults, mapManaged: false,
  ballDiscId: 1, goalLineX: 428.3 };
const loader = require('../../src/room/maps/stadium-loader');
const { configurePenaltyChargeBarStadium } = require('../../src/football/ball/penalty-curve.system');
loader.loadPenaltyStadium = (Utils, side = 'red') => {
  if (!['red', 'blue'].includes(side)) throw new Error('Invalid legacy penalty side');
  return configurePenaltyChargeBarStadium(loader.loadStadiumFromFile(Utils,
    path.join(__dirname, 'maps', 'penalty-legacy', `${side}.hbs`)));
};
