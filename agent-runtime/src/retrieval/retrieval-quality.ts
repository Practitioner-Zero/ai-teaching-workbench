import { teacherQueries, teacherRules } from './rule-ranking.fixtures.js';
import { evaluateRuleRanking } from './rule-ranking.js';

export const retrievalThresholds = Object.freeze({ recallAt3: 0.9, mrrAt3: 0.8, ndcgAt3: 0.8 });
const stages = ['bm25', 'vector', 'fused', 'reranked'] as const;
type QualityRow = { query: string; relevant: string[]; rankings: Record<string, string[]> };

// A fixed synthetic regression gate, not an estimate of production teacher satisfaction.
// Compute metrics from rankings rather than trusting a caller-supplied summary.
export function checkRetrievalQuality(rows: QualityRow[]) {
  const failures: string[] = [];
  const knownRules = new Set(teacherRules.map(rule => rule.id));
  const seen = new Set<string>();
  const metrics = Object.fromEntries(stages.map(stage => [stage, [] as ReturnType<typeof evaluateRuleRanking>[]]));
  if (rows.length !== teacherQueries.length) failures.push('INCOMPLETE_DATASET');
  for (const row of rows) {
    const expected = teacherQueries.find(item => item.query === row.query);
    if (!expected || seen.has(row.query) || JSON.stringify(row.relevant) !== JSON.stringify(expected.relevant)) {
      failures.push('INVALID_QUERY_LABELS');
      continue;
    }
    seen.add(row.query);
    for (const stage of stages) {
      const ids = row.rankings[stage];
      if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !knownRules.has(id))) {
        failures.push(`INVALID_RANKING:${stage}`);
        continue;
      }
      metrics[stage].push(evaluateRuleRanking(ids, row.relevant, 3));
    }
  }
  const summary = Object.fromEntries(stages.map(stage => {
    const positive = metrics[stage].filter(item => item.recallAtK !== null);
    const negative = metrics[stage].filter(item => item.recallAtK === null);
    const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
    return [stage, { recallAt3: mean(positive.map(item => item.recallAtK!)),
      mrrAt3: mean(positive.map(item => item.reciprocalRank)),
      ndcgAt3: mean(positive.map(item => item.ndcgAtK!)),
      negatives: negative.length, correctEmpty: negative.filter(item => item.correctEmpty).length }];
  }));
  for (const stage of stages) {
    if (metrics[stage].length !== teacherQueries.length ||
      ![summary[stage].recallAt3, summary[stage].mrrAt3, summary[stage].ndcgAt3].every(Number.isFinite))
      failures.push(`INCOMPLETE_METRICS:${stage}`);
  }
  for (const stage of ['fused', 'reranked']) {
    for (const metric of ['recallAt3', 'mrrAt3', 'ndcgAt3'] as const)
      if (summary[stage][metric] < retrievalThresholds[metric]) failures.push(`BELOW_THRESHOLD:${stage}:${metric}`);
    if (!summary[stage].negatives || summary[stage].correctEmpty !== summary[stage].negatives)
      failures.push(`UNRELATED_RECALL:${stage}`);
  }
  for (const metric of ['recallAt3', 'mrrAt3', 'ndcgAt3'] as const)
    if (summary.reranked[metric] + 1e-9 < summary.fused[metric]) failures.push(`RERANK_REGRESSION:${metric}`);
  return { passed: failures.length === 0, fixtureOnly: true, thresholds: retrievalThresholds, failures, summary };
}
