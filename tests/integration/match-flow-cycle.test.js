const test = require('node:test');
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');

for (const remaining of [6]) test(`native formation with ${remaining} survivors returns to little match and can reopen at ten`, async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(10);
  assert.equal(f.flow.state.phase, 'formation');
  for (let id = 10; id > remaining; id--) { f.sandbox.playerLeave(id); await f.settle(); }
  await f.advance(1001);
  assert.equal(f.flow.state.phase, 'little_match');
  assert.equal(f.config.currentMapType, 'little_match');
  assert.equal(f.flow.state.captainTimer, null);
  assert.equal(f.flow.state.matchStartTimer, null);
  assert.equal(f.positions.state.selectionOpen, false);
  assert.equal(f.room.players.filter(p => p.team.id === 1).length, Math.ceil(remaining / 2));
  assert.equal(f.room.players.filter(p => p.team.id === 2).length, Math.floor(remaining / 2));
  await f.steps(3);
  assert.equal(f.flow.state.phase, 'little_match');

  for (let i = 0; i < 10 - remaining; i++) { await f.join(11 + i); await f.advance(1001); }
  assert.equal(f.flow.state.phase, 'formation');
  await f.draft();
  assert.equal(f.flow.state.phase, 'match');
  assert.deepEqual(f.errors, []);
});

test('native formation with seven survivors starts four versus three without an immediate forfeit', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(10);
  for (const id of [10, 9, 8]) f.sandbox.playerLeave(id);
  await f.settle(); await f.advance(1001);
  assert.equal(f.flow.state.phase, 'formation');
  await f.draft(); await f.kickOff(); await f.steps(10);
  assert.equal(f.flow.state.phase, 'match');
  assert.deepEqual(f.room.players.map(p => p.team.id).sort(), [1, 1, 1, 1, 2, 2, 2]);
  assert.equal(f.config.isMatchFinished(), false);
  assert.deepEqual(f.errors, []);
});

test('native formation with eight survivors still starts a four versus four match', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(10);
  f.sandbox.playerLeave(10); f.sandbox.playerLeave(9); await f.settle();
  await f.advance(1001);
  assert.equal(f.flow.state.phase, 'formation');
  await f.draft(); await f.kickOff();
  assert.equal(f.flow.state.phase, 'match');
  assert.equal(f.room.players.filter(p => p.team.id === 1).length, 4);
  assert.equal(f.room.players.filter(p => p.team.id === 2).length, 4);
  assert.equal(f.config.isMatchFinished(), false);
  assert.deepEqual(f.errors, []);
});

test('native shootout team messages remain private across penalty maps for benches, takers and keepers', async t => {
  const f = createFullFlowRoom({ matchClockConfig: { durationSeconds: 1 } });
  t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff(); await f.join(15);
  await f.steps(65); await f.advance(1001);
  const series = f.config.shootoutSystem;
  assert.equal(f.flow.state.phase, 'shootout');
  const sorted = ids => [...ids].sort((a, b) => a - b);
  function checkMessage(senderId, teamId, command, token) {
    f.messages.length = 0;
    assert.equal(f.chat(senderId, `${command} ${token}`), false);
    const received = f.messages.filter(m => m.text.includes(token));
    const expected = f.room.players.filter(p => (f.flow.state.lockedMatchTeams.get(p.id) ?? 0) === teamId);
    assert.deepEqual(sorted(received.map(m => m.id)), sorted(expected.map(p => p.id)));
    assert.ok(received.length > 0);
  }
  for (const side of [1, 2]) {
    assert.equal(series.state.current.teamId, side);
    const roster = series.state.orders[side === 1 ? 'red' : 'blue'];
    const bench = roster.find(p => f.room.getPlayer(p.playerId).team.id === 0);
    assert.ok(bench);
    checkMessage(bench.playerId, side, '!t', `bench-private-${side}`);
    checkMessage(series.state.current.taker.playerId, side, 't', `taker-private-${side}`);
    checkMessage(series.state.current.keeper.playerId, 3 - side, '!t', `keeper-private-${side}`);
    checkMessage(15, 0, 't', `spectators-private-${side}`);
    if (side === 1) {
      assert.equal(series.handleTeamGoal(side, 0, {}, series.getBallDiscId()), true);
      await f.advance(2001); await f.advance(1001);
      await f.join(16);
    }
  }
  assert.deepEqual(f.errors, []);
});

