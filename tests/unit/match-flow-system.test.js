const assert = require("node:assert/strict");
const test = require("node:test");

const {
  PHASE,
  TEAM,
  createMatchFlowSystem,
} = require("../../src/phases/match-flow/match-flow.system");

const OperationType = { SendChat: 1, SetPlayerTeam: 12, AutoTeams: 15 };
const { OWNER_AUTH } = require('../../config/room/test-mode.config');

test('queued map changes wait one second and recheck the current population', () => {
  const f = createFixture({ systemOptions: { config: { mapTransitionMs: 1000 } } });
  f.system.initialize();
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  assert.equal(f.system.state.phase, PHASE.WARMUP);
  const timer = f.system.state.transitionTimer;
  assert.equal(timer.delay, 1000);
  timer.callback();
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  f.system.finalize();
  timer.callback();
  assert.equal(f.system.state.transitioning, false);
});

test('a finished match waits five seconds and reuses the losing team if no spectators exist', () => {
  const f = createFixture({ systemOptions: { config: { postMatchDelayMs: 5000 } } });
  for (let id = 1; id <= 6; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 2], [5, 2], [6, 2]]);
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  assert.equal(f.system.state.phase, PHASE.MATCH);
  assert.equal(f.system.state.transitionTimer.delay, 5000);
  f.system.state.transitionTimer.callback();
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  assert.deepEqual([...f.system.state.assignments], [[1, 1], [2, 1], [3, 1], [4, 2], [5, 2], [6, 2]]);
  assert.equal(f.system.state.captainStage, 'positions');
  f.system.finalize();
});

test('a concluded match cannot recruit or change phase before its formation transition', () => {
  const f = createFixture({ systemOptions: { config: { postMatchDelayMs: 5000 } } });
  for (let id = 1; id <= 9; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.matchTeamSize = 4;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 2], [6, 2], [7, 2], [8, 2]]);
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  const transition = f.system.state.transitionTimer;
  f.removePlayer(4);
  f.system.handleOperationReceived(OperationType.SendChat, { byId: 1, text: '9' });
  assert.equal(f.system.state.phase, PHASE.MATCH);
  assert.equal(f.system.state.transitionTimer, transition);
  assert.equal(f.system.state.lockedMatchTeams.has(9), false);
  assert.deepEqual(f.system.getMatchVacancies(), []);
  f.system.finalize();
});

test('a winner replaces an earlier map timer with a full result display window', () => {
  const f = createFixture({ systemOptions: { config: { postMatchDelayMs: 5000 } } });
  for (let id = 1; id <= 6; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 2], [5, 2], [6, 2]]);
  f.system.handleGameStart();
  const earlier = { delay: 1000 };
  f.system.state.transitionTimer = earlier;
  f.system.state.transitioning = true;
  f.system.handleGameEnd(1);
  assert.notEqual(f.system.state.transitionTimer, earlier);
  assert.equal(f.system.state.transitionTimer.delay, 5000);
  assert.equal(f.system.state.phase, PHASE.MATCH);
  f.system.state.transitionTimer.callback();
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  f.system.finalize();
});

test('active spectators replace the losing side regardless of the losers participation time', () => {
  const f = createFixture();
  for (let id = 1; id <= 7; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 2], [5, 2], [6, 2]]);
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  assert.equal(f.system.state.captainStage, 'signup');
  assert.equal(f.system.state.assignments.has(4), false);
  assert.equal(f.system.state.assignments.get(7), 2);
  assert.equal(f.room.getPlayer(5).team.id, 0);
  f.system.finalize();
});

test('live normal rosters without a recorded three-player start forfeit at three', () => {
  const forfeits = [];
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3 },
    onMatchForfeit: winner => forfeits.push(winner) } });
  for (let id = 1; id <= 8; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.matchTeamSize = 4;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 2], [6, 2], [7, 2], [8, 2]]);
  f.system.handleGameStart(); f.removePlayer(4);
  assert.deepEqual(forfeits, [2]);
  f.system.state.matchTeamSize = 3; f.system.state.lockedMatchTeams.delete(8);
  f.system.evaluateRoster();
  assert.deepEqual(forfeits, [2, 2]);
  f.system.finalize();
});

for (const winningTeamId of [TEAM.RED, TEAM.BLUE]) for (const remaining of [1, 2, 3]) {
  test(`team ${winningTeamId} preserves its seven winners with ${remaining} remaining opponents`, () => {
    const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3,
      matchStartDelaySeconds: 5 }, onDraftComplete: () => true } });
    const losingTeamId = 3 - winningTeamId;
    for (let id = 1; id <= 7 + remaining; id++) f.addPlayer(id);
    f.system.state.phase = PHASE.MATCH;
    f.system.state.lockedMatchTeams = new Map(Array.from({ length: 7 + remaining }, (_, index) =>
      [index + 1, index < 7 ? winningTeamId : losingTeamId]));
    f.system.handleGameStart(); f.system.handleGameEnd(winningTeamId);
    const lineup = () => ({ assignments: [...f.system.state.assignments]
      .map(([playerId, teamId]) => ({ playerId, teamId })) });
    if (remaining < 3) {
      assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
      assert.equal(f.system.state.captainStage, 'idle');
      assert.equal(f.system.state.matchStartTimer, null);
      f.system.finalize();
      return;
    }
    assert.equal(f.system.state.phase, PHASE.FORMATION);
    assert.equal(f.system.state.preservedWinningTeamId, winningTeamId);
    assert.equal(f.system.state.captainStage, 'positions');
    assert.equal(f.system.handleFormationComplete(lineup()), true);
    f.system.state.matchStartTimer.callback();
    assert.equal(f.system.state.phase, PHASE.MATCH);
    assert.equal(f.system.state.matchTeamSizes.get(winningTeamId), 7);
    assert.equal(f.system.state.matchTeamSizes.get(losingTeamId), remaining);
    f.system.finalize();
  });
}

test('a depleted winner opens little match even when the population normally opens formation', t => {
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3 } } });
  t.after(() => f.system.finalize());
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, i < 2 ? 1 : 2]));
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  assert.equal(f.system.state.captainTimer, null);
  for (let i = 0; i < 5; i++) f.system.evaluateRoster();
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH, 'the same population cannot cause a formation/little loop');
  f.addPlayer(11);
  assert.equal(f.system.state.phase, PHASE.FORMATION, 'a new roster can reopen the ordinary formation flow');
});

test('a seven-player winner starts against the remaining four losers without spectators', () => {
  const f = createFixture();
  for (let id = 1; id <= 11; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map(Array.from({ length: 11 }, (_, index) => [index + 1, index < 7 ? 1 : 2]));
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  assert.equal(f.system.state.captainStage, 'positions');
  assert.equal(f.system.state.targetTeamSize, 7);
  const lineup = { assignments: [...f.system.state.assignments]
    .map(([playerId, teamId]) => ({ playerId, teamId })) };
  assert.equal(f.system.handleFormationComplete(lineup), true);
  assert.equal(f.system.state.phase, PHASE.MATCH);
  assert.equal([...f.system.state.lockedMatchTeams.values()].filter(t => t === 1).length, 7);
  assert.equal([...f.system.state.lockedMatchTeams.values()].filter(t => t === 2).length, 4);
  assert.equal(f.system.state.matchTeamSizes.get(2), 4);
  f.system.finalize();
});

test('all seven losing players return when a four-player winner has no spectators to replace them', () => {
  const f = createFixture();
  for (let id = 1; id <= 11; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map(Array.from({ length: 11 }, (_, index) => [index + 1, index < 4 ? 1 : 2]));
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  assert.equal(f.system.state.assignments.size, 11);
  const lineup = { assignments: [...f.system.state.assignments].map(([playerId, teamId]) => ({ playerId, teamId })) };
  f.system.handleFormationComplete(lineup);
  assert.equal(f.system.state.phase, PHASE.MATCH);
  assert.deepEqual([...f.system.state.matchTeamSizes], [[1, 4], [2, 7]]);
  f.system.finalize();
});

for (const phase of [PHASE.MATCH, PHASE.SHOOTOUT]) test(`${phase}: forfeiture uses its own threshold and the logical roster`, () => {
  const forfeits = [];
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3 },
    onMatchForfeit: winner => forfeits.push(winner) } });
  for (let id = 1; id <= 14; id++) f.addPlayer(id);
  f.system.state.phase = phase;
  f.system.state.matchTeamSize = 7;
  f.system.state.lockedMatchTeams = new Map(Array.from({ length: 14 }, (_, i) => [i + 1, i < 7 ? 1 : 2]));
  f.system.handleGameStart();
  // Shootout maps put almost everybody in spectators. These are still roster members.
  if (phase === PHASE.SHOOTOUT) for (const p of f.room.players) p.team = { id: p.id === 1 ? 1 : p.id === 8 ? 2 : 0 };
  f.system.evaluateRoster();
  assert.deepEqual(forfeits, []);
  const remaining = phase === PHASE.MATCH ? 3 : 0;
  for (let id = 7; id > remaining + 1; id--) {
    f.removePlayer(id); assert.deepEqual(forfeits, []);
  }
  f.removePlayer(remaining + 1);
  assert.deepEqual(forfeits, [2]);
  f.system.finalize();
});

test('a side initially starting with four does not forfeit on unrelated joins, but does on losing a player', () => {
  const forfeits = [];
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3 },
    onMatchForfeit: winner => forfeits.push(winner) } });
  for (let id = 1; id <= 11; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map(Array.from({ length: 11 }, (_, i) => [i + 1, i < 7 ? 1 : 2]));
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  f.system.handleFormationComplete({ assignments: [...f.system.state.assignments].map(([playerId, teamId]) => ({ playerId, teamId })) });
  f.addPlayer(12);
  assert.deepEqual(forfeits, []);
  f.removePlayer(11);
  assert.deepEqual(forfeits, [1]);
  f.system.finalize();
});

test('a paused depleted side can recruit before forfeiture is checked on resume', () => {
  const forfeits = [];
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3 },
    onMatchForfeit: winner => forfeits.push(winner) } });
  for (let id = 1; id <= 9; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.matchTeamSize = 4;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 2], [6, 2], [7, 2], [8, 2]]);
  for (const [id, teamId] of f.system.state.lockedMatchTeams) f.room.getPlayer(id).team.id = teamId;
  f.room.getPlayer(9).team.id = 0;
  f.system.handleGameStart();
  f.system.handleGamePauseChange(true);
  f.removePlayer(4);
  assert.deepEqual(forfeits, []);
  assert.equal(f.system.handleGameTick(), false);
  f.chat(1, '9');
  f.system.handleGamePauseChange(false);
  assert.deepEqual(forfeits, []);
  f.system.handleGamePauseChange(true);
  f.removePlayer(9);
  assert.deepEqual(forfeits, []);
  f.system.handleGamePauseChange(false);
  assert.deepEqual(forfeits, [2]);
  f.system.finalize();
});

