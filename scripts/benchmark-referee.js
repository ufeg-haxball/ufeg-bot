// Offline comparison on the same scripted fouls. No hosted room or production database.
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../tests/fixtures/full-flow-room');

async function measure(players, legacyAdvantage) {
  const decisions = {};
  const f = createFullFlowRoom({
    hostOperations: true,
    refereeConfig: { legacyAdvantage },
    onRefereeDecision(event) {
      if (event.reason) decisions[event.reason] = (decisions[event.reason] ?? 0) + 1;
    },
  });
  try {
    await f.boot(players);
    if (players === 14) await f.draft();
    await f.kickOff();
    const samples = [];
    const roster = f.room.players.filter(p => p.disc && p.team.id);
    assert.equal(roster.length, players);
    for (const [index, p] of roster.entries()) {
      f.input(p.id, 0);
      f.room.setPlayerDiscProperties(p.id, { x: -390 + index * 60, y: 270, xspeed: 0, yspeed: 0 });
    }
    for (let i = 0; i < 24; i++) {
      const team = 1 + i % 2;
      const side = team === 1 ? 1 : -1;
      const victim = roster.find(p => p.team.id === team);
      const offender = roster.find(p => p.team.id !== team);
      const ref = f.config.refereeSystem;
      f.room.setPlayerDiscProperties(offender.id, { x: 0, y: 190, xspeed: 0, yspeed: 0 });
      f.room.setPlayerDiscProperties(victim.id, { x: -side * 32, y: 0, xspeed: 0, yspeed: 0 });
      f.room.setDiscProperties(0, { x: 0, y: 0, xspeed: 0, yspeed: 0 });
      ref.handleFoul({ id: i+1, victimTeamId: team, offenderTeamId: 3-team,
        victimId: victim.id, offenderId: offender.id, position: { x: 0, y: 0 }, decision: { sanction: 'none' } });
      assert.ok(ref.getPendingFoul());
      for (let tick = 0; tick < 36; tick++) {
        const x = tick * 3 * side;
        f.room.setDiscProperties(0, { x, y: 0, xspeed: 0, yspeed: 0 });
        f.room.setPlayerDiscProperties(victim.id, { x: x - side * 32, y: 0, xspeed: 0, yspeed: 0 });
        const start = performance.now();
        await f.steps(1);
        if (i >= 4) samples.push(performance.now() - start);
      }
      assert.equal(ref.getPendingFoul(), null);
    }
    assert.deepEqual(f.errors, []);
    samples.sort((a,b) => a-b);
    return { players, legacyAdvantage, decisions, frames: samples.length,
      p95Ms: samples[Math.floor(samples.length * .95)], maxMs: samples.at(-1),
      overBudget: samples.filter(ms => ms > 1000/60).length };
  } finally {
    await f.close();
  }
}
async function main() {
  for (const players of [14, 8]) {
    for (const legacy of [true, false]) console.log(JSON.stringify(await measure(players, legacy)));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
