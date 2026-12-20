const { format, teamKey } = require('../../i18n/message-theme');
const { t, normalizeLanguage } = require('../../i18n');
const singleLine = value => String(value).replace(/[\r\n\t]/gu, ' ');
function scorerName(event) {
  const value = String(event.scorerName ?? '');
  const id = event.scorerId;
  return singleLine(Number.isSafeInteger(id)
    ? value.replace(new RegExp(`^\\[${id}\\]\\s+`, 'u'), '')
    : value);
}
function assistName(event) {
  const value = String(event.assistName ?? '');
  const id = event.assistId;
  return singleLine(Number.isSafeInteger(id)
    ? value.replace(new RegExp(`^\\[${id}\\]\\s+`, 'u'), '')
    : value);
}

function goalTheme(event, language) {
  if (event.ownGoal || event.penalty || !event.scorerName) return null;
  return format('goal', { team: teamKey(event.teamId), scorer: scorerName(event), assist: assistName(event), red: event.score?.red, blue: event.score?.blue }, language);
}

function createGoalAnnouncement(event, seconds, language, { showTime = true } = {}) {
  language = normalizeLanguage(language);
  const themed = showTime ? goalTheme(event, language) : null;
  if (themed) return themed.text;
  const elapsed = Math.max(0, Math.floor(Number.isFinite(Number(seconds)) ? Number(seconds) : 0));
  const time = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const scorer = scorerName(event) || t(language, 'goal.unknown');
  const detail = !showTime ? '' : event.ownGoal ? ` (${t(language, 'goal.own')})`
    : `${event.assistName ? ` (${assistName(event)})` : ''}${event.penalty ? ' (pen)' : ''}`;
  const score = `🟥 ${t(language, 'goal.team.red')} ${event.score.red} – ${event.score.blue} ${t(language, 'goal.team.blue')} 🟦`;
  return `⚽ ${t(language, 'goal.title')} · ${scorer}${detail} · ${score}${showTime ? ` · ${time}` : ''}`;
}

function announceGoal({ room, event, seconds, getSession = () => null, showTime = true }) {
  if (!event || !room?.sendAnnouncement) return;
  const players = room.players ?? room.getPlayerList?.() ?? [];
  for (const player of players) {
    const language = normalizeLanguage(getSession(player.id)?.language);
    // One private multiline announcement per recipient keeps the whole panel
    // together and triggers one sound; their language/font preference survives.
    const themed = showTime ? goalTheme(event, language) : null;
    if (themed) {
      room.sendAnnouncement(themed.text, player.id, themed.color, 'theme-bold', themed.sound);
      continue;
    }
    room.sendAnnouncement(
      createGoalAnnouncement(event, seconds, language, { showTime }),
      player.id, event.teamId === 1 ? 0xff6060 : 0x609fff, 'bold', 1,
    );
  }
}

module.exports = { announceGoal, createGoalAnnouncement };