test('roster-selection eligibility allows muted team members only while their team has a vacancy', () => {
  const f = createFixture();
  const one = f.addPlayer(1), two = f.addPlayer(2), replacement = f.addPlayer(3);
  one.team = { id: TEAM.RED }; two.team = { id: TEAM.BLUE }; replacement.team = { id: TEAM.SPECTATORS };
  f.system.state.phase = PHASE.MATCH;
  f.system.state.matchTeamSize = 2;
  f.system.state.lockedMatchTeams = new Map([[1, TEAM.RED], [2, TEAM.BLUE]]);
  f.sessionsMap.get(1).mutedUntil = Date.now() + 60_000;
  assert.equal(f.system.canSelectPlayer(1), true);
  assert.equal(f.system.canSelectPlayer(3), false);
  f.system.state.lockedMatchTeams.set(3, TEAM.RED);
  replacement.team = { id: TEAM.RED };
  assert.equal(f.system.canSelectPlayer(1), false);
  assert.equal(f.system.canSelectPlayer(2), true);
  f.system.finalize();
});

test("normal-match streaks follow wins, reset on draws and ignore duplicate results and test games", () => {
  const fixture = createFixture({ systemOptions: { config: { postMatchDelayMs: 5000 } } });
  const { system } = fixture;
  system.state.phase = PHASE.MATCH;
  system.handleGameStart();
  system.handleGameEnd(TEAM.RED);
  system.handleGameEnd(TEAM.RED);
  assert.deepEqual(system.state.winStreak, { teamId: TEAM.RED, count: 1 });
  system.state.phase = PHASE.MATCH;
  system.handleGameStart();
  system.handleGameEnd(TEAM.RED);
  assert.deepEqual(system.state.winStreak, { teamId: TEAM.RED, count: 2 });
  system.state.phase = PHASE.MATCH;
  system.handleGameStart();
  system.handleGameEnd(TEAM.BLUE);
  assert.deepEqual(system.state.winStreak, { teamId: TEAM.BLUE, count: 1 });
  system.state.phase = PHASE.MATCH;
  system.handleGameStart();
  system.handleGameEnd(0);
  assert.deepEqual(system.state.winStreak, { teamId: null, count: 0 });
  system.state.testMode = { ownerId: 1 };
  system.handleGameStart();
  system.handleGameEnd(TEAM.RED);
  assert.deepEqual(system.state.winStreak, { teamId: null, count: 0 });
  system.finalize();
});

test('match winner stays in formation while spectators replace the losing team', () => {
  const postMatch = [];
  const fixture = createFixture({ systemOptions: {
    onPostMatchFormation: event => postMatch.push(event),
  } });
  for (let id = 1; id <= 6; id++) fixture.addPlayer(id);
  fixture.system.state.phase = PHASE.MATCH;
  fixture.system.state.lockedMatchTeams = new Map([
    [1, TEAM.RED], [2, TEAM.RED], [3, TEAM.BLUE], [4, TEAM.BLUE],
  ]);
  fixture.system.state.lineup = { assignments: [
    { playerId: 1, teamId: TEAM.RED, role: 'forward', slotKey: 'st', position: { x: -175, y: -120 } },
    { playerId: 2, teamId: TEAM.RED, role: 'goalkeeper', slotKey: 'gk', position: { x: -175, y: 150 } },
    { playerId: 3, teamId: TEAM.BLUE, role: 'forward', slotKey: 'st', position: { x: 175, y: -120 } },
    { playerId: 4, teamId: TEAM.BLUE, role: 'goalkeeper', slotKey: 'gk', position: { x: 175, y: 150 } },
  ] };
  fixture.system.handleGameStart();
  fixture.system.handleGameEnd(TEAM.RED);

  assert.equal(fixture.system.state.phase, PHASE.FORMATION);
  assert.deepEqual(fixture.room.players.map(player => player.team.id),
    [TEAM.RED, TEAM.RED, TEAM.SPECTATORS, TEAM.SPECTATORS, TEAM.BLUE, TEAM.BLUE]);
  assert.deepEqual([...postMatch[0].assignments], [
    [1, TEAM.RED], [2, TEAM.RED], [5, TEAM.BLUE], [6, TEAM.BLUE],
  ]);
  assert.deepEqual(postMatch[0].preservedAssignments.map(entry => entry.playerId), [1, 2]);
  fixture.system.finalize();
});

test("releasing a formation position cancels the pending match transition", () => {
  const fixture = createFixture({ systemOptions: { config: { matchStartDelaySeconds: 5 } } });
  const { system, scheduled } = fixture;
  for (let id = 1; id <= 6; id++) fixture.addPlayer(id);
  system.state.phase = PHASE.FORMATION;
  system.state.captainStage = "positions";
  system.state.assignments = new Map(Array.from({ length: 6 }, (_, i) => [i + 1, i < 3 ? TEAM.RED : TEAM.BLUE]));
  system.handleFormationComplete({ assignments: [...system.state.assignments]
    .map(([playerId, teamId]) => ({ playerId, teamId })) });
  const timer = system.state.matchStartTimer;
  assert.equal(timer.delay, 5_000);
  system.handleFormationSelectionChanged();
  assert.equal(system.state.matchStartTimer, null);
  assert.equal(system.state.formationLineup, null);
  assert.equal(scheduled.has(timer), false);
  timer.callback();
  assert.equal(system.state.phase, PHASE.FORMATION);
  system.finalize();
});

test('owner-only solo test match bypasses roster fallback and missing-team pauses until exit', () => {
  const f = createFixture();
  f.addPlayer(1).auth = OWNER_AUTH;
  f.addPlayer(2).auth = 'other-auth';
  assert.equal(f.system.openTestPhase('match', { ownerId: 2 }), false);
  f.removePlayer(2);
  assert.equal(f.system.openTestPhase('match', { ownerId: 1 }), true);
  f.system.evaluateRoster();
  assert.equal(f.system.state.phase, 'match');
  assert.deepEqual(f.system.getMatchVacancies(), []);
  f.system.handlePlayerTeamChange(1, TEAM.BLUE);
  assert.equal(f.system.state.lockedMatchTeams.get(1), TEAM.BLUE);
  assert.equal(f.system.endTestMode(), true);
  assert.equal(f.system.state.phase, 'warmup');
  assert.equal(f.system.state.testMode, null);
  f.system.finalize();
});

test('solo formation test opens selection immediately and never auto-starts a match', () => {
  const rosters = [];
  const f = createFixture({ systemOptions: { onDraftRosterChanged: data => rosters.push(data) } });
  f.addPlayer(1).auth = OWNER_AUTH;
  assert.equal(f.system.openTestPhase('formation', { ownerId: 1 }), true);
  assert.equal(f.system.state.captainTimer, null);
  assert.equal(rosters.at(-1).testMode, true);
  assert.equal(rosters.at(-1).assignments.get(1), TEAM.RED);
  f.system.handleFormationComplete({ assignments: [{ playerId: 1, teamId: TEAM.RED }] });
  assert.equal(f.system.state.matchStartTimer, null);
  f.system.evaluateRoster();
  assert.equal(f.system.state.phase, 'formation');
  f.removePlayer(1);
  assert.equal(f.system.state.phase, 'warmup');
  assert.equal(f.system.state.testMode, null);
  f.system.finalize();
});

test('penalty test selects the requested map and ends without persisting special mode', () => {
  const f = createFixture();
  f.addPlayer(1).auth = OWNER_AUTH;
  for (const side of ['red', 'blue']) {
    f.system.openTestPhase(`penalty_${side}`, { ownerId: 1 });
    assert.equal(f.room.currentStadium.type, `penalty_${side}`);
    assert.equal(f.system.state.phase, 'penalty');
    f.system.evaluateRoster();
    assert.equal(f.system.state.phase, 'penalty');
  }
  f.system.endTestMode();
  assert.equal(f.system.state.phase, 'warmup');
  f.system.finalize();
});

function createFixture({ random = () => 0, systemOptions = {} } = {}) {
  const operations = [];
  const sessionsMap = new Map();
  const scheduled = new Set();
  const room = {
    players: [],
    currentStadium: null,
    scoreLimit: null,
    timeLimit: null,
    getPlayer(playerId) {
      return this.players.find((player) => player.id === playerId) ?? null;
    },
    setPlayerTeam(playerId, teamId) {
      const player = this.getPlayer(playerId);
      if (player) player.team = { id: teamId };
      operations.push(["team", playerId, teamId]);
    },
    setCurrentStadium(stadium) {
      this.currentStadium = stadium;
      operations.push(["stadium", stadium.type]);
    },
    setScoreLimit(value) {
      this.scoreLimit = value;
      operations.push(["score", value]);
    },
    setTimeLimit(value) {
      this.timeLimit = value;
      operations.push(["time", value]);
    },
    startGame() {
      operations.push(["start"]);
    },
    stopGame() {
      operations.push(["stop"]);
    },
    sendAnnouncement(message, playerId) {
      operations.push(["announcement", playerId, message]);
    },
  };
  const system = createMatchFlowSystem({
    getRoom: () => room,
    sessions: { get: (playerId) => sessionsMap.get(playerId) ?? null },
    OperationType,
    random,
    loadStadium: (type) => ({ type }),
    scheduleTimeout(callback, delay) {
      const timer = { callback, delay, unref() {} };
      scheduled.add(timer);
      return timer;
    },
    cancelTimeout(timer) {
      scheduled.delete(timer);
    },
    ...systemOptions,
    config: { matchStartDelaySeconds: 0, mapTransitionMs: 0, postMatchDelayMs: 0,
      forfeitPlayerCount: -1, ...systemOptions.config },
  });

  function addPlayer(id, stats = {}) {
    const player = { id, name: `P${id}`, team: { id: TEAM.SPECTATORS } };
    room.players.push(player);
    sessionsMap.set(id, {
      login: true,
      afk: false,
      language: "tr",
      stats: { wins: 0, losses: 0, rankPoints: 0, ...stats },
    });
    system.handleAuthenticated(player);
    return player;
  }

  function removePlayer(id) {
    sessionsMap.delete(id);
    room.players = room.players.filter((player) => player.id !== id);
    system.handlePlayerLeave({ id });
  }

  function chat(playerId, text) {
    return system.handleOperationReceived(OperationType.SendChat, {
      byId: playerId,
      text,
    });
  }

  return { addPlayer, chat, operations, removePlayer, room, scheduled, system, sessionsMap };
}

