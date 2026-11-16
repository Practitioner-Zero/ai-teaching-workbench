import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRetrieval } from './retrieval-check.js';
import { teacherRules } from './rule-ranking.fixtures.js';

const env = {
  EMBEDDING_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
  OLLAMA_EMBEDDING_MODEL: 'fixture-model', OLLAMA_EMBEDDING_DIMENSIONS: '2', OLLAMA_EMBEDDING_TIMEOUT_MS: '100',
  LLAMA_RETRIEVAL_URL: 'http://127.0.0.1:18083/retrieve', LLAMA_RETRIEVAL_TIMEOUT_MS: '100',
  RERANK_URL: 'http://127.0.0.1:18082/rerank', RERANK_MODEL: 'fixture-reranker', RERANK_TIMEOUT_MS: '100',
  KNOWLEDGE_RETRIEVAL_PROVIDER: 'milvus', MILVUS_BASE_URL: 'http://127.0.0.1:19530',
  MILVUS_TOKEN: 'private-token', MILVUS_TIMEOUT_MS: '100', KNOWLEDGE_MIN_SCORE: '0.4',
};
const forbidden: typeof fetch = async () => { throw new Error('Unexpected network request'); };
const fixtureRequest: typeof fetch = async (url, init) => {
  const target = new URL(String(url));
  assert.equal(init?.redirect, 'error');
  const body = JSON.parse(String(init?.body));
  if (target.port === '11434') {
    assert.deepEqual(body.input, ['学生请假怎么处理']);
    return Response.json({ model: env.OLLAMA_EMBEDDING_MODEL, embeddings: [[1, 0]] });
  }
  if (target.port === '18083') {
    assert.deepEqual(body.documents.map((item: { id: string }) => item.id), teacherRules.map(item => item.id));
    return Response.json({ rankings: [['leave']] });
  }
  assert.equal(target.port, '18082'); // In particular, never call Milvus.
  return Response.json({ results: teacherRules.map((_, index) => ({ index, relevance_score: 1 / (index + 1) })) });
};

test('default is configuration-only and missing/invalid configuration never appears ready', async () => {
  const result = await checkRetrieval(env, { request: forbidden });
  assert.equal(result.status, 'checks_passed');
  assert.equal(result.mode, 'configuration_only');
  assert.ok(result.rows.every(row => row.status === 'configured'));
  assert.equal(result.fullChainVerified, false);
  const missing = await checkRetrieval({}, { live: true, request: forbidden });
  assert.equal(missing.status, 'incomplete');
  assert.ok(missing.rows.every(row => row.status === 'not_configured'));
  const invalid = await checkRetrieval({ ...env, OLLAMA_EMBEDDING_DIMENSIONS: 'invalid', RERANK_URL: 'private' }, { request: forbidden });
  assert.equal(invalid.status, 'failed');
  assert.deepEqual(invalid.rows.filter(row => row.status === 'failed').map(row => row.stage), ['embedding', 'rerank']);
});

test('local probes reuse actual adapters with explicit test responses, without index writes or quality claims', async () => {
  const result = await checkRetrieval(env, { live: true, request: fixtureRequest });
  assert.deepEqual(result.rows.map(row => row.status), ['passed', 'passed', 'passed', 'configured']);
  assert.equal(result.fixtureOnly, true);
  assert.equal(result.retrievalQualityEvaluated, false);
  assert.equal(result.fullChainVerified, false);
});

test('non-local endpoints are rejected before sending synthetic text', async () => {
  const result = await checkRetrieval({ ...env, OLLAMA_BASE_URL: 'https://example.com',
    LLAMA_RETRIEVAL_URL: 'https://example.com/retrieve', RERANK_URL: 'https://example.com/rerank' },
  { live: true, request: forbidden });
  assert.deepEqual(result.rows.slice(0, 3).map(row => row.code), Array(3).fill('LOCAL_ENDPOINT_REQUIRED'));
});

test('HTTP failures and invalid responses remain stage-specific and never expose provider data', async () => {
  for (const request of [async () => new Response('private-token private-provider-body', { status: 503 }),
    async () => Response.json({ invalid: 'private-token private-provider-body' })]) {
    const result = await checkRetrieval(env, { live: true, request });
    assert.equal(result.status, 'failed');
    assert.deepEqual(result.rows.slice(0, 3).map(row => row.code), Array(3).fill('PROBE_FAILED'));
    assert.doesNotMatch(JSON.stringify(result), /private-token|private-provider-body|127\.0\.0\.1/);
  }
  const noRecall = await checkRetrieval(env, { live: true, request: async (url, init) =>
    String(url).includes('/retrieve') ? Response.json({ rankings: [[]] }) : fixtureRequest(url, init) });
  assert.equal(noRecall.rows[1].status, 'failed');
});

test('transport deadlines abort actual adapter requests and allow independent stages to report', async () => {
  let aborted = 0;
  const request: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.throwIfAborted();
    init?.signal?.addEventListener('abort', () => { aborted++; reject(init.signal?.reason); }, { once: true });
  });
  const result = await checkRetrieval(env, { live: true, request });
  assert.equal(aborted, 3);
  assert.deepEqual(result.rows.slice(0, 3).map(row => row.status), ['failed', 'failed', 'failed']);
});

test('upstream cancellation aborts the active probe and prevents remaining requests', async () => {
  const controller = new AbortController();
  let calls = 0;
  const request: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    calls++;
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    controller.abort();
  });
  const result = await checkRetrieval(env, { live: true, signal: controller.signal, request });
  assert.equal(calls, 1);
  assert.equal(result.status, 'failed');
  assert.ok(result.rows.every(row => row.status === 'cancelled'));
  const stopped = await checkRetrieval(env, { live: true, signal: controller.signal, request: forbidden });
  assert.ok(stopped.rows.every(row => row.status === 'cancelled'));
});
