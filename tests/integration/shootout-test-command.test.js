const test = require('node:test');
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');
const { ADMIN_AUTHS } = require('../../config/room/admins.config');

async function fixture(t, count = 2) {
  const f = createFullFlowRoom({ shootoutConfig: { initialAttempts: 1 } });
  t.after(() => f.close());
  await f.boot(count);
  f.room.getPlayer(1).auth = ADMIN_AUTHS[0];
  return f;
}

test('owner can start a real shootout with !4, exit, and restart using !test seri', async t => {
  const f = await fixture(t);
  for (const command of ['!4', '!test seri']) {
    f.chat(1, command);
    await f.advance(1001); await f.advance(1001); await f.steps(1);
    assert.equal(f.flow.state.phase, 'shootout');
    assert.equal(f.flow.state.testMode.phase, 'shootout');
    assert.equal(f.config.shootoutSystem.isActive(), true);
    assert.equal(f.config.shootoutSystem.state.current.teamId, 1);
    assert.equal(f.room.getPlayer(1).disc.pos.x, -90);
    f.config.shootoutSystem.handleTeamGoal(1);
    await f.advance(2001); await f.advance(1001); await f.steps(1);
    assert.equal(f.config.shootoutSystem.state.current.teamId, 2);
    f.chat(1, '!test kapat');
    await f.advance(1001);
    assert.equal(f.config.shootoutSystem.isActive(), false);
    assert.equal(f.flow.state.testMode, null);
    await f.advance(10000);
    assert.notEqual(f.flow.state.phase, 'shootout');
  }
  assert.deepEqual(f.errors, []);
});

test('shootout test needs two registered players and rejects non-owner admins', async t => {
  const f = await fixture(t, 1);
  f.chat(1, '!4'); await f.advance(1001);
  assert.equal(f.config.shootoutSystem.isActive(), false);
  await f.join(2);
  f.room.setPlayerAdmin(2, true);
  f.chat(2, '!4'); await f.advance(1001);
  assert.equal(f.config.shootoutSystem.isActive(), false);
});

test('a completed test series does not change the winning streak', async t => {
  const f = await fixture(t);
  f.chat(1, '!4'); await f.advance(1001); await f.advance(1001);
  f.config.shootoutSystem.handleTeamGoal(1);
  await f.advance(2001); await f.advance(1001);
  f.config.shootoutSystem.handleTeamGoal(1);
  await f.advance(2001); await f.advance(1001);
  assert.equal(f.config.shootoutSystem.isActive(), false);
  await f.advance(5001); await f.advance(1001);
  assert.equal(f.flow.state.testMode, null);
  assert.equal(f.flow.state.winStreak.count, 0);
  assert.deepEqual(f.errors, []);
});

test('leaving as test owner cancels the shootout and its pending timers', async t => {
  const f = await fixture(t);
  f.chat(1, '!4'); await f.advance(1001); await f.advance(1001);
  f.sandbox.playerLeave(1);
  await f.advance(1001); await f.advance(10000);
  assert.equal(f.config.shootoutSystem.isActive(), false);
  assert.equal(f.flow.state.testMode, null);
  assert.notEqual(f.flow.state.phase, 'shootout');
  assert.deepEqual(f.errors, []);
});