test('admin team packets reject sent-off players, forged actors and automatic bulk teams', t => {
  const f = createFixture({ systemOptions: { isPlayerExcluded: id => id === 15 } });
  t.after(() => f.system.finalize());
  for (let id = 1; id <= 15; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.matchTeamSize = 7;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 2]]);
  f.room.getPlayer(1).isAdmin = true;
  const packet = (playerId, team, byId = 1) => f.system.handleOperationReceived(OperationType.SetPlayerTeam,
    { playerId, team: { id: team }, byId });
  assert.equal(packet(15, 1), false, 'a red card cannot be bypassed');
  assert.equal(packet(15, 0), true, 'an admin may still remove a sent-off player');
  assert.equal(packet(3, 1, 2), false, 'non-admin cannot move another player');
  assert.equal(packet(2, 0, 2), false, 'self moves cannot bypass the locked match roster');
  assert.equal(packet(999, 1), false);
  assert.equal(packet(3, 3), false);
  assert.equal(f.system.handleOperationReceived(OperationType.AutoTeams, { byId: 1 }), false);
  assert.equal(f.system.handleOperationReceived(OperationType.SetPlayerTeam,
    { playerId: 3, team: { id: 1 }, byId: 0 }), true, 'internal host operations remain available');
});

test("gecici harita gecisi fazi, limitleri ve takimlari test icin hazirlar", () => {
  const fixture = createFixture();
  fixture.system.initialize();
  for (let id = 1; id <= 4; id += 1) fixture.addPlayer(id);

  assert.equal(fixture.system.openTestPhase(PHASE.MATCH), true);
  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.equal(fixture.room.currentStadium.type, PHASE.MATCH);
  assert.equal(fixture.room.scoreLimit, 0);
  assert.deepEqual(
    fixture.room.players.map((player) => player.team.id),
    [TEAM.RED, TEAM.BLUE, TEAM.RED, TEAM.BLUE],
  );

  assert.equal(fixture.system.openTestPhase(PHASE.LITTLE_MATCH), true);
  assert.equal(fixture.system.state.phase, PHASE.LITTLE_MATCH);
  assert.equal(fixture.room.currentStadium.type, PHASE.LITTLE_MATCH);
  assert.equal(fixture.room.scoreLimit, 5);

  fixture.addPlayer(5); fixture.addPlayer(6);
  assert.equal(fixture.system.openTestPhase(PHASE.FORMATION), true);
  assert.equal(fixture.system.state.phase, PHASE.FORMATION);
  assert.equal(fixture.room.currentStadium.type, PHASE.FORMATION);
  assert.ok(fixture.room.players.every((player) => player.team.id === TEAM.SPECTATORS));
});

test("dizilis sistemi bagliyken draft bitince mevkiler beklenir ve sonra ana mac acilir", () => {
  const drafts = [];
  const fixture = createFixture({
    systemOptions: {
      onDraftComplete(payload) {
        drafts.push(payload);
        return true;
      },
    },
  });
  fixture.system.initialize();
  for (let id = 1; id <= 10; id += 1) fixture.addPlayer(id);
  fixture.chat(1, "+");
  fixture.chat(2, "+");
  fixture.system.selectCaptains();

  while (fixture.system.state.captainStage === "draft") {
    const teamId = fixture.system.state.pickTeam;
    const captainId = fixture.system.state.captains[teamId];
    const target = fixture.room.players.find(
      (player) => !fixture.system.state.assignments.has(player.id),
    );
    fixture.chat(captainId, String(target.id));
  }

  assert.equal(fixture.system.state.phase, PHASE.FORMATION);
  assert.equal(fixture.system.state.captainStage, "positions");
  assert.equal(drafts.length, 1);
  assert.equal(fixture.room.currentStadium.type, PHASE.FORMATION);

  const lineup = {
    assignments: [...fixture.system.state.assignments].map(([playerId, teamId]) => ({
      playerId,
      teamId,
      slotKey: `slot-${playerId}`,
    })),
  };
  assert.equal(fixture.system.handleFormationComplete(lineup), true);
  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.equal(fixture.room.currentStadium.type, PHASE.MATCH);
});

function createDraftFixture(playerCount = 16, options = {}) {
  const fixture = createFixture(options);
  fixture.system.initialize();
  for (let id = 1; id <= playerCount; id += 1) fixture.addPlayer(id);
  fixture.chat(1, "+");
  fixture.chat(2, "+");
  assert.equal(fixture.system.selectCaptains(), true);
  assert.equal(fixture.system.state.captains[TEAM.RED], 1);
  assert.equal(fixture.system.state.captains[TEAM.BLUE], 2);
  return fixture;
}

function reconnectPlayer(f, oldId, newId = 25) {
  f.room.players.push({ ...f.room.getPlayer(oldId), id: newId });
  f.sessionsMap.set(newId, { ...f.sessionsMap.get(oldId) });
  f.system.replacePlayer(oldId, newId);
  // The ghost handoff suppresses the old connection's normal leave handling.
  f.room.players = f.room.players.filter(player => player.id !== oldId);
  f.sessionsMap.delete(oldId);
  return newId;
}

function draftPickTimer(f) {
  const timers = [...f.scheduled].filter(timer => timer.delay === 20000);
  assert.equal(timers.length, 1, 'one deadline per active draft turn');
  return timers[0];
}

test('draft timeout selects the first real spectator in native list order and renews each turn', t => {
  const excluded = new Set([6]);
  const f = createDraftFixture(14, { systemOptions: { isPlayerExcluded: id => excluded.has(id) } });
  t.after(() => f.system.finalize());
  f.sessionsMap.get(3).afk = true;
  f.sessionsMap.get(4).login = false;
  f.sessionsMap.get(5).afk = true;
  const first = f.room.getPlayer(10);
  f.room.players = [f.room.getPlayer(3), f.room.getPlayer(4), f.room.getPlayer(5), f.room.getPlayer(6),
    first, ...f.room.players.filter(p => ![3, 4, 5, 6, 10].includes(p.id))];
  const before = draftPickTimer(f);
  assert.equal(first.team.id, 0);
  before.callback();
  assert.equal(first.team.id, TEAM.RED);
  assert.equal(f.system.state.assignments.get(10), TEAM.RED);
  const next = draftPickTimer(f);
  assert.notEqual(next, before);
  assert.equal(f.system.state.pickTeam, TEAM.BLUE);
  before.callback();
  assert.equal(f.system.state.assignments.has(7), false, 'old callback cannot select twice');
  next.callback();
  assert.equal(f.system.state.assignments.get(7), TEAM.BLUE);
  for (const id of [3, 4, 5, 6]) assert.equal(f.room.getPlayer(id).team.id, 0);
});

test('a successful manual draft pick cancels the old deadline, an invalid choice does not renew it', t => {
  const f = createDraftFixture(14); t.after(() => f.system.finalize());
  const old = draftPickTimer(f);
  f.chat(1, '999');
  assert.equal(draftPickTimer(f), old);
  f.chat(1, '3');
  const next = draftPickTimer(f);
  assert.notEqual(next, old);
  old.callback();
  assert.equal(f.system.state.assignments.has(4), false);
  next.callback();
  assert.equal(f.system.state.assignments.get(4), TEAM.BLUE);
});

for (const cleanup of ['handleGameStop', 'finalize']) {
  test(`draft auto selection cancels on ${cleanup}`, () => {
    const f = createDraftFixture(14), timer = draftPickTimer(f);
    f.system[cleanup]();
    const before = [...f.system.state.assignments];
    timer.callback();
    assert.deepEqual([...f.system.state.assignments], before);
    assert.equal(f.scheduled.has(timer), false);
    f.system.finalize();
  });
}

test('paused selection repeats every twenty seconds and gives a manual pick a fresh deadline', t => {
  const f = createRecruitmentFixture(); t.after(() => f.system.finalize());
  f.removePlayer(3); f.removePlayer(5); f.removePlayer(7);
  const record = f.system.state.pausedRecruitment.teams.get(TEAM.RED);
  const first = record.pickWindow.timer;
  assert.equal(first.delay, 20000);
  f.sessionsMap.get(15).afk = true;
  // The displayed/native order, not the numeric ID order, determines the top spectator.
  f.room.players = [f.room.getPlayer(17), ...f.room.players.filter(p => p.id !== 17)];
  f.setTime(20000); first.callback();
  assert.equal(f.room.getPlayer(17).team.id, TEAM.RED);
  assert.equal(f.room.getPlayer(15).team.id, TEAM.SPECTATORS);
  const second = record.pickWindow.timer;
  assert.equal(second.delay, 20000); assert.notEqual(second, first);
  f.setTime(25000); f.chat(1, '16');
  assert.equal(f.room.getPlayer(16).team.id, TEAM.RED);
  const third = record.pickWindow.timer;
  assert.equal(third.delay, 20000); assert.notEqual(third, second);
  second.callback();
  assert.equal(f.room.getPlayer(18).team.id, TEAM.SPECTATORS);
  f.setTime(45000); third.callback();
  assert.equal(f.room.getPlayer(18).team.id, TEAM.RED);
  assert.equal(record.pickWindow, null, 'stop when the team is full');
});

test('both paused teams revalidate the pool and cannot take the same spectator', t => {
  const f = createRecruitmentFixture(); t.after(() => f.system.finalize());
  f.removePlayer(3); f.removePlayer(4);
  const red = f.system.state.pausedRecruitment.teams.get(1).pickWindow.timer;
  const blue = f.system.state.pausedRecruitment.teams.get(2).pickWindow.timer;
  f.removePlayer(15);
  f.setTime(20000); red.callback(); blue.callback();
  assert.equal(f.room.getPlayer(16).team.id, 1);
  assert.equal(f.room.getPlayer(17).team.id, 2);
  assert.equal(f.system.state.lockedMatchTeams.get(16), 1);
  assert.equal(f.system.state.lockedMatchTeams.get(17), 2);
});


test('formation reconnect drops a pending captain candidacy without restarting signup', t => {
  const f = createFixture(); t.after(() => f.system.finalize());
  f.system.initialize();
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  f.chat(1, '+');
  const timer = f.system.state.captainTimer;
  const newId = reconnectPlayer(f, 1);
  assert.equal(f.system.state.captainCandidates.has(1), false);
  assert.equal(f.system.state.captainCandidates.has(newId), false);
  assert.equal(f.system.state.captainStage, 'signup');
  assert.equal(f.system.state.captainTimer, timer);
  assert.equal(f.system.selectCaptains(), true);
  assert.ok(!Object.values(f.system.state.captains).includes(newId));
});

