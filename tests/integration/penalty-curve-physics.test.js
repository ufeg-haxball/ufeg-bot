// Historical scripted release/curve coverage; current maps own their shot physics.
require('../fixtures/legacy-shootout.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');
const { findPenaltyChargeBar } = require('../../src/football/ball/penalty-curve.system');
const { findCountdownBar } = require('../../src/football/ball/penalty-countdown-bar.system');
const curveConfig = require('../../config/rules/ball-curve.config');

function assertHiddenBar(f, bar) {
  // In-match bars use the configured pre-roll park; shootout bars retain
  // their separate park. Both must remain collapsed at their stadium origin.
  const origin = f.room.stadium.discs[bar.startDiscId].pos;
  for (let offset = 0; offset < 3; offset++) {
    const disc = f.room.getDisc(bar.startDiscId + offset);
    assert.deepEqual({ ...disc.pos }, { ...origin }, 'penalty charge discs stay collapsed at their stadium origin');
    assert.deepEqual({ ...disc.speed }, { x: 0, y: 0 });
    assert.deepEqual({ ...disc.gravity }, { x: 0, y: 0 });
  }
}

async function prepare(t, shootout, teamId, options = {}) {
  const f = createFullFlowRoom({ ...options,
    matchClockConfig: { durationSeconds: shootout ? 1 : 420 } });
  t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff();
  let taker, keeper, x, direction, ballId;
  if (shootout) {
    await f.steps(65); await f.advance(1001);
    const sh = f.config.shootoutSystem;
    if (teamId === 2) {
      sh.handleTeamGoal(2, 0, {}, 1);
      await f.advance(2001); await f.advance(1001);
    }
    assert.equal(sh.state.current.teamId, teamId);
    taker = sh.state.current.taker.playerId; keeper = sh.state.current.keeper.playerId;
    x = 140; direction = 1; ballId = 1;
    await f.steps(8);
  } else {
    taker = f.room.players.find(p => p.team.id === teamId).id;
    assert.ok(f.config.penaltySystem.awardPenalty({ teamId, victimId: taker, foulId: 'curve-test' }));
    await f.steps(301);
    const restart = f.config.penaltySystem.state.restart;
    x = restart.layout.ball.x; direction = teamId === 1 ? 1 : -1; ballId = 0;
    keeper = restart.keeperId;
  }
  f.room.setPlayerDiscProperties(keeper, { x: shootout ? 420 : direction * 1390,
    y: 300, xspeed: 0, yspeed: 0 });
  f.room.setDiscProperties(ballId, { x, y: 0, xspeed: 0, yspeed: 0 });
  return { ...f, taker, direction, ballId, x, shootout };
}

async function firstContact(f) {
  f.room.setPlayerDiscProperties(f.taker, { x: f.x - f.direction * 22,
    y: 0, xspeed: f.direction * 0.2, yspeed: 0 });
  await f.steps(1);
  const state = f.config.penaltyCurveSystem.getState();
  assert.ok(state.players.get(f.taker)?.contactTicks > 0, 'first touch arms curve immediately');
  const bar = findPenaltyChargeBar(f.room.stadium);
  assert.ok(bar, 'player bar has its own valid discs');
  assertHiddenBar(f, bar);
  if (f.shootout) {
    const countdown = findCountdownBar(f.room.stadium);
    assert.notEqual(countdown[0], bar.startDiscId);
    assert.equal(f.room.getDisc(countdown[0]).pos.x, 35);
    assert.equal(f.room.getDisc(countdown[1]).pos.x, 255);
  }
  return bar;
}

