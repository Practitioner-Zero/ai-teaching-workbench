import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { bootstrapNestAgent } from '../bootstrap.js';
import { connectRedisControl } from './redis-control.js';
import type { AgentInvoker, AgentChatRequest } from '../agent/agent.contracts.js';
import type { AgentRunStore, DurableResult, RunClaim } from './run-store.js';

// Test-only model and persistence fixtures; HTTP and Redis are real.
function sharedStore(): AgentRunStore {
  const rows = new Map<string, RunClaim>();
  const results = new Map<string, DurableResult>();
  const key = (input: Pick<AgentChatRequest, 'workspaceId' | 'requestId'>) => input.workspaceId + ':' + input.requestId;
  return {
    async claim(input) {
      const existing = rows.get(key(input));
      if (existing) return { ...existing, claimed: false };
      const row: RunClaim = { requestId: input.requestId, conversationId: input.conversationId,
        ownerToken: randomUUID(), state: 'RUNNING', resultJson: null, claimed: true,
        leaseUntil: new Date(Date.now() + 120_000).toISOString() };
      rows.set(key(input), row); return row;
    },
    async checkpoint(input, owner, version, checkpoint) {
      const row = rows.get(key(input))!;
      assert.equal(row.ownerToken, owner); assert.equal(row.checkpointVersion ?? 0, version);
      row.checkpointJson = JSON.stringify(checkpoint); row.checkpointVersion = version + 1;
      return row;
    },
    async resume() { throw new Error('Unexpected resume in HTTP fixture'); },
    async complete(input, owner, result) {
      const row = rows.get(key(input))!;
      assert.equal(row.ownerToken, owner); assert.equal(row.state, 'RUNNING');
      row.state = 'COMPLETED'; row.resultJson = JSON.stringify(result);
      results.set(input.workspaceId + ':' + input.conversationId, result);
    },
    async fail(input, owner, termination = 'FAILED') {
      const row = rows.get(key(input))!;
      assert.equal(row.ownerToken, owner); assert.equal(row.state, 'RUNNING');
      row.state = 'FAILED'; row.resultJson = JSON.stringify({ version: 1, termination });
    },
    async get(workspace, conversation, id) {
      const row = rows.get(workspace + ':' + id);
      return row?.conversationId === conversation ? row : undefined;
    },
    async latest(workspace, conversation) { return results.get(workspace + ':' + conversation); },
  };
}

