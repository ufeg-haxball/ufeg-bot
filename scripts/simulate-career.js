// Offline native-engine regression plus real career repository contract.
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { run: simulate } = require('./simulate-five-matches');
const { createSupabaseFixture } = require('../tests/fixtures/supabase-account-backend');
async function run() {
  const backend = createSupabaseFixture();
  const directory = fs.mkdtempSync(join(tmpdir(), 'ufeg-native-career-'));
  const results = [];
  let shootoutSnapshot = null, roleSwitches = 0;
  try {
    const report = await simulate({ matchCount: 2, roomOptions: {
      accountRepository: backend.repository, enableMatchResults: true, matchResultDirectory: directory,
      isPremiumAuth: () => true,
    }, async onScene({ f, kind, match: matchNumber, counts, step, check }) {
      if (kind === 'beforeEnding') {
        const assignments = f.flow.state.lineup.assignments.filter(a => a.teamId === 1);
        const target = assignments.find(a => a.slotKey === 'dl'), mover = assignments.find(a => a.slotKey === 'st');
        f.room.kickPlayer(target.playerId); counts.leaves++; await f.settle();
        assert.equal(f.flow.changePremiumPosition(mover.playerId, '2'), true);
        roleSwitches++;
        const newId = 1000 + matchNumber;
        await f.join(newId); counts.joins++;
        assert.equal(f.flow.fillManagedVacancy(newId, 1), true);
        await step(120); check();
      }
      if (kind === 'shootout') {
        shootoutSnapshot = new Map(f.config.matchData.list().map(p => [p.uid,
          { goals: p.stats.goals, assists: p.stats.assists, ticks: p.time.inPlayTicks }]));
      }
      if (kind !== 'matchEnded') return;
      await f.config.matchResultWriter.flush();
      assert.deepEqual(fs.readdirSync(directory), [], 'all result writes completed');
      const match = f.config.matchData.getLastMatch();
      assert.equal(match.reason, 'ended'); assert.equal(match.phase, 'match');
      const before = structuredClone(backend.root.users);
      await f.config.matchResultWriter.enqueue({ ...match, fullMatchSeconds: 7200 });
      assert.deepEqual(backend.root.users, before, 'redelivery preserves career and legacy rewards');
      for (const p of match.players) {
        const career = backend.read(`users/${p.uid}/profile`)?.career;
        assert.ok(career, 'registered accounts retain a career');
        assert.ok(career.history.every(row => row.seconds <= p.time.inPlayTicks / 60 || row.matchId !== match.matchId));
        if (shootoutSnapshot?.has(p.uid)) {
          const before = shootoutSnapshot.get(p.uid);
          assert.equal(p.time.inPlayTicks, before.ticks, 'shootout never adds career live time');
          assert.equal(p.stats.goals, before.goals, 'shootout never adds normal goals');
          assert.equal(p.stats.assists, before.assists, 'shootout never adds assists');
        }
      }
      results.push({ matchId: match.matchId, winner: match.winningTeamId,
        players: match.players.length, eligible: match.players.filter(p => (p.time.inPlayTicks / 60) >= 120 && p.rating != null).length });
    } });
    return { ...report, roleSwitches, careerMatches: results, careerReceipts: Object.keys(backend.root.careerResults ?? {}).length,
      provider: 'Supabase contract fixture (not a live server)' };
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}
if (require.main === module) run().then(report => console.log(JSON.stringify({ success: report.success,
  matches: report.matches, careerMatches: report.careerMatches, receipts: report.careerReceipts,
  frames: report.frames, desyncDifferences: report.desyncDifferences, callbackErrors: report.callbackErrors,
  roleSwitches: report.roleSwitches,
  cleanup: report.cleanup, provider: report.provider }))).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { run };