test('native substitution pause restricts selection to the captain for ten seconds then unlocks muted teammates', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(18); await f.draft(); await f.kickOff();
  const blue = f.room.players.filter(p => p.team.id === 2).map(p => p.id);
  const captain = f.flow.state.captains[2];
  const teammate = blue.find(id => id !== captain);
  f.sandbox.playerLeave(blue.at(-1)); await f.settle();
  f.messages.length = 0;
  f.config.throwInSystem.awardThrowIn({ teamId: 1, side: 'top', x: 0, reason: 'test' });
  const isList = m => m.text.includes('Seçim ›') || m.text.includes('Pick ›');
  const lists = () => f.messages.filter(isList);
  assert.equal(f.config.substitutionSystem.getState().ownedPause, true);
  const window = f.flow.state.pausedRecruitment;
  const expiry = window.teams.get(2).expiresAt;
  assert.deepEqual(lists().map(m => m.id), [captain]);
  assert.ok(lists()[0].text.includes('[15] Player15           [16] Player16           [17] Player17\n[18] Player18'));
  const notice = f.messages.findIndex(m => m.text === '🔄 Oyuncu değişikliği yapılıyor…');
  assert.ok(notice >= 0 && notice < f.messages.indexOf(lists()[0]));
  assert.ok(f.messages.some(m => m.id === captain && m.text === '🔵 Süre › 10 sn'));
  assert.equal(f.chat(teammate, '15'), false);
  assert.equal(f.room.getPlayer(15).team.id, 0);
  await f.advance(4999);
  assert.equal(lists().length, 1);
  f.messages.length = 0;
  await f.advance(1);
  assert.deepEqual(lists().map(m => m.id), [captain]);
  assert.ok(f.messages.some(m => m.id === captain && m.text === '🔵 Süre › 5 sn'));
  // Rebuild the list from the current roster, without extending the deadline.
  f.sandbox.playerLeave(15); await f.settle();
  assert.ok(!lists().at(-1).text.includes('[15]'));
  assert.equal(window.teams.get(2).expiresAt, expiry);
  f.config.commandSystem.state.globalMute = true;
  f.config.playerSessions.get(teammate).mutedUntil = Date.now() + 60_000;
  f.messages.length = 0;
  await f.advance(5000);
  assert.deepEqual(lists().map(m => m.id), blue.slice(0, -1));
  assert.equal(f.flow.canSelectPlayer(teammate), true);
  const oldTimers = [...window.teams.get(2).timers];
  assert.equal(f.chat(teammate, '16'), false);
  await f.settle();
  assert.equal(f.room.getPlayer(16).team.id, 2);
  assert.equal(f.config.substitutionSystem.isWaiting(16), false);
  assert.equal(f.config.substitutionSystem.getState().ownedPause, false);
  assert.equal(f.flow.state.pausedRecruitment, null);
  f.messages.length = 0;
  for (const timer of oldTimers) timer.callback();
  assert.deepEqual(lists(), []);
  assert.deepEqual(f.errors, []);
});

test('native formation warns unselected players privately with their account name and ten seconds left', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(10);
  assert.equal(f.flow.state.phase, 'formation');
  f.flow.selectCaptains();
  const captains = Object.values(f.flow.state.captains);
  const [tr, en] = captains;
  f.config.playerSessions.get(en).language = 'en';
  f.messages.length = 0;
  const warnings = () => f.messages.filter(m => m.text.startsWith('▲ @'));
  await f.advance(4999);
  assert.deepEqual(warnings(), []);
  await f.advance(1);
  assert.deepEqual(warnings(), [
    { id: tr, text: `▲ @Player${tr}, 10 sn içinde mevki seçmezsen odadan atılacaksın.` },
    { id: en, text: `▲ @Player${en}, pick a position within 10s or you'll be kicked.` },
  ]);
  await f.select(tr); await f.select(en);
  f.messages.length = 0;
  await f.advance(10000);
  assert.deepEqual(warnings(), []);
  assert.ok(f.room.getPlayer(tr)); assert.ok(f.room.getPlayer(en));
  assert.deepEqual(f.errors, []);
});