test('formation captain reconnect before drafting teammates reopens signup while preserving teams', t => {
  const f = createDraftFixture(10); t.after(() => f.system.finalize());
  const blueCaptain = f.system.state.captains[TEAM.BLUE];
  const newId = reconnectPlayer(f, f.system.state.captains[TEAM.RED]);
  assert.equal(f.system.state.captains[TEAM.RED], null);
  assert.equal(f.system.state.captains[TEAM.BLUE], blueCaptain);
  assert.equal(f.system.state.assignments.get(newId), TEAM.RED);
  assert.equal(f.system.state.assignments.get(blueCaptain), TEAM.BLUE);
  assert.equal(f.system.state.captainStage, 'signup');
  assert.ok(f.system.state.captainTimer);
  f.chat(3, '+');
  f.system.state.captainTimer.callback();
  assert.equal(f.system.state.captainStage, 'draft');
  assert.equal(f.system.state.captains[TEAM.RED], 3);
  assert.equal(f.system.state.assignments.get(newId), TEAM.RED);
  assert.equal(f.system.state.captains[TEAM.BLUE], blueCaptain);
});

test('formation captain reconnect reopens signup even when teammates already exist', t => {
  const f = createDraftFixture(10); t.after(() => f.system.finalize());
  const oldId = f.system.state.captains[TEAM.RED];
  f.chat(oldId, '3');
  const otherCaptain = f.system.state.captains[TEAM.BLUE];
  const newId = reconnectPlayer(f, oldId);
  assert.equal(f.system.state.captains[TEAM.RED], null);
  assert.equal(f.system.state.captains[TEAM.BLUE], otherCaptain);
  assert.equal(f.system.state.assignments.get(newId), TEAM.RED);
  assert.equal(f.system.state.assignments.get(3), TEAM.RED);
  assert.equal(f.system.state.captainStage, 'signup');
  assert.ok(f.system.state.captainTimer);
  f.chat(3, '+');
  f.system.state.captainTimer.callback();
  assert.equal(f.system.state.captains[TEAM.RED], 3);
  assert.equal(f.system.state.captainStage, 'draft');
  f.chat(f.system.state.captains[TEAM.BLUE], '4');
  f.chat(3, '5');
  assert.equal(f.system.state.assignments.get(5), TEAM.RED);
});

test('team streak record snapshots the latest winning roster, survives a later loss and includes shootout winners', async () => {
  const f = createFixture();
  for (let id = 1; id <= 8; id++) f.addPlayer(id);
  const teams = new Map(Array.from({ length: 8 }, (_, i) => [i + 1, i < 4 ? 1 : 2]));
  const end = winner => {
    f.system.state.phase = PHASE.MATCH;
    f.system.state.lockedMatchTeams = new Map(teams);
    f.system.handleGameStart(); f.system.handleGameEnd(winner);
  };
  end(1);
  assert.equal((await f.system.getStreakRecord()).count, 1);
  f.room.getPlayer(4).name = '[4] New roster';
  end(1);
  assert.deepEqual((await f.system.getStreakRecord()).players, ['P1', 'P2', 'P3', 'New roster']);
  end(2);
  assert.equal(f.system.state.winStreak.count, 1);
  assert.equal(f.system.state.winStreak.teamId, 2);
  assert.equal((await f.system.getStreakRecord()).count, 2);
  f.system.state.phase = PHASE.SHOOTOUT;
  f.system.state.lockedMatchTeams = new Map(teams);
  for (const p of f.room.players) p.team = { id: 0 };
  f.system.completeShootout(2);
  assert.equal(f.system.state.winStreak.count, 2);
  assert.deepEqual((await f.system.getStreakRecord()).players, ['P5', 'P6', 'P7', 'P8']);
  f.system.initialize();
  assert.equal(f.system.state.winStreak.count, 0);
  assert.equal((await f.system.getStreakRecord()).count, 2);
  f.system.finalize();
});

for (const winner of [1, 2]) for (const waitingCount of [4, 7]) {
  test(`formation captain for team ${3 - winner} admits outsiders only with a vacancy (${waitingCount} waiting)`, () => {
    const f = createFixture({ systemOptions: { onDraftComplete: () => true } });
    for (let id = 1; id <= 14 + waitingCount; id++) f.addPlayer(id);
    f.system.state.phase = PHASE.MATCH;
    f.system.state.lockedMatchTeams = new Map(Array.from({ length: 14 }, (_, i) => [i + 1, i < 7 ? winner : 3 - winner]));
    f.system.handleGameStart(); f.system.handleGameEnd(winner);
    assert.equal(f.system.state.captainStage, 'signup');
    f.chat(8, '+'); // A former loser is now a spectator.
    assert.equal(f.system.state.captainCandidates.has(8), waitingCount < 7);
    assert.equal(f.system.selectCaptains(), true);
    const chosen = f.system.state.captains[3 - winner];
    assert.equal(chosen, waitingCount < 7 ? 8 : 15);
    assert.equal(f.system.state.assignments.get(chosen), 3 - winner);
    assert.equal([...f.system.state.assignments.values()].filter(t => t === winner).length, 7);
    assert.equal([...f.system.state.assignments.values()].filter(t => t === 3 - winner).length,
      waitingCount < 7 ? waitingCount + 1 : 7);
    f.system.finalize();
  });
}

test('four players start 2v2, little match survives two/three players and closes at one', () => {
  const f = createFixture(); f.system.initialize();
  for (let id = 1; id <= 3; id++) f.addPlayer(id);
  assert.equal(f.system.state.phase, PHASE.WARMUP);
  f.addPlayer(4);
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  assert.equal(f.room.scoreLimit, 5);
  assert.deepEqual(f.room.players.map(p => p.team.id), [1, 2, 1, 2]);
  f.removePlayer(4); assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  f.removePlayer(3); assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  f.removePlayer(2); assert.equal(f.system.state.phase, PHASE.WARMUP);
  f.system.finalize();
});

test("kucuk mac bitince takimlar fizik adimindan sonra karilir ve yeni oyun baslar", async () => {
  const fixture = createFixture({ random: () => 0 });
  fixture.system.initialize();
  for (let id = 1; id <= 6; id += 1) fixture.addPlayer(id);
  const teamsBefore = fixture.room.players.map((player) => player.team.id);
  const startsBefore = fixture.operations.filter(([name]) => name === "start").length;

  assert.equal(fixture.system.handleGameEnd(TEAM.RED), true);
  assert.equal(fixture.operations.filter(([name]) => name === "start").length, startsBefore,
    'a native game-end callback must not create a new game mid-frame');
  await Promise.resolve();

  const teamsAfter = fixture.room.players.map((player) => player.team.id);
  assert.notDeepEqual(teamsAfter, teamsBefore);
  assert.equal(fixture.room.scoreLimit, 5);
  assert.equal(
    fixture.operations.filter(([name]) => name === "start").length,
    startsBefore + 1,
  );
});

for (const invalidation of ['stop', 'finalize', 'phase', 'game']) {
  test(`queued little-match remix ignores a stale ${invalidation}`, () => {
    const callbacks = [];
    const f = createFixture({ systemOptions: { runAfterGameTick: cb => callbacks.push(cb) } });
    try {
      f.system.initialize();
      for (let id = 1; id <= 6; id++) f.addPlayer(id);
      f.room.gameState = {};
      callbacks.length = 0;
      f.system.handleGameEnd(TEAM.RED);
      assert.equal(callbacks.length, 1);
      const starts = f.operations.filter(([name]) => name === 'start').length;
      if (invalidation === 'stop') { f.room.gameState = null; f.system.handleGameStop(); }
      if (invalidation === 'finalize') f.system.finalize();
      if (invalidation === 'phase') f.system.state.phase = PHASE.WARMUP;
      if (invalidation === 'game') f.room.gameState = {};
      callbacks[0]();
      assert.equal(f.operations.filter(([name]) => name === 'start').length, starts);
    } finally { f.system.finalize(); }
  });
}

test("on oyuncuda en tecrubeli iki aday kaptan olur ve 5v5 secim tamamlanir", () => {
  const fixture = createFixture();
  fixture.system.initialize();
  for (let id = 1; id <= 10; id += 1) {
    fixture.addPlayer(id, {
      wins: id === 3 ? 20 : id === 2 ? 10 : 0,
      losses: id === 3 ? 5 : id === 2 ? 2 : 0,
      rankPoints: id * 10,
    });
  }

  assert.equal(fixture.system.state.phase, PHASE.FORMATION);
  assert.ok(fixture.room.players.every((player) => player.team.id === TEAM.SPECTATORS));
  assert.equal(fixture.chat(1, "+"), false);
  assert.equal(fixture.chat(2, "+"), false);
  assert.equal(fixture.chat(3, "+"), false);
  assert.equal(fixture.system.selectCaptains(), true);
  assert.equal(fixture.system.state.captains[TEAM.RED], 3);
  assert.equal(fixture.system.state.captains[TEAM.BLUE], 2);

  while (fixture.system.state.phase === PHASE.FORMATION) {
    const teamId = fixture.system.state.pickTeam;
    const captainId = fixture.system.state.captains[teamId];
    const target = fixture.room.players.find(
      (player) => !fixture.system.state.assignments.has(player.id),
    );
    assert.ok(target);
    assert.equal(fixture.chat(captainId, String(target.id)), false);
  }

  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.equal(fixture.room.currentStadium.type, PHASE.MATCH);
  assert.equal(
    fixture.room.players.filter((player) => player.team.id === TEAM.RED).length,
    5,
  );
  assert.equal(
    fixture.room.players.filter((player) => player.team.id === TEAM.BLUE).length,
    5,
  );
});

test("tek sayida takimlar esit kurulur ve bir oyuncu specte kalir", () => {
  const fixture = createFixture();
  fixture.system.initialize();
  for (let id = 1; id <= 11; id += 1) fixture.addPlayer(id, { wins: id });
  fixture.chat(11, "+");
  fixture.chat(10, "+");
  fixture.system.selectCaptains();

  while (fixture.system.state.phase === PHASE.FORMATION) {
    const captainId = fixture.system.state.captains[fixture.system.state.pickTeam];
    const target = fixture.room.players.find(
      (player) => !fixture.system.state.assignments.has(player.id),
    );
    fixture.chat(captainId, String(target.id));
  }

  const counts = [TEAM.SPECTATORS, TEAM.RED, TEAM.BLUE].map(
    (teamId) => fixture.room.players.filter((player) => player.team.id === teamId).length,
  );
  assert.deepEqual(counts, [1, 5, 5]);
});

