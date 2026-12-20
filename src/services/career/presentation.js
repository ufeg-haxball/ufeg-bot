const { t, normalizeLanguage } = require('../../i18n');
const { normalizeCareer, form, trend } = require('../../football/match/player-career');
function money(value) {
  const n = Math.abs(Number(value) || 0);
  const [d, s] = n >= 1e9 ? [1e9, 'B'] : n >= 1e6 ? [1e6, 'M'] : n >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `${value < 0 ? '-' : ''}€${Number((n / d).toFixed(2))}${s}`;
}
const arrow = value => ({ up: '↑', down: '↓', stable: '→' })[value] ?? '';
const safeName = value => String(value ?? '').replace(/[\r\n\u0000-\u001f\u007f]/gu, ' ').slice(0, 80);
function chatMarket(value) {
  const c = normalizeCareer(value);
  return [money(c.marketValue), arrow(trend(c.history))].filter(Boolean).join(' ');
}
function careerLines(account, kind, language) {
  const c = normalizeCareer(account.career), a = c.attributes, f = form(c);
  const tr = (key, params) => t(language, `career.${key}`, params);
  const heading = tr('title', { name: safeName(account.displayName) });
  const value = tr('value', { value: money(c.marketValue), change: `${c.lastMarketValueChange > 0 ? '+' : ''}${money(c.lastMarketValueChange)}`,
    trend: arrow(trend(c.history)) || '—' });
  const card = () => [tr('card', { role: tr(`role.${a.role ?? 'unknown'}`), ovr: a.ovr ?? '—', status: tr(a.provisional ? 'provisional' : 'established') }),
    ...['shooting', 'passing', 'defending', 'goalkeeping', 'positioning', 'discipline', 'consistency']
      .map(key => tr('attribute', { label: tr(key), value: a[key] ?? '—' })), ...(a.ovr == null ? [tr('cardInsufficient')] : [])];
  const formLines = () => [tr('form', { status: tr(`form.${f.status}`), average: f.average?.toFixed(2) ?? '—' }),
    ...f.rows.map(row => tr('formRow', { date: new Date(row.endedAt).toISOString().slice(0, 10), result: tr(`result.${row.result}`),
      rating: row.rating.toFixed(1), seconds: Math.round(row.seconds) }))];
  if (kind === 'card') return [heading, ...card()];
  if (kind === 'form') return [heading, ...formLines()];
  if (kind === 'record') return [heading, tr('record', { value: money(c.peakMarketValue) })];
  if (kind === 'value') return [heading, value];
  return [heading, value, tr('record', { value: money(c.peakMarketValue) }), tr('participation', {
    count: c.marketValueEligibleMatchCount, minutes: Math.round(c.totals.seconds / 60) }), ...formLines(), ...card()];
}
function sendLines(room, playerId, lines) {
  for (const line of lines) room.sendAnnouncement?.(line, playerId, 0xffffff, 'normal', 0);
}
function notifyCareerChange(room, session, change) {
  const language = normalizeLanguage(session.language);
  sendLines(room, session.id, [t(language, 'career.changed', { value: money(change.after),
    change: `${change.change > 0 ? '+' : ''}${money(change.change)}`, percent: (change.rate * 100).toFixed(2) }),
    ...(change.newPeak ? [t(language, 'career.newPeak', { value: money(change.after) })] : [])]);
}
module.exports = { money, chatMarket, careerLines, sendLines, notifyCareerChange, safeName };
