import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { z } from 'zod';
import { createRuleRetriever, ruleVectorId, type KnowledgeRule } from './knowledge-retrieval.js';
import { createLlamaRetriever } from './llama-retriever.js';
import type { RuleIndex } from './milvus-rule-index.js';

// Real Python FastAPI + LlamaIndex via in-process ASGI. Vector recall and reranking
// are explicit contract doubles: this does not measure embedding or model quality.
const python = process.env.LLAMA_EVAL_PYTHON;
const cwd = fileURLToPath(new URL('../../scripts/', import.meta.url));
const envelope = z.object({ status: z.number().int(), body: z.unknown() }).strict();
async function startPythonProbe() {
  assert.ok(python, 'Set LLAMA_EVAL_PYTHON to the project virtual environment Python');
  const child = spawn(python, ['-m', 'llama_retrieval.contract_probe'], {
    cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUTF8: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
  });
  const lines = createInterface({ input: child.stdout });
  let pending: { resolve: (line: string) => void; reject: (error: Error) => void } | undefined;
  let stopped = false;
  const failure = () => new Error('Python probe stopped; no provider diagnostics exposed');
  const stop = () => {
    stopped = true;
    pending?.reject(failure());
    pending = undefined;
    lines.close();
    child.kill();
  };
  child.on('error', stop);
  child.on('close', stop);
  child.stdin.on('error', stop);
  child.stderr.resume();
  lines.on('line', line => {
    if (Buffer.byteLength(line) > 2 * 1024 * 1024 || !pending) return stop();
    const waiting = pending;
    pending = undefined;
    waiting.resolve(line);
  });
  function receive(timeoutMs: number, signal?: AbortSignal): Promise<string> {
    assert.equal(pending, undefined, 'Probe requests must be sequential');
    if (stopped) return Promise.reject(failure());
    return new Promise((resolve, reject) => {
      const abort = () => stop();
      const timer = setTimeout(stop, timeoutMs);
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
      pending = { resolve: line => { cleanup(); resolve(line); }, reject: error => {
        cleanup(); reject(signal?.aborted ? signal.reason : error);
      } };
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  }
  try {
    // Dependency imports belong to startup, not to the runtime request budget.
    assert.deepEqual(JSON.parse(await receive(60_000)), { ready: true });
  } catch (error) { stop(); throw error; }
  return { stop, async request(body: string, signal?: AbortSignal) {
    const response = receive(5_000, signal);
    if (!stopped) child.stdin.write(body + '\n');
    const value = envelope.parse(JSON.parse(await response));
    return new Response(JSON.stringify(value.body), { status: value.status });
  } };
}

const workspaceId = '11111111-1111-4111-8111-111111111111';
const rules: KnowledgeRule[] = [
  { id: '33333333-3333-4333-8333-333333333333', title: '学生请假', content: '提前请假需要审批，批准后不计课时。',
    source: 'MANUAL', status: 'ACTIVE', updatedAt: '2026-11-03T00:00:00Z' },
  { id: '44444444-4444-4444-8444-444444444444', title: '班课人数', content: '班课课酬按实际到课人数对应的费率计算。',
    source: 'MANUAL', status: 'ACTIVE', updatedAt: '2026-11-03T00:00:00Z' },
];
test('real Python lexical recall crosses TS contracts, fuses and reranks only current rule evidence',
  { skip: !python, timeout: 90_000 }, async context => {
    const probe = await startPythonProbe();
    context.after(probe.stop);
    const lexical = createLlamaRetriever({ url: 'http://asgi-test/retrieve', timeoutMs: 5_000 },
      async (_url, init) => probe.request(String(init?.body), init?.signal ?? undefined));
    let current = rules;
    const versions = rules.map(rule => ruleVectorId(workspaceId, rule));
    const index: RuleIndex = {
      async existing(_workspace, ids) { return new Set(ids); },
      async upsert() { assert.fail('Preindexed contract fixture must not ingest'); },
      async search(workspace, ids) {
        assert.equal(workspace, workspaceId);
        assert.deepEqual(ids, versions);
        return [versions[0]]; // Semantic double deliberately misses the group rule.
      },
    };
    let reranks = 0;
    const retriever = createRuleRetriever({ load: async () => current,
      semantic: { index, embed: async () => ({ vectors: [[1, 0]] }) }, lexical,
      rerank: async (_query, candidates) => {
        reranks++;
        assert.deepEqual(new Set(candidates.map(rule => rule.id)), new Set(rules.map(rule => rule.id)));
        return [rules[1].id, rules[0].id];
      },
    });
    const result = await retriever.retrieve(workspaceId, '班课人数费率怎么算');
    assert.deepEqual(result.sources.map(source => source.ruleId), [rules[1].id, rules[0].id]);
    assert.equal(reranks, 1);
    current = rules.map(rule => ({ ...rule, status: 'INACTIVE' }));
    await assert.rejects(retriever.verify(workspaceId, result.sources), { code: 'KNOWLEDGE_EVIDENCE_STALE' });
    assert.deepEqual(await lexical('宇宙飞船燃料怎么选', rules), []);
    const rejected = await probe.request(JSON.stringify({ documents: [], queries: [[]], candidateLimit: '20' }));
    assert.equal(rejected.status, 422);
    assert.deepEqual(await rejected.json(), { code: 'INVALID_RETRIEVAL_REQUEST' });
    assert.deepEqual(await lexical('班课人数费率怎么算', rules), [rules[1].id]);
    probe.stop();
    await assert.rejects(lexical('班课人数费率怎么算', rules), { code: 'KNOWLEDGE_LEXICAL_UNAVAILABLE' });
  });