test("on besten fazla oyuncuda takim basi yedi siniri asilmaz", () => {
  const fixture = createFixture();
  fixture.system.initialize();
  for (let id = 1; id <= 16; id += 1) fixture.addPlayer(id, { wins: id });
  fixture.chat(16, "+");
  fixture.chat(15, "+");
  fixture.system.selectCaptains();

  while (fixture.system.state.phase === PHASE.FORMATION) {
    const captainId = fixture.system.state.captains[fixture.system.state.pickTeam];
    const target = fixture.room.players.find(
      (player) => !fixture.system.state.assignments.has(player.id),
    );
    fixture.chat(captainId, String(target.id));
  }

  assert.equal(
    fixture.room.players.filter((player) => player.team.id === TEAM.RED).length,
    7,
  );
  assert.equal(
    fixture.room.players.filter((player) => player.team.id === TEAM.BLUE).length,
    7,
  );
  assert.equal(
    fixture.room.players.filter((player) => player.team.id === TEAM.SPECTATORS).length,
    2,
  );
});

test("oyuncu secimi kirmizi kaptanla baslar ve normalde sirayla devam eder", () => {
  const fixture = createDraftFixture();

  for (const [teamId, captainId, playerId] of [
    [TEAM.RED, 1, 3],
    [TEAM.BLUE, 2, 4],
    [TEAM.RED, 1, 5],
    [TEAM.BLUE, 2, 6],
  ]) {
    assert.equal(fixture.system.state.pickTeam, teamId);
    fixture.chat(captainId, String(playerId));
    assert.equal(fixture.room.getPlayer(playerId).team.id, teamId);
  }

  assert.equal(fixture.system.state.pickTeam, TEAM.RED);
});

test("ilk 60 saniyede yalniz kaptanlar secer, sure dolunca takim uyeleri sirayla secebilir", () => {
  let currentTime = 10_000;
  const fixture = createFixture({ systemOptions: { now: () => currentTime } });
  fixture.system.initialize();
  for (let id = 1; id <= 10; id += 1) fixture.addPlayer(id);
  fixture.chat(1, "+");
  fixture.chat(2, "+");
  assert.equal(fixture.system.selectCaptains(), true);
  fixture.chat(1, "3");
  fixture.chat(2, "5");

  fixture.chat(3, "4");
  assert.equal(fixture.room.getPlayer(4).team.id, TEAM.SPECTATORS);

  const accessTimer = [...fixture.scheduled].find(timer => timer !== fixture.system.state.captainTimer);
  assert.ok(accessTimer);
  currentTime += 60_000;
  accessTimer.callback();
  assert.equal(fixture.system.state.draftTeamAccess, true);

  fixture.chat(5, "4");
  assert.equal(fixture.room.getPlayer(4).team.id, TEAM.SPECTATORS);
  fixture.chat(3, "4");
  assert.equal(fixture.room.getPlayer(4).team.id, TEAM.RED);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);
  fixture.chat(5, "6");
  assert.equal(fixture.room.getPlayer(6).team.id, TEAM.BLUE);
});

test("bir dakikalik kaptan erisimi dizilis mevki secimine tasinmaz", () => {
  let currentTime = 0;
  const fixture = createFixture({
    systemOptions: {
      now: () => currentTime,
      onDraftComplete() { return true; },
    },
  });
  fixture.system.initialize();
  for (let id = 1; id <= 10; id += 1) fixture.addPlayer(id);
  fixture.chat(1, "+");
  fixture.chat(2, "+");
  fixture.system.selectCaptains();
  while (fixture.system.state.captainStage === "draft") {
    const captainId = fixture.system.state.captains[fixture.system.state.pickTeam];
    const target = fixture.room.players.find(player => !fixture.system.state.assignments.has(player.id));
    fixture.chat(captainId, String(target.id));
  }

  const accessTimer = [...fixture.scheduled].find(timer => timer !== fixture.system.state.captainTimer);
  assert.ok(accessTimer);
  currentTime = 60_000;
  accessTimer.callback();
  assert.equal(fixture.system.state.captainStage, "positions");
  assert.equal(fixture.system.state.draftTeamAccess, false);
});

test("mavi takim iki kisi eksilirse esitlenene kadar arka arkaya secer", () => {
  const fixture = createDraftFixture();
  for (const [captainId, playerId] of [[1, 3], [2, 4], [1, 5], [2, 6], [1, 7]]) {
    fixture.chat(captainId, String(playerId));
  }

  fixture.removePlayer(4);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);

  fixture.chat(1, "8");
  assert.equal(fixture.room.getPlayer(8).team.id, TEAM.SPECTATORS);
  fixture.chat(2, "8");
  assert.equal(fixture.room.getPlayer(8).team.id, TEAM.BLUE);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);

  fixture.chat(1, "9");
  assert.equal(fixture.room.getPlayer(9).team.id, TEAM.SPECTATORS);
  fixture.chat(2, "9");
  assert.equal(fixture.room.getPlayer(9).team.id, TEAM.BLUE);
  assert.equal(fixture.system.state.pickTeam, TEAM.RED);

  fixture.chat(1, "10");
  assert.equal(fixture.room.getPlayer(10).team.id, TEAM.RED);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);
});

test("kirmizi takim eksildiginde once farki kapatir sonra sira maviye gecer", () => {
  const fixture = createDraftFixture();
  for (const [captainId, playerId] of [
    [1, 3], [2, 4], [1, 5], [2, 6], [1, 7], [2, 8],
  ]) {
    fixture.chat(captainId, String(playerId));
  }

  fixture.removePlayer(3);
  fixture.removePlayer(5);
  assert.equal(fixture.system.state.pickTeam, TEAM.RED);

  fixture.chat(1, "9");
  assert.equal(fixture.room.getPlayer(9).team.id, TEAM.RED);
  assert.equal(fixture.system.state.pickTeam, TEAM.RED);
  fixture.chat(2, "10");
  assert.equal(fixture.room.getPlayer(10).team.id, TEAM.SPECTATORS);

  fixture.chat(1, "10");
  assert.equal(fixture.room.getPlayer(10).team.id, TEAM.RED);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);
  fixture.chat(2, "11");
  assert.equal(fixture.room.getPlayer(11).team.id, TEAM.BLUE);
  assert.equal(fixture.system.state.pickTeam, TEAM.RED);
});

test("ayrilma takim hedefini dusururse son secilen fazla oyuncu specte kalir ve esit mac baslar", () => {
  const fixture = createDraftFixture(14);
  for (let playerId = 3; playerId <= 13; playerId += 1) {
    fixture.chat(playerId % 2 === 1 ? 1 : 2, String(playerId));
  }
  assert.equal(fixture.system.state.phase, PHASE.FORMATION);
  assert.equal(fixture.room.getPlayer(13).team.id, TEAM.RED);

  fixture.removePlayer(4);

  assert.equal(fixture.system.state.targetTeamSize, 6);
  assert.equal(fixture.room.getPlayer(13).team.id, TEAM.SPECTATORS);
  assert.equal(fixture.system.state.assignments.has(13), false);
  assert.equal(fixture.room.getPlayer(1).team.id, TEAM.RED);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);

  fixture.chat(2, "14");
  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.deepEqual(
    [TEAM.SPECTATORS, TEAM.RED, TEAM.BLUE].map(
      (teamId) => fixture.room.players.filter((player) => player.team.id === teamId).length,
    ),
    [1, 6, 6],
  );
  assert.equal(fixture.room.getPlayer(13).team.id, TEAM.SPECTATORS);
});

test("kaptan ayrilinca kadro korunur ve eksik takima yeni kaptan secilir", () => {
  const fixture = createDraftFixture();
  fixture.chat(1, "3");
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);

  fixture.removePlayer(2);
  assert.equal(fixture.system.state.captainStage, "signup");
  fixture.chat(1, "+");
  fixture.chat(3, "+");
  assert.equal(fixture.system.selectCaptains(), true);
  assert.equal(fixture.system.state.captains[TEAM.RED], 1);
  assert.equal(fixture.room.getPlayer(3).team.id, TEAM.RED);
  assert.equal(fixture.system.state.captains[TEAM.BLUE], 4);
  assert.equal(fixture.system.state.pickTeam, TEAM.BLUE);
  fixture.chat(4, "5");
  assert.equal(fixture.room.getPlayer(5).team.id, TEAM.BLUE);
  assert.equal(fixture.system.state.pickTeam, TEAM.RED);
});

test('captain signup accepts only plus signs, fills missing volunteers and randomizes team assignment', () => {
  for (const randomValue of [0, 0.9]) {
    const f = createFixture({ random: () => randomValue });
    for (let id = 1; id <= 10; id++) f.addPlayer(id, { wins: id });
    assert.equal(f.system.state.gameRunning, true);
    assert.ok([...f.scheduled].some(timer => timer.delay === 10000));
    assert.equal(f.chat(1, '+x'), true);
    assert.equal(f.chat(1, '+++'), false);
    assert.equal(f.system.selectCaptains(), true);
    assert.deepEqual(new Set(Object.values(f.system.state.captains)), new Set([1, 10]));
    assert.equal(f.system.state.captains[randomValue < 0.5 ? 1 : 2], 1);
    f.system.finalize();
  }
  const f = createFixture();
  for (let id = 1; id <= 10; id++) f.addPlayer(id, { wins: id });
  f.system.selectCaptains();
  assert.deepEqual(new Set(Object.values(f.system.state.captains)), new Set([10, 9]));
  f.system.finalize();
});

test('formation minimum remains independent of the four-player little-match threshold', () => {
  const f = createDraftFixture(10);
  for (const id of [10, 9, 8, 7]) f.removePlayer(id);
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  f.removePlayer(6);
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  const other = createDraftFixture(10);
  for (const p of other.room.players.filter(p => p.id > 3)) other.sessionsMap.get(p.id).afk = true;
  other.system.evaluateRoster();
  assert.equal(other.system.state.phase, PHASE.WARMUP);
});

for (const remaining of [6]) test(`production formation falls back with ${remaining} active players`, t => {
  const f = createDraftFixture(10, { systemOptions: { config: { forfeitPlayerCount: 3 } } });
  t.after(() => f.system.finalize());
  for (let id = 10; id > remaining; id--) f.removePlayer(id);
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  assert.equal(f.system.state.captainStage, 'idle');
  assert.equal(f.system.state.captainTimer, null);
  assert.equal(f.system.state.matchStartTimer, null);
  assert.equal(f.room.players.filter(p => p.team.id === 1).length, Math.ceil(remaining / 2));
  assert.equal(f.room.players.filter(p => p.team.id === 2).length, Math.floor(remaining / 2));
  assert.equal(f.system.handleFormationComplete({ assignments: [] }), false);

  for (let id = remaining + 1; id <= 9; id++) f.addPlayer(id);
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  f.addPlayer(10);
  assert.equal(f.system.state.phase, PHASE.FORMATION);
});

