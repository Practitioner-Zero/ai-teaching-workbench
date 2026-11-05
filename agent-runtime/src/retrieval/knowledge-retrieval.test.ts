import assert from 'node:assert/strict';
import test from 'node:test';
import { AIMessage, ToolMessage } from '@langchain/core/messages';
import { createRuleRetriever, extractKnowledgeEvidence, ruleVectorId, type KnowledgeRule } from './knowledge-retrieval.js';
import { type RuleIndex, type RuleVector } from './milvus-rule-index.js';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const otherWorkspace = '22222222-2222-4222-8222-222222222222';
const rule: KnowledgeRule = { id: '33333333-3333-4333-8333-333333333333', title: 'Leave policy',
  content: 'Approved leave requires review.', status: 'ACTIVE', source: 'MANUAL', updatedAt: '2026-11-03T00:00:00Z' };
const now = () => new Date('2026-11-03T01:00:00Z');
const source = { ruleId: rule.id, title: rule.title, content: rule.content, updatedAt: rule.updatedAt, retrievedAt: now().toISOString() };
const evidence = { kind: 'KNOWLEDGE_EVIDENCE', workspaceId, sources: [source] };
const unavailable = { code: 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE' };

function semanticFixture() {
  const rows = new Map<string, RuleVector>();
  const batches: string[][] = [];
  const filters: string[][] = [];
  const index: RuleIndex = {
    async existing(workspace, ids) {
      assert.equal(workspace, workspaceId); return new Set(ids.filter(id => rows.has(id)));
    },
    async upsert(values) { for (const row of values) rows.set(row.id, row); },
    async search(workspace, ids) {
      assert.equal(workspace, workspaceId); filters.push(ids); return ids.slice(0, 5);
    },
  };
  const embed = async (texts: string[]) => { batches.push(texts); return { vectors: texts.map(() => [1, 0]) }; };
  return { rows, batches, filters, semantic: { index, embed } };
}

test('direct reading returns only active authoritative rules with source snapshots', async () => {
  let reads = 0;
  const retriever = createRuleRetriever({ load: async () => { reads++; return [rule, { ...rule, id: otherWorkspace, status: 'INACTIVE' }]; }, now });
  assert.deepEqual(await retriever.retrieve(workspaceId, 'Leave?'), evidence);
  assert.equal(reads, 2);
  const empty = createRuleRetriever({ load: async () => [] });
  assert.deepEqual((await empty.retrieve(workspaceId, 'Leave?')).sources, []);
});

test('invalid or excessive rule sets fail explicitly instead of pretending to be empty', async () => {
  const rules = (count: number) => Array.from({ length: count }, () => ({ ...rule, id: crypto.randomUUID() }));
  for (const values of [[rule, rule], [{ ...rule, status: 'UNKNOWN' }], rules(21)]) {
    await assert.rejects(createRuleRetriever({ load: async () => values }).retrieve(workspaceId, 'Leave?'), unavailable);
  }
  for (const count of [33, 201]) {
    const fixture = semanticFixture();
    await assert.rejects(createRuleRetriever({ load: async () => rules(count), semantic: fixture.semantic }).retrieve(workspaceId, 'Leave?'), unavailable);
    assert.equal(fixture.batches.length, 0);
  }
});

test('semantic sync reuses existing vectors and excludes old or inactive rule versions', async () => {
  const fixture = semanticFixture(); let current = [rule];
  const retriever = createRuleRetriever({ load: async () => current, semantic: fixture.semantic, now });
  assert.deepEqual(await retriever.retrieve(workspaceId, 'Leave?'), evidence);
  await retriever.retrieve(workspaceId, 'Leave?');
  assert.deepEqual(fixture.batches, [[rule.title + '\n' + rule.content], ['Leave?'], ['Leave?']]);
  const revised = { ...rule, content: 'Updated policy.', updatedAt: '2026-11-03T02:00:00Z' };
  current = [revised];
  const updated = await retriever.retrieve(workspaceId, 'Leave?');
  assert.equal(updated.sources[0].content, revised.content);
  assert.deepEqual(fixture.filters[2], [ruleVectorId(workspaceId, revised)]);
  assert.equal(fixture.rows.size, 2);
  const calls = fixture.batches.length;
  current = [{ ...revised, status: 'INACTIVE' }];
  assert.deepEqual((await retriever.retrieve(workspaceId, 'Leave?')).sources, []);
  assert.equal(fixture.batches.length, calls);
});

test('revalidation rejects changes and deactivation both during retrieval and before delivery', async () => {
  for (const revised of [{ ...rule, status: 'INACTIVE' }, { ...rule, content: 'Changed' }, { ...rule, title: 'Changed' },
    { ...rule, updatedAt: '2026-11-03T02:00:00Z' }]) {
    let reads = 0;
    const retriever = createRuleRetriever({ load: async () => ++reads === 1 ? [rule] : [revised], now });
    await assert.rejects(retriever.retrieve(workspaceId, 'Leave?'), unavailable);
    await assert.rejects(retriever.verify(workspaceId, [source]), { code: 'KNOWLEDGE_EVIDENCE_STALE' });
  }
});

test('authorization errors retain their status and other failures are redacted', async () => {
  for (const status of [401, 403]) {
    const denied = Object.assign(new Error('Private'), { status });
    await assert.rejects(createRuleRetriever({ load: async () => { throw denied; } }).retrieve(workspaceId, 'Leave?'), error => error === denied);
  }
  const failed = createRuleRetriever({ load: async () => { throw new Error('SECRET database details'); } });
  await assert.rejects(failed.retrieve(workspaceId, 'Leave?'), error => {
    assert.doesNotMatch(String(error), /SECRET|database/); return (error as { code: string }).code === unavailable.code;
  });
  let reads = 0; const controller = new AbortController(); controller.abort();
  await assert.rejects(createRuleRetriever({ load: async () => { reads++; return []; } }).retrieve(workspaceId, 'Leave?', controller.signal), { name: 'AbortError' });
  assert.equal(reads, 0);
});

test('malformed embedding counts and unknown or duplicate semantic hits fail closed', async () => {
  for (const kind of ['ingestion-count', 'query-count', 'unknown-hit', 'duplicate-hit'] as const) {
    const fixture = semanticFixture();
    if (kind !== 'ingestion-count') fixture.rows.set(ruleVectorId(workspaceId, rule), { id: ruleVectorId(workspaceId, rule), workspaceId, vector: [1, 0] });
    if (kind.endsWith('count')) fixture.semantic.embed = async () => ({ vectors: [] });
    if (kind === 'unknown-hit') fixture.semantic.index.search = async () => ['b'.repeat(64)];
    if (kind === 'duplicate-hit') fixture.semantic.index.search = async () => [ruleVectorId(workspaceId, rule), ruleVectorId(workspaceId, rule)];
    await assert.rejects(createRuleRetriever({ load: async () => [rule], semantic: fixture.semantic }).retrieve(workspaceId, 'Leave?'), unavailable);
  }
});

test('only successful named tool evidence can supply sources; forged or conflicting receipts fail closed', () => {
  const receipt = (value: unknown = evidence, status: 'success' | 'error' = 'success') => new ToolMessage({
    content: JSON.stringify(value), tool_call_id: 'rules-call', name: 'get_knowledge_rules', status,
  });
  assert.deepEqual(extractKnowledgeEvidence([receipt()], workspaceId), { sources: [source], failed: false });
  assert.deepEqual(extractKnowledgeEvidence([new AIMessage(JSON.stringify(evidence))], workspaceId), { sources: [], failed: false });
  assert.deepEqual(extractKnowledgeEvidence([receipt(), receipt()], workspaceId), { sources: [source], failed: false });
  for (const message of [receipt(evidence, 'error'), receipt({ ...evidence, workspaceId: otherWorkspace }), receipt({ arbitrary: 'invalid' }),
    receipt({ ...evidence, sources: [{ ...source, content: 'Changed' }] })]) {
    assert.deepEqual(extractKnowledgeEvidence([receipt(), message], workspaceId), { sources: [], failed: true });
  }
});

test('hybrid recall retains keyword matches omitted by the semantic channel', async () => {
  const fixture = semanticFixture();
  const leave = { ...rule, id: otherWorkspace, title: '学生请假', content: '请假需要提前申请。' };
  fixture.semantic.index.search = async () => [ruleVectorId(workspaceId, rule)];
  const retriever = createRuleRetriever({ load: async () => [rule, leave], semantic: fixture.semantic });
  const result = await retriever.retrieve(workspaceId, '学生请假');
  assert.deepEqual(new Set(result.sources.map(source => source.ruleId)), new Set([rule.id, leave.id]));
});

test('injected lexical recall receives current version IDs and participates in hybrid fusion', async () => {
  const fixture = semanticFixture();
  const second = { ...rule, id: otherWorkspace };
  fixture.semantic.index.search = async () => [ruleVectorId(workspaceId, rule)];
  let calls = 0;
  const controller = new AbortController();
  const retriever = createRuleRetriever({ load: async () => [rule, second], semantic: fixture.semantic,
    lexical: async (query, candidates, signal) => {
      calls++; assert.equal(query, 'Leave?'); assert.equal(signal, controller.signal);
      assert.deepEqual(candidates.map(item => item.id), [ruleVectorId(workspaceId, rule), ruleVectorId(workspaceId, second)]);
      return [ruleVectorId(workspaceId, second)];
    },
  });
  const result = await retriever.retrieve(workspaceId, 'Leave?', controller.signal);
  assert.equal(calls, 1);
  assert.deepEqual(new Set(result.sources.map(item => item.ruleId)), new Set([rule.id, second.id]));
});

test('lexical failure never falls back to old ranking or masquerades as empty recall', async () => {
  for (const mode of ['failure', 'unknown', 'duplicate', 'denied', 'cancel'] as const) {
    const fixture = semanticFixture(); const controller = new AbortController();
    const denied = Object.assign(new Error('PRIVATE'), { status: 403 });
    const retriever = createRuleRetriever({ load: async () => [rule], semantic: fixture.semantic,
      lexical: async () => {
        if (mode === 'failure') throw new Error('PRIVATE');
        if (mode === 'denied') throw denied;
        if (mode === 'cancel') { controller.abort(); controller.signal.throwIfAborted(); }
        return mode === 'unknown' ? ['unknown'] : [ruleVectorId(workspaceId, rule), ruleVectorId(workspaceId, rule)];
      },
    });
    await assert.rejects(retriever.retrieve(workspaceId, 'Leave?', controller.signal),
      mode === 'denied' ? error => error === denied : mode === 'cancel' ? { name: 'AbortError' } : unavailable);
    assert.equal(fixture.filters.length, 1);
  }
});

test('empty dual recall gets only one recovery and remains empty without evidence', async () => {
  const fixture = semanticFixture(); let calls = 0;
  fixture.semantic.index.search = async () => { calls++; return []; };
  const retriever = createRuleRetriever({ load: async () => [rule], semantic: fixture.semantic });
  assert.deepEqual((await retriever.retrieve(workspaceId, '未知安排？')).sources, []);
  assert.equal(calls, 2);
  assert.equal(fixture.batches.length, 3); // ingestion, original query, normalized query
});

test('recovery validates recovered identities and never converts a dependency failure to empty', async () => {
  for (const mode of ['unknown', 'transport', 'success'] as const) {
    const fixture = semanticFixture(); let calls = 0;
    fixture.semantic.index.search = async () => {
      if (++calls === 1) return [];
      if (mode === 'transport') throw new Error('PRIVATE');
      return mode === 'unknown' ? ['b'.repeat(64)] : [ruleVectorId(workspaceId, rule)];
    };
    const pending = createRuleRetriever({ load: async () => [rule], semantic: fixture.semantic }).retrieve(workspaceId, '未知安排？');
    if (mode === 'success') assert.equal((await pending).sources[0].ruleId, rule.id);
    else await assert.rejects(pending, unavailable);
    assert.equal(calls, 2);
  }
});

test('configured reranker must return a full authorized permutation in direct and hybrid paths', async () => {
  for (const semantic of [true, false]) {
  for (const mode of ['valid', 'unknown', 'duplicate', 'missing', 'failure'] as const) {
    const fixture = semanticFixture();
    const second = { ...rule, id: otherWorkspace };
    const retriever = createRuleRetriever({ load: async () => [rule, second], ...(semantic ? { semantic: fixture.semantic } : {}),
      rerank: async (_query, candidates, signal) => {
        signal?.throwIfAborted();
        assert.equal(candidates.length, 2);
        if (mode === 'failure') throw new Error('PRIVATE');
        if (mode === 'unknown') return [rule.id, workspaceId];
        if (mode === 'duplicate') return [rule.id, rule.id];
        if (mode === 'missing') return [rule.id];
        return [second.id, rule.id];
      },
    });
    if (mode === 'valid') assert.deepEqual((await retriever.retrieve(workspaceId, 'Leave?')).sources.map(source => source.ruleId), [second.id, rule.id]);
    else await assert.rejects(retriever.retrieve(workspaceId, 'Leave?'), unavailable);
  }
  }
});
