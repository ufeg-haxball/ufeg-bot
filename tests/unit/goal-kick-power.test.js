const test = require('node:test');
const assert = require('node:assert/strict');
const { getGoalKickTargetSpeed, getFreeKickTargetSpeed } = require('../../src/football/ball/goal-kick-power');
const goalConfig = require('../../config/rules/goal-kick.config');
const context = teamId => ({ teamId, field: goalConfig.field, power: goalConfig.chargedKick,
  spot: teamId === 1 ? goalConfig.spots.leftTop : goalConfig.spots.rightBottom });

test('current goal-kick replay profile is symmetric and saturates at 20.72', () => {
  const ball = { speed: { x: 7.05, y: 0 }, damping: 0.99 };
  for (const team of [1, 2]) {
    assert.ok(Math.abs(getGoalKickTargetSpeed(ball, 0.5, 9, context(team)) - 18.292) < 1e-9);
    assert.equal(getGoalKickTargetSpeed(ball, 1, 12.69, context(team)), 20.72);
    assert.ok(getGoalKickTargetSpeed(ball, 0.1, 8.15, context(team)) > 7.05);
    let previous = 0;
    for (const charge of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
      const speed = getGoalKickTargetSpeed(ball, charge, 7.05, context(team));
      assert.ok(speed >= previous && speed <= 20.72);
      previous = speed;
    }
  }
});

for (const team of [1, 2]) test(`current free-kick scale is 0.70 with an ordinary-shot floor for team ${team}`, () => {
  const ball = { speed: { x: 7.05, y: 0 }, damping: 0.99 };
  assert.ok(Math.abs(getFreeKickTargetSpeed(ball, 0.5, 9, context(team)) - 12.8044) < 1e-9);
  assert.ok(Math.abs(getFreeKickTargetSpeed(ball, 1, 12.69, context(team)) - 14.504) < 1e-9);
  assert.equal(getFreeKickTargetSpeed(ball, 1, 15, context(team)), 15);
});

test('ordinary restarts, disabled profiles and missing context keep their original power', () => {
  const ball = { speed: { x: 7, y: 0 }, damping: 0.99 };
  assert.equal(getGoalKickTargetSpeed(ball, 1, 12, null), 12);
  assert.equal(getGoalKickTargetSpeed(ball, 1, 12, { ...context(1), power: { enabled: false } }), 12);
  assert.equal(getGoalKickTargetSpeed(ball, 1, 12, { ...context(1), teamId: 0 }), 12);
});

test('goal-kick power adapts to natural damping and has its own finite speed cap', () => {
  assert.ok(Math.abs(getGoalKickTargetSpeed({ speed: { x: 7, y: 0 }, damping: 0.995 },
    1, 8, context(1)) - 11.0206) < 1e-9);
  assert.equal(getGoalKickTargetSpeed({ speed: { x: 7, y: 0 }, damping: 0.9 }, 1, 8, context(1)), 20.72);
  for (const damping of [1, undefined, NaN]) {
    assert.equal(getGoalKickTargetSpeed({ speed: { x: 7, y: 0 }, damping }, 1, 12, context(1)), 12);
  }
});