test('native captain departure: staggered private notices, muted signup and automatic fallback', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(16); await f.draft(); await f.kickOff();
  const captain = f.flow.state.captains[1];
  const red = f.room.players.filter(p => p.team.id === 1 && p.id !== captain).map(p => p.id);
  const blueCaptain = f.flow.state.captains[2];
  f.config.playerSessions.get(red[0]).language = 'en';
  const notices = () => f.messages.filter(m => /^(?:▸ (?:Kaptan|The captain|Picking a captain|@.*(?:kaptan adayı|volunteer as captain))|ⓒ )/u.test(m.text));
  f.messages.length = 0;
  f.sandbox.playerLeave(captain); await f.settle();
  assert.equal(f.flow.state.captains[1], null);
  assert.equal(notices().length, red.length);
  assert.ok(notices().every(m => red.includes(m.id)));
  assert.ok(notices().some(m => m.text === '▸ Kaptan odadan ayrıldı.'));
  await f.advance(999);
  assert.equal(notices().length, red.length);
  await f.advance(1);
  assert.equal(notices().length, red.length * 2);
  for (const id of red) {
    const name = f.config.playerSessions.get(id).name;
    const text = id === red[0]
      ? `▸ @${name}, type + to volunteer as captain.`
      : `▸ @${name}, kaptan adayı olmak için + yaz.`;
    assert.ok(notices().some(m => m.id === id && m.text === text));
  }
  f.config.commandSystem.state.globalMute = true;
  f.config.playerSessions.get(red[1]).mutedUntil = Date.now() + 60_000;
  assert.equal(f.chat(red[1], '+'), false);
  assert.ok(f.flow.state.matchCaptainElections.get(1).candidates.has(red[1]));
  await f.advance(4000);
  assert.ok(notices().some(m => m.text === '▸ Kaptan seçiliyor…'));
  assert.equal(f.flow.state.captains[1], null);
  await f.advance(5000);
  assert.equal(f.flow.state.captains[1], red[1]);
  assert.equal(f.flow.state.captains[2], blueCaptain);
  assert.ok(notices().every(m => red.includes(m.id)));
  // No candidates: select a live teammate without reopening formation or pausing.
  f.sandbox.playerLeave(blueCaptain); await f.settle();
  await f.advance(10000);
  const replacement = f.room.getPlayer(f.flow.state.captains[2]);
  assert.equal(replacement?.team.id, 2);
  assert.equal(f.flow.state.phase, 'match');
  assert.equal(f.config.isMatchFinished(), false);
  assert.equal(f.room.gameState.pauseGameTickCounter, 0);
  assert.deepEqual(f.errors, []);
});

test('native departure invites only available spectators and broadcasts the depleted team', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(16); await f.draft(); await f.kickOff();
  const spectators = f.room.players.filter(player => player.team.id === 0);
  assert.equal(spectators.length, 2);
  const active = spectators[0].id, afk = spectators[1].id;
  f.config.playerSessions.get(afk).afk = true;
  f.config.playerSessions.get(1).language = 'en';
  const leaver = f.room.players.find(player => player.team.id === 2
    && player.id !== f.flow.state.captains[2]).id;
  f.messages.length = 0;
  f.sandbox.playerLeave(leaver); await f.settle();
  const invitations = f.messages.filter(m => m.text.includes('maçta boş yer var'));
  assert.deepEqual(invitations, [{ id: active,
    text: `▸ @Player${active}, maçta boş yer var · kaptanlar seni seçerse oyuna girersin.` }]);
  const shortages = f.messages.filter(m => /eksik oynuyor|short-handed/u.test(m.text));
  assert.deepEqual(shortages.map(m => m.id), f.room.players.map(player => player.id));
  assert.equal(shortages.find(m => m.id === 1).text, '🔵 The Blue team is playing short-handed.');
  assert.equal(shortages.find(m => m.id === afk).text, '🔵 Mavi takım eksik oynuyor.');
  assert.ok(f.messages.indexOf(invitations[0]) < f.messages.indexOf(shortages[0]));
  f.messages.length = 0;
  f.flow.evaluateRoster();
  f.sandbox.playerLeave(afk); await f.settle();
  assert.ok(!f.messages.some(m => /boş yer var|vacancy|eksik oynuyor|short-handed/u.test(m.text)));
  assert.equal(f.config.isMatchFinished(), false);
  assert.deepEqual(f.errors, []);
});

