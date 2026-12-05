const test = require('node:test');
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');

for (const [count, departure] of [[8, false], [10, false], [10, true]]) test(`${departure ? '4v5' : `${count / 2}v${count / 2}`} rosters can grow to 7v7 with real formation roles`, async t => {
  const f = createFullFlowRoom({ matchFlowConfig: { formationPlayerCount: 8 } });
  t.after(() => f.close());
  await f.boot(count); await f.draft(); await f.kickOff();
  if (departure) {
    const leaver = f.room.players.find(p => p.team.id === 1);
    f.sandbox.playerLeave(leaver.id); await f.settle();
    assert.equal(f.config.isMatchFinished(), false);
  }
  assert.equal(f.flow.state.matchTeamSize, 7);
  assert.equal(f.flow.state.vacantSlots.length, 14 - count + Number(departure));
  let next = count + 1;
  for (const teamId of [1, 2]) {
    while (f.flow.getMatchVacancies().includes(teamId)) {
      const id = next++;
      await f.join(id);
      assert.equal(f.flow.fillManagedVacancy(id, teamId), true);
      const assignment = f.flow.state.lineup.assignments.find(a => a.playerId === id);
      assert.ok(assignment?.slotKey, 'a recruit inherits a real unoccupied role');
      assert.equal(assignment.teamId, teamId);
    }
  }
  assert.deepEqual([1, 2].map(team => f.room.players.filter(p => p.team.id === team).length), [7, 7]);
  assert.equal(f.flow.state.vacantSlots.length, 0);
  assert.equal(new Set(f.flow.state.lineup.assignments.map(a => `${a.teamId}:${a.slotKey}`)).size, 14);
  await f.join(next);
  assert.equal(f.flow.fillManagedVacancy(next, 1), false);
  assert.equal(f.flow.fillManagedVacancy(next, 2), false);
  assert.equal(f.room.getPlayer(next).team.id, 0);
  assert.deepEqual(f.errors, []);
});