async function turn(f) {
  // Two brief contact frames, far shorter than normal 0.65-second charge.
  for (const amount of [0.3, 0.7]) {
    const ball = f.room.getDisc(f.ballId);
    const angle = (f.direction === 1 ? Math.PI : 0) + amount;
    f.room.setDiscProperties(f.ballId, { xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(f.taker, {
      x: ball.pos.x + Math.cos(angle) * 25, y: ball.pos.y + Math.sin(angle) * 25,
      xspeed: -Math.sin(angle) * 0.5, yspeed: Math.cos(angle) * 0.5,
    });
    await f.steps(1);
  }
}

for (const shootout of [false, true]) for (const teamId of [1, 2]) {
  const label = `${shootout ? 'shootout' : 'in-match'} team ${teamId}`;
  test(`${label}: direct native kick stays straight`, async t => {
    const f = await prepare(t, shootout, teamId);
    f.room.setPlayerDiscProperties(f.taker, { x: f.x - f.direction * 24,
      y: 0, xspeed: 0, yspeed: 0 });
    f.input(f.taker, 16); await f.steps(1); f.input(f.taker, 0);
    assert.ok(Math.abs(f.room.getDisc(f.ballId).speed.x) > 6);
    assert.equal(f.config.penaltyCurveSystem.getState().activeSpin, null);
    assert.deepEqual({ ...f.room.getDisc(f.ballId).gravity }, { x: 0, y: 0 });
    assert.deepEqual(f.errors, []);
  });

  for (const automatic of [false, true]) test(`${label}: hidden bar and instant mild curve on ${automatic ? 'automatic' : 'manual'} release`, async t => {
    const releases = [];
    const f = await prepare(t, shootout, teamId, {
      onPenaltyShotReleased: event => releases.push(event), onShootoutKick: event => releases.push(event),
    });
    const bar = await firstContact(f);
    await turn(f);
    const ball = f.room.getDisc(f.ballId);
    if (automatic) {
      f.room.setDiscProperties(f.ballId, { x: f.x + f.direction * 11,
        y: 0, xspeed: f.direction * 0.2, yspeed: 0 });
      f.room.setPlayerDiscProperties(f.taker, { x: f.x + f.direction * 11 - f.direction * 25,
        y: -f.direction * 5, xspeed: 0, yspeed: 0 });
    } else f.input(f.taker, 16);
    await f.steps(1); f.input(f.taker, 0);
    assert.equal(releases.length, 1);
    assert.equal(releases[0].automatic, automatic);
    if (automatic) assert.equal(releases[0].dribbledDistance, 10);
    const state = f.config.penaltyCurveSystem.getState();
    assert.ok(state.activeSpin, 'turn gets curve before the normal minimum contact time');
    assert.ok(state.activeSpin.magnitude > 0);
    assert.ok(state.activeSpin.magnitude <= curveConfig.spin.maxGravity * 0.35);
    assert.ok(Math.abs(Math.hypot(ball.speed.x, ball.speed.y) - releases[0].speed) < 0.1,
      'ordinary charged kick must not multiply the penalty speed again');
    assertHiddenBar(f, bar);
    f.room.setPlayerDiscProperties(f.taker, { x: 0, y: 400, xspeed: 0, yspeed: 0 });
    await f.steps(12);
    assert.ok(Math.hypot(ball.gravity.x, ball.gravity.y) > 0, 'curve advances in actual native flight');
    f.config.penaltyCurveSystem.resetAll(); await f.settle();
    assert.deepEqual({ ...ball.gravity }, { x: 0, y: 0 });
    assert.deepEqual(f.errors, []);
  });
}

test('penalty curve: pause freezes charge; reset and another player touch invalidate it', async t => {
  const f = await prepare(t, true, 1);
  const bar = await firstContact(f);
  const curve = f.config.penaltyCurveSystem;
  const ticks = curve.getState().players.get(f.taker).contactTicks;
  curve.handleGamePauseChange(true);
  for (let i = 0; i < 20; i++) curve.handleGameTick();
  assert.equal(curve.getState().players.get(f.taker).contactTicks, ticks);
  curve.handleGamePauseChange(false);
  curve.handleCollisionDiscVsDisc(f.ballId, null, 99, 999);
  assert.equal(curve.handleShotApplied({ playerId: f.taker }), null);
  await f.settle();
  assertHiddenBar(f, bar);
  curve.resetAll();
  assert.equal(curve.handleShotApplied({ playerId: f.taker }), null);
  assert.equal(curve.getState().activeSpin, null);
});

test('disabling penalty curve keeps its first contact uncharged', async t => {
  const f = await prepare(t, true, 1, { penaltyShotConfig: { curve: { enabled: false } } });
  f.room.setPlayerDiscProperties(f.taker, { x: f.x - 22, y: 0, xspeed: 0.2, yspeed: 0 });
  await f.steps(1);
  assert.equal(f.config.shootoutSystem.state.current.touched, true);
  assert.equal(f.config.penaltyCurveSystem.getState().players.size, 0);
  const bar = findPenaltyChargeBar(f.room.stadium);
  assertHiddenBar(f, bar);
});