test('native little-match mid-game kickoff reminds each player of the full-match population requirement', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(6);
  f.config.playerSessions.get(1).language = 'tr';
  f.config.playerSessions.get(2).language = 'en';
  const tr = '▸ Maçın başlaması için odada en az 10 aktif oyuncu gerekli.';
  const en = '▸ The match needs at least 10 active players in the room.';
  assert.ok(!f.messages.some(message => message.text === tr || message.text === en));
  f.room.gameState.state = 1;
  f.room.setDiscProperties(0, { x: 1035, y: 0, xspeed: 8, yspeed: 0 });
  await f.steps(5);
  assert.equal(f.room.gameState.redScore, 1);
  for (let i = 0; i < 600 && f.room.gameState.state === 2; i++) await f.steps(1);
  assert.equal(f.room.gameState.state, 0);
  assert.equal(f.messages.filter(message => message.id === 1 && message.text === tr).length, 1);
  assert.equal(f.messages.filter(message => message.id === 2 && message.text === en).length, 1);
  assert.deepEqual(f.errors, []);
});

test('native shootout freezes the visible team lists, moves keepers last and cycles two survivors across maps', async t => {
  const f = createFullFlowRoom({ matchClockConfig: { durationSeconds: 1 },
    shootoutConfig: { betweenAttemptsMs: 2000 } });
  t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff();
  const expected = {};
  const nativeOrder = [];
  for (const team of [1, 2]) {
    const ids = f.room.players.filter(p => p.team.id === team).map(p => p.id).reverse();
    const keeper = f.flow.state.lineup.assignments.find(a => a.teamId === team && a.role === 'goalkeeper').playerId;
    const visible = [keeper, ...ids.filter(id => id !== keeper)];
    nativeOrder.push(...visible);
    expected[team] = [...visible.filter(id => id !== keeper), keeper];
  }
  f.sandbox.reorderPlayers(nativeOrder, true, 0);
  assert.deepEqual(f.room.players.map(p => p.id), nativeOrder);
  await f.steps(65);
  const sh = f.config.shootoutSystem;
  assert.deepEqual(sh.state.orders.red.map(p => p.playerId), expected[1]);
  assert.deepEqual(sh.state.orders.blue.map(p => p.playerId), expected[2]);
  await f.advance(1001);
  const red = [expected[1][0], expected[1].at(-1)];
  for (const id of expected[1]) if (!red.includes(id)) f.sandbox.playerLeave(id);
  const observed = [];
  for (let i = 0; i < 8; i++) {
    const a = sh.state.current;
    if (a.teamId === 1) observed.push(a.taker.playerId);
    f.input(a.taker.playerId, 0);
    await f.steps(8); // Let native kickoff/input state settle after each map load.
    // Native reordering during penalty maps must not rebuild the frozen order.
    f.sandbox.reorderPlayers([...f.room.players].reverse().map(p => p.id), true, 0);
    f.room.setPlayerDiscProperties(a.keeper.playerId, { x: 420, y: 300, xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(a.taker.playerId, { x: 132, y: 0, xspeed: 0, yspeed: 0 });
    f.input(a.taker.playerId, 16); await f.steps(120); f.input(a.taker.playerId, 0);
    assert.equal(sh.state.status, 'between', JSON.stringify({ i, team: a.teamId,
      taker: a.taker.playerId, kicked: a.kicked, ball: sh.getBall()?.pos,
      speed: sh.getBall()?.speed, state: f.room.gameState?.state,
      position: f.room.getPlayer(a.taker.playerId)?.disc?.pos,
      input: f.room.getPlayer(a.taker.playerId)?.input,
      min: f.room.getPlayer(a.taker.playerId)?.kickRateMinTickCounter,
      max: f.room.getPlayer(a.taker.playerId)?.kickRateMaxTickCounter,
      kicking: f.room.getPlayer(a.taker.playerId)?.isKicking,
      closed: f.config.isMatchFinished() }));
    await f.advance(2001); await f.advance(1001);
  }
  assert.deepEqual(observed, [red[0], red[1], red[0], red[1]]);
  assert.deepEqual(sh.state.orders.red.map(p => p.playerId), red);
  assert.deepEqual(sh.state.orders.blue.map(p => p.playerId), expected[2]);
  assert.deepEqual(f.errors, []);
});

test('native full flow: four remain playable -> formation -> 7v4 -> recruit -> forfeit 3-0 at three', async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff();
  const blue = f.room.players.filter(p => p.team.id === 2).map(p => p.id);
  f.sandbox.playerLeave(blue[4]); f.sandbox.playerLeave(blue[5]); await f.settle();
  assert.equal(f.config.isMatchFinished(), false);
  f.sandbox.playerLeave(blue[6]); await f.settle();
  assert.equal(f.config.isMatchFinished(), false, 'four-player sides keep playing');
  f.config.onGameEnd(1); f.room.stopGame();
  assert.equal(f.config.isMatchFinished(), true);
  assert.equal(f.config.matchData.getState().winningTeamId, 1);
  await f.advance(5001);
  assert.equal(f.flow.state.phase, 'formation');
  assert.equal(f.flow.state.captainStage, 'positions');
  assert.equal(f.positions.state.assignments.size, 7, 'winner keeps every selected role');
  assert.equal(f.flow.state.assignments.size, 11, 'all four remaining losers return without spectators');
  await f.draft();
  assert.deepEqual([...f.flow.state.matchTeamSizes], [[1, 7], [2, 4]]);
  assert.equal(f.flow.state.vacantSlots.filter(a => a.teamId === 2).length, 3);
  await f.join(15);
  assert.equal(f.config.isMatchFinished(), false, 'an initially four-player side can start');
  const captain = f.flow.state.captains[2];
  f.chat(captain, '15'); await f.steps(3);
  const assignment = f.flow.state.lineup.assignments.find(a => a.playerId === 15);
  assert.equal(assignment.role, 'goalkeeper', 'new recruit fills the highest-priority missing role');
  assert.equal(f.flow.state.matchTeamSizes.get(2), 5);
  f.sandbox.playerLeave(15); await f.settle();
  assert.equal(f.config.isMatchFinished(), false, 'dropping back to four does not forfeit');
  f.sandbox.playerLeave(blue[0]); await f.settle();
  assert.equal(f.config.isMatchFinished(), true);
  assert.deepEqual(f.config.matchData.getState().score, { red: 3, blue: 0 });
  assert.ok(f.messages.some(m => m.text.includes('3 – 0')));
  assert.deepEqual(f.errors, []);
});

for (const winningTeam of [1, 2]) for (const winnerSize of [4, 5, 6, 7]) for (const remainingLosers of [2, 3]) {
  test(`native team ${winningTeam}: ${winnerSize} winners against ${remainingLosers} opponents follow the minimum roster rule`, async t => {
    const f = createFullFlowRoom(); t.after(() => f.close());
    await f.boot(); await f.draft(); await f.kickOff();
    const losingTeam = 3 - winningTeam;
    const winners = f.room.players.filter(p => p.team.id === winningTeam).map(p => p.id);
    const losers = f.room.players.filter(p => p.team.id === losingTeam).map(p => p.id);
    for (const id of winners.slice(winnerSize)) f.sandbox.playerLeave(id);
    for (const id of losers.slice(remainingLosers)) f.sandbox.playerLeave(id);
    await f.settle();
    assert.equal(f.config.isMatchFinished(), true);
    assert.equal(f.config.matchData.getState().winningTeamId, winningTeam);
    await f.advance(5001);
    if (remainingLosers < 3) {
      assert.equal(f.flow.state.phase, 'little_match');
      assert.equal(f.config.currentMapType, 'little_match');
      assert.equal(f.flow.state.matchStartTimer, null);
      assert.equal(f.flow.state.captainTimer, null);
      await f.steps(200);
      assert.equal(f.flow.state.phase, 'little_match');
      assert.deepEqual(f.errors, []);
      return;
    }
    assert.equal(f.flow.state.phase, 'formation');
    assert.equal(f.flow.state.preservedWinningTeamId, winningTeam);
    assert.equal(f.flow.state.captainStage, 'positions');
    assert.ok(winners.slice(0, winnerSize).every(id => f.flow.state.assignments.get(id) === winningTeam
      && f.positions.state.assignments.has(id)), 'the winning players keep their teams and positions');
    await f.draft();
    assert.equal(f.flow.state.matchTeamSizes.get(winningTeam), winnerSize);
    assert.equal(f.flow.state.matchTeamSizes.get(losingTeam), remainingLosers);
    assert.equal(f.room.players.filter(p => p.team.id === 0).length, 0);
    await f.kickOff(); await f.steps(10);
    assert.equal(f.config.isMatchFinished(), false);
    assert.deepEqual(f.errors, []);
  });
}

for (const depletedTeam of [1, 2]) for (const remaining of [2, 3]) test(`post-match formation team ${depletedTeam} drops to ${remaining} players`, async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff();
  f.config.onGameEnd(1);
  await f.advance(5001);
  assert.equal(f.flow.state.preservedWinningTeamId, 1);
  const players = [...f.flow.state.assignments].filter(([, team]) => team === depletedTeam).map(([id]) => id);
  for (const id of players.slice(remaining)) f.sandbox.playerLeave(id);
  await f.settle(); await f.advance(1001);
  if (remaining < 3) {
    assert.equal(f.flow.state.phase, 'little_match');
    assert.equal(f.flow.state.matchStartTimer, null);
    await f.steps(10);
    assert.deepEqual(f.errors, []);
    return;
  }
  assert.equal(f.flow.state.phase, 'formation');
  assert.equal(f.flow.state.preservedWinningTeamId, 1);
  await f.draft();
  assert.equal(f.flow.state.matchTeamSizes.get(depletedTeam), 3);
  assert.equal(f.flow.state.matchTeamSizes.get(3 - depletedTeam), 7);
  await f.kickOff();
  assert.equal(f.config.isMatchFinished(), false);
  assert.deepEqual(f.errors, []);
});

