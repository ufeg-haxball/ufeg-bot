const { announceMatchRatings } = require('../football/match/match-rating-announcement');

// Each preview uses its production announcement renderer and temporary sample data.
// Add new announcement names here; never update live match/session statistics.
const ANNOUNCEMENT_PREVIEWS = Object.freeze({
  rating({ room, player, session }) {
    const sample = {
      playerId: player.id, teamId: 1, name: player.name,
      rating: 7.8, primaryPosition: 'forward',
      time: { inPlayTicks: 7 * 60 * 60 },
      extra: { positioning: { averageScore: 93 } },
      stats: {
        goals: 2, assists: 1, shots: 5, shotsOnTarget: 3,
        passes: 26, completedPasses: 18, tackles: 7, interceptions: 2,
        ballLosses: 6, expectedGoals: 2.41, expectedAssists: 0.85,
      },
    };
    announceMatchRatings({
      room: {
        getPlayerList: () => [player],
        sendAnnouncement: (...args) => room.sendAnnouncement(...args),
      },
      match: { players: [sample] },
      getSession: () => session,
    });
  },
});

module.exports = { ANNOUNCEMENT_PREVIEWS };
