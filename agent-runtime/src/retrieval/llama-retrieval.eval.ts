import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { teacherQueries, teacherRules } from './rule-ranking.fixtures.js';
import { evaluateRuleRanking, rankRulesLexically, ruleTerms, RULE_CANDIDATE_LIMIT } from './rule-ranking.js';

// Offline only: same fixture, tokens and metrics; no database, model or HTTP client.
const python = process.env.LLAMA_EVAL_PYTHON;
if (!python) throw new Error('Set LLAMA_EVAL_PYTHON to the project virtual environment Python');
const queries = [...teacherQueries, { query: '!!!', relevant: [] }];
const result = spawnSync(python, [fileURLToPath(new URL('../../scripts/compare_llama_bm25.py', import.meta.url))], {
  input: JSON.stringify({ documents: teacherRules.map(doc => ({ id: doc.id, tokens: ruleTerms(doc.title + '\n' + doc.content) })),
    queries: queries.map(item => ruleTerms(item.query)), candidateLimit: RULE_CANDIDATE_LIMIT }),
  encoding: 'utf8', timeout: 60_000, maxBuffer: 1_000_000,
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`LlamaIndex evaluation failed: ${result.stderr}`);
const rankings = z.array(z.array(z.string())).parse(JSON.parse(result.stdout));
assert.equal(rankings.length, queries.length);
const allowed = new Set(teacherRules.map(doc => doc.id));
const rows = queries.map((item, index) => {
  const ranked = rankings[index];
  assert.ok(ranked.every(id => allowed.has(id)));
  assert.equal(new Set(ranked).size, ranked.length);
  const lexical = rankRulesLexically(item.query, teacherRules);
  const llama = evaluateRuleRanking(ranked, item.relevant, 3);
  if (!item.relevant.length) assert.equal(llama.correctEmpty, true, item.query);
  return { query: item.query, relevant: item.relevant, lexicalIds: lexical, llamaIds: ranked,
    lexical: evaluateRuleRanking(lexical, item.relevant, 3), llama };
});
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
function summarize(key: 'lexical' | 'llama') {
  const positive = rows.filter(row => row.relevant.length).map(row => row[key]);
  return { recallAt3: average(positive.map(value => value.recallAtK!)),
    mrrAt3: average(positive.map(value => value.reciprocalRank)),
    ndcgAt3: average(positive.map(value => value.ndcgAtK!)),
    correctEmpty: rows.filter(row => !row.relevant.length && row[key].correctEmpty).length };
}
console.log(JSON.stringify({ fixtureOnly: true, rules: teacherRules.length, positiveQueries: teacherQueries.length - 1,
  emptyQueries: 2, k: 3, lexical: summarize('lexical'), llama: summarize('llama'), rows }, null, 2));
