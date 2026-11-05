import assert from 'node:assert/strict';
import test from 'node:test';
import { createMilvusRuleIndex, readMilvusRuleConfig, type MilvusRuleConfig } from './milvus-rule-index.js';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const otherWorkspace = '22222222-2222-4222-8222-222222222222';
const id = 'a'.repeat(64);
const config: MilvusRuleConfig = { baseUrl: 'http://127.0.0.1:19530', timeoutMs: 1000, minScore: 0.35 };
const description = { autoId: false, enableDynamicField: true, fields: [
  { name: 'id', dataType: 'VarChar', primaryKey: true, params: [{ key: 'max_length', value: '64' }] },
  { name: 'vector', dataType: 'FloatVector', params: [{ key: 'dim', value: '2' }] },
] };
const envelope = (data: unknown) => Response.json({ code: 0, data });

test('Milvus is opt-in and rejects ambiguous configuration without exposing secrets', () => {
  assert.equal(readMilvusRuleConfig({}), undefined);
  assert.deepEqual(readMilvusRuleConfig({ KNOWLEDGE_RETRIEVAL_PROVIDER: 'milvus', MILVUS_BASE_URL: config.baseUrl,
    MILVUS_TIMEOUT_MS: '1000', KNOWLEDGE_MIN_SCORE: '0.35' }), { ...config, token: undefined });
  for (const baseUrl of ['file:///tmp', 'http://user:SECRET@localhost', 'http://localhost/path', 'http://localhost?key=SECRET']) {
    assert.throws(() => readMilvusRuleConfig({ KNOWLEDGE_RETRIEVAL_PROVIDER: 'milvus', MILVUS_BASE_URL: baseUrl }), error => {
      assert.equal((error as { code: string }).code, 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE');
      assert.doesNotMatch(String(error), /SECRET/); return true;
    });
  }
  assert.throws(() => readMilvusRuleConfig({ KNOWLEDGE_RETRIEVAL_PROVIDER: 'other' }));
});

test('official REST schema, strong consistency and tenant filter are preserved through indexing/search', async () => {
  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const index = createMilvusRuleIndex(config, 'bge-m3-cpu:latest', 2, async (url, init) => {
    const path = new URL(String(url)).pathname.split('/').slice(-2).join('/');
    const body = JSON.parse(String(init?.body)); calls.push({ path, body });
    assert.equal(init?.method, 'POST'); assert.equal(init?.redirect, 'error');
    if (path === 'collections/has') return envelope({ has: false });
    if (path === 'collections/create') return envelope({});
    if (path === 'collections/describe') return envelope(description);
    if (path === 'entities/query') return envelope([{ id, workspaceId }]);
    if (path === 'entities/upsert') return envelope({ upsertCount: 1 });
    if (path === 'entities/search') return envelope([{ id, workspaceId, distance: 0.8 }]);
    throw new Error('Unexpected endpoint');
  });
  assert.deepEqual(await index.existing(workspaceId, [id]), new Set([id]));
  await index.upsert([{ id, workspaceId, vector: [1, 0] }]);
  assert.deepEqual(await index.search(workspaceId, [id], [1, 0]), [id]);
  assert.equal(new Set(calls.map(call => call.body.collectionName)).size, 1);
  const create = calls.find(call => call.path === 'collections/create')!.body;
  assert.equal(create.autoId, false); assert.equal(create.metricType, 'COSINE'); assert.equal(create.idType, 'VarChar');
  for (const call of calls.filter(call => ['entities/query', 'entities/search'].includes(call.path))) {
    assert.equal(call.body.filter, 'workspaceId == ' + JSON.stringify(workspaceId) + ' and id in ' + JSON.stringify([id]));
    assert.equal(call.body.consistencyLevel, 'Strong');
  }
  const upsert = calls.find(call => call.path === 'entities/upsert')!.body;
  assert.deepEqual(upsert.data, [{ id, workspaceId, vector: [1, 0] }]);
});

test('collection identity binds both embedding model and dimension', async () => {
  const names: unknown[] = [];
  for (const [model, dimension] of [['m1', 2], ['m2', 2], ['m1', 3]] as const) {
    const index = createMilvusRuleIndex(config, model, dimension, async (_url, init) => {
      names.push(JSON.parse(String(init?.body)).collectionName); return envelope([]);
    });
    await index.search(workspaceId, [id], Array(dimension).fill(1));
  }
  assert.equal(new Set(names).size, 3);
});

test('schema mismatch, cross-tenant and unexpected IDs fail closed; low-score hits are excluded', async () => {
  for (const row of [{ id, workspaceId: otherWorkspace, distance: 0.9 }, { id: 'b'.repeat(64), workspaceId, distance: 0.9 }]) {
    const index = createMilvusRuleIndex(config, 'model', 2, async () => envelope([row]));
    await assert.rejects(index.search(workspaceId, [id], [1, 0]), { code: 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE' });
  }
  const low = createMilvusRuleIndex(config, 'model', 2, async () => envelope([{ id, workspaceId, distance: 0.1 }]));
  assert.deepEqual(await low.search(workspaceId, [id], [1, 0]), []);
  const wrong = createMilvusRuleIndex(config, 'model', 3, async url => String(url).endsWith('/has')
    ? envelope({ has: true }) : envelope(description));
  await assert.rejects(wrong.existing(workspaceId, [id]), { code: 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE' });
  let calls = 0;
  const invalid = createMilvusRuleIndex(config, 'model', 2, async () => { calls++; return envelope([]); });
  await assert.rejects(invalid.search('invalid', [id], [1, 0]));
  await assert.rejects(invalid.search(workspaceId, ['injection'], [1, 0]));
  await assert.rejects(invalid.upsert([{ id, workspaceId, vector: [0, 0] }]));
  assert.equal(calls, 0);
});

test('HTTP, envelope, oversized body and transport errors are redacted and not retried', async () => {
  for (const response of [new Response('SECRET', { status: 503 }), Response.json({ code: 1, message: 'SECRET' }),
    new Response('SECRET'), new Response('x'.repeat(512001))]) {
    let calls = 0;
    const index = createMilvusRuleIndex(config, 'model', 2, async () => { calls++; return response; });
    await assert.rejects(index.search(workspaceId, [id], [1, 0]), error => {
      assert.equal((error as { code: string }).code, 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE');
      assert.doesNotMatch(String(error), /SECRET/); return true;
    });
    assert.equal(calls, 1);
  }
});

test('cancellation and timeouts propagate to the transport and body reader', async () => {
  const cancelled = new AbortController(); cancelled.abort();
  const index = createMilvusRuleIndex(config, 'model', 2, async () => assert.fail('Unexpected call'));
  await assert.rejects(index.search(workspaceId, [id], [1, 0], cancelled.signal), { name: 'AbortError' });
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    let transportSignal: AbortSignal | undefined;
    const adapter = createMilvusRuleIndex({ ...config, timeoutMs: 10 }, 'model', 2, async (_url, init) => {
      transportSignal = init!.signal as AbortSignal;
      return new Response(new ReadableStream({ start(body) {
        if (transportSignal!.aborted) body.error(transportSignal!.reason);
        else transportSignal!.addEventListener('abort', () => body.error(transportSignal!.reason), { once: true });
      } }));
    });
    // Keep the event loop alive: AbortSignal.timeout intentionally uses an unref timer.
    const keepAlive = setInterval(() => {}, 100);
    try {
      const pending = adapter.search(workspaceId, [id], [1, 0], controller.signal);
      if (cancel) controller.abort();
      await assert.rejects(pending, cancel ? { name: 'AbortError' } : { code: 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE' });
      assert.equal(transportSignal?.aborted, true);
    } finally { clearInterval(keepAlive); }
  }
});
