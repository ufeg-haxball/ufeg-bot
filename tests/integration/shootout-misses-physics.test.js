// Historical scripted maps; production stadiums use native map-managed scoring.
require('../fixtures/legacy-shootout.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const API = require('node-haxball')();
const { createShootoutSystem } = require('../../src/football/rules/shootout.system');
const { createNativeGoalEventSystem } = require('../../src/room/native-goal-event');
const { loadPenaltyStadium } = require('../../src/room/maps/stadium-loader');

function fixture(t, teamId = 1) {
  let system, goals;
  const nativeGoals = [], results = [], timers = [], messages = [];
  const sandbox = API.Room.sandbox({
    onGameTick() { system.handleGameTick(); goals.observe(); },
    onTeamGoal(...args) {
      args = goals.normalize(args); nativeGoals.push(args);
      system.handleTeamGoal(...args);
    },
    onCollisionDiscVsDisc(...args) { system.handleCollisionDiscVsDisc(...args); },
    onPlayerBallKick(id) { system.handlePlayerBallKick(id); },
  }, { requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
  sandbox.setSimulationSpeed(0);
  for (const id of [1, 2]) sandbox.playerJoin(id, `P${id}`, 'tr', null, 'local', `auth-${id}`);
  const room = {
    get players() { return sandbox.state.players; },
    get stadium() { return sandbox.state.stadium; },
    get gameState() { return sandbox.gameState; },
    getPlayer: id => sandbox.state.getPlayer(id),
    getDisc: id => sandbox.gameState?.physicsState.discs[id],
    setDiscProperties: (id, properties) => sandbox.setDiscProperties(id, 0, properties, 0),
    setPlayerDiscProperties: (id, properties) => sandbox.setDiscProperties(id, 1, properties, 0),
    setPlayerTeam: (id, team) => sandbox.setPlayerTeam(id, team, 0),
    setCurrentStadium: stadium => sandbox.setCurrentStadium(stadium, 0),
    startGame: () => sandbox.startGame(0), stopGame: () => sandbox.stopGame(0),
    setScoreLimit: value => sandbox.setScoreLimit(value, 0),
    setTimeLimit: value => sandbox.setTimeLimit(value, 0),
    sendAnnouncement: (...args) => messages.push(args),
  };
  system = createShootoutSystem({ getRoom: () => room,
    getSession: id => ({ language: id === 1 ? 'tr' : 'en' }),
    loadStadium: type => loadPenaltyStadium(API.Utils, type === 'penalty_red' ? 'red' : 'blue'),
    config: { startDelayMs: 0, mapTransitionMs: 0, betweenAttemptsMs: 1 },
    scheduleTimeout(callback, delay) { const timer = { callback, delay }; timers.push(timer); return timer; },
    cancelTimeout() {}, onResult: result => results.push(result),
  });
  goals = createNativeGoalEventSystem({ getRoom: () => room });
  system.start([{ playerId: 1, name: 'Red', teamId: 1, role: 'forward' },
    { playerId: 2, name: 'Blue', teamId: 2, role: 'goalkeeper' }]);
  if (teamId === 2) {
    system.handleTeamGoal(2, 0, {}, 1); // Finish red's preceding turn as a miss.
    timers.at(-1).callback();
    results.length = 0;
  }
  sandbox.gameState.state = 1;
  t.after(() => { system.finalize(); sandbox.destroy(); });
  const steps = count => { for (let i = 0; i < count; i++) sandbox.runSteps(1); };
  function arm() {
    room.setPlayerDiscProperties(teamId, { x: 115, y: 0, xspeed: 0, yspeed: 0 });
    room.setDiscProperties(1, { x: 140, y: 0, xspeed: 0, yspeed: 0 });
    assert.equal(system.handlePlayerBallKick(teamId), true);
  }
  return { system, room, sandbox, steps, arm, results, nativeGoals, timers, messages };
}

for (const teamId of [1, 2]) test(`team ${teamId} microscopic native contact cannot strand the shootout`, t => {
  const f = fixture(t, teamId);
  f.messages.length = 0;
  f.steps(7);
  f.room.setPlayerDiscProperties(teamId, { x: 117.24, y: 0, xspeed: 0.0001, yspeed: 0 });
  f.steps(1);
  assert.equal(f.system.state.current.touched, true);
  f.room.setPlayerDiscProperties(teamId, { x: 100, y: 0, xspeed: 0, yspeed: 0 });
  f.steps(592);
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0].reason, 'timeout');
  assert.equal(f.results[0].scored, false);
  assert.deepEqual(f.messages, []);
  f.steps(45);
  assert.equal(f.nativeGoals.length, 1);
  assert.equal(f.system.state.status, 'between');
});

for (const teamId of [1, 2]) for (const manual of [false, true]) {
  test(`team ${teamId} native short dribble can score with ${manual ? 'a boosted kick' : 'no kick input'}`, t => {
    const f = fixture(t, teamId);
    f.room.setPlayerDiscProperties(3 - teamId, { x: 420, y: 300 });
    f.steps(7);
    f.room.setPlayerDiscProperties(teamId, { x: 120, y: 0, xspeed: 0.2, yspeed: 0 });
    f.steps(1);
    assert.equal(f.system.state.current.touched, true);
    assert.equal(f.system.state.current.kicked, false);
    assert.equal(f.results.length, 0);
    f.room.setDiscProperties(1, { x: manual ? 145 : 151, y: 0, xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(teamId, { x: manual ? 121 : 129, y: 0, xspeed: 0, yspeed: 0 });
    if (manual) f.sandbox.playerInput(16, teamId);
    f.steps(1);
    assert.equal(f.system.state.current.kicked, true);
    assert.ok(f.room.getDisc(1).speed.x > (manual ? 7.0 : 6.5));
    if (manual) assert.ok(f.room.getDisc(1).speed.x < 7.6, 'reduced dribble boost replaces the old 30% power');
    if (!manual) assert.ok(Math.abs(f.system.state.current.launchPosition.x - 150) < 1e-6);
    assert.equal(f.room.getDisc(1).invMass, 1.5);
    for (let i = 0; i < 200 && !f.results.length; i++) f.steps(1);
    assert.equal(f.results.length, 1);
    assert.equal(f.results[0].scored, true);
    const panels = f.messages.filter(([text]) => /^⚽ (?:GOL|GOAL) ·/u.test(text));
    assert.equal(panels.length, 2, 'each viewer receives exactly one goal panel');
    for (const [text, id, color] of panels) {
      assert.ok(text.includes(id === 1 ? '⚽ GOL ·' : '⚽ GOAL ·'));
      assert.equal(text.split('\n').length, 1);
      assert.doesNotMatch(text, /\d+:\d+|\(pen\)/u);
      assert.match(text, teamId === 1
        ? /🟥 (?:Kırmızı|Red) 1 – 0 (?:Mavi|Blue) 🟦/u
        : /🟥 (?:Kırmızı|Red) 0 – 1 (?:Mavi|Blue) 🟦/u);
      assert.equal(color, teamId === 1 ? 0xff6060 : 0x609fff);
    }
  });
}

for (const teamId of [1, 2]) test(`team ${teamId} native last-second kick can score after the ten-second deadline`, t => {
  const f = fixture(t, teamId);
  f.room.setPlayerDiscProperties(teamId, { x: 115, y: 0, xspeed: 0, yspeed: 0 });
  f.room.setPlayerDiscProperties(3 - teamId, { x: 420, y: 300, xspeed: 0, yspeed: 0 });
  f.steps(598);
  f.sandbox.playerInput(16, teamId);
  f.steps(1);
  assert.equal(f.system.state.current.kicked, true);
  for (let i = 0; i < 150 && !f.results.length; i++) f.steps(1);
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0].scored, true);
  assert.ok(f.results[0].elapsedTicks > 600);
});

for (const teamId of [1, 2]) for (const shot of [
  { name: 'wide above goal', ball: { x: 415, y: -200, xspeed: 8, yspeed: 0 }, reason: 'wide' },
  { name: 'wide below goal', ball: { x: 415, y: 200, xspeed: 8, yspeed: 0 }, reason: 'wide' },
  { name: 'sideways out', ball: { x: 220, y: 749, xspeed: 0, yspeed: 5 }, reason: 'out' },
  { name: 'backwards', ball: { x: 125, y: 100, xspeed: -5, yspeed: 0 }, reason: 'backwards' },
]) test(`team ${teamId} ${shot.name} triggers the fffff1 disc and a defender native goal exactly once`, t => {
  const f = fixture(t, teamId); f.arm();
  f.room.setPlayerDiscProperties(teamId, { x: -500, y: -500 });
  f.room.setPlayerDiscProperties(3 - teamId, { x: 420, y: 300 });
  f.room.setDiscProperties(1, shot.ball);
  f.steps(3);
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0].reason, shot.reason);
  assert.equal(f.system.state.status, 'scoring_miss');
  assert.ok(f.room.getDisc(2).speed.x > 1.9 && f.room.getDisc(2).speed.x <= 2);
  const marker = teamId === 1 ? 11 : 16;
  assert.equal(f.room.getDisc(marker).color, 0xff0000);
  f.steps(40);
  assert.equal(f.sandbox.gameState[teamId === 1 ? 'blueScore' : 'redScore'], 1);
  assert.equal(f.sandbox.gameState[teamId === 1 ? 'redScore' : 'blueScore'], 0);
  assert.equal(f.nativeGoals.length, 1);
  assert.equal(f.nativeGoals[0][0], 3 - teamId);
  assert.equal(f.nativeGoals[0][3], 2);
  assert.equal(f.results.length, 1);
  assert.deepEqual(f.system.state.score, { red: 0, blue: 0 });
  assert.equal(f.system.state.status, 'between');
  f.timers.at(-1).callback();
  assert.equal(f.system.state.current.teamId, 3 - teamId);
  assert.equal(f.room.getDisc(marker).color, 0xff0000, 'miss survives the opposing penalty map load');
});

