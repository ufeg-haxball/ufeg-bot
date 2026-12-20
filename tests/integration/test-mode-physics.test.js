const assert = require('node:assert/strict');
const test = require('node:test');
const API = require('node-haxball')();
const FootballRoomConfig = require('../../src/room/football-room.config');
const { OWNER_AUTH } = require('../../config/room/test-mode.config');
const { findCountdownBar } = require('../../src/football/ball/penalty-countdown-bar.system');

function fixture(overrides = {}) {
  const messages = [];
  const config = new FootballRoomConfig(API, { accountRepository: { async listTimedBans() { return []; } }, commandCooldownMs: 0,
    enableMatchResults: false,
    // These one/two-player fixtures isolate the clock and penalty physics.
    // Production roster limits are covered by the full-flow cycle tests.
    matchFlowConfig: { mapTransitionMs: 0, postMatchDelayMs: 0, forfeitPlayerCount: -1 },
    enableMatchData: false, enableBallCurve: false, enableSlide: false, enableFouls: false,
    ruleControlConfig: { features: { referee: false } }, ...overrides,
    shootoutConfig: { startDelayMs: 0, ...overrides.shootoutConfig } });
  const callbacks = {};
  for (const name of ['GameTick', 'PlayerBallKick', 'GameStart', 'GameStop', 'GameEnd',
    'TeamGoal', 'PositionsReset', 'StadiumChange', 'PlayerTeamChange', 'GamePauseChange', 'CollisionDiscVsDisc']) {
    callbacks[`on${name}`] = (...args) => config[`on${name}`](...args);
  }
  const sandbox = API.Room.sandbox(callbacks, { requestAnimationFrame: () => 0, cancelAnimationFrame() {} });
  sandbox.setSimulationSpeed(0);
  const room = {
    get players() { return sandbox.state.players; },
    get stadium() { return sandbox.state.stadium; },
    get gameState() { return sandbox.gameState; },
    getPlayer: id => sandbox.state.getPlayer(id),
    getPlayerDisc: id => sandbox.state.getPlayer(id)?.disc,
    getBall: () => sandbox.gameState?.physicsState.discs[0],
    setDiscProperties: (id, properties) => sandbox.setDiscProperties(id, 0, properties, 0),
    setPlayerDiscProperties: (id, properties) => sandbox.setDiscProperties(id, 1, properties, 0),
    setCurrentStadium: stadium => sandbox.setCurrentStadium(stadium, 0),
    setPlayerTeam: (id, team) => sandbox.setPlayerTeam(id, team, 0),
    startGame: () => sandbox.startGame(0), stopGame: () => sandbox.stopGame(0),
    setScoreLimit: value => sandbox.setScoreLimit(value, 0),
    setTimeLimit: value => sandbox.setTimeLimit(value, 0),
    setGamePaused: value => sandbox.setGamePaused(value, 0),
    sendAnnouncement: (...args) => messages.push(args),
  };
  config.room = room;
  config.initialize();
  sandbox.playerJoin(1, 'Owner', 'tr', null, 'local', OWNER_AUTH);
  const player = room.getPlayer(1);
  player.auth = OWNER_AUTH;
  config.playerSessions.create(player, { displayName: 'Owner', nameKey: 'owner' }, 20000);
  config.playerSessions.authenticate(1, { uid: 'test-owner', displayName: 'Owner', normalizedName: 'owner' });
  return { config, sandbox, room, messages,
    chat: text => config.onOperationReceived(API.OperationType.SendChat, { byId: 1, text }),
    close() { config.finalize(); sandbox.destroy(); } };
}

