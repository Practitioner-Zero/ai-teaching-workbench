import assert from "node:assert/strict";
import test from "node:test";
import { bootstrapNestAgent } from "../bootstrap.js";
import type { AgentRunStore } from '../infrastructure/run-store.js';

const workspaceId = "11111111-1111-4111-8111-111111111111";
const conversationId = "33333333-3333-4333-8333-333333333333";
const requestId = "44444444-4444-4444-8444-444444444444";

test("Nest/Fastify HTTP 宿主：健康检查和请求错误契约", async () => {
  const app = await bootstrapNestAgent({
    port: 0,
    host: "127.0.0.1",
    serviceOptions: { invokeAgent: async () => ({ answer: "已处理" }) },
  });
  try {
    const fastify = app.getHttpAdapter().getInstance() as { inject: (options: Record<string, unknown>) => Promise<{ statusCode: number; body: string }> };
    const health = await fastify.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(JSON.parse(health.body), { status: "ok" });
    const ready = await fastify.inject({ method: 'GET', url: '/ready' });
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(JSON.parse(ready.body), { status: 'ready', dependencies: { redis: 'disabled', queue: 'disabled' } });

    const csrf = await fastify.inject({ method: "POST", url: "/api/agent/chat", payload: {} });
    assert.equal(csrf.statusCode, 403);
    assert.equal(JSON.parse(csrf.body).code, "CSRF_REJECTED");

    const invalid = await fastify.inject({
      method: "POST",
      url: "/api/agent/chat",
      headers: { "x-requested-with": "XMLHttpRequest" },
      payload: { workspaceId: "invalid" },
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(JSON.parse(invalid.body).code, "INVALID_AGENT_REQUEST");

    const success = await fastify.inject({
      method: "POST",
      url: "/api/agent/chat",
      headers: { "x-requested-with": "XMLHttpRequest" },
      payload: { workspaceId, conversationId, requestId, message: "查询" },
    });
    assert.equal(success.statusCode, 200);
    assert.equal(JSON.parse(success.body).answer, "已处理");
  } finally {
    await app.close();
  }
});

test('Nest readiness reflects coordination availability and closes it on shutdown', async () => {
  let availability: 'up' | 'down' = 'up';
  let closed = 0;
  const app = await bootstrapNestAgent({ port: 0, host: '127.0.0.1', serviceOptions: {
    invokeAgent: async () => ({ answer: 'Unused' }), redisControl: {
      acquire: async () => { throw new Error('Unexpected acquire'); }, cancel: async () => false,
      health: async () => availability, close: async () => { closed++; },
    },
  } });
  try {
    const fastify = app.getHttpAdapter().getInstance() as { inject: (options: Record<string, unknown>) => Promise<{ statusCode: number; body: string }> };
    for (const status of ['up', 'down'] as const) {
      availability = status;
      const result = await fastify.inject({ method: 'GET', url: '/ready' });
      assert.equal(result.statusCode, status === 'up' ? 200 : 503);
      assert.deepEqual(JSON.parse(result.body), { status: status === 'up' ? 'ready' : 'unavailable', dependencies: { redis: status, queue: 'disabled' } });
      assert.equal((await fastify.inject({ method: 'GET', url: '/health' })).statusCode, 200);
    }
  } finally { await app.close(); }
  assert.equal(closed, 1);
});

test('Nest readiness reports queue availability and closes it on shutdown', async () => {
  let availability: 'up' | 'down' = 'up';
  let closed = 0;
  const app = await bootstrapNestAgent({ port: 0, host: '127.0.0.1', serviceOptions: {
    invokeAgent: async () => ({ answer: 'Unused' }), taskGateway: {
      submit: async () => { throw new Error('Unexpected submit'); },
      lookup: async () => { throw new Error('Unexpected lookup'); },
      health: async () => availability, close: async () => { closed++; },
    },
  } });
  try {
    const fastify = app.getHttpAdapter().getInstance() as { inject: (options: Record<string, unknown>) => Promise<{ statusCode: number; body: string }> };
    for (const status of ['up', 'down'] as const) {
      availability = status;
      const result = await fastify.inject({ method: 'GET', url: '/ready' });
      assert.equal(result.statusCode, status === 'up' ? 200 : 503);
      assert.deepEqual(JSON.parse(result.body), { status: status === 'up' ? 'ready' : 'unavailable', dependencies: { redis: 'disabled', queue: status } });
      assert.equal((await fastify.inject({ method: 'GET', url: '/health' })).statusCode, 200);
    }
  } finally { await app.close(); }
  assert.equal(closed, 1);
});

test('Nest recovery endpoints validate requests and return saved results without executing again', async () => {
  let calls = 0;
  const response = { answer: 'Saved response', mode: 'QUERY_OR_CANDIDATE', traceId: crypto.randomUUID() };
  const runStore: AgentRunStore = {
    checkpoint: async () => { throw new Error('Unexpected checkpoint'); },
    resume: async () => { throw new Error('Unexpected resume'); },
    claim: async () => { throw new Error('Unexpected claim'); },
    complete: async () => { throw new Error('Unexpected complete'); },
    fail: async () => { throw new Error('Unexpected fail'); },
    latest: async () => undefined,
    get: async () => ({ requestId, conversationId, ownerToken: crypto.randomUUID(), state: 'COMPLETED',
      resultJson: JSON.stringify({ version: 1, response }), claimed: false, leaseUntil: new Date().toISOString() }),
  };
  const app = await bootstrapNestAgent({ port: 0, host: '127.0.0.1',
    serviceOptions: { runStore, invokeAgent: async () => { calls++; return { answer: 'Unexpected' }; } } });
  try {
    const fastify = app.getHttpAdapter().getInstance() as { inject: (options: Record<string, unknown>) => Promise<{ statusCode: number; body: string }> };
    for (const action of ['status', 'cancel']) {
      const url = '/api/agent/runs/' + action;
      assert.equal((await fastify.inject({ method: 'POST', url, payload: {} })).statusCode, 403);
      const headers = { 'x-requested-with': 'XMLHttpRequest' };
      assert.equal((await fastify.inject({ method: 'POST', url, headers, payload: {} })).statusCode, 400);
      const result = await fastify.inject({ method: 'POST', url, headers, payload: { workspaceId, conversationId, requestId } });
      assert.equal(result.statusCode, 200);
      assert.deepEqual(JSON.parse(result.body), { requestId, conversationId, state: 'COMPLETED', response });
      assert.doesNotMatch(result.body, /ownerToken|resultJson|leaseUntil/);
    }
    assert.equal(calls, 0);
  } finally { await app.close(); }
});