for (const teamId of [1, 2]) test(`team ${teamId} keeper parry at the 123456 line triggers a miss without waiting ten seconds`, t => {
  const f = fixture(t, teamId); f.arm();
  f.room.setPlayerDiscProperties(teamId, { x: -500, y: -500 });
  f.room.setPlayerDiscProperties(3 - teamId, { x: 420, y: 0, xspeed: 0, yspeed: 0 });
  f.room.setDiscProperties(1, { x: 390, y: 0, xspeed: 8, yspeed: 0 });
  f.sandbox.playerInput(16, 3 - teamId);
  f.steps(12);
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0].reason, 'saved');
  f.steps(40);
  assert.equal(f.sandbox.gameState[teamId === 1 ? 'blueScore' : 'redScore'], 1);
  assert.equal(f.results.length, 1);
});

for (const teamId of [1, 2]) test(`a shot inside the posts scores for team ${teamId} and leaves the miss helper idle`, t => {
  const f = fixture(t, teamId); f.arm();
  f.room.setPlayerDiscProperties(teamId, { x: -500, y: -500 });
  f.room.setPlayerDiscProperties(3 - teamId, { x: 420, y: 300 });
  f.room.setDiscProperties(1, { x: 415, y: 0, xspeed: 8, yspeed: 0 });
  f.steps(5);
  assert.equal(f.results.length, 1);
  assert.equal(f.results[0].scored, true);
  assert.equal(f.sandbox.gameState[teamId === 1 ? 'redScore' : 'blueScore'], 1);
  assert.equal(f.sandbox.gameState[teamId === 1 ? 'blueScore' : 'redScore'], 0);
  assert.equal(f.room.getDisc(2).speed.x, 0);
  const marker = teamId === 1 ? 11 : 16;
  assert.equal(f.room.getDisc(marker).color, 0x00ff00);
  f.timers.at(-1).callback();
  assert.equal(f.room.getDisc(marker).color, 0x00ff00, 'goal survives the next map load');
});

test('contact which only slows the ball while it keeps moving goalward is not a parry', t => {
  const f = fixture(t); f.arm();
  f.room.setPlayerDiscProperties(1, { x: -500, y: -500 });
  f.room.setPlayerDiscProperties(2, { x: 420, y: 0, xspeed: 0, yspeed: 0 });
  f.room.setDiscProperties(1, { x: 390, y: 0, xspeed: 8, yspeed: 0 });
  f.steps(12);
  assert.ok(f.room.getDisc(1).speed.x > 0);
  assert.equal(f.results.length, 0);
  assert.equal(f.room.getDisc(2).speed.x, 0);
});
