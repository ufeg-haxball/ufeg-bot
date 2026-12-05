const ROLES = new Set(['goalkeeper', 'defender', 'midfielder', 'forward']);
function getMostPlayedPosition(player) {
  let role = null, maximum = 0;
  for (const [candidate, ticks] of Object.entries(player?.extra?.positionTicks ?? {})) {
    if (ROLES.has(candidate) && Number.isSafeInteger(ticks) && ticks > maximum) {
      role = candidate; maximum = ticks;
    }
  }
  return role ?? String(player?.primaryPosition ?? '').toLowerCase();
}
module.exports = { getMostPlayedPosition };
