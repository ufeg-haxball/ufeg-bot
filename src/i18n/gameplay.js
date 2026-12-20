const { t } = require('./index');
const { sendThemed } = require('./message-theme');

// Translate by stable keys for each recipient, never by matching visible prose.
// Player chat and already-formatted panels do not pass through this helper.
function announceGameplay(room, getLanguage, key, params = {}, id = null,
  color = 0xffcc55, style = 'bold', sound = 1) {
  const recipients = id == null ? (room?.players ?? room?.getPlayerList?.() ?? []) : [{ id }];
  for (const player of recipients) {
    const language = getLanguage(player.id);
    if (key === 'gameplay.advantage.played' && sendThemed(room, player.id, language, 'advantage', {}, t(language, key, params))) continue;
    room?.sendAnnouncement?.(t(language, key, params), player.id, color, style, sound);
  }
}

module.exports = { announceGameplay };