test('production formation can still complete four versus four after two departures', t => {
  const f = createDraftFixture(10, { systemOptions: { config: { forfeitPlayerCount: 3 },
    onDraftComplete: () => true } });
  t.after(() => f.system.finalize());
  f.removePlayer(10); f.removePlayer(9);
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  for (let i = 0; i < 10 && f.system.state.captainStage === 'draft'; i++) {
    const candidate = f.room.players.find(p => !f.system.state.assignments.has(p.id));
    assert.ok(candidate);
    f.chat(f.system.state.captains[f.system.state.pickTeam], String(candidate.id));
  }
  assert.equal(f.system.state.captainStage, 'positions');
  const assignments = [...f.system.state.assignments].map(([playerId, teamId]) => ({ playerId, teamId }));
  assert.equal(f.system.handleFormationComplete({ assignments }), true);
  assert.equal(f.system.state.phase, PHASE.MATCH);
  assert.deepEqual([...f.system.state.matchTeamSizes], [[1, 4], [2, 4]]);
});

test('post-match rotation with seven eligible players preserves a four-versus-three lineup', t => {
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3 } } });
  t.after(() => f.system.finalize());
  for (let id = 1; id <= 7; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map(Array.from({ length: 7 }, (_, i) => [i + 1, i < 4 ? 1 : 2]));
  f.system.handleGameStart(); f.system.handleGameEnd(1);
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  assert.equal(f.system.state.preservedWinningTeamId, 1);
  assert.equal(f.system.state.captainStage, 'positions');
  assert.deepEqual([...f.system.state.assignments.values()], [1, 1, 1, 1, 2, 2, 2]);
  assert.equal(f.system.state.captainTimer, null);
});

test('a queued formation opening rechecks the minimum starting rosters', t => {
  const f = createFixture({ systemOptions: { config: { forfeitPlayerCount: 3, mapTransitionMs: 1000 } } });
  t.after(() => f.system.finalize());
  f.system.initialize();
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  const transition = f.system.state.transitionTimer;
  for (const id of [10, 9, 8]) f.removePlayer(id);
  transition.callback();
  assert.equal(f.system.state.phase, PHASE.LITTLE_MATCH);
  assert.equal(f.system.state.transitioning, false);
});

test('little match corrects a manual imbalance after its native team event', async () => {
  const f = createFixture();
  for (let id = 1; id <= 6; id++) f.addPlayer(id);
  for (const p of f.room.players) p.team.id = TEAM.RED;
  f.system.handlePlayerTeamChange(2, TEAM.RED);
  await Promise.resolve();
  assert.equal(f.room.players.filter(p => p.team.id === TEAM.RED).length, 3);
  assert.equal(f.room.players.filter(p => p.team.id === TEAM.BLUE).length, 3);
});

for (const invalidation of ['stop', 'finalize', 'stadium', 'game']) {
  test(`little-match leave balance waits for the event and ignores a stale ${invalidation}`, async t => {
    const f = createFixture(); t.after(() => f.system.finalize());
    for (let id = 1; id <= 7; id++) f.addPlayer(id);
    const leaving = f.room.players.find(p => p.team.id === TEAM.BLUE).id;
    f.operations.length = 0; f.removePlayer(leaving);
    assert.equal(f.operations.filter(op => op[0] === 'team').length, 0,
      'no team operation may be nested inside the native leave event');
    if (invalidation === 'stop') f.system.handleGameStop();
    if (invalidation === 'finalize') f.system.finalize();
    if (invalidation === 'stadium') f.room.stadium = {};
    if (invalidation === 'game') f.room.gameState = {};
    await Promise.resolve();
    assert.equal(f.operations.filter(op => op[0] === 'team').length, 0);
  });
}

test('completed formations wait five seconds and roster changes invalidate stale transitions', () => {
  const f = createFixture({ systemOptions: {
    config: { matchStartDelaySeconds: 5 }, onDraftComplete() { return true; },
  } });
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  f.system.selectCaptains();
  while (f.system.state.captainStage === 'draft') {
    const next = f.room.players.find(p => !f.system.state.assignments.has(p.id));
    f.chat(f.system.state.captains[f.system.state.pickTeam], String(next.id));
  }
  const lineup = { assignments: [...f.system.state.assignments].map(([playerId, teamId]) => ({ playerId, teamId })) };
  f.system.handleFormationComplete(lineup);
  const timer = f.system.state.matchStartTimer;
  assert.equal(timer.delay, 5000);
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  f.removePlayer(10);
  timer.callback(); // A callback already queued by the runtime must also be harmless.
  assert.equal(f.system.state.phase, PHASE.FORMATION);
  assert.equal(f.scheduled.has(timer), false);
  const updatedLineup = { assignments: [...f.system.state.assignments].map(([playerId, teamId]) => ({ playerId, teamId })) };
  f.system.handleFormationComplete(updatedLineup);
  f.system.state.matchStartTimer.callback();
  assert.equal(f.system.state.phase, PHASE.MATCH);
  f.system.finalize();
});

