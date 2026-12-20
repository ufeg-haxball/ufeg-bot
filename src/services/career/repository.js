const config = require('../../../config/rules/player-career.config');
const { normalizeCareer, timestamp } = require('../../football/match/player-career');
const cleanName = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('tr-TR').trim();
// Expose only public football fields. Never return identity/auth/password documents.
const publicAccount = (uid, account) => ({ uid, displayName: String(account.displayName ?? ''),
  primaryPosition: account.primaryPosition ?? '', stats: { averageRating: Number(account.stats?.averageRating) || 0 },
  career: normalizeCareer(account.career) });
function createCareerRepository({ read, now = Date.now }) {
  let snapshot = null, pending = null, receiptSnapshot = null, receiptRequest = null;
  async function receipts() {
    if (receiptSnapshot?.expires > now()) return receiptSnapshot.rows;
    if (!receiptRequest) receiptRequest = read('careerResults').then(data => {
      const rows = Object.values(data ?? {});
      receiptSnapshot = { rows, expires: now() + config.cacheMs }; return rows;
    }).finally(() => { receiptRequest = null; });
    return receiptRequest;
  }
  async function accounts() {
    if (snapshot?.expires > now()) return snapshot.rows;
    if (!pending) pending = read('accountIndex').then(index => {
      const rows = Object.entries(index ?? {}).map(([uid, value]) => publicAccount(uid, value));
      snapshot = { rows, expires: now() + config.cacheMs }; return rows;
    }).finally(() => { pending = null; });
    return pending;
  }
  return {
    async findCareerPlayer(name, selfUid) {
      if (!name) {
        const profile = await read(`users/${selfUid}/profile`);
        return profile ? { player: publicAccount(selfUid, profile) } : { error: 'notFound' };
      }
      const rows = await accounts(), query = cleanName(name);
      const exact = rows.filter(row => cleanName(row.displayName) === query);
      const matches = exact.length ? exact : rows.filter(row => cleanName(row.displayName).includes(query));
      return matches.length === 1 ? { player: matches[0] } : { error: matches.length ? 'ambiguous' : 'notFound' };
    },
    async getCareerMarket(kind = 'value', uid) {
      const rows = await accounts();
      let entries;
      if (kind === 'value') entries = rows.map(row => ({ ...row, value: row.career.marketValue }));
      else {
        // Permanent receipts retain the full seven-day window even after >20 matches.
        const records = await receipts();
        const changes = new Map();
        for (const r of records) {
          const p = r.performance;
          if (!p || timestamp(p.endedAt) < now() - config.marketDays * 86400000 || timestamp(p.endedAt) > now()) continue;
          const old = changes.get(r.uid) ?? { count: 0, value: 0 };
          old.count++; old.value += p.change; changes.set(r.uid, old);
        }
        entries = rows.filter(row => (changes.get(row.uid)?.count ?? 0) >= config.minimumMoverMatches)
          .map(row => ({ ...row, value: changes.get(row.uid).value }))
          .filter(row => kind === 'rising' ? row.value > 0 : row.value < 0);
      }
      entries.sort((a, b) => (kind === 'falling' ? a.value - b.value : b.value - a.value) || a.uid.localeCompare(b.uid));
      const ranked = entries.map((row, i) => ({ ...row, rank: i + 1 }));
      return { entries: ranked.slice(0, 10), self: ranked.find(row => row.uid === uid) ?? null };
    },
  };
}
module.exports = { createCareerRepository, publicAccount };
