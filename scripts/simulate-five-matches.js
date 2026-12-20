// Offline adversarial native-engine simulation. Never connects to a real room,
// database or Discord. Production rule settings and cooldowns stay unchanged.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const { createFullFlowRoom } = require('../tests/fixtures/full-flow-room');
const { mirrorRoom } = require('../tests/fixtures/mirror-room');
const { getMatchPosition } = require('../src/football/players/formation-layout');
const slideConfig = require('../config/rules/slide.config');

async function run({ matchCount = 5, onScene, roomOptions = {} } = {}) {
  assert.ok(Number.isInteger(matchCount) && matchCount >= 1 && matchCount <= 10);
  let simulatedNow = Date.now(), mirror, checked = 0, frames = 0, nextId = 15, closed = false;
  const reports = [], matches = [], tickTimes = [], samples = [], slowTicks = [];
  const counts = { joins: 14, leaves: 0, slides: 0, throwIns: 0, corners: 0,
    goalKicks: 0, freeKicks: 0, pauses: 0, goals: 0, shootoutAttempts: 0, naturalExits: 0 };
  const start = performance.now();
  const f = createFullFlowRoom({ hostOperations: true, slideNow: () => simulatedNow,
    enableSyncDiagnostics: true,
    syncDiagnosticsOptions: { logger: { warn() {} }, writeReport: async (_file, value) => reports.push(value) },
    performanceConfig: { enabled: true, sampleSeconds: 300, writeSample: value => samples.push(value) },
    matchClockConfig: { durationSeconds: 7200 }, shootoutConfig: { startDelayMs: 0, mapTransitionMs: 0 }, ...roomOptions });
  const tick = f.config.onGameTick;
  f.config.onGameTick = (...args) => {
    const start = performance.now();
    try { return tick(...args); } finally {
      const ms = performance.now() - start; tickTimes.push(ms);
      if (ms > 1000 / 60 && slowTicks.length < 50)
        slowTicks.push({ ms, completedMatches: matches.length, phase: f.flow.state.phase,
          nativeState: f.room.gameState?.state });
    }
  };
  const check = () => { mirror?.check(); checked++; assert.deepEqual(f.errors, []); };
  async function step(n) {
    for (let i = 0; i < n; i++) {
      simulatedNow += 1000 / 60; await f.steps(1); frames++;
      if (i % 10 === 0 || i === n - 1) check();
    }
  }
  async function advance(ms) { simulatedNow += ms; await f.advance(ms); check(); }
  async function scene(kind, details = {}) {
    await onScene?.({ f, step, advance, check, counts, clearRestarts, idle, goal,
      match: matches.length + 1, kind, ...details });
  }
  function clearRestarts() {
    for (const kind of ['throwIn', 'corner', 'goalKick', 'freeKick', 'penalty']) f.config[`${kind}System`].resetAll();
  }
  function idle() {
    for (const p of f.room.players) if (p.disc) {
      f.input(p.id, 8); f.input(p.id, 0);
      const a = f.flow.state.lineup?.assignments.find(a => a.playerId === p.id);
      const slots = a && f.positions.config.formations[a.formationId].teams[a.teamId];
      const position = a ? getMatchPosition(a, slots) : { x: p.team.id === 1 ? -500 : 500, y: 400 };
      f.room.setPlayerDiscProperties(p.id, { ...position, xspeed: 0, yspeed: 0 });
    }
    f.room.setDiscProperties(0, { x: 0, y: 450, xspeed: 0, yspeed: 0, xgravity: 0, ygravity: 0 });
  }
  async function slideWave() {
    clearRestarts(); idle();
    const before = new Map([...f.config.slideSystem.getState().players].map(([id, s]) => [id, s.phase]));
    for (const team of [1, 2]) {
      const players = f.room.players.filter(p => p.disc && p.team.id === team);
      for (const [i, p] of players.entries()) {
        const sign = team === 1 ? 1 : -1;
        f.room.setPlayerDiscProperties(p.id, { x: -sign * 500, y: -570 + i * 170,
          xspeed: sign, yspeed: 0 });
        f.input(p.id, 16 | (team === 1 ? 8 : 4));
      }
    }
    await step(Math.round(slideConfig.holdSeconds * slideConfig.ticksPerSecond) + 7);
    for (const [id, s] of f.config.slideSystem.getState().players)
      // launchTick advances only in the optional smooth profile. Both
      // profiles expose the committed sliding phase through getState().
      if (s.phase === 'sliding' && before.get(id) !== 'sliding') counts.slides++;
    for (const p of f.room.players) f.input(p.id, 0);
    await step(185); clearRestarts(); idle();
    // Wait out the real 30-second cooldown with active input and normal ticks.
    for (let n = 0; n < 6; n++) { idle(); await step(300); }
    assert.equal(f.config.isMatchFinished(), false);
    assert.equal(f.room.players.length, 14, 'active roster retained between drills');
  }
  async function churn(paused) {
    if (paused) { f.room.setGamePaused(true); counts.pauses++; }
    const id = nextId++; await f.join(id); counts.joins++; check();
    const leaving = f.room.players.find(p => p.disc && p.team.id === 1
      && p.id !== f.flow.state.captains[1] && p.id !== 1);
    assert.ok(leaving);
    f.room.kickPlayer(leaving.id); counts.leaves++; await f.settle(); check();
    f.chat(f.flow.state.captains[1], String(id)); await f.settle();
    assert.equal(f.room.getPlayer(id).team.id, 1);
    await step(3);
    if (paused) { f.room.setGamePaused(false); await step(181); }
    check();
  }
  async function restart(kind, team, pause = false) {
    clearRestarts(); idle();
    const rule = f.config[`${kind}System`];
    const taker = f.room.players.find(p => p.disc && p.team.id === team
      && !f.config.substitutionSystem.isWaiting(p.id)).id;
    if (kind === 'throwIn') { rule.awardThrowIn({ teamId: team, side: 'top', x: 150 }); counts.throwIns++; }
    if (kind === 'corner') { rule.awardCorner({ side: team === 1 ? 'right' : 'left', vertical: 'top' }); counts.corners++; }
    if (kind === 'goalKick') { rule.awardGoalKick({ side: team === 1 ? 'left' : 'right', vertical: 'top' }); counts.goalKicks++; }
    if (kind === 'freeKick') { rule.handleFoul({ victimId: taker, victimTeamId: team, position: { x: team === 1 ? 880 : -880, y: 80 } }); counts.freeKicks++; }
    assert.ok(rule.state.restart, `${kind} awarded`);
    await scene('restart', { restartKind: kind, team });
    if (!rule.state.restart) { idle(); await step(3); return; }
    if (pause) {
      f.room.setGamePaused(true); counts.pauses++;
      const saved = rule.state.restart.elapsedTicks;
      await step(90); assert.equal(rule.state.restart.elapsedTicks, saved);
      const spare = nextId++; await f.join(spare); counts.joins++; check();
      f.room.kickPlayer(spare); counts.leaves++; await f.settle(); check();
      f.room.setGamePaused(false); await step(181);
    }
    await step(4);
    const ball = f.room.getBall();
    f.room.setPlayerDiscProperties(taker, { x: ball.pos.x,
      y: ball.pos.y + (kind === 'throwIn' ? -25 : 25), xspeed: 0, yspeed: 0 });
    f.input(taker, 16);
    for (let n = 0; n < 40 && rule.state.restart; n++) await step(1);
    f.input(taker, 0);
    assert.equal(rule.state.restart, null, `${kind} released by native kick`);
    clearRestarts(); idle(); await step(3);
  }
  async function goal(team) {
    clearRestarts(); idle();
    const sign = team === 1 ? 1 : -1;
    const scorer = f.room.players.find(p => p.disc && p.team.id === team).id;
    const before = f.room.gameState[team === 1 ? 'redScore' : 'blueScore'];
    for (const [i, p] of f.room.players.filter(p => p.disc).entries())
      f.room.setPlayerDiscProperties(p.id, { x: -800 + i * 100, y: 450, xspeed: 0, yspeed: 0 });
    f.room.setDiscProperties(0, { x: sign * 1403, y: 0, xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(scorer, { x: sign * 1378, y: 0, xspeed: 0, yspeed: 0 });
    await scene('beforeGoal', { team });
    f.input(scorer, 16); await step(5); f.input(scorer, 0);
    assert.equal(f.room.gameState[team === 1 ? 'redScore' : 'blueScore'], before + 1);
    counts.goals++;
    // Keep inputs flowing during celebration; no restart may be awarded.
    for (const p of f.room.players) f.input(p.id, 24);
    await step(20);
    for (const kind of ['throwIn', 'corner', 'goalKick', 'freeKick', 'penalty'])
      assert.equal(f.config[`${kind}System`].state.restart, null, 'no foul/restart in celebration');
    for (const p of f.room.players) f.input(p.id, 0);
    await step(175);
    await scene('afterGoal', { team });
  }
  async function naturalExit(kind) {
    clearRestarts(); idle();
    const actor = f.room.players.find(p => p.disc && p.team.id === 1).id;
    f.room.setDiscProperties(0, { x: 0, y: 0, xspeed: 0, yspeed: 0 });
    f.room.setPlayerDiscProperties(actor, { x: -24, y: 0, xspeed: 0, yspeed: 0 });
    f.input(actor, 16); await step(3); f.input(actor, 0);
    assert.equal(f.config.cornerSystem.state.lastTouch.playerId, actor, 'native last touch recorded');
    const launch = kind === 'throwIn' ? { x: 0, y: 740, xspeed: 0, yspeed: 6 }
      : { x: kind === 'corner' ? -1390 : 1390, y: 350, xspeed: kind === 'corner' ? -8 : 8, yspeed: 0 };
    f.room.setDiscProperties(0, { ...launch, xgravity: 0, ygravity: 0 });
    await step(6);
    assert.ok(f.config[`${kind}System`].state.restart, `natural ${kind} from real boundary crossing`);
    counts[kind === 'throwIn' ? 'throwIns' : kind === 'corner' ? 'corners' : 'goalKicks']++;
    counts.naturalExits++;
    clearRestarts(); idle(); await step(3);
  }
  async function shootout() {
    f.config.matchClockSystem.finish('full_time'); await advance(1001); await step(1);
    const sh = f.config.shootoutSystem;
    assert.equal(sh.state.status, 'playing');
    await scene('shootout');
    for (let n = 0; n < 10 && sh.isActive(); n++) {
      const a = sh.state.current;
      if (n === 0) {
        f.room.setGamePaused(true); counts.pauses++;
        const spare = nextId++; await f.join(spare); counts.joins++; check();
        f.room.kickPlayer(a.keeper.playerId); counts.leaves++; await f.settle();
        assert.ok(f.room.getPlayer(a.keeper.playerId)?.disc);
        await step(60); f.room.setGamePaused(false); await step(181);
        f.room.kickPlayer(spare); counts.leaves++; await f.settle(); check();
      }
      f.room.setPlayerDiscProperties(a.keeper.playerId, { x: 455, y: 300, xspeed: 0, yspeed: 0 });
      f.room.setDiscProperties(0, a.teamId === 1 ? { x: 445, y: 0, xspeed: 7, yspeed: 0 }
        : { x: 330, y: -70, xspeed: 0, yspeed: -5 });
      for (let i = 0; i < 30 && a.status === 'playing'; i++) await step(1);
      assert.equal(a.status, 'resolved'); counts.shootoutAttempts++;
      await advance(2001); await advance(1001); await step(2);
    }
    assert.equal(sh.isActive(), false);
  }
  try {
    await f.boot(14); await f.draft(); await f.kickOff();
    mirror = mirrorRoom(f, { frameOrdered: true });
    for (let match = 1; match <= matchCount; match++) {
      const at = { ...counts }, startFrame = frames;
      assert.equal(f.flow.state.phase, 'match');
      for (let wave = 0; wave < 5; wave++) {
        await slideWave();
        if (wave === 1 || wave === 3) await churn(wave === 3);
        await restart(['throwIn', 'corner', 'goalKick', 'freeKick', 'throwIn'][wave], wave % 2 + 1, wave === 2);
      }
      for (const kind of ['throwIn', 'corner', 'goalKick']) await naturalExit(kind);
      await scene('beforeEnding');
      // Both modes finish through production result handling, with the same
      // room/config objects surviving the next formation and match.
      if (match % 2) { await goal(1); await f.kickOff(); check(); await goal(1); await f.kickOff(); check(); await goal(1); }
      else await shootout();
      assert.equal(f.config.isMatchFinished(), true);
      await scene('matchEnded');
      const result = { match, ending: match % 2 ? '3-goal difference' : 'shootout',
        frames: frames - startFrame, actions: Object.fromEntries(Object.keys(counts).map(k => [k, counts[k] - at[k]])) };
      matches.push(result); console.log(JSON.stringify(result));
      if (match < matchCount) {
        await advance(6001); await advance(1001); await step(3);
        while (f.room.players.length < 14) {
          await f.join(nextId++); counts.joins++; check();
        }
        await f.draft(); await f.kickOff(); check();
      }
      f.messages.length = 0;
    }
    assert.ok(counts.slides >= matchCount * 20, 'real slide launches were observed');
    const measured = f.config.performanceMonitor.sample();
    mirror.close(); mirror = null;
    await f.close(); closed = true; assert.equal(f.timers.size, 0);
    assert.equal(f.config.playerSessions.sessions.size, 0);
    assert.equal(reports.length, 0);
    tickTimes.sort((a, b) => a - b);
    const percentile = n => tickTimes[Math.min(tickTimes.length - 1, Math.floor(tickTimes.length * n))];
    return { success: true, method: 'Accelerated native host plus independent native replay; simulated input, fixture accounts, no live network/DB.',
      node: process.version, nodeHaxball: require('node-haxball/package.json').version,
      matches, counts, frames, simulatedSeconds: frames / 60, mirrorChecks: checked,
      desyncDifferences: 0, diagnosticReports: reports.length, callbackErrors: f.errors.length,
      tick: { count: tickTimes.length, meanMs: tickTimes.reduce((a, b) => a + b, 0) / tickTimes.length,
        p95Ms: percentile(.95), p99Ms: percentile(.99), maxMs: tickTimes.at(-1),
        overFrameBudget: tickTimes.filter(ms => ms > 1000 / 60).length, slowTicks },
      monitor: measured, wallMs: performance.now() - start,
      cleanup: { sessions: f.config.playerSessions.sessions.size, timers: f.timers.size } };
  } catch (error) {
    console.error('Scenario context:', JSON.stringify({ frames, counts, phase: f.flow.state.phase,
      players: f.room.players.map(p => ({ id: p.id, team: p.team.id })), completed: matches.length }));
    throw error;
  } finally { mirror?.close(); if (!closed) await f.close(); }
}
if (require.main === module) run().then(report => {
  fs.mkdirSync('logs', { recursive: true });
  fs.writeFileSync('logs/five-matches-simulation.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, matches: undefined, monitor: undefined }));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
module.exports = { run };