test('mac kaptanlari korunur ve on kisinin altinda bile specten eksikleri tamamlar', () => {
  const selected = [];
  const fixture = createFixture({ systemOptions: { onMatchPlayerSelected: e => selected.push(e) } });
  for (let id = 1; id <= 12; id++) fixture.addPlayer(id);
  fixture.chat(1, '+'); fixture.chat(2, '+'); fixture.system.selectCaptains();
  for (let id = 3; id <= 12; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.deepEqual(fixture.system.state.captains, { 1: 1, 2: 2 });
  fixture.removePlayer(3); fixture.removePlayer(5); fixture.removePlayer(7);
  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.deepEqual(fixture.system.getMatchVacancies(), [1, 1, 1, 1, 2]);
  fixture.addPlayer(13);
  assert.equal(fixture.room.getPlayer(13).team.id, TEAM.SPECTATORS);
  fixture.addPlayer(14);
  fixture.chat(2, '14'); // The opposing side can also grow from six to seven.
  assert.equal(fixture.room.getPlayer(14).team.id, TEAM.BLUE);
  fixture.chat(2, '13'); // Now the full opposing team cannot take another player.
  assert.equal(fixture.room.getPlayer(13).team.id, TEAM.SPECTATORS);
  fixture.chat(1, '13');
  assert.equal(fixture.room.getPlayer(13).team.id, TEAM.RED);
  assert.equal(selected.find(event => event.playerId === 13).teamId, TEAM.RED);
  assert.equal(fixture.system.getMatchVacancies().length, 3);
});

for (const teamId of [TEAM.RED, TEAM.BLUE]) {
  test(`team ${teamId} departure privately invites active spectators then announces the shortage once to all`, () => {
    const fixture = createDraftFixture(10);
    for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
    for (const id of [11, 12, 13, 14]) fixture.addPlayer(id);
    fixture.sessionsMap.get(12).language = 'en';
    fixture.sessionsMap.get(13).afk = true;
    fixture.sessionsMap.get(14).login = false;
    fixture.room.getPlayer(11).name = '[11] P11';
    const raw = [];
    const send = fixture.room.sendAnnouncement.bind(fixture.room);
    fixture.room.sendAnnouncement = (...args) => { raw.push(args); send(...args); };
    const departedId = teamId === TEAM.RED ? 3 : 4;
    fixture.removePlayer(departedId);
    const invitations = raw.filter(([message]) => message.includes('maçta boş yer var') || message.includes('vacancy'));
    assert.deepEqual(invitations.map(([message, id]) => [id, message]), [
      [11, '▸ @P11, maçta boş yer var · kaptanlar seni seçerse oyuna girersin.'],
      [12, "▸ @P12, there's a vacancy · you'll join if the captains pick you."],
    ]);
    assert.ok(invitations.every(([, , color, style]) => color === 0xeeeeee && style === 'normal'));
    const shortage = raw.filter(([message]) => message.includes('eksik oynuyor') || message.includes('short-handed'));
    assert.deepEqual(shortage.map(([, id]) => id), fixture.room.players.map(player => player.id));
    assert.ok(shortage.every(([message, id, color, style]) => message === (id === 12
      ? `${teamId === TEAM.RED ? '🔴' : '🔵'} The ${teamId === TEAM.RED ? 'Red' : 'Blue'} team is playing short-handed.`
      : `${teamId === TEAM.RED ? '🔴 Kırmızı' : '🔵 Mavi'} takım eksik oynuyor.`)
      && color === 0xeeeeee && style === 'normal'));
    assert.ok(raw.indexOf(invitations.at(-1)) < raw.indexOf(shortage[0]));
    raw.length = 0;
    fixture.system.evaluateRoster();
    fixture.addPlayer(15);
    fixture.removePlayer(15);
    assert.ok(!raw.some(([message]) => /boş yer var|vacancy|eksik oynuyor|short-handed/u.test(message)));
    fixture.system.finalize();
  });
}

test('captain departure runs a staggered team-only election without reopening the draft', () => {
  const fixture = createDraftFixture(10);
  for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  fixture.addPlayer(11);
  fixture.sessionsMap.get(5).language = 'en';
  fixture.room.getPlayer(3).name = '[3] P3';
  const styles = [];
  const sendAnnouncement = fixture.room.sendAnnouncement.bind(fixture.room);
  fixture.room.sendAnnouncement = (...args) => {
    styles.push(args[3]);
    sendAnnouncement(...args);
  };
  fixture.operations.length = 0;
  fixture.removePlayer(1);
  assert.equal(fixture.system.state.phase, PHASE.MATCH);
  assert.equal(fixture.system.state.captains[TEAM.RED], null);
  const election = fixture.system.state.matchCaptainElections.get(TEAM.RED);
  assert.deepEqual(election.timers.map(timer => timer.delay), [1000, 5000, 10000]);
  const announcements = () => fixture.operations.filter(op => op[0] === 'announcement');
  const departures = announcements().filter(op => /Kaptan odadan|The captain left/u.test(op[2]));
  assert.deepEqual(departures.map(op => op[1]), [3, 5, 7, 9]);
  assert.equal(departures[0][2], '▸ Kaptan odadan ayrıldı.');
  assert.equal(departures[1][2], '▸ The captain left the room.');
  fixture.operations.length = 0;
  styles.length = 0;
  election.timers[0].callback();
  assert.deepEqual(announcements().map(op => [op[1], op[2]]), [
    [3, '▸ @P3, kaptan adayı olmak için + yaz.'],
    [5, '▸ @P5, type + to volunteer as captain.'],
    [7, '▸ @P7, kaptan adayı olmak için + yaz.'],
    [9, '▸ @P9, kaptan adayı olmak için + yaz.'],
  ]);
  assert.ok(styles.every(style => style === 'bold'));
  assert.equal(fixture.system.canVolunteerForCaptain(2), false);
  assert.equal(fixture.system.canVolunteerForCaptain(11), false);
  assert.equal(fixture.chat(2, '+'), true);
  assert.equal(fixture.chat(11, '+'), true);
  assert.equal(fixture.chat(7, '+'), false);
  assert.equal(fixture.chat(7, '+'), true);
  assert.deepEqual([...election.candidates], [7]);
  election.timers[1].callback();
  assert.ok(announcements().some(op => op[2] === '▸ Kaptan seçiliyor…'));
  assert.equal(fixture.system.state.captains[TEAM.RED], null);
  election.timers[2].callback();
  assert.equal(fixture.system.state.captains[TEAM.RED], 7);
  assert.equal(fixture.system.state.captains[TEAM.BLUE], 2);
  assert.equal(fixture.system.state.matchCaptainElections.size, 0);
  assert.ok(announcements().some(op => op[2] === 'ⓒ P7 · takım kaptanı'));
  assert.ok(announcements().every(op => [3, 5, 7, 9].includes(op[1])));
});

for (const language of ['tr', 'en']) test(`general captain signup privately confirms once in white (${language})`, t => {
  const f = createFixture(); t.after(() => f.system.finalize());
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  f.sessionsMap.get(1).language = language;
  const calls = [];
  f.room.sendAnnouncement = (...args) => calls.push(args);
  assert.equal(f.chat(1, '+'), false);
  assert.deepEqual(calls, [[language === 'tr' ? '@P1, kaptanlık için aday oldun.'
    : '@P1, you are now a captain candidate.', 1, 0xffffff, 'bold', 1]]);
  for (const message of ['+', '+++', ' + ']) assert.equal(f.chat(1, message), true);
  assert.equal(calls.length, 1);
  assert.deepEqual([...f.system.state.captainCandidates], [1]);
});

for (const teamId of [TEAM.RED, TEAM.BLUE]) test(`formation captain signup for only team ${teamId} uses that team's color`, t => {
  const f = createFixture(); t.after(() => f.system.finalize());
  for (let id = 1; id <= 10; id++) f.addPlayer(id);
  const otherTeam = 3 - teamId;
  f.system.state.captains[otherTeam] = 2;
  f.system.state.assignments.set(2, otherTeam);
  f.room.setPlayerTeam(2, otherTeam);
  const calls = [];
  f.room.sendAnnouncement = (...args) => calls.push(args);
  assert.equal(f.chat(1, '+'), false);
  assert.deepEqual(calls, [['@P1, kaptanlık için aday oldun.', 1,
    teamId === TEAM.RED ? 0xe74c3c : 0x3498db, 'bold', 1]]);
  assert.equal(f.chat(1, '+'), true);
  assert.equal(calls.length, 1);
});

for (const teamId of [TEAM.RED, TEAM.BLUE]) test(`match captain signup for team ${teamId} confirms privately once`, t => {
  const f = createDraftFixture(10); t.after(() => f.system.finalize());
  for (let id = 3; id <= 10; id++) f.chat(id % 2 ? 1 : 2, String(id));
  f.removePlayer(f.system.state.captains[teamId]);
  const id = [...f.system.state.lockedMatchTeams].find(([, team]) => team === teamId)[0];
  const calls = [];
  f.room.sendAnnouncement = (...args) => calls.push(args);
  assert.equal(f.chat(id, '+'), false);
  assert.deepEqual(calls, [[`@P${id}, kaptanlık için aday oldun.`, id,
    teamId === TEAM.RED ? 0xe74c3c : 0x3498db, 'bold', 1]]);
  assert.equal(f.system.canVolunteerForCaptain(id), false);
  assert.equal(f.chat(id, '+'), true);
  assert.equal(calls.length, 1);
});

test('captain election falls back to teammates by experience when no volunteer remains', () => {
  const fixture = createDraftFixture(10);
  for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  fixture.sessionsMap.get(5).stats.wins = 10;
  fixture.removePlayer(1);
  const election = fixture.system.state.matchCaptainElections.get(TEAM.RED);
  fixture.chat(7, '+');
  fixture.removePlayer(7);
  assert.equal(fixture.system.state.matchCaptainElections.get(TEAM.RED), election);
  election.timers[2].callback();
  assert.equal(fixture.system.state.captains[TEAM.RED], 5);
});

test('captain elections for both teams stay independent and allow recruitment', () => {
  const fixture = createDraftFixture(10);
  for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  fixture.addPlayer(11);
  fixture.removePlayer(1); fixture.removePlayer(2);
  const red = fixture.system.state.matchCaptainElections.get(TEAM.RED);
  const blue = fixture.system.state.matchCaptainElections.get(TEAM.BLUE);
  fixture.chat(9, '+'); fixture.chat(8, '+');
  assert.equal(fixture.chat(3, '11'), false);
  assert.equal(fixture.room.getPlayer(11).team.id, TEAM.RED);
  assert.equal(fixture.chat(11, '+'), false);
  fixture.sessionsMap.get(11).stats.wins = 10;
  red.timers[2].callback();
  assert.equal(fixture.system.state.captains[TEAM.RED], 11);
  assert.equal(fixture.system.state.captains[TEAM.BLUE], null);
  blue.timers[2].callback();
  assert.equal(fixture.system.state.captains[TEAM.BLUE], 8);
});

for (const cleanup of ['handleGameEnd', 'beginShootout', 'handleGameStop', 'finalize']) {
  test(`captain election timers cannot announce or choose after ${cleanup}`, () => {
    const fixture = createDraftFixture(10);
    for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
    fixture.removePlayer(1);
    const election = fixture.system.state.matchCaptainElections.get(TEAM.RED);
    fixture.system[cleanup](TEAM.BLUE);
    assert.equal(fixture.system.state.matchCaptainElections.size, 0);
    assert.ok(election.timers.every(timer => !fixture.scheduled.has(timer)));
    fixture.operations.length = 0;
    const captains = { ...fixture.system.state.captains };
    for (const timer of election.timers) timer.callback();
    assert.deepEqual(fixture.system.state.captains, captains);
    assert.deepEqual(fixture.operations, []);
  });
}

test('captain election with no volunteers automatically chooses a remaining teammate', () => {
  const fixture = createDraftFixture(10);
  for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  fixture.removePlayer(1);
  fixture.system.state.matchCaptainElections.get(TEAM.RED).timers[2].callback();
  assert.equal(fixture.system.state.captains[TEAM.RED], 3);
});

function createRecruitmentFixture() {
  let clock = 0;
  const fixture = createDraftFixture(14, { systemOptions: { now: () => clock } });
  for (let id = 3; id <= 14; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  for (let id = 15; id <= 18; id++) fixture.addPlayer(id);
  const messages = [];
  const send = fixture.room.sendAnnouncement.bind(fixture.room);
  fixture.room.sendAnnouncement = (...args) => { messages.push(args); send(...args); };
  fixture.system.handleGamePauseChange(true);
  return { ...fixture, messages, setTime: value => { clock = value; } };
}

test('paused recruitment gives each captain ten seconds, reminds at five and then unlocks their team', () => {
  const f = createRecruitmentFixture();
  f.removePlayer(3); f.removePlayer(4);
  f.sessionsMap.get(2).language = 'en';
  f.room.getPlayer(15).name = '[15] P15';
  f.system.state.pausedRecruitment.prompts.clear();
  f.messages.length = 0;
  assert.equal(f.system.beginPausedRecruitment(), true);
  const pause = f.system.state.pausedRecruitment;
  const red = pause.teams.get(1), blue = pause.teams.get(2);
  assert.deepEqual(red.timers.map(timer => timer.delay), [5000, 10000]);
  assert.deepEqual(f.messages.map(([, id]) => id), [1, 1, 2, 2]);
  assert.equal(f.messages[0][0], '🔴 Seçim ›   [15] P15           [16] P16           [17] P17\n[18] P18');
  assert.equal(f.messages[0][3], 'bold');
  assert.equal(f.messages[1][0], '🔴 Süre › 10 sn');
  assert.equal(f.messages[1][3], 'normal');
  assert.equal(f.messages[3][0], '🔵 Time › 10s');
  assert.equal(f.system.canSelectPlayer(1), true);
  assert.equal(f.system.canSelectPlayer(5), false);
  assert.equal(f.system.canSelectPlayer(15), false);
  assert.equal(f.chat(5, '15'), false);
  assert.equal(f.room.getPlayer(15).team.id, 0);
  const expiry = red.expiresAt;
  f.setTime(2000);
  f.chat(1, '999');
  assert.equal(red.expiresAt, expiry, 'invalid choices cannot restart the deadline');
  f.messages.length = 0;
  f.setTime(5000);
  red.timers[0].callback(); blue.timers[0].callback();
  assert.deepEqual(f.messages.map(([, id]) => id), [1, 1, 2, 2]);
  assert.equal(f.messages[1][0], '🔴 Süre › 5 sn');
  assert.equal(f.messages[3][0], '🔵 Time › 5s');
  f.messages.length = 0;
  f.system.beginPausedRecruitment();
  assert.deepEqual(f.messages, [], 'repeated stoppages do not restart or duplicate the window');
  const deadlines = [red.timers[1], blue.timers[1]];
  f.setTime(10000);
  for (const timer of deadlines) timer.callback();
  const recipients = f.messages.map(([, id]) => id).sort((a, b) => a - b);
  assert.deepEqual(recipients, [...f.system.state.lockedMatchTeams.keys()].sort((a, b) => a - b));
  assert.ok(f.messages.every(([message, , , style]) => !message.includes('süre')
    && !message.includes('Selection time') && style === 'bold'));
  assert.equal(f.system.canSelectPlayer(5), true);
  assert.equal(f.system.canSelectPlayer(6), true);
  assert.equal(f.chat(5, '15'), false);
  assert.equal(f.room.getPlayer(15).team.id, 1);
  assert.equal(f.chat(6, '15'), false);
  assert.equal(f.room.getPlayer(15).team.id, 1, 'the other team cannot take an already selected player');
  f.system.finalize();
});

test('captain selections and roster changes never renew the single window for remaining vacancies', () => {
  const f = createRecruitmentFixture();
  f.removePlayer(3); f.removePlayer(5);
  f.system.beginPausedRecruitment();
  const record = f.system.state.pausedRecruitment.teams.get(1);
  f.setTime(2000);
  f.chat(1, '15');
  assert.equal(f.room.getPlayer(15).team.id, 1);
  assert.equal(record.expiresAt, 10000);
  assert.equal(f.system.canSelectPlayer(7), false);
  f.setTime(10000);
  record.timers[1].callback();
  assert.equal(f.system.canSelectPlayer(7), true);
  f.chat(7, '16');
  assert.equal(f.room.getPlayer(16).team.id, 1);
  f.removePlayer(7);
  f.system.beginPausedRecruitment();
  assert.equal(f.system.state.pausedRecruitment.teams.get(1).mode, 'team');
  assert.equal(f.system.canSelectPlayer(9), true);
  f.system.finalize();
});

test('captain departure immediately opens paused recruitment to the team, even during the captain election', () => {
  const f = createRecruitmentFixture();
  f.removePlayer(3); f.system.beginPausedRecruitment();
  const record = f.system.state.pausedRecruitment.teams.get(1);
  const timers = [...record.timers];
  f.removePlayer(1);
  assert.equal(f.system.state.captains[1], null);
  assert.equal(record.mode, 'team');
  assert.ok(timers.every(timer => !f.scheduled.has(timer)));
  assert.equal(f.system.canSelectPlayer(5), true);
  f.chat(5, '15');
  assert.equal(f.room.getPlayer(15).team.id, 1);
  f.system.finalize();
});

test('paused recruitment without a captain opens to teammates immediately', () => {
  const f = createRecruitmentFixture();
  f.removePlayer(1);
  assert.equal(f.system.state.captains[1], null);
  f.system.state.pausedRecruitment.prompts.clear();
  f.messages.length = 0;
  f.system.beginPausedRecruitment();
  assert.equal(f.system.state.pausedRecruitment.teams.get(1).mode, 'team');
  assert.deepEqual(f.system.state.pausedRecruitment.teams.get(1).timers, []);
  assert.deepEqual(f.messages.map(([, id]) => id), [3, 5, 7, 9, 11, 13]);
  assert.equal(f.system.canSelectPlayer(3), true);
  f.system.finalize();
});

test('chat eligibility enforces the wall-clock deadline even if its timer has not fired yet', () => {
  const f = createRecruitmentFixture();
  f.removePlayer(3); f.system.beginPausedRecruitment();
  const timers = [...f.system.state.pausedRecruitment.teams.get(1).timers];
  f.messages.length = 0; f.setTime(10001);
  assert.equal(f.system.canSelectPlayer(5), true);
  assert.deepEqual(f.messages.map(([, id]) => id), [1, 5, 7, 9, 11, 13]);
  assert.ok(timers.every(timer => !f.scheduled.has(timer)));
  f.messages.length = 0;
  for (const timer of timers) timer.callback();
  assert.deepEqual(f.messages, []);
  f.system.finalize();
});

for (const cleanup of ['resume', 'handleGameEnd', 'beginShootout', 'handleGameStop', 'finalize']) {
  test(`paused recruitment timers cannot leak after ${cleanup}`, () => {
    const f = createRecruitmentFixture();
    f.removePlayer(3); f.system.beginPausedRecruitment();
    const record = f.system.state.pausedRecruitment.teams.get(1);
    const timers = [...record.timers, record.pickWindow.timer];
    if (cleanup === 'resume') f.system.handleGamePauseChange(false);
    else f.system[cleanup](TEAM.BLUE);
    assert.equal(f.system.state.pausedRecruitment, null);
    assert.ok(timers.every(timer => !f.scheduled.has(timer)));
    f.messages.length = 0; f.setTime(20000);
    for (const timer of timers) timer.callback();
    assert.deepEqual(f.messages, []);
    f.system.finalize();
  });
}

test('any match teammate can recruit beyond the starting size but spectators cannot', () => {
  const fixture = createDraftFixture(10);
  for (let id = 3; id <= 10; id++) fixture.chat(id % 2 ? 1 : 2, String(id));
  fixture.addPlayer(11); fixture.addPlayer(12);
  fixture.removePlayer(3);
  assert.notEqual(fixture.system.state.captains[TEAM.RED], 5);
  assert.equal(fixture.chat(11, '12'), true);
  assert.equal(fixture.room.getPlayer(12).team.id, TEAM.SPECTATORS);
  assert.equal(fixture.chat(5, '11'), false);
  assert.equal(fixture.room.getPlayer(11).team.id, TEAM.RED);
  fixture.chat(7, '12');
  assert.equal(fixture.room.getPlayer(12).team.id, TEAM.RED);
  assert.deepEqual(fixture.system.getMatchVacancies(), [1, 2, 2]);
});

for (const teamId of [TEAM.RED, TEAM.BLUE]) for (const paused of [false, true]) {
  test(`team ${teamId} substitutions fill keeper, defence, midfield, forward in order (paused: ${paused})`, t => {
    const selected = [];
    const f = createFixture({ systemOptions: { onMatchPlayerSelected: event => selected.push(event) } });
    t.after(() => f.system.finalize());
    for (let id = 1; id <= 6; id++) f.addPlayer(id);
    selected.length = 0;
    f.system.state.phase = PHASE.MATCH;
    f.system.state.matchTeamSize = 7;
    f.system.state.lockedMatchTeams = new Map();
    f.system.state.lineup = { assignments: [] };
    f.room.gameState = { pauseGameTickCounter: paused ? 120 : 0 };
    for (const player of f.room.players) {
      const team = player.id <= 3 ? TEAM.RED : TEAM.BLUE;
      player.team.id = team;
      f.system.state.lockedMatchTeams.set(player.id, team);
    }
    const roles = ['forward', 'midfielder', 'defender', 'goalkeeper'];
    const vacancies = roles.map((role, i) => ({ playerId: 100 + i, teamId, role,
      slotKey: `${role}-slot`, position: { x: i * 30, y: 100 } }));
    const otherTeamSlot = { playerId: 200, teamId: 3 - teamId, role: 'goalkeeper', slotKey: 'other-gk' };
    f.system.state.vacantSlots = [otherTeamSlot, ...vacancies];
    for (let id = 7; id <= 10; id++) f.addPlayer(id);
    const selectorId = teamId === TEAM.RED ? 1 : 4;
    for (let id = 7; id <= 10; id++) f.chat(selectorId, String(id));
    assert.deepEqual(selected.map(e => e.assignment.role), ['goalkeeper', 'defender', 'midfielder', 'forward']);
    for (let i = 0; i < 4; i++) {
      const original = vacancies[3 - i];
      const replacement = selected[i].assignment;
      assert.equal(replacement.playerId, 7 + i);
      assert.equal(replacement.teamId, teamId);
      assert.equal(replacement.slotKey, original.slotKey);
      assert.deepEqual(replacement.position, original.position);
      assert.ok(f.system.state.lineup.assignments.includes(replacement));
    }
    assert.deepEqual(f.system.state.vacantSlots, [otherTeamSlot]);
  });
}

test('equal-priority vacant roles retain their original order', t => {
  const selected = [];
  const f = createFixture({ systemOptions: { onMatchPlayerSelected: event => selected.push(event) } });
  t.after(() => f.system.finalize());
  for (let id = 1; id <= 6; id++) f.addPlayer(id);
  selected.length = 0;
  f.system.state.phase = PHASE.MATCH;
  f.system.state.matchTeamSize = 5;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 1], [3, 1], [4, 2], [5, 2], [6, 2]]);
  for (const p of f.room.players) p.team.id = p.id <= 3 ? 1 : 2;
  f.system.state.lineup = { assignments: [] };
  f.system.state.vacantSlots = [
    { teamId: 1, role: 'defender', slotKey: 'left-defender' },
    { teamId: 1, role: 'defender', slotKey: 'right-defender' },
  ];
  f.addPlayer(7); f.addPlayer(8);
  f.chat(1, '7'); f.chat(1, '8');
  assert.deepEqual(selected.map(e => e.assignment.slotKey), ['left-defender', 'right-defender']);
});

