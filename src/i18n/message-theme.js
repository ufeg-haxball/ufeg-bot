'use strict';
const theme = require('../../config/message-theme.json');
const validInt = n => Number.isSafeInteger(n) && n >= 0;
const line = s => typeof s === 'string' && s.trim().length > 0 && !/[\r\n\u2028\u2029]/u.test(s);
const lookup = (o, k) => Object.hasOwn(o, k) ? o[k] : null;
function shortName(value, max) {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max).join('') + '...' : value;
}
// Veri eksikse mevcut V7 biçimini kullanabilmek için null döndürür.
function format(type, a = {}, language = 'tr') {
  if (!a || typeof a !== 'object') return null;
  const label = type === 'chat' && typeof a.label === 'string' &&
    a.label.normalize('NFC').toLocaleLowerCase('tr-TR') === theme.highestRank.toLocaleLowerCase('tr-TR')
    ? theme.highestRank : a.label;
  const spec = type === 'chat' ? lookup(theme.labels, label) : lookup(theme.events, type);
  if (!spec) return null;
  let text, color = spec.color;
  if (type === 'chat') {
    if (!validInt(a.level) || !line(a.name) || !line(a.message)) return null;
    const sep = ' '.repeat(spec.before) + '▪' + ' '.repeat(spec.after);
    text = '[SV. ' + a.level + '] ' + label + sep + a.name + ': ' + a.message;
  } else {
    const team = lookup(theme.teams, a.team);
    if ((spec.template.includes('{team') || spec.template.includes('{icon}') || type === 'goal') && !team) return null;
    const data = { ...a, ...team };
    if (type === 'goal') {
      if (!line(a.scorer) || !validInt(a.red) || !validInt(a.blue)) return null;
      if (a.assist != null && a.assist !== '' && !line(a.assist)) return null;
      color = color[a.team];
      data.scorer = shortName(a.scorer, 10);
      data.assistPart = a.assist ? '   (' + shortName(a.assist, 9) + ')' : '';
    }
    if (type === 'yellow' && !line(a.name)) return null;
    if (type === 'leadEnd' && a.lead !== 3) return null;
    if (type === 'banVote') {
      if (!line(a.name) || !validInt(a.id) || !line(a.remaining) ||
          !validInt(a.percent) || a.percent > 100 ||
          !validInt(a.filled) || a.filled > 16) return null;
      data.bar = '▰'.repeat(a.filled) + '▱'.repeat(16 - a.filled);
    }
    const template = type === 'goal' && language === 'en'
      ? spec.template.replace('𝙂𝙊𝙇', '𝙂𝙊𝘼𝙇').replace('K. Takım', 'Red Team').replace('Mavi Takım', 'Blue Team')
      : spec.template;
    text = template.replace(/\{(\w+)\}/gu, (_, key) => String(data[key]));
  }
  return {text, color: parseInt(color.slice(1), 16), style: spec.style, sound: spec.sound};
}

const { normalizeLanguage } = require('./index');
const teamKey = id => id === 1 ? 'red' : id === 2 ? 'blue' : null;
function sendThemed(room, id, language, type, args, englishText) {
  const message = format(type, args);
  if (!message) return false;
  const text = normalizeLanguage(language) === 'en' && englishText != null ? englishText : message.text;
  room?.sendAnnouncement?.(text, id, message.color, message.style === 'bold' ? 'theme-bold' : message.style, message.sound);
  return true;
}
module.exports = { format, theme, teamKey, sendThemed };

