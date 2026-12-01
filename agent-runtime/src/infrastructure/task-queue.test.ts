import assert from 'node:assert/strict';
import test from 'node:test';
import { UnrecoverableError } from 'bullmq';
import { createTaskProcessor, type QueuedTask } from './task-queue.js';
import { ControlUnavailable } from './redis-control.js';
import type { AgentService } from '../agent/agent.service.js';
import { executionCheckpointSchema, type AgentRunStore, type RunClaim } from './run-store.js';
import type { DispatchClaim, DispatchClient } from './worker-dispatch.js';

const task: QueuedTask = { version: 1, dispatchId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  workspaceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', requestId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  conversationId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' };
const input = { workspaceId: task.workspaceId, requestId: task.requestId, conversationId: task.conversationId, message: '查询本周课时' };
const completed: RunClaim = { requestId: task.requestId, conversationId: task.conversationId, ownerToken: task.dispatchId,
  state: 'COMPLETED', claimed: false, leaseUntil: new Date().toISOString(),
  resultJson: JSON.stringify({ version: 1, response: { answer: '本周已有记录可查看。', mode: 'QUERY_OR_CANDIDATE', traceId: task.dispatchId } }) };

// Explicit in-memory authority fixtures: these prove processor recovery, not Redis/PG connectivity.
function fixture(options: { claimError?: unknown; mismatch?: boolean; failReceipt?: boolean; run?: RunClaim;
  handleChat?: AgentService['handleChat'] } = {}) {
  let run = options.run;
  let executions = 0; let receipts = 0; let publications = 0; let claims = 0;
  const controllers = new Set<AbortController>();
  const claim: DispatchClaim = { dispatch: { ...task, status: 'RUNNING', expiresAt: new Date(Date.now() + 120_000).toISOString() },
    inputJson: JSON.stringify({ ...input, ...(options.mismatch ? { workspaceId: task.dispatchId } : {}) }),
    leaseToken: task.dispatchId, grantToken: 'synthetic-grant'.repeat(4),
    leaseUntil: new Date(Date.now() + 60_000).toISOString(), grantExpiresAt: new Date(Date.now() + 60_000).toISOString() };
  const unused = async (): Promise<never> => { throw new Error('UNEXPECTED_CALL'); };
  const dispatch: DispatchClient = { create: unused, lookup: unused, renew: unused, reject: unused,
    claim: async () => { claims++; if (options.claimError) throw options.claimError; return claim; },
    finish: async (_id, _token, state) => {
      receipts++; assert.equal(state, run?.state === 'FAILED' ? JSON.parse(run.resultJson!).termination : 'COMPLETED');
      if (options.failReceipt && receipts === 1) throw new Error('RECEIPT_CONNECTION_LOST');
    } };
  const store: AgentRunStore = { checkpoint: unused, resume: unused, claim: unused, complete: unused, fail: unused, latest: unused,
    get: async () => run };
  const process = createTaskProcessor({ dispatch, runStore: store, controllers,
    backend: { withWorker: (_context, action) => action() },
    service: { handleChat: options.handleChat ?? (async () => { executions++; run = completed; return { status: 200, body: JSON.parse(completed.resultJson!).response }; }) },
    publish: async () => { publications++; } });
  return { process, controllers, counts: () => ({ executions, receipts, publications, claims }) };
}

test('lost dispatch receipt after durable completion retries reconciliation without replaying model or tools', async () => {
  const f = fixture({ failReceipt: true });
  await assert.rejects(f.process({ data: task, attemptsMade: 0 }), /RECEIPT_CONNECTION_LOST/);
  assert.equal(f.controllers.size, 0);
  await f.process({ data: task, attemptsMade: 1 });
  assert.deepEqual(f.counts(), { executions: 1, receipts: 2, publications: 0, claims: 2 });
  assert.equal(f.controllers.size, 0);
});

test('cancelled and failed durable markers reconcile without execution', async () => {
  for (const termination of ['CANCELLED', 'FAILED']) {
    const f = fixture({ run: { ...completed, state: 'FAILED', resultJson: JSON.stringify({ version: 1, termination }) } });
    await f.process({ data: task, attemptsMade: 2 });
    assert.equal(f.counts().executions, 0); assert.equal(f.counts().receipts, 1);
    assert.equal(f.controllers.size, 0);
  }
});

test('identity mismatch and invalid durable result stop without acknowledging or executing', async () => {
  for (const options of [{ mismatch: true }, { run: { ...completed, resultJson: '{}' } }]) {
    const f = fixture(options);
    await assert.rejects(f.process({ data: task, attemptsMade: 0 }));
    assert.equal(f.counts().executions, 0); assert.equal(f.counts().receipts, 0);
    assert.equal(f.controllers.size, 0);
  }
});

test('terminal claims cannot retry; transient busy claims retain retry semantics', async () => {
  for (const code of ['AGENT_DISPATCH_TERMINAL', 'AGENT_DISPATCH_EXPIRED']) {
    const f = fixture({ claimError: { status: 409, code } });
    await assert.rejects(f.process({ data: task, attemptsMade: 0 }), UnrecoverableError);
    assert.equal(f.counts().executions, 0);
  }
  const error = { status: 409, code: 'AGENT_DISPATCH_UNAVAILABLE' };
  const f = fixture({ claimError: error });
  await assert.rejects(f.process({ data: task, attemptsMade: 0 }), value => value === error);
});

test('revoked worker authorization cannot retry or publish an execution result', async () => {
  for (const status of [401, 403]) {
    const f = fixture({ claimError: { status, code: 'WORKSPACE_FORBIDDEN' } });
    await assert.rejects(f.process({ data: task, attemptsMade: 1 }), error =>
      error instanceof UnrecoverableError && error.message === 'WORKER_AUTHORIZATION_REVOKED');
    assert.deepEqual(f.counts(), { executions: 0, receipts: 0, publications: 0, claims: 1 });
    assert.equal(f.controllers.size, 0);
  }
});

test('expired execution with an uncertain tool outcome cannot replay or acknowledge completion', async () => {
  const checkpoint = executionCheckpointSchema.parse({ version: 1, input,
    graph: { version: 1, phase: 'tools', messages: [], rounds: 1, calls: 1,
      receipts: {}, pending: 'uncertain-effect' } });
  const f = fixture({ run: { ...completed, state: 'RUNNING', resultJson: null,
    leaseUntil: new Date(Date.now() - 1000).toISOString(),
    checkpointVersion: 1, checkpointJson: JSON.stringify(checkpoint) } });
  await assert.rejects(f.process({ data: task, attemptsMade: 2 }), error =>
    error instanceof UnrecoverableError && error.message === 'WORKER_SIDE_EFFECT_OUTCOME_UNKNOWN');
  assert.deepEqual(f.counts(), { executions: 0, receipts: 0, publications: 0, claims: 1 });
  assert.equal(f.controllers.size, 0);
});

test('shutdown cancels active execution without acknowledging an unconfirmed durable result', async () => {
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const f = fixture({ handleChat: async (_input, _headers, control) => {
    assert.ok(control?.signal);
    const signal = control.signal;
    started();
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  } });
  const result = f.process({ data: task, attemptsMade: 0 });
  const rejected = assert.rejects(result, ControlUnavailable);
  await ready;
  assert.equal(f.controllers.size, 1);
  for (const controller of f.controllers) controller.abort(new ControlUnavailable());
  await rejected;
  assert.equal(f.controllers.size, 0);
  assert.equal(f.counts().receipts, 0);
  assert.equal(f.counts().publications, 0);
});
