import assert from 'node:assert/strict';
import test from 'node:test';
import { createOllamaEmbeddings, readEmbeddingConfig, type OllamaEmbeddingConfig } from './ollama-embeddings.js';

const config: OllamaEmbeddingConfig = { baseUrl: 'http://127.0.0.1:11434', model: 'bge-m3-cpu:latest', dimensions: 1024, timeoutMs: 1000 };
const vector = (): number[] => Array.from({ length: 1024 }, (_, index) => index === 0 ? 1 : 0);
const payload = (embeddings = [vector()]) => ({ model: config.model, embeddings });

test('embedding configuration is opt-in, explicit and validated without leaking values', () => {
  assert.equal(readEmbeddingConfig({}), undefined);
  assert.deepEqual(readEmbeddingConfig({ EMBEDDING_PROVIDER: 'ollama', OLLAMA_BASE_URL: config.baseUrl,
    OLLAMA_EMBEDDING_MODEL: config.model, OLLAMA_EMBEDDING_DIMENSIONS: '1024', OLLAMA_EMBEDDING_TIMEOUT_MS: '1000' }), config);
  for (const env of [{ EMBEDDING_PROVIDER: 'unknown' }, { EMBEDDING_PROVIDER: 'ollama' }]) {
    assert.throws(() => readEmbeddingConfig(env), { code: 'EMBEDDING_CONFIG_INVALID' });
  }
  for (const baseUrl of ['file:///tmp', 'http://user:SECRET@localhost', 'http://localhost/api', 'http://localhost?key=SECRET']) {
    assert.throws(() => createOllamaEmbeddings({ ...config, baseUrl }), error => {
      assert.equal((error as { code: string }).code, 'EMBEDDING_CONFIG_INVALID');
      assert.ok(!String(error).includes('SECRET'));
      return true;
    });
  }
});

test('batch preserves order and model identity, disables silent truncation', async () => {
  const inputs = ['教师请假规则', '班课按实际到课人数计算'];
  const second = Array.from({ length: 1024 }, (_, index) => index === 0 ? -1 : 0);
  const adapter = createOllamaEmbeddings(config, async (url, init) => {
    assert.equal(String(url), 'http://127.0.0.1:11434/api/embed');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), { model: config.model, input: inputs, truncate: false });
    return Response.json(payload([vector(), second]));
  });
  assert.deepEqual(await adapter.embed(inputs), { model: config.model, dimensions: 1024, vectors: [vector(), second] });
});

test('invalid or oversized inputs are rejected before any request', async () => {
  let calls = 0;
  const adapter = createOllamaEmbeddings(config, async () => { calls++; return Response.json(payload()); });
  for (const inputs of [[], ['  '], ['a'.repeat(8001)], Array(9).fill('text'), Array(4).fill('a'.repeat(8000))]) {
    await assert.rejects(adapter.embed(inputs), { code: 'EMBEDDING_INPUT_INVALID' });
  }
  assert.equal(calls, 0);
});

test('malformed vectors, wrong count/model/dimensions, non-finite and zero vectors fail closed', async () => {
  const invalid = [payload([]), payload([[1, 2]]), payload([Array(1024).fill(0)]),
    payload([[null, ...vector().slice(1)] as number[]]),
    { ...payload(), model: 'other-model' }, { embedding: vector() }];
  for (const body of invalid) {
    const adapter = createOllamaEmbeddings(config, async () => Response.json(body));
    await assert.rejects(adapter.embed(['文本']), { code: 'EMBEDDING_RESPONSE_INVALID' });
  }
  for (const body of ['not json SECRET', '1'.repeat(2 * 1024 * 1024 + 1)]) {
    const adapter = createOllamaEmbeddings(config, async () => new Response(body));
    await assert.rejects(adapter.embed(['文本']), { code: 'EMBEDDING_RESPONSE_INVALID' });
  }
});

test('HTTP and transport failures are classified, redacted and never retried', async () => {
  for (const status of [400, 401, 404, 429, 500, 503]) {
    let calls = 0;
    const adapter = createOllamaEmbeddings(config, async () => { calls++; return new Response('SECRET document', { status }); });
    await assert.rejects(adapter.embed(['文本']), { code: 'EMBEDDING_HTTP_ERROR', status });
    assert.equal(calls, 1);
  }
  const adapter = createOllamaEmbeddings(config, async () => { throw new Error('SECRET document'); });
  await assert.rejects(adapter.embed(['文本']), error => {
    assert.equal((error as { code: string }).code, 'EMBEDDING_UNAVAILABLE');
    assert.ok(!String(error).includes('SECRET'));
    return true;
  });
});

test('pre-cancellation does not invoke provider; cancellation and timeout abort the request', async () => {
  const cancelled = new AbortController();
  cancelled.abort();
  const adapter = createOllamaEmbeddings(config, async () => { assert.fail('must not call provider'); });
  await assert.rejects(adapter.embed(['文本'], { signal: cancelled.signal }), { code: 'EMBEDDING_CANCELLED' });
  for (const cancel of [true, false]) {
    const controller = new AbortController();
    let providerSignal: AbortSignal | undefined;
    const pending = createOllamaEmbeddings({ ...config, timeoutMs: cancel ? 1000 : 10 }, async (_url, init) => {
      providerSignal = init?.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) => {
        providerSignal!.addEventListener('abort', () => reject(providerSignal!.reason), { once: true });
      });
    }).embed(['文本'], { signal: controller.signal });
    if (cancel) controller.abort();
    await assert.rejects(pending, { code: cancel ? 'EMBEDDING_CANCELLED' : 'EMBEDDING_TIMEOUT' });
    assert.equal(providerSignal?.aborted, true);
  }
});

test('deadline covers response body consumption, not just headers', async () => {
  const adapter = createOllamaEmbeddings({ ...config, timeoutMs: 10 }, async (_url, init) => {
    return new Response(new ReadableStream({
      start(controller) { init!.signal!.addEventListener('abort', () => controller.error(init!.signal!.reason), { once: true }); },
    }));
  });
  await assert.rejects(adapter.embed(['文本']), { code: 'EMBEDDING_TIMEOUT' });
});
