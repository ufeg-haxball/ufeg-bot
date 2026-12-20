const defaults = require('../../../config/rules/player-career.config');
const { getMostPlayedPosition } = require('./played-position');
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const finite = n => n != null && Number.isFinite(Number(n));
const count = n => finite(n) ? Math.max(0, Number(n)) : 0;
const roleFor = key => ({ gk: 'goalkeeper', dl: 'defender', dr: 'defender', ml: 'midfielder',
  mc: 'midfielder', mr: 'midfielder', st: 'forward' })[key] ?? key;
const timestamp = value => typeof value === 'number' ? value : Date.parse(value);
function emptyCareer(config = defaults) {
  return { version: 1, revision: 0, marketValue: config.initialValue, previousMarketValue: config.initialValue,
    peakMarketValue: config.initialValue, lastMarketValueChange: 0, lastMarketValueRate: 0,
    marketValueTrend: null, marketValueUpdatedAt: null, marketValueEligibleMatchCount: 0,
    marketValueAlgorithmVersion: config.algorithmVersion, baseline: 'new', history: [],
    totals: { seconds: 0, weightedRating: 0, weightedRatingSquared: 0, roleSeconds: {}, slotSeconds: {}, metrics: {} },
    attributes: { ovr: null, provisional: true, role: null } };
}
function normalizeCareer(value, config = defaults) {
  const initial = emptyCareer(config);
  if (!value || typeof value !== 'object') return initial;
  const totals = { ...initial.totals, ...value.totals };
  for (const key of ['seconds', 'weightedRating', 'weightedRatingSquared']) totals[key] = count(totals[key]);
  for (const key of ['roleSeconds', 'slotSeconds']) {
    totals[key] = Object.fromEntries(Object.entries(totals[key] ?? {}).map(([role, seconds]) => [role, count(seconds)]));
  }
  totals.metrics = Object.fromEntries(Object.entries(totals.metrics ?? {}).map(([key, metric]) =>
    [key, { sum: count(metric?.sum), seconds: count(metric?.seconds) }]));
  return { ...initial, ...value, marketValue: clamp(count(value.marketValue) || config.initialValue, config.minimumValue, config.maximumValue),
    revision: count(value.revision), marketValueEligibleMatchCount: count(value.marketValueEligibleMatchCount),
    attributes: { ...initial.attributes, ...value.attributes }, totals,
    history: Array.isArray(value.history) ? value.history.slice(-config.longWindow) : [] };
}
function average(rows) {
  const seconds = rows.reduce((n, r) => n + count(r.seconds), 0);
  return seconds ? rows.reduce((n, r) => n + r.rating * count(r.seconds), 0) / seconds : null;
}
function trend(history, config = defaults) {
  const rows = history.slice(-config.shortWindow);
  if (!config.trendEnabled || rows.length < config.minimumTrendMatches) return null;
  const change = rows.reduce((n, r) => n + r.change, 0);
  const band = Math.max(config.trendMinimumEuro, rows[0].before * config.trendFraction);
  return change > band ? 'up' : change < -band ? 'down' : 'stable';
}
function form(career, config = defaults) {
  const rows = normalizeCareer(career, config).history.slice(-config.shortWindow);
  const rating = average(rows);
  return { rows, average: rating, status: rows.length < config.minimumTrendMatches ? 'insufficient'
    : rating >= 8.5 ? 'exceptional' : rating >= 7.5 ? 'good' : rating >= 6.5 ? 'steady' : rating >= 5.5 ? 'low' : 'declining' };
}
function performance(player, match, config = defaults) {
  const seconds = count(player?.time?.inPlayTicks) / config.ticksPerSecond;
  const rating = player?.rating;
  const endedAt = timestamp(match.endedAt);
  if (match.phase !== 'match' || match.reason !== 'ended' || !player?.uid
    || ![1, 2].includes(Number(player.teamId)) || !finite(rating) || Number(rating) < 1 || Number(rating) > 10
    || seconds < config.minimumPlayedSeconds || !Number.isFinite(endedAt)
    || !(match.fullMatchSeconds > 0) || !Number.isFinite(match.fullMatchSeconds)) return null;
  const stats = {};
  for (const key of ['goals', 'shotsOnTarget', 'completedPasses', 'expectedAssists', 'tackles', 'interceptions',
    'saves', 'cleanSheets', 'playerOfTheMatch', 'foulsCommitted']) {
    if (finite(player.stats?.[key])) stats[key] = count(player.stats[key]);
  }
  const role = roleFor(getMostPlayedPosition({ ...player, extra: { ...player.extra,
    positionTicks: player.extra?.liveRoleTicks ?? player.extra?.positionTicks } }));
  const position = player.extra?.positioning?.averageScore;
  const positioning = finite(position) ? clamp(Number(position), 0, 100) : null;
  const cards = player.cards && { yellow: count(player.cards.yellow), red: count(player.cards.red) };
  const convert = entries => Object.fromEntries(Object.entries(entries ?? {}).filter(([, ticks]) => finite(ticks) && ticks > 0)
    .map(([key, ticks]) => [key, Math.min(seconds, ticks / config.ticksPerSecond)]));
  return { matchId: match.matchId, endedAt, rating: Number(rating), seconds,
    participation: Math.min(1, seconds / match.fullMatchSeconds), role,
    result: ![1, 2].includes(Number(match.winningTeamId)) ? 'D' : Number(match.winningTeamId) === Number(player.teamId) ? 'W' : 'L',
    stats, cards, positioning, roleSeconds: convert(player.extra?.liveRoleTicks ?? { [role]: seconds * config.ticksPerSecond }),
    slotSeconds: convert(player.extra?.liveSlotTicks) };
}
function attributes(career, config = defaults) {
  const totals = career.totals, seconds = totals.seconds;
  const enough = career.marketValueEligibleMatchCount >= config.minimumCardMatches && seconds >= config.minimumCardSeconds;
  const metric = key => totals.metrics[key];
  const rate = (key, observed, actions) => observed > 0 ? 99 * (1 - Math.exp(-actions / (observed / 5400) / config.attributeRates[key])) : null;
  const combined = (...keys) => keys.reduce((n, k) => n + count(metric(k)?.sum), 0);
  const observed = (...keys) => Math.max(0, ...keys.map(k => count(metric(k)?.seconds)));
  const mean = key => metric(key)?.seconds > 0 ? metric(key).sum / metric(key).seconds : null;
  const variance = seconds > 0 ? Math.max(0, totals.weightedRatingSquared / seconds - (totals.weightedRating / seconds) ** 2) : 0;
  const raw = {
    shooting: rate('shooting', observed('goals', 'shotsOnTarget'), combined('goals', 'shotsOnTarget')),
    passing: rate('passing', observed('completedPasses', 'expectedAssists'), combined('completedPasses') + combined('expectedAssists') * config.expectedAssistAttributeFactor),
    defending: rate('defending', observed('tackles', 'interceptions'), combined('tackles', 'interceptions')),
    goalkeeping: rate('goalkeeping', observed('saves', 'cleanSheets'), combined('saves') + combined('cleanSheets') * config.cleanSheetAttributeFactor),
    positioning: mean('positioning'), discipline: mean('discipline'), consistency: seconds ? clamp(99 - Math.sqrt(variance) * config.consistencyAttributePenalty, 0, 99) : null,
  };
  const values = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, enough && value != null
    ? Math.round(clamp((value * seconds + 50 * config.priorSeconds) / (seconds + config.priorSeconds), 0, 99)) : null]));
  const role = Object.entries(totals.roleSeconds).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  let weight = 0, score = 0;
  for (const [key, w] of Object.entries(config.ovrWeights[role] ?? {})) if (values[key] != null) { weight += w; score += w * values[key]; }
  return { ...values, ovr: enough && weight ? Math.round(score / weight) : null, role,
    provisional: career.marketValueEligibleMatchCount < config.provisionalMatches };
}
function updateCareer(value, p, config = defaults) {
  const career = normalizeCareer(value, config), totals = structuredClone(career.totals);
  totals.seconds += p.seconds;
  totals.weightedRating += p.rating * p.seconds;
  totals.weightedRatingSquared += p.rating ** 2 * p.seconds;
  for (const key of ['roleSeconds', 'slotSeconds']) for (const [role, seconds] of Object.entries(p[key])) totals[key][role] = count(totals[key][role]) + seconds;
  const accumulate = (key, sum) => {
    const old = totals.metrics[key] ?? { sum: 0, seconds: 0 };
    totals.metrics[key] = { sum: old.sum + sum, seconds: old.seconds + p.seconds };
  };
  for (const [key, n] of Object.entries(p.stats)) accumulate(key, n);
  if (p.positioning != null) accumulate('positioning', p.positioning * p.seconds);
  if (p.cards) accumulate('discipline', clamp(99 - p.cards.yellow * config.disciplinePenalties.yellow
    - p.cards.red * config.disciplinePenalties.red - count(p.stats.foulsCommitted) * config.disciplinePenalties.foul, 0, 99) * p.seconds);
  const rows = [...career.history, p].sort((a, b) => a.endedAt - b.endedAt || a.matchId.localeCompare(b.matchId));
  const n = career.marketValueEligibleMatchCount + 1;
  const recent = average(rows.slice(-config.shortWindow)), long = average(rows.slice(-config.longWindow));
  const careerAverage = totals.weightedRating / totals.seconds;
  const variance = Math.max(0, totals.weightedRatingSquared / totals.seconds - careerAverage ** 2);
  const s = p.stats;
  const roleActions = Object.entries(config.roleBonuses[p.role] ?? {}).reduce((sum, [key, factor]) => sum + count(s[key]) * factor, 0);
  const roleBonus = Math.min(config.roleBonusLimit, roleActions + count(s.playerOfTheMatch) * config.motmRoleBonus);
  const positionBonus = p.positioning == null ? 0 : clamp((p.positioning - config.positionBaseline) * config.positionScale, -config.positionBonusLimit, config.positionBonusLimit);
  const w = config.qualityWeights;
  const quality = w.short * recent + w.long * long + w.career * careerAverage
    + w.role * clamp(p.rating + roleBonus + positionBonus, 1, 10)
    + w.consistency * clamp(long - Math.sqrt(variance) * config.consistencyPenalty, 1, 10);
  const before = career.marketValue;
  const target = clamp(config.initialValue * Math.exp((quality - config.baselineRating) * config.qualityExponent
    * Math.min(1, n / config.confidenceMatches)), config.minimumValue, config.maximumValue);
  const resistance = 1 / (1 + Math.log10(Math.max(1, before / config.initialValue)) * config.resistance);
  const rate = clamp((target - before) / Math.max(target, before) * config.convergence * p.participation * resistance,
    -config.maximumLoss, config.maximumGain);
  const after = clamp(Math.round(before * (1 + rate)), Math.ceil(before * (1 - config.maximumLoss)), Math.floor(before * (1 + config.maximumGain)));
  const record = { ...p, before, after, change: after - before, rate: (after - before) / before, quality, target };
  const history = rows.map(row => row === p ? record : row).slice(-config.longWindow);
  const next = { ...career, revision: career.revision + 1, totals, history, marketValue: after,
    previousMarketValue: before, peakMarketValue: Math.max(career.peakMarketValue, after),
    lastMarketValueChange: record.change, lastMarketValueRate: record.rate, marketValueUpdatedAt: p.endedAt,
    marketValueEligibleMatchCount: n, marketValueAlgorithmVersion: config.algorithmVersion,
    marketValueTrend: trend(history, config) };
  next.attributes = attributes(next, config);
  return { career: next, record, newPeak: after > career.peakMarketValue };
}
module.exports = { emptyCareer, normalizeCareer, performance, updateCareer, attributes, average, form, trend, timestamp, roleFor };
