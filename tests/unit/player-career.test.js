const test = require('node:test');
const assert = require('node:assert/strict');
const { emptyCareer, normalizeCareer, performance, updateCareer, form, trend, attributes } = require('../../src/football/match/player-career');
const config = require('../../config/rules/player-career.config');
const p = (overrides = {}) => ({ uid: 'synthetic-career', teamId: 1, rating: 8, primaryPosition: 'forward',
  time: { inPlayTicks: 25200 }, stats: { goals: 1, shotsOnTarget: 3 }, ...overrides });
const match = (i = 1) => ({ phase: 'match', reason: 'ended', winningTeamId: 1, fullMatchSeconds: 420,
  endedAt: 1700000000000 + i * 1000, matchId: `match-career-${i}` });

test('partial career records tolerate null nested fields and keep numeric accumulators numeric', () => {
  const partial = { attributes: null, revision: '2', marketValueEligibleMatchCount: '3',
    totals: { seconds: '120', weightedRating: '960', weightedRatingSquared: '7680',
      roleSeconds: null, slotSeconds: null, metrics: null } };
  const normalized = normalizeCareer(partial);
  assert.equal(normalized.attributes.ovr, null);
  assert.doesNotThrow(() => attributes(normalized));
  const next = updateCareer(partial, performance(p(), match())).career;
  assert.equal(next.revision, 3);
  assert.equal(next.marketValueEligibleMatchCount, 4);
  assert.equal(next.totals.seconds, 540);
  assert.equal(next.totals.weightedRating, 4320);
  assert.equal(next.totals.metrics.goals.sum, 1);
  assert.equal(partial.totals.seconds, '120');
});
test('career excludes bench-only, short, little, cancelled, missing rating and invalid team results', () => {
  assert.equal(emptyCareer().marketValue, 100000);
  for (const player of [p({ rating: null }), p({ rating: NaN }), p({ teamId: 0 }), p({ uid: null }),
    p({ time: { onFieldTicks: 50000, inPlayTicks: 0 } }), p({ time: { inPlayTicks: 7199 } })]) assert.equal(performance(player, match()), null);
  for (const phase of ['little_match', 'warmup', 'formation', 'shootout']) assert.equal(performance(p(), { ...match(), phase }), null);
  assert.equal(performance(p(), { ...match(), reason: 'stopped' }), null);
  assert.equal(performance(p(), { ...match(), fullMatchSeconds: 0 }), null);
  assert.equal(performance(p({ time: { inPlayTicks: 12600 } }), match()).participation, .5);
  assert.equal(performance(p({ time: { inPlayTicks: 12600 } }), { ...match(), fullMatchSeconds: 210 }).participation, 1);
});
test('good and bad careers converge with strict per-match limits and bounded history', () => {
  for (const rating of [1, 10]) {
    let c = emptyCareer();
    for (let i = 1; i <= 500; i++) {
      const before = c.marketValue;
      c = updateCareer(c, performance(p({ rating }), match(i))).career;
      assert.ok(c.marketValue >= before * .95 && c.marketValue <= before * 1.08);
      assert.ok(c.marketValue >= 50000 && c.marketValue <= 1e9);
      assert.ok(c.history.length <= 20);
    }
    assert.equal(c.marketValueEligibleMatchCount, 500);
    assert.equal(c.history[0].matchId, 'match-career-481');
    assert.ok(rating === 1 ? c.marketValue < 100000 : c.marketValue > 100000);
  }
});
test('premium/admin status never changes value; sparse form and cards do not invent data', () => {
  assert.equal(form(null).status, 'insufficient'); assert.equal(trend([]), null);
  const regular = performance(p(), match());
  const premium = performance(p({ vip: 1, isAdmin: true }), match());
  assert.deepEqual(updateCareer(null, regular), updateCareer(null, premium));
  let c = emptyCareer();
  for (let i = 1; i <= 3; i++) c = updateCareer(c, performance(p({ stats: {}, time: { inPlayTicks: 12000 } }), match(i))).career;
  assert.ok(c.attributes.ovr != null); assert.equal(c.attributes.shooting, null);
  assert.equal(c.attributes.positioning, null); assert.equal(c.attributes.goalkeeping, null);
  assert.equal(c.attributes.provisional, true);
});
test('real changes define trend with minimum history and configurable visibility', () => {
  const rows = [1, 2, 3].map(() => ({ before: 100000, change: 500 }));
  assert.equal(trend(rows), 'up'); assert.equal(trend(rows.slice(0, 2)), null);
  assert.equal(trend(rows, { ...config, trendEnabled: false }), null);
  assert.equal(trend(rows.map(r => ({ ...r, change: -500 }))), 'down');
  assert.equal(trend(rows.map(r => ({ ...r, change: 100 }))), 'stable');
});
test('longest live role determines OVR, position/role bonuses stay bounded, form sorts by actual end time', () => {
  let c;
  for (let i = 1; i <= 3; i++) c = updateCareer(c, performance(p({ primaryPosition: 'goalkeeper', stats: { saves: 5 },
    extra: { liveRoleTicks: { forward: 120, goalkeeper: 25080 }, liveSlotTicks: { st: 120, gk: 25080 } } }), match(i))).career;
  assert.equal(c.attributes.role, 'goalkeeper'); assert.ok(c.attributes.goalkeeping >= 0);
  assert.equal(c.totals.slotSeconds.gk, 1254);
  const earlier = updateCareer(c, performance(p(), match(0))).career;
  assert.equal(earlier.history[0].matchId, 'match-career-0');
  assert.equal(attributes(emptyCareer()).ovr, null);
});
