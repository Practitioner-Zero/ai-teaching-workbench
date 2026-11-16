import assert from "node:assert/strict";
import test from "node:test";
import { AgentService, type AgentInvoker } from "./agent.service.js";
import { ControlUnavailable, type AgentControl } from '../infrastructure/redis-control.js';
import type { AgentRunStore, RunClaim } from '../infrastructure/run-store.js';

const workspaceA = "11111111-1111-4111-8111-111111111111";
const workspaceB = "22222222-2222-4222-8222-222222222222";
const conversation = "33333333-3333-4333-8333-333333333333";

test("离线评测：无效输入不会调用 Agent", async () => {
  let calls = 0;
  await withService(async () => async () => { calls += 1; return { answer: "不应执行" }; }, async (service) => {
    const response = await service.handleChat({ workspaceId: "invalid", message: "查询" }, headers());
    assert.equal(response.status, 400);
    assert.equal((response.body as { code: string }).code, "INVALID_AGENT_REQUEST");
    assert.equal(calls, 0);
  });
});

test("离线评测：相同请求只执行一次并返回首次结果", async () => {
  let calls = 0;
  await withService(async () => async () => ({ answer: `第 ${++calls} 次` }), async (service) => {
    const payload = request(workspaceA, conversation, "44444444-4444-4444-8444-444444444444", "本周课时");
    const first = await service.handleChat(payload, headers());
    const second = await service.handleChat(payload, headers());
    assert.equal((first.body as { answer: string }).answer, "第 1 次");
    assert.equal((second.body as { answer: string }).answer, "第 1 次");
    assert.equal(calls, 1);
  });
});

test("离线评测：上下文严格按工作区隔离", async () => {
  const histories: string[][] = [];
  await withService(async () => async (_input, memory) => {
    histories.push(memory.recentTurns.map((turn) => turn.content));
    return { answer: "已处理" };
  }, async (service) => {
    await service.handleChat(request(workspaceA, conversation, "55555555-5555-4555-8555-555555555555", "工作区 A 的第一句"), headers());
    await service.handleChat(request(workspaceB, conversation, "66666666-6666-4666-8666-666666666666", "工作区 B 的第一句"), headers());
    await service.handleChat(request(workspaceA, conversation, "77777777-7777-4777-8777-777777777777", "工作区 A 的第二句"), headers());
    assert.deepEqual(histories, [[], [], ["工作区 A 的第一句", "已处理"]]);
  });
});

test("离线评测：Agent 异常不会泄露内部错误", async () => {
  await withService(async () => async () => { throw new Error("provider credential detail"); }, async (service) => {
    const response = await service.handleChat(request(workspaceA, conversation, "88888888-8888-4888-8888-888888888888", "查询"), headers());
    const body = response.body as { code: string; message: string; traceId: string };
    assert.equal(response.status, 502);
    assert.equal(body.code, "AGENT_QUERY_FAILED");
    assert.match(body.traceId, /^[0-9a-f-]{36}$/);
    assert.doesNotMatch(body.message, /credential|detail/i);
    assert.match(body.message, /先核对已有结果/);
    assert.doesNotMatch(body.message, /已保存|会保留|已保留/);
  });
});

test('timeout response asks for reconciliation without promising saved progress', async () => {
  await withService(async () => async () => { throw Object.assign(new Error('provider timeout'), { name: 'TimeoutError' }); }, async service => {
    const response = await service.handleChat(request(workspaceA, conversation, crypto.randomUUID(), '查询'), headers());
    const body = response.body as { code: string; message: string };
    assert.equal(response.status, 504);
    assert.equal(body.code, 'AGENT_REQUEST_TIMEOUT');
    assert.match(body.message, /先核对已有结果/);
    assert.doesNotMatch(body.message, /provider|已保存|会保留|已保留/);
  });
});

function request(workspaceId: string, conversationId: string, requestId: string, message: string) {
  return { workspaceId, conversationId, requestId, message };
}

function headers() { return { requestedWith: "XMLHttpRequest" }; }

async function withService(createInvoker: () => Promise<AgentInvoker>, run: (service: AgentService) => Promise<void>) {
  const service = new AgentService({ invokeAgent: await createInvoker() });
  await run(service);
}

function coordination(overrides: Partial<AgentControl> = {}): AgentControl {
  return { acquire: async () => ({ allowed: true, release: async () => {} }),
    cancel: async () => true, health: async () => 'up', close: async () => {}, ...overrides };
}

test('Coordination admission follows authorization and rejects without invoking the model', async () => {
  let acquired = 0;
  let invoked = 0;
  const payload = request(workspaceA, conversation, crypto.randomUUID(), 'Query');
  const denied = new AgentService({ authorizeWorkspace: async () => { throw { status: 403 }; },
    redisControl: coordination({ acquire: async () => { acquired++; throw new ControlUnavailable(); } }),
    invokeAgent: async () => { invoked++; return { answer: 'Unexpected' }; } });
  assert.equal((await denied.handleChat(payload, headers())).status, 403);
  assert.equal(acquired, 0);
  for (const code of ['AGENT_RATE_LIMITED', 'AGENT_CONCURRENCY_LIMITED'] as const) {
    const service = new AgentService({ redisControl: coordination({ acquire: async () => ({ allowed: false, code, retryAfterMs: 1000 }) }),
      invokeAgent: async () => { invoked++; return { answer: 'Unexpected' }; } });
    const result = await service.handleChat(payload, headers());
    assert.equal(result.status, 429);
    assert.equal('code' in result.body && result.body.code, code);
  }
  const unavailable = new AgentService({ redisControl: coordination({ acquire: async () => { throw new ControlUnavailable(); } }),
    invokeAgent: async () => { invoked++; return { answer: 'Unexpected' }; } });
  const result = await unavailable.handleChat(payload, headers());
  assert.equal(result.status, 503);
  assert.equal('code' in result.body && result.body.code, 'AGENT_CONTROL_UNAVAILABLE');
  assert.equal(invoked, 0);
});