for (const teamId of [1, 2]) for (const recruitsFourth of [false, true]) test(`team ${teamId} starts with three: ${recruitsFourth ? 'fourth recruit restores the normal threshold for this match' : 'losing the third player forfeits'}`, async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff();
  const members = f.room.players.filter(p => p.team.id === teamId).map(p => p.id);
  for (const id of members.slice(3)) f.sandbox.playerLeave(id);
  await f.settle(); await f.advance(5001); await f.draft(); await f.kickOff();
  assert.equal(f.flow.state.matchTeamSizes.get(teamId), 3);
  f.flow.evaluateRoster();
  f.room.setGamePaused(true); f.room.setGamePaused(false); await f.steps(190);
  assert.equal(f.config.isMatchFinished(), false, 'the original three survive tick, roster and resume checks');
  let leaving = members[0];
  if (recruitsFourth) {
    await f.join(15);
    assert.equal(f.flow.fillManagedVacancy(15, teamId), true);
    await f.steps(1);
    f.room.setGamePaused(true); f.room.setGamePaused(false); await f.steps(190);
    assert.equal(f.flow.state.matchTeamSizes.get(teamId), 4);
    assert.equal(f.config.isMatchFinished(), false);
    leaving = 15;
  }
  f.sandbox.playerLeave(leaving); await f.settle();
  assert.equal(f.config.isMatchFinished(), true);
  assert.equal(f.config.matchData.getState().winningTeamId, 3 - teamId);
  assert.deepEqual(f.config.matchData.getState().score, teamId === 1 ? { red: 0, blue: 3 } : { red: 3, blue: 0 });
  assert.equal(f.flow.state.matchTeamSizes.get(teamId), recruitsFourth ? 4 : 3,
    'departures do not lower the recorded maximum');
  if (recruitsFourth) {
    await f.advance(5001); await f.draft(); await f.kickOff(); await f.steps(10);
    assert.equal(f.flow.state.matchTeamSizes.get(teamId), 3, 'a fresh match receives its own starting-roster exception');
    assert.equal(f.config.isMatchFinished(), false);
  }
  assert.deepEqual(f.errors, []);
});

