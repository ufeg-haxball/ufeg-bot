// Historical scripted maps; production stadiums use native map-managed scoring.
require('../fixtures/legacy-shootout.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const API = require('node-haxball')();
const { normalizeStadiumText } = require('../../src/room/maps/stadium-loader');
const { createPenaltyCountdownBarSystem, findCountdownBar } =
  require('../../src/football/ball/penalty-countdown-bar.system');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');

test('both legacy scripted shootout maps exhaust the red bar and expire an unused attempt together at ten seconds', async t => {
  const f = createFullFlowRoom({ matchClockConfig: { durationSeconds: 1 } });
  t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff(); await f.steps(65); await f.advance(1001);
  const shootout = f.config.shootoutSystem;
  assert.equal(shootout.settings.attemptSeconds, 10);
  for (const teamId of [1, 2]) {
    assert.equal(shootout.state.current.teamId, teamId);
    const ids = findCountdownBar(f.room.stadium);
    const fillX = () => f.room.getDisc(ids[2]).pos.x;
    assert.equal(fillX(), 255);
    await f.steps(300);
    assert.equal(shootout.state.current.elapsedTicks, 300);
    assert.ok(Math.abs(fillX() - 145) < 0.001);
    assert.equal(shootout.state.current.status, 'playing');
    await f.steps(299);
    assert.equal(shootout.state.current.status, 'playing', '9.98 seconds is not a timeout');
    assert.ok(fillX() > 35);
    await f.steps(1);
    assert.equal(fillX(), 35);
    assert.equal(shootout.state.history.at(-1).reason, 'timeout');
    assert.equal(shootout.state.history.at(-1).elapsedTicks, 600);
    if (teamId === 1) {
      await f.steps(50); // Let the helper produce the native miss score.
      assert.equal(shootout.state.status, 'between');
      await f.advance(2001); await f.advance(1001);
    }
  }
  assert.deepEqual(f.errors, []);
});

for (const side of ['red', 'blue']) {
  test(side + ' penalty bar shrinks right to left in ten seconds without collisions', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../fixtures/maps/penalty-legacy/' + side + '.hbs'), 'utf8');
    const stadium = API.Utils.parseStadium(normalizeStadiumText(source));
    const ids = findCountdownBar(stadium);
    assert.equal(ids.length, 3);
    const sandbox = API.Room.sandbox({}, { requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
    sandbox.setSimulationSpeed(0);
    sandbox.setCurrentStadium(stadium, 0);
    sandbox.startGame(0);
    let clock = 0;
    let callback;
    const room = {
      get stadium() { return sandbox.state.stadium; },
      setDiscProperties(id, properties) { sandbox.setDiscProperties(id, 0, properties, 0); },
    };
    const system = createPenaltyCountdownBarSystem({
      getRoom: () => room, now: () => clock,
      scheduleTimeout(fn) { callback = fn; return 1; },
      cancelTimeout() { callback = null; },
    });
    const pos = id => sandbox.gameState.physicsState.discs[id].pos;
    try {
      system.start();
      assert.equal(pos(ids[2]).x, 255);
      clock = 5000; callback();
      assert.equal(pos(ids[2]).x, 145);
      assert.equal(pos(ids[0]).x, 35);
      assert.equal(pos(ids[1]).x, 255);
      clock = 10000; callback();
      assert.equal(pos(ids[2]).x, 35);
      for (const id of ids) {
        assert.equal(pos(id).y, 230);
        assert.equal(stadium.discs[id].cMask, 0);
        assert.equal(stadium.discs[id].cGroup, 0);
      }
      // Full kickoff reset must restore elapsed progress instead of refilling.
      system.redraw();
      assert.equal(pos(ids[2]).x, 35);
      system.start();
      assert.equal(pos(ids[2]).x, 255);
      system.stop();
      assert.equal(callback, null);
    } finally { system.stop(); sandbox.destroy(); }
  });
}