test('owner solo test keeps native match active and throw-in does not pause for a missing team', () => {
  const f = fixture();
  try {
    f.chat('!1');
    assert.equal(f.config.matchFlowSystem.state.testMode.ownerId, 1);
    f.config.matchFlowSystem.evaluateRoster();
    assert.equal(f.config.currentMapType, 'match');
    f.sandbox.gameState.state = 1;
    f.room.setDiscProperties(0, { x: 0, y: -730, xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(1, { x: 0, y: -707 });
    f.config.onPlayerBallKick(1);
    f.config.onGameTick();
    f.room.setDiscProperties(0, { x: 0, y: -760 });
    f.config.onGameTick();
    assert.equal(f.config.throwInSystem.state.restart.teamId, 2);
    assert.equal(f.config.substitutionSystem.getState().ownedPause, false);
    assert.equal(f.config.substitutionSystem.getState().paused, false);
    f.chat('!test kapat');
    assert.equal(f.config.currentMapType, 'warmup');
    assert.equal(f.config.matchFlowSystem.state.testMode, null);
  } finally { f.close(); }
});

test('the native game clock starts real playing time, freezes on a throw-in and ends regulation into a shootout', () => {
  const f = fixture({ enableMatchData: true, matchClockConfig: { durationSeconds: 2 },
    shootoutConfig: { mapTransitionMs: 0 } });
  try {
    f.sandbox.playerJoin(2, 'Blue', 'en', null, 'remote', 'blue-auth');
    const blue = f.room.getPlayer(2); blue.auth = 'blue-auth';
    f.config.playerSessions.create(blue, { displayName: 'Blue', nameKey: 'blue' }, 20000);
    f.config.playerSessions.authenticate(2, { uid: 'test-blue', displayName: 'Blue', normalizedName: 'blue' });
    f.chat('!1');
    f.config.matchFlowSystem.state.testMode = null;
    f.config.matchClockSystem.handleGameStart();
    f.sandbox.gameState.state = 1;
    for (let i = 0; i < 61; i++) f.sandbox.runSteps(1);
    assert.ok(f.sandbox.gameState.timeElapsed >= 1);
    const before = f.config.matchClockSystem.state.realTicks;
    assert.ok(before >= 59 && before <= 61);
    f.config.throwInSystem.awardThrowIn({ teamId: 1, side: 'top', x: 0, reason: 'test' });
    for (let i = 0; i < 60; i++) f.sandbox.runSteps(1);
    assert.equal(f.config.matchClockSystem.state.realTicks, before);
    f.config.throwInSystem.resetAll();
    f.room.setDiscProperties(0, { x: 0, y: 0, xspeed: 0, yspeed: 0 });
    for (let i = 0; i < 70; i++) f.sandbox.runSteps(1);
    assert.equal(f.config.shootoutSystem.isActive(), true);
    assert.equal(f.config.matchData.getState().status, 'running');
    assert.equal(f.config.matchData.getState().shootout.status, 'running');
  } finally { f.close(); }
});

test('a tied full match enters the alternating shootout map without the in-match wait disc', async () => {
  const f = fixture({ enableMatchData: true, enableMatchArchives: false,
    shootoutConfig: { betweenAttemptsMs: 1, mapTransitionMs: 0 } });
  try {
    f.sandbox.playerJoin(2, 'Blue', 'en', null, 'remote', 'blue-auth');
    const blue = f.room.getPlayer(2);
    blue.auth = 'blue-auth';
    f.config.playerSessions.create(blue, { displayName: 'Blue', nameKey: 'blue' }, 20000);
    f.config.playerSessions.authenticate(2, { uid: 'test-blue', displayName: 'Blue', normalizedName: 'blue' });
    f.chat('!1');
    f.config.matchFlowSystem.state.testMode = null;
    f.config.matchFlowSystem.state.lineup = { assignments: [
      { playerId: 1, teamId: 1, role: 'forward', slotKey: 'st' },
      { playerId: 2, teamId: 2, role: 'goalkeeper', slotKey: 'gk' },
    ] };
    assert.equal(f.config.matchData.getState().phase, 'match');
    assert.equal(f.config.onGameEnd(0), true);
    assert.equal(f.config.currentMapType, 'shootout');
    assert.equal(f.config.shootoutSystem.isActive(), true);
    assert.equal(f.config.shootoutSystem.state.current.taker.playerId, 1);
    assert.equal(f.config.shootoutSystem.state.current.keeper.playerId, 2);
    assert.equal(f.room.getPlayer(1).team.id, 1);
    assert.equal(f.room.getPlayer(2).team.id, 2);
    assert.equal(f.config.shootoutSystem.getBall(), f.sandbox.gameState.physicsState.discs[0]);
    assert.equal(f.room.stadium.discs.some(d => d.radius === 90), false);
    assert.equal(findCountdownBar(f.room.stadium), null, 'map-managed countdown does not use the scripted bar');
    assert.equal(f.room.stadium.discs[6].speed.x, -0.35);
    assert.equal(f.config.matchData.getState().status, 'running');
    assert.equal(f.config.matchData.getState().shootout.status, 'running');
    f.config.onTeamGoal(1, 0, {}, 1);
    assert.equal(f.config.shootoutSystem.state.attempts.red, 1,
      'map-managed scores accept native next-disc reports, including the physical timer');
    f.config.onTeamGoal(1, 0, {}, 0);
    assert.equal(f.config.shootoutSystem.state.attempts.red, 1);
    assert.equal(f.config.matchData.getState().shootout.attempts.length, 1);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(f.config.shootoutSystem.state.current.teamId, 2);
    assert.equal(f.config.shootoutSystem.state.current.taker.playerId, 2);
  } finally { f.close(); }
});

test('native goals use the actual scoring ball in regulation and the shootout', async () => {
  const f = fixture({ enableMatchData: true, enableMatchArchives: false,
    shootoutConfig: { mapTransitionMs: 0 } });
  const steps = async count => {
    for (let i = 0; i < count; i++) { f.sandbox.runSteps(1); await Promise.resolve(); }
  };
  try {
    f.sandbox.playerJoin(2, 'Blue', 'en', null, 'remote', 'blue-auth');
    const blue = f.room.getPlayer(2); blue.auth = 'blue-auth';
    f.config.playerSessions.create(blue, { displayName: 'Blue', nameKey: 'blue' }, 20000);
    f.config.playerSessions.authenticate(2, { uid: 'test-blue', displayName: 'Blue', normalizedName: 'blue' });
    f.chat('!1'); f.sandbox.gameState.state = 1;
    await steps(5);
    f.room.setPlayerDiscProperties(1, { x: 1378, y: 0, xspeed: 0, yspeed: 0 });
    f.room.setDiscProperties(0, { x: 1403, y: 0, xspeed: 0, yspeed: 0 });
    f.sandbox.playerInput(16, 1);
    await steps(8);
    assert.equal(f.sandbox.gameState.redScore, 1);
    assert.equal(f.config.matchData.getState().score.red, 1);
    assert.equal(f.config.matchData.get(1).stats.goals, 1);
    const report = f.config.matchDataSystem.handleGameEnd(1);
    const scorer = report.players.find(p => p.playerId === 1);
    assert.equal(scorer.stats.shots, 1);
    assert.equal(scorer.stats.shotsOnTarget, 1);
    assert.ok(scorer.stats.expectedGoals > 0);

    // Start a separate tied scenario, then score with the map-managed disc0.
    f.chat('!test kapat'); f.chat('!1');
    f.config.matchFlowSystem.state.testMode = null;
    f.config.matchFlowSystem.state.lineup = { assignments: [
      { playerId: 1, teamId: 1, role: 'forward', slotKey: 'st' },
      { playerId: 2, teamId: 2, role: 'goalkeeper', slotKey: 'gk' },
    ] };
    f.config.onGameEnd(0); f.sandbox.gameState.state = 1;
    await steps(5);
    f.room.setPlayerDiscProperties(1, { x: 420, y: 0, xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(2, { x: 455, y: 300, xspeed: 0, yspeed: 0 });
    f.room.setDiscProperties(0, { x: 445, y: 0, xspeed: 0, yspeed: 0 });
    f.sandbox.playerInput(0, 1); f.sandbox.playerInput(16, 1);
    await steps(8);
    assert.equal(f.config.shootoutSystem.state.score.red, 1);
    assert.equal(f.config.shootoutSystem.state.attempts.red, 1);
    assert.equal(f.config.matchData.getState().shootout.attempts.length, 1);
  } finally { f.close(); }
});

test('a native helper-disc goal is not attributed to the match ball', async () => {
  const f = fixture({ enableMatchData: true });
  try {
    f.chat('!1'); f.sandbox.gameState.state = 1;
    f.room.setDiscProperties(0, { x: 0, y: 0, xspeed: 0, yspeed: 0 });
    // Main map compaction removed the old unused scoring placeholders. Give
    // a test-only decorative ghost the score flag through the native API.
    const helperId = require('../../src/football/players/slide-trail.system')
      .getSlideTrailSlots(f.room.stadium)[0].discIds[0];
    f.room.setDiscProperties(helperId, { x: 1403, y: 0, xspeed: 10, yspeed: 0,
      cGroup: API.CollisionFlags.score, cMask: 0 });
    for (let i = 0; i < 3; i++) { f.sandbox.runSteps(1); await Promise.resolve(); }
    assert.equal(f.sandbox.gameState.redScore, 1); // Native helper-score mechanism remains separate.
    assert.equal(f.config.matchData.getState().score.red, 0);
    assert.equal(f.config.matchData.get(1).stats.goals, 0);
  } finally { f.close(); }
});

for (const action of ['select', 'leave']) test(`last-attack substitution pause ends after the last candidate ${action}s`, async () => {
  const f = fixture({ enableMatchData: true, enableMatchArchives: false,
    matchFlowConfig: { mapTransitionMs: 0, postMatchDelayMs: 0, forfeitPlayerCount: -1 },
    shootoutConfig: { mapTransitionMs: 0 } });
  try {
    for (const id of [2, 3]) {
      f.sandbox.playerJoin(id, `P${id}`, 'en', null, 'remote', `auth-${id}`);
      const p = f.room.getPlayer(id); p.auth = `auth-${id}`;
      f.config.playerSessions.create(p, { displayName: p.name, nameKey: `p${id}` }, 20000);
      f.config.playerSessions.authenticate(id, { uid: `uid-${id}`, displayName: p.name });
    }
    f.chat('!1');
    const flow = f.config.matchFlowSystem;
    f.room.setPlayerTeam(1, 1); f.room.setPlayerTeam(2, 2); f.room.setPlayerTeam(3, 0);
    flow.state.testMode = null; flow.state.lockedMatchTeams = new Map([[1, 1], [2, 2]]);
    flow.state.matchTeamSize = 2;
    f.config.matchClockSystem.handleGameStart();
    f.config.matchClockSystem.state.lastAttackTeam = 1;
    f.sandbox.gameState.state = 1;
    f.config.throwInSystem.awardThrowIn({ teamId: 2, side: 'top', x: 0, reason: 'test' });
    await Promise.resolve();
    assert.equal(f.config.substitutionSystem.getState().ownedPause, true);
    assert.equal(f.config.shootoutSystem.isActive(), false);
    if (action === 'leave') {
      const p = f.room.getPlayer(3); f.sandbox.playerLeave(3); f.config.onPlayerLeave(p);
    } else {
      flow.handleOperationReceived(API.OperationType.SendChat, { byId: 1, text: '3' });
    }
    await Promise.resolve(); await Promise.resolve();
    assert.equal(f.config.substitutionSystem.getState().ownedPause, false);
    assert.equal(f.config.shootoutSystem.isActive(), true);
  } finally { f.close(); }
});

for (const winner of [1, 2]) test(`winner ${winner} closes gameplay once and waits for formation`, async () => {
  const timers = new Set();
  let gameplayCalls = 0;
  const f = fixture({ enableMatchData: true, enableBallCurve: true, enableSlide: true, enableFouls: true,
    handlers: Object.fromEntries(['gameTick', 'playerBallKick', 'playerInputChange',
      'collisionDiscVsDisc', 'collisionDiscVsSegment', 'collisionDiscVsPlane', 'positionsReset']
      .map(name => [name, () => { gameplayCalls++; }])),
    matchFlowConfig: { mapTransitionMs: 0, postMatchDelayMs: 5000 },
    matchFlowScheduleTimeout(callback, delay) { const timer = { callback, delay }; timers.add(timer); return timer; },
    matchFlowCancelTimeout(timer) { timers.delete(timer); },
  });
  try {
    // The next formation needs at least four players on each side.
    for (let id = 2; id <= 8; id++) {
      f.sandbox.playerJoin(id, `P${id}`, 'en', null, 'remote', `auth-${id}`);
      const p = f.room.getPlayer(id); p.auth = `auth-${id}`;
      f.config.playerSessions.create(p, { displayName: p.name, nameKey: `p${id}` }, 20000);
      f.config.playerSessions.authenticate(id, { uid: `uid-${id}`, displayName: p.name });
    }
    f.chat('!1'); f.sandbox.gameState.state = 1;
    f.config.matchFlowSystem.state.testMode = null;
    f.config.matchClockSystem.handleGameStart();
    for (let i = 0; i < 3; i++) f.config.onTeamGoal(winner, 0, {}, 0);
    f.config.matchClockSystem.finish('time');
    assert.equal(f.config.isMatchFinished(), true);
    assert.ok(f.room.gameState, 'finished matches keep their current map open during the result delay');
    assert.equal(f.config.currentMapType, 'match');
    assert.equal(f.config.matchData.getLastMatch().winningTeamId, winner);
    const wins = () => f.messages.filter(([message]) => /^(?:Red|Blue) team has won the match$/u.test(message));
    assert.equal(wins().length, 8);
    assert.ok(wins().every(([message, id, color, style]) =>
      message === `${winner === 1 ? 'Red' : 'Blue'} team has won the match`
        && color === 0x7ed6a5 && style === 'normal'));
    f.config.onGameEnd(winner);
    assert.equal(wins().length, 8);
    const before = gameplayCalls;
    f.config.onGameTick(); f.config.onPlayerBallKick(1); f.config.onPlayerInputChange(1, 16);
    f.config.onCollisionDiscVsDisc(0, null, 1, 1);
    f.config.onCollisionDiscVsSegment(0, null, 1); f.config.onCollisionDiscVsPlane(0, null, 1);
    f.config.onPositionsReset(); f.config.onTeamGoal(3 - winner, 0, {}, 0);
    assert.equal(gameplayCalls, before);
    assert.equal(f.config.onOperationReceived(API.OperationType.SendInput, { byId: 1, input: 16 }), true,
      'players can keep moving while the finished map remains open');
    assert.equal((await f.config.commandSystem.banVotes.castVote(1, 2)).reason, 'matchOnly');
    assert.equal(f.config.slideSystem.getState().players.size, 0);
    assert.equal(f.config.ballCurveSystem.getState().players.size, 0);
    assert.equal(f.config.offsideSystem.state.active, false);
    const messagesBeforeCommand = f.messages.length;
    f.chat('!dk');
    assert.ok(f.messages.length > messagesBeforeCommand, 'non-gameplay commands remain available');
    const transition = f.config.matchFlowSystem.state.transitionTimer;
    assert.equal(transition.delay, 5000);
    transition.callback();
    assert.equal(f.config.currentMapType, 'formation');
    f.chat('!1');
    assert.equal(f.config.currentMapType, 'match');
    assert.equal(f.config.isMatchFinished(), false);
    const beforeNewMatchTick = gameplayCalls;
    f.config.onGameTick();
    assert.ok(gameplayCalls > beforeNewMatchTick);
  } finally { f.close(); }
});

test('a draw keeps shootouts alive and only the final winner closes the match', () => {
  const attempts = [];
  const f = fixture({ enableMatchData: true,
    matchFlowConfig: { mapTransitionMs: 0, postMatchDelayMs: 5000 },
    matchFlowScheduleTimeout: (callback, delay) => ({ callback, delay }), matchFlowCancelTimeout() {},
    shootoutConfig: { initialAttempts: 1, betweenAttemptsMs: 0, mapTransitionMs: 0 },
    shootoutScheduleTimeout(callback, delay) { const timer = { callback, delay }; attempts.push(timer); return timer; },
    shootoutCancelTimeout(timer) { timer.cancelled = true; },
  });
  const advance = () => {
    const timer = attempts.findLast(t => !t.cancelled && !t.executed);
    assert.ok(timer); timer.executed = true; timer.callback();
  };
  try {
    f.sandbox.playerJoin(2, 'Blue', 'en', null, 'remote', 'blue-auth');
    const blue = f.room.getPlayer(2); blue.auth = 'blue-auth';
    f.config.playerSessions.create(blue, { displayName: 'Blue', nameKey: 'blue' }, 20000);
    f.config.playerSessions.authenticate(2, { uid: 'test-blue', displayName: 'Blue' });
    f.chat('!1'); f.sandbox.gameState.state = 1;
    f.config.matchFlowSystem.state.testMode = null;
    f.config.matchClockSystem.handleGameStart();
    for (const id of [1, 2]) {
      const p = f.room.getPlayer(id);
      f.room.setDiscProperties(0, { x: p.disc.pos.x + 20, y: p.disc.pos.y, xspeed: 2, yspeed: 0 });
      f.config.onPlayerBallKick(id);
      f.config.onTeamGoal(p.team.id, 0, {}, 0);
    }
    const beforeFinish = f.messages.length;
    f.config.matchClockSystem.finish('time');
    assert.equal(f.config.shootoutSystem.isActive(), true);
    assert.equal(f.config.isMatchFinished(), false);
    const transitionMessages = f.messages.slice(beforeFinish);
    assert.equal(transitionMessages[0][0], '🏁 MAÇ SONU · 🟥 Kırmızı 1 – 1 Mavi 🟦');
    assert.equal(transitionMessages[1][0], '🏁 FULL TIME · 🟥 Red 1 – 1 Blue 🟦');
    assert.equal(transitionMessages.some(([m]) => /berabere|ended level|atışları başlıyor|shootout is starting/.test(m)), false);
    assert.equal(f.messages.some(([m]) => /^(?:Red|Blue) team has won the match$/u.test(m)), false);
    f.config.onTeamGoal(2, 0, {}, 1); // Red misses.
    advance();
    assert.equal(f.config.shootoutSystem.state.current.teamId, 2);
    f.config.onTeamGoal(2, 0, {}, 1); // Blue scores.
    advance();
    assert.equal(f.config.shootoutSystem.isActive(), false);
    assert.equal(f.config.isMatchFinished(), true);
    const report = f.config.matchData.getLastMatch();
    assert.deepEqual(report.score, { red: 1, blue: 1 });
    assert.equal(report.winningTeamId, 2);
    assert.equal(report.players.reduce((sum, p) => sum + p.stats.goals, 0), 2);
    const wins = f.messages.filter(([m]) => /^(?:Red|Blue) team has won the match$/u.test(m));
    assert.equal(wins.length, 2);
    assert.deepEqual(wins.map(([m, id]) => [id, m]), [
      [1, 'Blue team has won the match'], [2, 'Blue team has won the match'],
    ]);
    assert.equal(f.messages.filter(([m]) => m.includes('FULL TIME') && m.includes('Penalties 0–1')).length, 1);
    assert.equal(f.messages.filter(([m]) => m.includes('MAÇ SONU') && m.includes('Penaltılar 0–1')).length, 1);
  } finally { f.close(); }
});

test('native test commands open untimed formation and both penalty maps with their countdown bars', () => {
  const f = fixture();
  try {
    f.chat('!test diziliş');
    assert.equal(f.config.currentMapType, 'formation');
    assert.equal(f.config.formationPositions.state.active, true);
    assert.equal(f.config.formationPositions.state.timed, false);
    assert.equal(f.config.matchFlowSystem.state.captainTimer, null);
    assert.ok(f.room.getPlayerDisc(1));
    for (const [side, team] of [['red', 1], ['blue', 2]]) {
      f.chat(`!test penaltı ${side}`);
      assert.equal(f.config.currentMapType, 'penalty');
      assert.equal(f.room.getPlayer(1).team.id, team);
      assert.equal(f.room.getPlayerDisc(1).pos.x, -90);
      assert.equal(findCountdownBar(f.room.stadium), null);
      assert.equal(f.room.stadium.discs[6].speed.x, -0.35, 'the map owns its physical countdown');
      f.config.matchFlowSystem.evaluateRoster();
      assert.equal(f.config.currentMapType, 'penalty');
    }
    f.chat('!test kapat');
    assert.equal(f.config.currentMapType, 'warmup');
  } finally { f.close(); }
});