for (const stage of ['playing', 'transition', 'paused']) test(`native shootout ${stage}: an empty roster ends once, falls back and can start a new match`, async t => {
  const ended = [];
  const f = createFullFlowRoom({ matchClockConfig: { durationSeconds: 1 },
    onShootoutFinished: result => ended.push(result) });
  t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff(); await f.steps(65);
  assert.equal(f.flow.state.phase, 'shootout');
  if (stage !== 'transition') await f.advance(1001);
  assert.equal(f.config.shootoutSystem.isActive(), true);
  assert.equal(ended.length, 0);
  if (stage === 'paused') f.room.setGamePaused(true);
  const blue = [...f.flow.state.lockedMatchTeams].filter(([, team]) => team === 2).map(([id]) => id);
  f.sandbox.playerLeave(blue[4]); f.sandbox.playerLeave(blue[5]); await f.settle();
  assert.equal(f.config.shootoutSystem.isActive(), true);
  for (const id of blue.slice(0, 6)) if (f.room.getPlayer(id)) f.sandbox.playerLeave(id);
  await f.settle();
  assert.equal(f.config.shootoutSystem.isActive(), true, 'a single logical roster member can continue');
  assert.equal(ended.length, 0);
  const pendingTimers = [...f.timers.values()];
  f.sandbox.playerLeave(blue[6]); await f.settle();
  assert.equal(f.config.shootoutSystem.isActive(), false);
  assert.equal(f.config.shootoutSystem.state.status, 'finished');
  assert.equal(ended.length, 1);
  assert.equal(ended[0].reason, 'forfeit');
  assert.equal(ended[0].winningTeamId, 1);
  assert.deepEqual(ended[0].attempts, { red: 0, blue: 0 });
  assert.equal(f.config.matchData.getState().status, 'finished');
  assert.equal(f.config.matchData.getState().winningTeamId, 1);
  for (const timer of pendingTimers) timer.callback();
  await f.advance(5001);
  assert.equal(f.flow.state.phase, 'little_match', 'seven survivors cannot form two valid match teams');
  assert.equal(f.flow.state.assignments.size, 0);
  assert.equal(f.flow.state.captainStage, 'idle');
  // Previously departed accounts may join again under fresh native player IDs.
  for (const id of [21, 22, 23, 24]) await f.join(id);
  await f.advance(1001);
  assert.equal(f.flow.state.phase, 'formation');
  await f.draft();
  assert.equal(ended.length, 1);
  assert.equal(f.room.players.filter(p => p.team.id === 1).length, 5);
  assert.equal(f.room.players.filter(p => p.team.id === 2).length, 5);
  assert.equal(f.room.players.filter(p => p.team.id === 0).length, 1);
  assert.deepEqual(f.errors, []);
});

