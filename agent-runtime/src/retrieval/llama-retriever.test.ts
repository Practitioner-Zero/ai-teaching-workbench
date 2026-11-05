import assert from 'node:assert/strict';
import test from 'node:test';
import { createLlamaRetriever, readLlamaRetrievalConfig } from './llama-retriever.js';
import { ruleTerms } from './rule-ranking.js';

const config = { url: 'http://127.0.0.1:18082/retrieve', timeoutMs: 100 };
const candidates = [{ id: 'leave', title: '请假', content: '提前一天申请' }, { id: 'pay', title: '课酬', content: '按实际人数计算' }];
const unavailable = { code: 'KNOWLEDGE_LEXICAL_UNAVAILABLE' };
const response = (ids: unknown) => new Response(JSON.stringify({ rankings: [ids] }));

test('Llama configuration is optional, explicit and bounded', () => {
  assert.equal(readLlamaRetrievalConfig({}), undefined);
  assert.deepEqual(readLlamaRetrievalConfig({ LLAMA_RETRIEVAL_URL: config.url }), { ...config, timeoutMs: 5000 });
  for (const env of [{ LLAMA_RETRIEVAL_TIMEOUT_MS: '100' }, { LLAMA_RETRIEVAL_URL: '' },
    { LLAMA_RETRIEVAL_URL: 'file:///private' }, { LLAMA_RETRIEVAL_URL: 'http://user:secret@localhost/' },
    { LLAMA_RETRIEVAL_URL: config.url + '?token=secret' }, { LLAMA_RETRIEVAL_URL: config.url + '#secret' },
    { LLAMA_RETRIEVAL_URL: config.url, LLAMA_RETRIEVAL_TIMEOUT_MS: '0' }]) assert.throws(() => readLlamaRetrievalConfig(env));
});

test('Llama sends shared tokens and retains authorized version identities', async () => {
  let calls = 0;
  const retrieve = createLlamaRetriever(config, async (url, init) => {
    calls++; assert.equal(url, config.url); assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      documents: candidates.map(item => ({ id: item.id, tokens: ruleTerms(item.title + '\n' + item.content) })),
      queries: [ruleTerms('学生请假')], candidateLimit: 20,
    });
    return response(['leave']);
  });
  assert.deepEqual(await retrieve('学生请假', candidates), ['leave']);
  assert.deepEqual(await retrieve('学生请假', []), []);
  assert.equal(calls, 1);
  assert.deepEqual(await createLlamaRetriever(config, async () => response([]))('无匹配', candidates), []);
});

test('Llama rejects malformed, duplicated, excessive and out-of-scope rankings', async () => {
  for (const ids of [['unknown'], ['leave', 'leave'], null, [1], Array(21).fill('leave')]) {
    await assert.rejects(createLlamaRetriever(config, async () => response(ids))('请假', candidates), unavailable);
  }
  for (const value of [new Response('PRIVATE', { status: 500 }), new Response('invalid json'),
    new Response('{"rankings":[],"private":"secret"}'), new Response(new Uint8Array([255])),
    new Response('x'.repeat(2 * 1024 * 1024 + 1))]) {
    await assert.rejects(createLlamaRetriever(config, async () => value)('请假', candidates), error => {
      assert.doesNotMatch(String(error), /PRIVATE|secret/); return (error as { code: string }).code === unavailable.code;
    });
  }
  let calls = 0;
  const retrieve = createLlamaRetriever(config, async () => { calls++; return response([]); });
  await assert.rejects(retrieve('query', [candidates[0], candidates[0]]), unavailable);
  await assert.rejects(retrieve('query', Array.from({ length: 201 }, (_, i) => ({ ...candidates[0], id: String(i) }))), unavailable);
  assert.equal(calls, 0);
});

test('Llama bounds transport and streaming body deadlines and preserves cancellation', async () => {
  const waiting: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.throwIfAborted();
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
  });
  const streaming: typeof fetch = async (_url, init) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"rankings":['));
      init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), { once: true });
    },
  }));
  for (const request of [waiting, streaming]) {
    await assert.rejects(createLlamaRetriever(config, request)('query', candidates), unavailable);
    const controller = new AbortController();
    const pending = createLlamaRetriever(config, request)('query', candidates, controller.signal);
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(pending, { name: 'AbortError' });
  }
  const controller = new AbortController(); controller.abort();
  await assert.rejects(createLlamaRetriever(config, async () => { throw new Error('must not call'); })('q', candidates, controller.signal), { name: 'AbortError' });
});
