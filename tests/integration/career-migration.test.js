const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const { createDatabaseRuntime } = require('../../src/services/database');
test('legacy JSON migration is dry by default, backs up before apply and is idempotent', async t => {
  const directory = fs.mkdtempSync(join(tmpdir(), 'ufeg-career-migration-'));
  const env = { ...process.env, DATABASE_PROVIDER: 'json', JSON_FILE: join(directory, 'db.json'), DATABASE_ENCRYPTION_KEY: '' };
  const db = createDatabaseRuntime({ env });
  t.after(async () => { await db.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  await db.check();
  const profile = { displayName: 'Synthetic Legacy', xp: 4500, stats: { goals: 5 }, statsRevision: 3 };
  await db.documents.rpc('room_document_apply', { p_changes: { 'users/synthetic-legacy/profile': profile,
    'accountIndex/synthetic-legacy': { ...profile, uid: 'synthetic-legacy' } } });
  await db.close();
  const invoke = args => spawnSync(process.execPath, [resolve('scripts/backfill-career.js'), ...args], { env, encoding: 'utf8' });
  const before = fs.readFileSync(env.JSON_FILE, 'utf8');
  const dry = invoke([]); assert.equal(dry.status, 0, dry.stderr); assert.match(dry.stdout, /dry-run/u);
  assert.equal(fs.readFileSync(env.JSON_FILE, 'utf8'), before);
  const denied = invoke(['--apply', '--provider', 'sqlite', '--backup', join(directory, 'wrong.json')]);
  assert.notEqual(denied.status, 0); assert.equal(fs.existsSync(join(directory, 'wrong.json')), false);
  const backup = join(directory, 'before.json');
  const applied = invoke(['--apply', '--provider', 'json', '--backup', backup]);
  assert.equal(applied.status, 0, applied.stderr);
  const saved = JSON.parse(fs.readFileSync(backup)); assert.deepEqual(saved.users['synthetic-legacy'].profile, profile);
  const after = createDatabaseRuntime({ env });
  try {
    await after.check();
    const updated = await after.documents.rpc('room_document_get', { p_path: 'users/synthetic-legacy/profile' });
    assert.equal(updated.career.marketValue, 100000); assert.deepEqual(updated.career.history, []);
    assert.equal(updated.career.marketValueEligibleMatchCount, 0); assert.equal(updated.career.marketValueTrend, null);
    assert.deepEqual(updated.stats, profile.stats); assert.equal(updated.xp, profile.xp);
  } finally { await after.close(); }
  const again = invoke(['--apply', '--provider', 'json', '--backup', join(directory, 'again.json')]);
  assert.equal(again.status, 0, again.stderr); assert.match(again.stdout, /"migrated":0/u);
});
test('SQLite career indexes can be installed twice and enforce UID/match uniqueness', () => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE ufeg_kv(record_key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const sql = fs.readFileSync('sqlite/setup/sql/career-v1.sql', 'utf8');
    db.exec(sql); db.exec(sql);
    const insert = db.prepare('INSERT INTO ufeg_kv VALUES (?, ?)');
    insert.run('doc/careerResults/one', JSON.stringify({ uid: 'synthetic', matchId: 'match-index', performance: { endedAt: 1700000000000 } }));
    assert.throws(() => insert.run('doc/careerResults/two', JSON.stringify({ uid: 'synthetic', matchId: 'match-index' })), /UNIQUE/u);
  } finally { db.close(); }
});
