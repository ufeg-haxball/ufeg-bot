const { t } = require('../../i18n');
const { careerLines, sendLines, money, safeName } = require('../../services/career/presentation');
const definitions = [
  ['bonservis', ['value'], 'value'], ['market', ['topbonservis'], 'market'],
  ['yukselenler', ['yükselenler', 'rising'], 'rising'], ['dusenler', ['düşenler', 'falling'], 'falling'],
  ['rekor', ['record'], 'record'], ['karsilastir', ['karşılaştır', 'compare'], 'compare'],
  ['form', [], 'form'], ['kart', ['card'], 'card'], ['kariyer', ['career'], 'career'],
];
module.exports = () => definitions.map(([name, aliases, kind]) => ({
  name, aliases, category: 'stats', description: 'Private career / market information', usage: `!${name} [oyuncu adı]`,
  async execute(context) {
    const { room, player, session, sessions, args, accountRepository: repository } = context;
    const uid = session.uid;
    const current = () => sessions.get(player.id) === session && session.login && session.uid === uid
      && (!room.getPlayer || room.getPlayer(player.id) === player);
    const tr = (key, params) => t(session.language, `career.${key}`, params);
    const send = lines => { if (current()) sendLines(room, player.id, lines); };
    if (['market', 'rising', 'falling'].includes(kind)) {
      if (args.length) { send([tr('usage', { command: `!${name}` })]); return; }
      const result = await repository.getCareerMarket(kind === 'market' ? 'value' : kind, uid);
      send([tr(`list.${kind}`), ...(result.entries.length ? result.entries.map(row => tr('marketRow', {
        rank: row.rank, name: safeName(row.displayName), value: money(row.value),
      })) : [tr('empty')]), ...(result.self && !result.entries.some(row => row.uid === uid)
        ? [tr('marketRow', { rank: result.self.rank, name: safeName(result.self.displayName), value: money(result.self.value) })] : [])]);
      return;
    }
    if (kind === 'compare') {
      const joined = args.join(' '), names = joined.includes('|') ? joined.split('|').map(s => s.trim()) : args;
      if (names.length !== 2 || names.some(n => !n)) { send([tr('compareUsage')]); return; }
      const targets = await Promise.all(names.map(n => repository.findCareerPlayer(n, uid)));
      if (targets.some(r => r.error)) { send([tr(targets.find(r => r.error).error)]); return; }
      send(targets.map(({ player: row }) => tr('compareRow', { name: safeName(row.displayName),
        role: tr(`role.${row.career.attributes.role ?? 'unknown'}`), rating: row.stats.averageRating.toFixed(2),
        value: money(row.career.marketValue), ovr: row.career.attributes.ovr ?? '—' })));
      return;
    }
    const result = await repository.findCareerPlayer(args.join(' '), uid);
    if (result.error) { send([tr(result.error)]); return; }
    const lines = careerLines(result.player, kind, session.language);
    if (kind === 'value' || kind === 'record') {
      const market = await repository.getCareerMarket('value', result.player.uid);
      if (market.self) lines.push(tr('ranking', { rank: market.self.rank }));
    }
    send(lines);
  },
}));