const url = process.env.REDIS_INTEGRATION_URL;
test('two Nest HTTP instances stream, cancel and replay through real Redis', { skip: !url, timeout: 60_000 }, async t => {
  const endpoint = new URL(url!);
  assert.equal(endpoint.protocol, 'redis:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname));
  assert.ok(endpoint.port && endpoint.port !== '6379', 'Use a disposable local Redis on a dedicated port');
  const workspaceId = randomUUID();
  const controls = [connectRedisControl(url!), connectRedisControl(url!)];
  const apps: Awaited<ReturnType<typeof bootstrapNestAgent>>[] = [];
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const invokeAgent: AgentInvoker = async (input, _memory, _trace, _cookie, control) => {
    calls++;
    assert.ok(control?.signal);
    await control.onText?.('First part');
    if (input.message === 'wait') await delay(30_000, undefined, { signal: control.signal });
    if (input.message === 'gate') await gate;
    control.signal.throwIfAborted();
    if (input.message === 'fail') throw new Error('SELECT password FROM private_table');
    await control.onText?.(' second part');
    return { answer: 'First part second part' };
  };
  const request = (message: string) => ({ workspaceId, conversationId: randomUUID(), requestId: randomUUID(), message });
  const bases: string[] = [];
  const post = (instance: number, path: string, body: unknown) => fetch(bases[instance] + path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
  });
  const identity = ({ workspaceId, conversationId, requestId }: Pick<AgentChatRequest, 'workspaceId' | 'conversationId' | 'requestId'>) => ({ workspaceId, conversationId, requestId });
  const snapshot = async (body: Parameters<typeof identity>[0], action = 'status') => {
    const response = await post(1, '/api/agent/runs/' + action, identity(body));
    assert.equal(response.status, 200); return response.json();
  };
  const start = async (body: unknown) => {
    const response = await post(0, '/api/agent/chat/stream', body);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type')!.includes('text/event-stream'));
    const reader = response.body!.getReader(); readers.push(reader);
    const decoder = new TextDecoder();
    let text = '';
    while (!text.includes('First part')) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false, 'Stream ended before its first delta');
      text += decoder.decode(chunk.value, { stream: true });
    }
    assert.doesNotMatch(text, /data-result|"type":"finish"/, 'First delta must arrive before completion');
    return async () => {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += decoder.decode(chunk.value, { stream: true });
      }
      return text + decoder.decode();
    };
  };
  try {
    const deadline = Date.now() + 5000;
    while ((await Promise.all(controls.map(control => control.health()))).some(state => state !== 'up')) {
      assert.ok(Date.now() < deadline, 'Redis did not become ready'); await delay(25);
    }
    const runStore = sharedStore();
    for (const redisControl of controls) {
      const app = await bootstrapNestAgent({ port: 0, host: '127.0.0.1', serviceOptions: {
        runStore, redisControl, invokeAgent,
        authorizeWorkspace: async id => {
          if (id !== workspaceId) throw Object.assign(new Error('Forbidden fixture workspace'), { status: 403 });
        },
      } });
      apps.push(app); bases.push(await app.getUrl());
    }
    await t.test('partial output precedes cross-instance cancellation and persisted terminal state', async () => {
      const input = request('wait'); const finish = await start(input);
      const duplicate = await post(1, '/api/agent/chat', { ...input, requestId: randomUUID() });
      assert.equal(duplicate.status, 429);
      assert.equal((await duplicate.json()).code, 'AGENT_CONCURRENCY_LIMITED');
      const forbidden = await post(1, '/api/agent/runs/cancel', identity({ ...input, workspaceId: randomUUID() }));
      assert.equal(forbidden.status, 403);
      assert.equal((await snapshot({ ...input, conversationId: randomUUID() }, 'cancel')).state, 'NOT_FOUND');
      assert.equal((await snapshot(input)).state, 'RUNNING');
      assert.equal((await snapshot(input, 'cancel')).state, 'STOPPING');
      const text = await finish();
      assert.match(text, /AGENT_CANCELLED/); assert.ok(text.includes('data: [DONE]'));
      assert.doesNotMatch(text, /data-result|"type":"finish"/);
      assert.equal((await snapshot(input)).state, 'CANCELLED');
    });
    await t.test('completed stream can be queried and replayed on the second instance', async () => {
      const input = request('gate'); const finish = await start(input);
      release(); const text = await finish();
      assert.match(text, /second part/); assert.match(text, /"type":"finish"/);
      const saved = await snapshot(input);
      assert.equal(saved.state, 'COMPLETED'); assert.equal(saved.response.answer, 'First part second part');
      const before = calls; const replay = await post(1, '/api/agent/chat', input);
      assert.equal(replay.status, 200); assert.equal((await replay.json()).answer, saved.response.answer);
      assert.equal(calls, before);
    });
    await t.test('partial-output failures hide internal diagnostics and never finish successfully', async () => {
      const input = request('fail');
      const response = await post(1, '/api/agent/chat/stream', input);
      assert.equal(response.status, 200); const text = await response.text();
      assert.match(text, /First part/); assert.match(text, /AGENT_QUERY_FAILED/);
      assert.doesNotMatch(text, /SELECT|password|private_table|"type":"finish"|data-result/);
      assert.equal((await snapshot(input)).state, 'FAILED');
    });
    await t.test('unavailable coordination fails readiness and rejects execution', async () => {
      await controls[1].close();
      const ready = await fetch(bases[1] + '/ready', { signal: AbortSignal.timeout(5000) });
      assert.equal(ready.status, 503);
      const before = calls; const response = await post(1, '/api/agent/chat', request('unused'));
      assert.equal(response.status, 503); assert.equal((await response.json()).code, 'AGENT_CONTROL_UNAVAILABLE');
      assert.equal(calls, before);
    });
  } finally {
    release();
    await Promise.allSettled(readers.map(reader => reader.cancel()));
    await Promise.allSettled(apps.map(app => app.close()));
    await Promise.allSettled(controls.map(control => control.close()));
  }
});
