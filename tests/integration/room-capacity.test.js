const test = require('node:test');
const assert = require('node:assert/strict');
const { createFullFlowRoom } = require('../fixtures/full-flow-room');
const { ADMIN_AUTHS } = require('../../config/room/admins.config');

test('native joins allow 21 public plus three admin slots, reject overflow and reopen public slots on departure', async t => {
  // Authentication/replacement has its own tests; isolate admission here so
  // the one configured test admin can exercise all three overflow slots.
  const f = createFullFlowRoom({ enablePlayerAccess: false,
    capacityConfig: { publicLimit: 21, adminReservedSlots: 3 } });
  t.after(() => f.close());
  function join(id, auth) {
    const data = f.config.modifyPlayerDataBefore(id, `Player${id}`, 'tr', null, `conn-${id}`, auth);
    if (!data) return false;
    f.sandbox.playerJoin(id, data[0][0], 'tr', null, `conn-${id}`, auth);
    return true;
  }
  for (let id = 1; id <= 21; id++) assert.equal(join(id, `auth-${id}`), true);
  assert.equal(join(22, 'not-an-admin'), false);
  for (let id = 22; id <= 24; id++) assert.equal(join(id, ADMIN_AUTHS[0]), true);
  assert.equal(f.room.players.length, 24);
  assert.equal(join(25, ADMIN_AUTHS[0]), false);
  assert.equal(join(26, 'ordinary'), false);
  f.sandbox.playerLeave(1); await f.settle();
  assert.equal(join(27, 'ordinary'), false);
  assert.equal(join(28, ADMIN_AUTHS[0]), true);
  for (const id of [2, 3, 4, 5]) f.sandbox.playerLeave(id);
  await f.settle();
  assert.equal(f.room.players.length, 20);
  assert.equal(join(29, 'ordinary'), true);
  assert.equal(f.room.players.length, 21);
  assert.deepEqual(f.errors, []);
});

test('premium-only native joins are kicked before account/session creation, while premium and admin slots remain separate', async t => {
  const f = createFullFlowRoom({ enableMatchFlow: false,
    capacityConfig: { publicLimit: 21, premiumReservedSlots: 3, adminReservedSlots: 3,
      isPremiumAuth: auth => auth.startsWith('premium-auth-') } });
  t.after(() => f.close());
  async function join(id, auth) {
    const result = f.config.modifyPlayerDataBefore(id, `Player${id}`, 'tr', null, `conn-${id}`, auth);
    if (!result) return false;
    f.sandbox.playerJoin(id, result[0][0], 'tr', null, `conn-${id}`, auth);
    await f.settle();
    return true;
  }
  for (let id = 1; id <= 18; id++) {
    assert.equal(await join(id, `ordinary-${id}`), true);
    assert.ok(f.config.playerSessions.get(id));
  }
  for (const id of [19, 20]) {
    assert.equal(await join(id, 'ordinary'), true);
    assert.equal(f.config.playerSessions.get(id), null, 'capacity rejection must precede account access');
    await new Promise(resolve => setTimeout(resolve, 5));
    await f.settle();
    assert.equal(f.room.getPlayer(id), undefined);
    assert.ok(f.messages.some(m => m.id === id && m.text.includes('Son 3 yer Premium')));
  }
  for (const id of [21, 22, 23]) assert.equal(await join(id, `premium-auth-${id}`), true);
  assert.equal(f.room.players.length, 21);
  assert.equal(await join(24, 'premium-auth-24'), false);
  assert.equal(await join(25, ADMIN_AUTHS[0]), true);
  assert.equal(f.room.players.length, 22);
  assert.deepEqual(f.errors, []);
});
