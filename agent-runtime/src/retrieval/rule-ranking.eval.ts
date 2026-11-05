import { createHttpReranker, readRerankConfig } from './http-reranker.js';
import { evaluateRuleRanking, rankRulesLexically } from './rule-ranking.js';
import { teacherQueries, teacherRules } from './rule-ranking.fixtures.js';

// Default is entirely offline. --rerank explicitly calls the configured local endpoint.
const enabled = process.argv.includes('--rerank');
const config = enabled ? readRerankConfig(process.env) : undefined;
if (enabled && !config) throw new Error('Set RERANK_URL and RERANK_MODEL before --rerank');
if (config && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(config.url).hostname))
  throw new Error('This evaluation only permits a loopback reranker');
const rerank = config ? createHttpReranker(config) : undefined;
type Metrics = ReturnType<typeof evaluateRuleRanking>;
const rows: Array<{ query: string; lexical: Metrics; reranked?: Metrics; rerankLatencyMs?: number }> = [];
for (const item of teacherQueries) {
  const lexical = evaluateRuleRanking(rankRulesLexically(item.query, teacherRules), item.relevant, 3);
  // Small-library direct-read mode supplies the complete authorized corpus to the reranker.
  // Ranking scores alone cannot prove abstention on unrelated queries.
  const started = performance.now();
  const reranked = rerank && item.relevant.length
    ? evaluateRuleRanking(await rerank(item.query, teacherRules), item.relevant, 3) : undefined;
  rows.push({ query: item.query, lexical, reranked,
    ...(reranked ? { rerankLatencyMs: Math.round(performance.now() - started) } : {}) });
}
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const summarize = (key: 'lexical' | 'reranked') => {
  const metrics = rows.filter(row => row[key]?.recallAtK !== null && row[key]?.recallAtK !== undefined).map(row => row[key]!);
  return metrics.length ? { positiveQueries: metrics.length, recallAt3: average(metrics.map(item => item.recallAtK!)),
    mrrAt3: average(metrics.map(item => item.reciprocalRank)), ndcgAt3: average(metrics.map(item => item.ndcgAtK!)) } : null;
};
console.log(JSON.stringify({ fixtureOnly: true, k: 3, lexical: summarize('lexical'), reranked: summarize('reranked'),
  rerankCandidateSource: rerank ? 'full synthetic small-library corpus' : null,
  rerankAbstentionEvaluated: false, rows }, null, 2));
