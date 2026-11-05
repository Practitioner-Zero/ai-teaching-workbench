import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateRuleRanking, fuseRuleRanks, rankRulesLexically } from './rule-ranking.js';

const documents = [
  { id: 'leave', title: '学生请假', content: '提前请假需要审批，批准后不计课时。' },
  { id: 'makeup', title: '补课安排', content: '补课需要重新选择时间，避免与原课程冲突。' },
  { id: 'group', title: '班课人数', content: '班课课酬按实际到课人数对应的费率计算。' },
  { id: 'salary', title: '义务课时', content: '每个自然月累计义务课时，超额部分为绩效课时。' },
];

test('labelled Chinese keyword regression reports recall, MRR and nDCG', () => {
  const cases = [
    { query: '学生请假怎么处理', relevant: ['leave'] },
    { query: '补课时间冲突', relevant: ['makeup'] },
    { query: '班课人数费率', relevant: ['group'] },
    { query: '自然月义务课时', relevant: ['salary'] },
    { query: '请假以后补课', relevant: ['leave', 'makeup'] },
    { query: '宇宙飞船', relevant: [] },
  ];
  for (const item of cases) {
    const metrics = evaluateRuleRanking(rankRulesLexically(item.query, documents), item.relevant, 3);
    if (item.relevant.length) {
      assert.equal(metrics.recallAtK, 1, item.query);
      assert.equal(metrics.reciprocalRank, 1, item.query);
      assert.equal(metrics.ndcgAtK, 1, item.query);
    } else {
      assert.equal(metrics.recallAtK, null);
      assert.equal(metrics.correctEmpty, true);
    }
  }
});

test('RRF rewards agreement, retains unique candidates and deduplicates across channels', () => {
  assert.deepEqual(fuseRuleRanks([['a', 'b'], ['b', 'c']]), ['b', 'a', 'c']);
  assert.throws(() => fuseRuleRanks([['a', 'a']]));
  assert.deepEqual(rankRulesLexically('!!!', documents), []);
  assert.deepEqual(rankRulesLexically('ABC-123', [{ id: 'code', title: 'abc 123', content: '课时' }]), ['code']);
});

test('metrics expose missed recall, poor ordering and false positive empty queries', () => {
  assert.deepEqual(evaluateRuleRanking(['wrong', 'a'], ['a', 'b'], 2), { recallAtK: 0.5, reciprocalRank: 0.5,
    ndcgAtK: (1 / Math.log2(3)) / (1 + 1 / Math.log2(3)), correctEmpty: null });
  assert.equal(evaluateRuleRanking(['wrong'], [], 5).correctEmpty, false);
  assert.throws(() => evaluateRuleRanking(['a', 'a'], ['a'], 5));
  assert.throws(() => evaluateRuleRanking([], [], 0));
});