test('shootout roster snapshots native list order rather than draft-map insertion order', () => {
  const f = createFixture();
  for (let id = 1; id <= 8; id++) f.addPlayer(id);
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map([[1, 1], [2, 2], [3, 1], [4, 2], [5, 1], [6, 2], [99, 1]]);
  f.system.state.lineup = { assignments: [{ playerId: 5, role: 'goalkeeper', slotKey: 'gk' }] };
  const byId = new Map(f.room.players.map(p => [p.id, p]));
  f.room.players = [8, 6, 5, 4, 3, 2, 1, 7].map(id => byId.get(id));
  const roster = f.system.getShootoutRoster();
  assert.deepEqual(roster.map(p => p.playerId), [6, 5, 4, 3, 2, 1]);
  assert.equal(roster.find(p => p.playerId === 5).role, 'goalkeeper');
  f.room.players.reverse();
  assert.deepEqual(roster.map(p => p.playerId), [6, 5, 4, 3, 2, 1], 'captured order is detached');
  f.system.finalize();
});

test('shootout keeps the locked lineup and records its winner as the match winner', () => {
  const f = createFixture({ systemOptions: { config: { postMatchDelayMs: 5000 } } });
  const red = f.addPlayer(1), blue = f.addPlayer(2);
  red.team = { id: TEAM.RED };
  blue.team = { id: TEAM.BLUE };
  f.system.state.phase = PHASE.MATCH;
  f.system.state.lockedMatchTeams = new Map([[1, TEAM.RED], [2, TEAM.BLUE]]);
  f.system.state.lineup = { assignments: [
    { playerId: 1, role: 'forward', slotKey: 'st' },
    { playerId: 2, role: 'goalkeeper', slotKey: 'gk' },
  ] };
  assert.deepEqual(f.system.getShootoutRoster().map(p => [p.playerId, p.teamId, p.role]),
    [[1, TEAM.RED, 'forward'], [2, TEAM.BLUE, 'goalkeeper']]);
  assert.equal(f.system.beginShootout(), true);
  assert.equal(f.system.state.phase, PHASE.SHOOTOUT);
  f.system.handleGameStart();
  f.system.handleGameEnd(0);
  assert.deepEqual(f.system.state.winStreak, { teamId: null, count: 0 });
  assert.equal(f.system.completeShootout(TEAM.BLUE), true);
  assert.deepEqual(f.system.state.winStreak, { teamId: TEAM.BLUE, count: 1 });
  f.system.finalize();
});
