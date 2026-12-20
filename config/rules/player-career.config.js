// Career economics are independent of rank points, XP and the match rating.
module.exports = Object.freeze({
  algorithmVersion: 1, initialValue: 100000, minimumValue: 50000, maximumValue: 1000000000,
  minimumPlayedSeconds: 120, ticksPerSecond: 60, shortWindow: 5, longWindow: 20,
  confidenceMatches: 20, baselineRating: 6.5, qualityExponent: 2.8,
  convergence: 0.12, resistance: 0.45, maximumGain: 0.08, maximumLoss: 0.05,
  qualityWeights: Object.freeze({ short: 0.35, long: 0.25, career: 0.15, role: 0.15, consistency: 0.10 }),
  roleBonusLimit: 0.20, positionBonusLimit: 0.10,
  positionBaseline: 70, positionScale: .005, consistencyPenalty: .10, consistencyAttributePenalty: 25,
  motmRoleBonus: .02,
  roleBonuses: Object.freeze({
    goalkeeper: Object.freeze({ saves: .015, cleanSheets: .05 }),
    defender: Object.freeze({ tackles: .008, interceptions: .008, cleanSheets: .04 }),
    midfielder: Object.freeze({ completedPasses: .002, expectedAssists: .02 }),
    forward: Object.freeze({ goals: .02, shotsOnTarget: .01 }),
  }),
  disciplinePenalties: Object.freeze({ yellow: 12, red: 35, foul: 2 }),
  expectedAssistAttributeFactor: 10, cleanSheetAttributeFactor: 3,
  trendEnabled: true, minimumTrendMatches: 3, trendMinimumEuro: 1000, trendFraction: 0.01,
  minimumCardMatches: 3, minimumCardSeconds: 600, provisionalMatches: 20, priorSeconds: 5400,
  marketDays: 7, minimumMoverMatches: 2, cacheMs: 10000, backfillMaximum: 5000000,
  // Saturation rates per 90 live minutes. Missing measurements stay null.
  attributeRates: Object.freeze({ shooting: 18, passing: 200, defending: 80, goalkeeping: 35 }),
  ovrWeights: Object.freeze({
    goalkeeper: Object.freeze({ goalkeeping: .50, positioning: .20, discipline: .10, consistency: .20 }),
    defender: Object.freeze({ defending: .45, positioning: .25, discipline: .15, passing: .10, consistency: .05 }),
    midfielder: Object.freeze({ passing: .45, positioning: .20, shooting: .10, defending: .10, discipline: .05, consistency: .10 }),
    forward: Object.freeze({ shooting: .50, passing: .15, positioning: .15, discipline: .05, consistency: .15 }),
  }),
});
