import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerLease, type DispatchClaim, type DispatchClient } from './worker-dispatch.js';
import { ControlUnavailable } from './redis-control.js';

const initial = (expiresIn = 60_000): DispatchClaim => ({
  dispatch: { dispatchId: 'dispatch', workspaceId: 'workspace', requestId: 'request', conversationId: 'conversation',
    status: 'RUNNING', expiresAt: new Date(Date.now() + 120_000).toISOString() },
  inputJson: '{}', leaseToken: 'lease-1', grantToken: 'grant-1',
  leaseUntil: new Date(Date.now() + 60_000).toISOString(), grantExpiresAt: new Date(Date.now() + expiresIn).toISOString(),
});
const client = (overrides: Partial<DispatchClient> = {}): DispatchClient => ({
  create: async () => { throw new Error('UNUSED'); }, lookup: async () => undefined,
  claim: async () => initial(), renew: async () => initial(), finish: async () => {}, reject: async () => {}, ...overrides,
});

test('grant rotation waits for in-flight requests and subsequent requests use the new grant', async () => {
  const calls: string[] = [];
  let release!: () => void;
  let entered!: () => void;
  const running = new Promise<void>(resolve => { entered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const lease = createWorkerLease(initial(0), client({ renew: async () => {
    calls.push('renew'); return { ...initial(), grantToken: 'grant-2', leaseToken: 'lease-2' };
  }, finish: async (_id, token) => { calls.push('finish:' + token); } }), new AbortController());
  try {
    const first = lease.context.use(async identity => { calls.push(identity.grantToken); entered(); await gate; calls.push('request-ended'); });
    await running;
    const second = lease.context.use(async identity => { calls.push(identity.grantToken); });
    const finish = lease.finish('COMPLETED');
    assert.deepEqual(calls, ['renew', 'grant-2']);
    release();
    await Promise.all([first, second, finish]);
    assert.deepEqual(calls, ['renew', 'grant-2', 'request-ended', 'grant-2', 'finish:lease-2']);
  } finally { release(); await lease.close(); }
});

test('failed proactive renewal aborts execution and fences every later business request', async () => {
  const controller = new AbortController();
  let renewals = 0; let sent = 0;
  const lease = createWorkerLease(initial(0), client({ renew: async () => { renewals++; throw new Error('OFFLINE'); } }), controller);
  try {
    await assert.rejects(lease.context.use(async () => { sent++; }), /OFFLINE/);
    assert.ok(controller.signal.reason instanceof ControlUnavailable);
    await assert.rejects(lease.context.use(async () => { sent++; }), ControlUnavailable);
    await assert.rejects(lease.reject(), ControlUnavailable);
    assert.equal(renewals, 1); assert.equal(sent, 0);
  } finally { await lease.close(); }
});

test('close fences queued operations; cancellation still permits explicit terminal reconciliation', async () => {
  const controller = new AbortController(); let finished = 0;
  const lease = createWorkerLease(initial(), client({ finish: async () => { finished++; } }), controller);
  controller.abort();
  await assert.rejects(lease.context.use(async () => 1));
  await lease.finish('CANCELLED');
  assert.equal(finished, 1);
  await lease.close();
  await assert.rejects(lease.context.use(async () => 1), /closed/);
  await assert.rejects(lease.reject(), /closed/);
  await assert.rejects(lease.finish('COMPLETED'), /closed/);
  assert.equal(finished, 1);
});
