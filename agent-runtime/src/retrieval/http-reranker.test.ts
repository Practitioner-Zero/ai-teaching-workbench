import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpReranker, readRerankConfig } from './http-reranker.js';

const config = { url: 'http://127.0.0.1:18080/rerank', model: 'local-reranker', timeoutMs: 100 };
const candidates = [{ id: 'leave', title: '请假', content: '提前一天申请' }, { id: 'pay', title: '课酬', content: '按实际人数计算' }];
const unavailable = { code: 'KNOWLEDGE_RERANK_UNAVAILABLE' };
const response = (results: unknown) => new Response(JSON.stringify({ results }));

test('reranker configuration is optional but incomplete or unsafe settings are rejected', () => {
  assert.equal(readRerankConfig({}), undefined);
  assert.deepEqual(readRerankConfig({ RERANK_URL: config.url, RERANK_MODEL: config.model }), { ...config, timeoutMs: 5000 });
  for (const env of [{ RERANK_MODEL: 'm' }, { RERANK_URL: config.url },
    { RERANK_URL: 'file:///private', RERANK_MODEL: 'm' }, { RERANK_URL: 'http://user:secret@localhost/rerank', RERANK_MODEL: 'm' },
    { RERANK_URL: config.url + '?token=secret', RERANK_MODEL: 'm' },
    { RERANK_URL: config.url, RERANK_MODEL: 'm', RERANK_TIMEOUT_MS: '0' }]) assert.throws(() => readRerankConfig(env));
});

test('reranker transmits original documents and maps returned indices to authorized rule identities', async () => {
  const rerank = createHttpReranker(config, async (url, init) => {
    assert.equal(url, config.url); assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), { model: config.model, query: '请假怎么处理',
      documents: ['请假\n提前一天申请', '课酬\n按实际人数计算'], top_n: 2 });
    return response([{ index: 0, relevance_score: 0.1 }, { index: 1, relevance_score: 0.9 }]);
  });
  assert.deepEqual(await rerank('请假怎么处理', candidates), ['pay', 'leave']);
});

test('reranker rejects malformed, incomplete, duplicated or out-of-scope scores and redacts provider errors', async () => {
  for (const values of [[], [{ index: 0, relevance_score: 1 }],
    [{ index: 0, relevance_score: 1 }, { index: 0, relevance_score: 0 }],
    [{ index: 0, relevance_score: 1 }, { index: 2, relevance_score: 0 }],
    [{ index: 0, relevance_score: null }, { index: 1, relevance_score: 0 }]]) {
    await assert.rejects(createHttpReranker(config, async () => response(values))('query', candidates), unavailable);
  }
  for (const result of [new Response('SECRET', { status: 500 }), new Response('not json'),
    new Response(new Uint8Array([0xff])), new Response('x'.repeat(2 * 1024 * 1024 + 1))]) {
    await assert.rejects(createHttpReranker(config, async () => result)('query', candidates), error => {
      assert.doesNotMatch(String(error), /SECRET/); return (error as { code: string }).code === unavailable.code;
    });
  }
});

test('reranker timeout is explicit while user cancellation retains its identity', async () => {
  const waiting: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.throwIfAborted();
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
  });
  await assert.rejects(createHttpReranker(config, waiting)('query', candidates), unavailable);
  const controller = new AbortController();
  const pending = createHttpReranker(config, waiting)('query', candidates, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  let calls = 0;
  await assert.rejects(createHttpReranker(config, async () => { calls++; return response([]); })('query', candidates, controller.signal), { name: 'AbortError' });
  assert.equal(calls, 0);
});

test('reranker deadline and cancellation also cover reading the response body', async () => {
  const streaming: typeof fetch = async (_url, init) => {
    init?.signal?.throwIfAborted();
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"results":['));
        init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), { once: true });
      },
    }));
  };
  await assert.rejects(createHttpReranker(config, streaming)('query', candidates), unavailable);
  const controller = new AbortController();
  const pending = createHttpReranker(config, streaming)('query', candidates, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('reranker forwards optional Bearer API key when configured', async () => {
  const cloudConfig = readRerankConfig({
    RERANK_URL: 'https://api.siliconflow.cn/v1/rerank',
    RERANK_MODEL: 'BAAI/bge-reranker-v2-m3',
    RERANK_API_KEY: 'sk-rerank-key',
    RERANK_TIMEOUT_MS: '5000',
  });
  assert.ok(cloudConfig);
  assert.equal(cloudConfig.apiKey, 'sk-rerank-key');
  const rerank = createHttpReranker(cloudConfig, async (_url, init) => {
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer sk-rerank-key');
    return response([{ index: 1, relevance_score: 0.8 }, { index: 0, relevance_score: 0.2 }]);
  });
  assert.deepEqual(await rerank('课酬', candidates), ['pay', 'leave']);
});