for (const recruit of [true, false]) test(`native substitution pause ${recruit ? 'allows recovery' : 'forfeits on resume without recovery'}`, async t => {
  const f = createFullFlowRoom(); t.after(() => f.close());
  await f.boot(16); await f.draft(); await f.kickOff();
  const blue = f.room.players.filter(p => p.team.id === 2).map(p => p.id);
  f.sandbox.playerLeave(blue[6]);
  f.config.throwInSystem.awardThrowIn({ teamId: 1, side: 'top', x: 0, reason: 'test' });
  assert.equal(f.config.substitutionSystem.getState().ownedPause, true);
  for (const id of blue.slice(3, 6)) f.sandbox.playerLeave(id);
  await f.settle();
  assert.equal(f.config.isMatchFinished(), false, 'three remaining players get the entire substitution pause');
  if (recruit) {
    const captain = f.flow.state.captains[2];
    f.chat(captain, '15'); await f.settle();
    f.chat(captain, '16'); await f.settle();
  } else {
    // No selectable spectators remain: the bot must resume, then apply forfeiture.
    f.sandbox.playerLeave(15); f.sandbox.playerLeave(16); await f.settle();
  }
  await f.steps(190);
  assert.equal(f.config.isMatchFinished(), !recruit);
  if (!recruit) {
    assert.deepEqual(f.config.matchData.getState().score, { red: 3, blue: 0 });
    assert.equal(f.config.matchData.getState().winningTeamId, 1);
  }
  assert.deepEqual(f.errors, []);
});

