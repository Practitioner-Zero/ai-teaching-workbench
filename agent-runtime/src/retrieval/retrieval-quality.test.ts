import assert from 'node:assert/strict';
import test from 'node:test';
import { teacherQueries, teacherRules } from './rule-ranking.fixtures.js';
import { checkRetrievalQuality } from './retrieval-quality.js';

function goodRows() {
  return teacherQueries.map(item => ({ ...item, rankings: Object.fromEntries(
    ['bm25', 'vector', 'fused', 'reranked'].map(stage => [stage, [...item.relevant]])) }));
}
test('fixed dataset passes only with complete, valid rankings', () => {
  assert.equal(checkRetrievalQuality(goodRows()).passed, true);
  assert.equal(checkRetrievalQuality([]).passed, false);
  assert.equal(checkRetrievalQuality(goodRows().slice(1)).passed, false);
  const duplicate = goodRows(); duplicate[1] = duplicate[0];
  assert.equal(checkRetrievalQuality(duplicate).passed, false);
});
test('low recall and reranker regression fail the gate', () => {
  const rows = goodRows();
  rows.filter(row => row.relevant.length).forEach(row => { row.rankings.reranked = []; });
  const gate = checkRetrievalQuality(rows);
  assert.equal(gate.passed, false);
  assert.ok(gate.failures.includes('RERANK_REGRESSION:recallAt3'));
  assert.ok(gate.failures.includes('BELOW_THRESHOLD:reranked:recallAt3'));
});
test('unrelated retrieval fails even when every positive query succeeds', () => {
  const rows = goodRows();
  rows.find(row => !row.relevant.length)!.rankings.fused = [teacherRules[0].id];
  assert.ok(checkRetrievalQuality(rows).failures.includes('UNRELATED_RECALL:fused'));
});
test('missing stages, unknown or duplicate identities and changed labels fail closed', () => {
  for (const mutate of [
    (rows: ReturnType<typeof goodRows>) => { delete rows[0].rankings.vector; },
    (rows: ReturnType<typeof goodRows>) => { rows[0].rankings.vector = ['unknown']; },
    (rows: ReturnType<typeof goodRows>) => { rows[0].rankings.vector = [teacherRules[0].id, teacherRules[0].id]; },
    (rows: ReturnType<typeof goodRows>) => { rows[0].relevant = []; },
  ]) { const rows = goodRows(); mutate(rows); assert.equal(checkRetrievalQuality(rows).passed, false); }
});
