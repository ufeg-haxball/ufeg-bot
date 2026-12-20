const test = require('node:test');
const assert = require('node:assert/strict');
const { getMatchPosition, getKickoffPosition } = require('../../src/football/players/formation-layout');
const formation = require('../../config/formations/2-3-1');

test('compact kickoffs preserve all seven shirt positions and mirror the blue attack direction', () => {
  const red = { gk: [-1050, 0], dl: [-800, -220], dr: [-800, 220],
    ml: [-500, -320], mc: [-500, 0], mr: [-500, 320], st: [-260, 0] };
  for (const teamId of [1, 2]) {
    const slots = formation.teams[teamId];
    for (const [slotKey, [x, y]] of Object.entries(red)) {
      const expected = teamId === 1 ? { x, y } : { x: -x, y: y === 0 ? 0 : -y };
      const assignment = { teamId, slotKey, role: slots.find(s => s.key === slotKey).role };
      assert.deepEqual(getKickoffPosition(assignment, slots), expected);
      const oldPosition = getMatchPosition(assignment, slots);
      assert.ok(Math.abs(oldPosition.x) >= Math.abs(expected.x));
      if (['ml', 'mr'].includes(slotKey)) assert.ok(Math.abs(Math.abs(oldPosition.y) - 510) < 1e-9,
        'referee and free-kick geometry keep the existing wing lanes');
    }
  }
});

test('formations without explicit kickoff positions keep their normalized placement', () => {
  const slots = [{ key: 'g', role: 'goalkeeper', position: { x: 0, y: 100 } },
    { key: 'f', role: 'forward', position: { x: 0, y: 0 } }];
  const assignment = { teamId: 2, slotKey: 'f', role: 'forward' };
  assert.deepEqual(getKickoffPosition(assignment, slots), getMatchPosition(assignment, slots));
});

test('formation axes map to own-half depth and pitch lanes for both teams', () => {
  for (const teamId of [1, 2]) {
    const slots = formation.teams[teamId];
    const positions = slots.map(slot => getMatchPosition({ ...slot, teamId }, slots));
    assert.ok(positions.every(p => p.x * (teamId === 1 ? 1 : -1) < -220));
    assert.deepEqual(positions.find((p, i) => slots[i].role === 'goalkeeper'),
      { x: teamId === 1 ? -1370 : 1370, y: 0 });
    assert.ok(Math.abs(positions[0].x) < Math.abs(positions[4].x));
    assert.ok((positions[1].y - positions[2].y) * (teamId === 1 ? 1 : -1) < 0
      && (positions[2].y - positions[3].y) * (teamId === 1 ? 1 : -1) < 0);
  }
});

test('different formation centres and row counts normalize without a hard-coded 2-3-1 layout', () => {
  const slots = [{ key: 'g', role: 'goalkeeper', position: { x: 500, y: 600 } },
    { key: 'd', role: 'defender', position: { x: 500, y: 400 } },
    { key: 'f1', role: 'forward', position: { x: 300, y: 0 } },
    { key: 'f2', role: 'forward', position: { x: 700, y: 0 } }];
  const mapped = slots.map(slot => getMatchPosition({ ...slot, teamId: 2 }, slots));
  assert.ok(mapped[1].x > mapped[2].x);
  assert.equal(mapped[2].x, mapped[3].x);
  assert.equal(mapped[2].y, -mapped[3].y);
});
