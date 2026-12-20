const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createDatabaseRuntime } = require('../../src/services/database');
const { createSupabaseFixture } = require('../fixtures/supabase-account-backend');
const { createPlayerAccountRepository } = require('../../src/services/supabase/player-account.repository');
const match = (i = 1) => ({ matchId: `match-career-${i}`, phase: 'match', reason: 'ended',
  endedAt: Date.now() + i, fullMatchSeconds: 420, winningTeamId: 1 });
const player = uid => ({ uid, name: 'Synthetic Career', teamId: 1, rating: 8, primaryPosition: 'forward',
  cards: { yellow: 0, red: 0 }, time: { inPlayTicks: 25200, onFieldTicks: 25200 },
  extra: { liveRoleTicks: { forward: 25200 }, liveSlotTicks: { st: 25200 } }, stats: { goals: 1, shotsOnTarget: 2 } });
for (const provider of ['json', 'sqlite']) test(`${provider}: permanent receipts survive restart and >64 matches, CAS avoids lost rewards`, async t => {
  const directory = fs.mkdtempSync(join(tmpdir(), 'ufeg-career-'));
  const env = { DATABASE_PROVIDER: provider, JSON_FILE: join(directory, 'db.json'), SQLITE_FILE: join(directory, 'db.sqlite'), DATABASE_ENCRYPTION_KEY: '17'.repeat(32) };
  let db = createDatabaseRuntime({ env });
  t.after(async () => { await db.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  await db.setup();
  const request = { playerAuth: 'synthetic-auth-career', playerConn: 'synthetic-conn', nick: 'Synthetic Career', flag: 'tr' };
  const { account } = await db.repository.tryAutoLogin(request), p = player(account.uid);
  await Promise.all([1, 2].map(() => db.repository.recordMatchResults([p], match())));
  for (let i = 2; i <= 67; i++) await db.repository.recordMatchResults([p], match(i));
  await db.close(); db = createDatabaseRuntime({ env }); await db.check();
  const before = (await db.repository.tryAutoLogin(request)).account;
  const repeated = await db.repository.recordMatchResults([p], match());
  const after = (await db.repository.tryAutoLogin(request)).account;
  assert.deepEqual(after.stats, before.stats); assert.equal(after.xp, before.xp);
  assert.deepEqual(after.career, before.career); assert.equal(after.career.marketValueEligibleMatchCount, 67);
  assert.equal(after.stats.goals, 67); assert.equal(repeated[0].careerChange, null);
  const receipts = await db.documents.rpc('room_document_get', { p_path: 'careerResults' });
  assert.equal(Object.keys(receipts).length, 67);
  const index = await db.documents.rpc('room_document_get', { p_path: `accountIndex/${account.uid}` });
  assert.deepEqual(index.career, after.career);
});
test('Supabase contract: lost commit response, retry and fresh repository cannot duplicate rewards', async () => {
  const f = createSupabaseFixture();
  const { account } = await f.repository.tryAutoLogin({ playerAuth: 'synthetic-retry-auth', playerConn: 'synthetic-conn', nick: 'Retry Career', flag: 'tr' });
  let lose = true;
  const repository = createPlayerAccountRepository({ sharedAccountService: f.createSharedService(), documentStore: {
    async rpc(name, body) {
      const response = await f.fetchImpl(`https://example.supabase.co/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });
      const result = await response.json();
      if (lose && name === 'room_document_compare_apply' && Object.keys(body.p_changes).some(path => path.startsWith('careerResults/'))) {
        lose = false; throw new Error('synthetic_lost_response');
      }
      return result;
    },
  } });
  await assert.rejects(repository.recordMatchResults([player(account.uid)], match()), /lost_response/);
  const before = structuredClone(f.root.users[account.uid].profile);
  await f.createRepository().recordMatchResults([player(account.uid)], match());
  assert.deepEqual(f.root.users[account.uid].profile, before);
  assert.deepEqual(f.root.accountIndex[account.uid].career, before.career);
});
test('outbox retries partially delivered multi-player result without duplicating committed player', async t => {
  const { createMatchResultWriter } = require('../../src/football/match/match-result.writer');
  const f = createSupabaseFixture();
  const { account } = await f.repository.tryAutoLogin({ playerAuth: 'synthetic-outbox-auth', playerConn: 'synthetic-conn', nick: 'Outbox Career', flag: 'tr' });
  // A profile missing during delivery must keep the outbox pending, never silently drop that player's result.
  const directory = fs.mkdtempSync(join(tmpdir(), 'ufeg-career-outbox-'));
  let writer = createMatchResultWriter({ directory, getRepository: () => f.repository, scheduleTimeout: () => ({ unref() {} }), cancelTimeout() {} });
  t.after(async () => { await writer.finalize(); fs.rmSync(directory, { recursive: true, force: true }); });
  const second = await f.repository.tryAutoLogin({ playerAuth: 'synthetic-second-auth', playerConn: 'synthetic-conn', nick: 'Second Career', flag: 'tr' });
  const secondPath = `users/${second.account.uid}/profile`, saved = f.read(secondPath); f.write(secondPath, null);
  await writer.enqueue({ ...match(), players: [player(account.uid), player(second.account.uid)] });
  const before = structuredClone(f.root.users[account.uid].profile);
  assert.equal(fs.readdirSync(directory).length, 1);
  f.write(secondPath, saved);
  await writer.finalize(); writer = createMatchResultWriter({ directory, getRepository: () => f.repository }); await writer.start();
  assert.deepEqual(f.root.users[account.uid].profile, before);
  assert.equal(f.root.users[second.account.uid].profile.career.marketValueEligibleMatchCount, 1);
  assert.equal(fs.readdirSync(directory).length, 0);
});