test('native single shootout survivor keeps goal then takes the next penalty', async t => {
  const f = createFullFlowRoom({ matchClockConfig: { durationSeconds: 1 },
    shootoutConfig: { betweenAttemptsMs: 2000 } });
  t.after(() => f.close());
  await f.boot(); await f.draft(); await f.kickOff(); await f.steps(65); await f.advance(1001);
  const sh = f.config.shootoutSystem;
  const keeper = sh.state.current.keeper.playerId;
  const blue = [...f.flow.state.lockedMatchTeams].filter(([, team]) => team === 2).map(([id]) => id);
  for (const id of blue) if (id !== keeper) f.sandbox.playerLeave(id);
  await f.steps(3);
  assert.equal(sh.isActive(), true);
  assert.equal(sh.state.current.keeper.playerId, keeper);
  const red = sh.state.current.taker.playerId;
  f.room.setPlayerDiscProperties(keeper, { x: 420, y: 300, xspeed: 0, yspeed: 0 });
  f.room.setPlayerDiscProperties(red, { x: 132, y: 0, xspeed: 0, yspeed: 0 });
  f.input(red, 16); await f.steps(120); f.input(red, 0);
  assert.equal(sh.state.status, 'between');
  await f.advance(2001); await f.advance(1001);
  assert.equal(sh.state.current.teamId, 2);
  assert.equal(sh.state.current.taker.playerId, keeper);
  assert.equal(f.room.getPlayer(keeper).team.id, 2);
  assert.deepEqual(f.errors, []);
});

test('native last-attack whistle waits for recruitment, then a depleted side loses officially 3-0', async t => {
  const f = createFullFlowRoom({ matchClockConfig: { durationSeconds: 1 } });
  t.after(() => f.close());
  await f.boot(16); await f.draft(); await f.kickOff();
  const blue = f.room.players.filter(p => p.team.id === 2).map(p => p.id);
  f.room.setDiscProperties(0, { x: -100, y: 0, xspeed: 0, yspeed: 0 });
  f.room.setPlayerDiscProperties(blue[0], { x: -75, y: 0, xspeed: 0, yspeed: 0 });
  f.input(blue[0], 16); await f.steps(2); f.input(blue[0], 0);
  f.room.setDiscProperties(0, { x: -100, y: 0, xspeed: 0, yspeed: 0 });
  await f.steps(65);
  assert.equal(f.config.matchClockSystem.state.lastAttackTeam, 2);
  f.sandbox.playerLeave(blue[6]);
  // Blue scores in the last attack. The pending substitution pause must be
  // resolved before that goal can award a normal blue victory.
  for (const p of f.room.players) if (p.disc) f.room.setPlayerDiscProperties(p.id, {
    x: 0, y: 100 + p.id * 30, xspeed: 0, yspeed: 0,
  });
  f.room.setDiscProperties(0, { x: -1403, y: 0, xspeed: 0, yspeed: 0 });
  f.room.setPlayerDiscProperties(blue[0], { x: -1378, y: 0, xspeed: 0, yspeed: 0 });
  f.input(blue[0], 16); await f.steps(8); f.input(blue[0], 0);
  assert.equal(f.config.substitutionSystem.getState().ownedPause, true);
  assert.equal(f.config.matchClockSystem.state.pendingEnd, 'last_attack_goal');
  for (const id of blue.slice(3, 6)) f.sandbox.playerLeave(id);
  assert.equal(f.config.isMatchFinished(), false);
  f.sandbox.playerLeave(15); f.sandbox.playerLeave(16); await f.settle();
  const match = f.config.matchData.getState();
  assert.equal(f.config.isMatchFinished(), true);
  assert.equal(match.winningTeamId, 1);
  assert.deepEqual(match.score, { red: 3, blue: 0 });
  assert.deepEqual(match.forfeit.playedScore, { red: 0, blue: 1 });
  assert.equal(f.config.matchData.list().reduce((total, p) => total + p.stats.goals, 0), 1);
  assert.equal(f.config.shootoutSystem.isActive(), false);
  assert.deepEqual(f.errors, []);
});
