import assert from 'node:assert/strict';
import test from 'node:test';
import { cosine, isolatedMilvusTransport, TestCollectionCleanupError, withTestCollection } from './local-retrieval.eval.js';

const collection = 'teaching_eval_' + 'a'.repeat(32);
const productionName = 'teaching_rules_v1_' + 'b'.repeat(24);
const origin = 'http://127.0.0.1:19530';
const signal = () => new AbortController().signal;

test('cosine is normalized and rejects malformed or zero vectors', () => {
  assert.equal(cosine([2, 0], [3, 0]), 1);
  assert.equal(cosine([2, 0], [0, 3]), 0);
  assert.equal(cosine([2, 0], [-3, 0]), -1);
  for (const [a, b] of [[[], []], [[1], [1, 2]], [[0], [1]], [[NaN], [1]], [[Infinity], [1]]])
    assert.throws(() => cosine(a, b), /INVALID_EVALUATION_VECTOR/);
});

test('isolated transport rewrites only collection identity on permitted local requests', async () => {
  let calls = 0;
  const transport = isolatedMilvusTransport(collection, async (url, init) => {
    calls++;
    assert.equal(String(url), origin + '/v2/vectordb/entities/search');
    assert.deepEqual(JSON.parse(String(init?.body)), { collectionName: collection, data: [[1, 0]], filter: 'fixed' });
    return Response.json({ code: 0, data: [] });
  });
  await transport(origin + '/v2/vectordb/entities/search', { method: 'POST', redirect: 'error',
    body: JSON.stringify({ collectionName: productionName, data: [[1, 0]], filter: 'fixed' }) });
  assert.equal(calls, 1);
});

test('scope violations never reach transport', async () => {
  const transport = isolatedMilvusTransport(collection, async () => { throw new Error('NETWORK_MUST_NOT_RUN'); });
  const init = { method: 'POST', redirect: 'error' as const, body: JSON.stringify({ collectionName: productionName }) };
  for (const url of ['http://example.com/v2/vectordb/collections/has', origin + '/v2/vectordb/collections/drop',
    origin + '/v2/vectordb/collections/has?other=true', origin + '/v2/vectordb/collections/list'])
    await assert.rejects(transport(url, init), /EVALUATION_SCOPE_REJECTED/);
  await assert.rejects(transport(origin + '/v2/vectordb/collections/has', { ...init, redirect: 'follow' }), /EVALUATION_SCOPE_REJECTED/);
  await assert.rejects(transport(origin + '/v2/vectordb/collections/has', { ...init, body: '{"collectionName":"business"}' }), /EVALUATION_SCOPE_REJECTED/);
  assert.throws(() => isolatedMilvusTransport('business'), /INVALID_TEST_COLLECTION/);
});

// Explicit fake collection API: these tests validate lifecycle safety, not real Milvus connectivity.
function collectionApi(options: { collision?: boolean; createFails?: boolean; dropFails?: boolean; remains?: boolean } = {}) {
  const calls: string[] = [];
  const request: typeof fetch = async (url, init) => {
    const action = String(url).split('/').at(-1)!;
    calls.push(action);
    assert.equal(JSON.parse(String(init?.body)).collectionName, collection);
    if (action === 'create' && options.createFails) throw new Error('CREATE_UNCERTAIN');
    if (action === 'drop' && options.dropFails) throw new Error('DROP_FAILED');
    if (action === 'drop' || calls.includes('drop')) assert.equal(init?.signal?.aborted, false);
    return Response.json({ code: 0, data: action === 'has' ? { has: calls.length === 1 ? !!options.collision : !!options.remains } : {} });
  };
  return { calls, request };
}

test('successful run drops and verifies only its unique collection', async () => {
  const api = collectionApi();
  assert.equal(await withTestCollection(collection, signal(), async () => 42, api.request), 42);
  assert.deepEqual(api.calls, ['has', 'create', 'drop', 'has']);
});

test('collision or pre-cancellation makes no mutation', async () => {
  const api = collectionApi({ collision: true });
  await assert.rejects(withTestCollection(collection, signal(), async () => 42, api.request), /TEST_COLLECTION_COLLISION/);
  assert.deepEqual(api.calls, ['has']);
  const controller = new AbortController();
  controller.abort();
  const unused = collectionApi();
  await assert.rejects(withTestCollection(collection, controller.signal, async () => 42, unused.request));
  assert.deepEqual(unused.calls, []);
});

test('ambiguous create, execution failure and cancellation still clean up', async () => {
  const uncertain = collectionApi({ createFails: true });
  await assert.rejects(withTestCollection(collection, signal(), async () => 42, uncertain.request), /CREATE_UNCERTAIN/);
  assert.deepEqual(uncertain.calls, ['has', 'create', 'drop', 'has']);
  const failed = collectionApi();
  await assert.rejects(withTestCollection(collection, signal(), async () => { throw new Error('EVALUATION_FAILED'); }, failed.request), /EVALUATION_FAILED/);
  assert.deepEqual(failed.calls, ['has', 'create', 'drop', 'has']);
  const cancelled = collectionApi();
  const controller = new AbortController();
  await assert.rejects(withTestCollection(collection, controller.signal, async () => {
    controller.abort(); controller.signal.throwIfAborted();
  }, cancelled.request));
  assert.deepEqual(cancelled.calls, ['has', 'create', 'drop', 'has']);
});

test('cleanup failure carries the exact test identity and never reports success', async () => {
  for (const options of [{ dropFails: true }, { remains: true }]) {
    const api = collectionApi(options);
    await assert.rejects(withTestCollection(collection, signal(), async () => 42, api.request), error =>
      error instanceof TestCollectionCleanupError && error.collection === collection);
  }
});