test('Coordination release runs on success and failure without replacing the execution result', async () => {
  for (const fail of [false, true]) {
    let released = 0;
    const events: string[] = [];
    const service = new AgentService({ redisControl: coordination({ acquire: async () => ({ allowed: true,
      release: async () => { released++; throw new Error('Private connection detail'); } }) }),
      logEvent: (event, fields) => { events.push(event + ':' + fields.status); },
      invokeAgent: async () => { if (fail) throw new Error('Model unavailable'); return { answer: 'Done' }; } });
    const result = await service.handleChat(request(workspaceA, conversation, crypto.randomUUID(), 'Query'), headers());
    assert.equal(result.status, fail ? 502 : 200);
    assert.equal(released, 1);
    assert.ok(events.includes('agent_coordination:RELEASE_FAILED'));
    assert.doesNotMatch(JSON.stringify(result), /Private connection detail/);
  }
});

function persistentRuns(getRun: () => RunClaim | undefined): AgentRunStore {
  return { get: async () => getRun(), latest: async () => undefined,
    claim: async () => ({ ...getRun()!, claimed: true, checkpointVersion: 0 }),
    checkpoint: async (_input, _owner, version) => ({ ...getRun()!, checkpointVersion: version + 1 }),
    complete: async () => {}, fail: async () => {},
    resume: async () => { throw new Error('Unexpected resume'); } };
}

test('Coordination loss preserves an uncertain persistent run and blocks blind replay', async () => {
  const payload = request(workspaceA, conversation, crypto.randomUUID(), 'Query');
  const run: RunClaim = { ...payload, ownerToken: crypto.randomUUID(), state: 'RUNNING',
    resultJson: null, claimed: true, leaseUntil: new Date(Date.now() + 30000).toISOString() };
  const runs = persistentRuns(() => run);
  const terminations: string[] = [];
  runs.fail = async (_input, _owner, termination) => { terminations.push(termination!); };
  let controller: AbortController | undefined;
  let invoked = 0;
  const service = new AgentService({ runStore: runs,
    redisControl: coordination({ acquire: async (_input, signal) => { controller = signal; return { allowed: true, release: async () => {} }; } }),
    invokeAgent: async () => { invoked++; controller!.abort(new ControlUnavailable()); throw controller!.signal.reason; } });
  const result = await service.handleChat(payload, headers());
  assert.equal(result.status, 503);
  assert.equal('code' in result.body && result.body.code, 'AGENT_CONTROL_UNAVAILABLE');
  assert.deepEqual(terminations, []);
  assert.equal(run.state, 'RUNNING');
  run.leaseUntil = new Date(Date.now() - 1000).toISOString();
  const snapshot = await service.handleRun({ workspaceId: payload.workspaceId,
    conversationId: payload.conversationId, requestId: payload.requestId }, headers());
  assert.equal(snapshot.status, 200);
  assert.equal('state' in snapshot.body && snapshot.body.state, 'UNKNOWN');
  assert.equal('resumable' in snapshot.body && snapshot.body.resumable, false);
  runs.claim = async () => ({ ...run, claimed: false });
  const retry = await service.handleChat(payload, headers());
  assert.equal(retry.status, 409);
  assert.equal('code' in retry.body && retry.body.code, 'AGENT_RUN_NOT_REPLAYABLE');
  assert.deepEqual(terminations, []);
  assert.equal(invoked, 1);
});

test('Remote cancellation reports STOPPING or UNKNOWN and never cancels completed runs', async () => {
  const payload = { workspaceId: workspaceA, conversationId: conversation, requestId: crypto.randomUUID() };
  let run: RunClaim = { ...payload, ownerToken: crypto.randomUUID(), state: 'RUNNING',
    resultJson: null, claimed: false, leaseUntil: new Date(Date.now() + 30000).toISOString() };
  let located = true;
  const cancellations: unknown[] = [];
  const service = new AgentService({ runStore: persistentRuns(() => run),
    redisControl: coordination({ cancel: async identity => { cancellations.push(identity); return located; } }),
    invokeAgent: async () => { throw new Error('Unexpected model execution'); } });
  for (const expected of ['STOPPING', 'UNKNOWN']) {
    const result = await service.handleRun(payload, headers(), true);
    assert.equal(result.status, 200);
    assert.equal('state' in result.body && result.body.state, expected);
    located = false;
  }
  assert.deepEqual(cancellations, [payload, payload]);
  run = { ...run, state: 'COMPLETED', resultJson: JSON.stringify({ version: 1, response: {
    answer: 'Saved', mode: 'QUERY_OR_CANDIDATE', traceId: crypto.randomUUID() } }) };
  const completed = await service.handleRun(payload, headers(), true);
  assert.equal('state' in completed.body && completed.body.state, 'COMPLETED');
  assert.equal(cancellations.length, 2);
});
