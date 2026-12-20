require('../config/server.config');
const fs = require('node:fs');
const path = require('node:path');
const { loadDatabaseSettings } = require('../config/database.config');
const { emptyCareer } = require('../src/football/match/player-career');
const config = require('../config/rules/player-career.config');
async function run(args = process.argv.slice(2)) {
  const settings = loadDatabaseSettings();
  const option = key => args[args.indexOf(key) + 1];
  const apply = args.includes('--apply');
  if (apply && (!args.includes('--provider') || option('--provider') !== settings.provider || !args.includes('--backup'))) {
    throw Object.assign(new Error('explicit_provider_and_new_backup_path_required'), { code: 'explicit_provider_and_new_backup_path_required' });
  }
  // Audit/dry-run must not initialize a missing local database.
  if (['json', 'sqlite'].includes(settings.provider) && !fs.existsSync(settings.file)) throw Object.assign(new Error(), { code: 'database_file_missing' });
  const db = require('../src/services/database').createDatabaseRuntime();
  try {
    await db.check();
    const read = p_path => db.documents.rpc('room_document_get', { p_path });
    const [users, index] = await Promise.all([read('users'), read('accountIndex')]);
    const missing = Object.entries(users ?? {}).filter(([, user]) => user?.profile && !user.profile.career);
    console.log(JSON.stringify({ provider: settings.provider, mode: apply ? 'apply' : 'dry-run',
      accounts: Object.keys(users ?? {}).length, missingCareer: missing.length,
      initialValue: config.initialValue, fabricatedHistory: false }));
    if (!apply) return;
    const backup = path.resolve(option('--backup'));
    // Never overwrite a backup. Store the exact profiles/index BEFORE any migration.
    fs.writeFileSync(backup, JSON.stringify({ format: 'ufeg-career-backup', provider: settings.provider,
      version: 1, createdAt: Date.now(), users, accountIndex: index }), { flag: 'wx', mode: 0o600 });
    let changed = 0;
    for (const [uid] of missing) {
      let completed = false;
      for (let retry = 0; retry < 8; retry++) {
        const profilePath = `users/${uid}/profile`, indexPath = `accountIndex/${uid}`;
        const [profile, entry] = await Promise.all([read(profilePath), read(indexPath)]);
        if (!profile || profile.career) { completed = true; break; }
        const career = { ...emptyCareer(), baseline: 'legacy-default-v1' };
        career.marketValue = Math.min(config.backfillMaximum, career.marketValue);
        const changes = { [profilePath]: { ...profile, career } };
        if (entry) changes[indexPath] = { ...entry, career };
        if (await db.documents.rpc('room_document_compare_apply', { p_expected: { [profilePath]: profile, [indexPath]: entry }, p_changes: changes })) {
          changed++; completed = true; break;
        }
      }
      if (!completed) throw Object.assign(new Error(), { code: 'database_conflict' });
    }
    console.log(JSON.stringify({ migrated: changed, version: 1 }));
  } finally { await db.close(); }
}
if (require.main === module) run().catch(error => { console.error('Career migration:', error.code || 'operation_failed'); process.exitCode = 1; });
module.exports = { run };
