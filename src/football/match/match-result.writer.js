const path = require('node:path');
const { createMatchArchiveWriter } = require('./match-archive.writer');

// Only aggregate contributions are queued. No full telemetry or credentials.
function createMatchResultWriter({ getRepository, onRecorded = () => {}, directory,
  scheduleTimeout, cancelTimeout, retryMs } = {}) {
  const writer = createMatchArchiveWriter({
    directory: directory ?? path.resolve(__dirname, '../../../data/result-outbox'),
    scheduleTimeout, cancelTimeout, retryMs,
    // Keep match order stable across partial deliveries. Permanent repository
    // receipts make each player's retry safe even after the legacy ledger fills.
    stopOnFailure: true,
    getRepository: () => ({ async saveMatchArchive(match) {
      const repository = getRepository();
      if (typeof repository.recordMatchResults !== 'function') throw new Error('match_result_repository_missing');
      const appearances = typeof repository.recordPositionAppearances === 'function'
        ? await repository.recordPositionAppearances(match.players, { matchId: match.matchId }) : [];
      const results = typeof repository.recordMatchResults === 'function'
        ? await repository.recordMatchResults(match.players, {
          matchId: match.matchId, winningTeamId: match.winningTeamId,
          phase: match.phase, reason: match.reason, endedAt: match.endedAt,
          fullMatchSeconds: match.fullMatchSeconds,
        }) : [];
      onRecorded({ appearances, results });
    } }),
  });
  return { ...writer, enqueue(match) {
    if (match?.reason !== 'ended') return Promise.resolve();
    return writer.enqueue({ matchId: match.matchId, winningTeamId: match.winningTeamId,
      startedAt: match.startedAt, endedAt: match.endedAt,
      phase: match.phase, reason: match.reason,
      fullMatchSeconds: match.fullMatchSeconds ?? require('../../../config/server.config').loadServerSettings().matchDurationMinutes * 60,
      players: (match.players ?? []).filter(player => player.uid).map(player => ({
        uid: player.uid, name: player.name, teamId: player.teamId,
        primaryPosition: player.primaryPosition, rating: player.rating,
        stats: player.stats, time: player.time, cards: player.cards,
        extra: { positionTicks: player.extra?.positionTicks, liveRoleTicks: player.extra?.liveRoleTicks,
          liveSlotTicks: player.extra?.liveSlotTicks, positioning: player.extra?.positioning },
      })) });
  } };
}

module.exports = { createMatchResultWriter };
