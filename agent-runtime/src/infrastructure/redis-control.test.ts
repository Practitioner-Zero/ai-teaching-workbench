import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { ControlUnavailable, createRedisControl, type RedisTransport } from './redis-control.js';

const input = { workspaceId: '11111111-1111-4111-8111-111111111111',
  conversationId: '33333333-3333-4333-8333-333333333333', requestId: '44444444-4444-4444-8444-444444444444' };

function transport() {
  const state = { ready: true, handler: (_value: string) => {}, unavailable: () => {},
    reply: [0, 0] as unknown, renew: 1, owner: '', heldKeys: [] as string[], released: [] as string[], closed: false,
    evaluations: 0 };
  const fake: RedisTransport = {
    ready: () => state.ready, ping: async () => 'PONG',
    listen: (handler, unavailable) => { state.handler = handler; state.unavailable = unavailable; },
    async eval(script, keys, args) {
      state.evaluations++;
      if (script.includes('ZCARD')) { state.owner = args[0]; state.heldKeys = keys; return state.reply; }
      if (script.includes('PUBLISH')) return 1;
      if (script.includes("redis.call('ZREM',")) { state.released.push(args[0]); return 1; }
      return state.renew;
    },
    async close() { state.closed = true; },
  };
  return { fake, state };
}

test('Redis admission maps denial codes and fails closed on disconnect or malformed replies', async () => {
  const { fake, state } = transport();
  const control = createRedisControl(fake);
  try {
    for (const [reply, code] of [[[1, 600], 'AGENT_RATE_LIMITED'], [[2, 30000], 'AGENT_CONCURRENCY_LIMITED']] as const) {
      state.reply = reply;
      assert.deepEqual(await control.acquire(input, new AbortController()), { allowed: false, code, retryAfterMs: reply[1] });
    }
    state.reply = ['0', 0];
    await assert.rejects(control.acquire(input, new AbortController()), ControlUnavailable);
    state.reply = [2, '30000'];
    await assert.rejects(control.acquire(input, new AbortController()), ControlUnavailable);
    state.ready = false;
    await assert.rejects(control.acquire(input, new AbortController()), ControlUnavailable);
    await assert.rejects(control.cancel(input), ControlUnavailable);
    assert.equal(await control.health(), 'down');
  } finally { await control.close(); }
});

test('Cancellation binds tenant, conversation, request and owner; duplicate events are harmless', async () => {
  const { fake, state } = transport();
  const control = createRedisControl(fake);
  const controller = new AbortController();
  const admission = await control.acquire(input, controller);
  assert.ok(admission.allowed);
  try {
    const event = { ...input, owner: state.owner };
    for (const wrong of [{ workspaceId: crypto.randomUUID() }, { conversationId: crypto.randomUUID() },
      { requestId: crypto.randomUUID() }, { owner: crypto.randomUUID() }]) {
      state.handler(JSON.stringify({ ...event, ...wrong }));
      assert.equal(controller.signal.aborted, false);
    }
    state.handler('{bad');
    state.handler(JSON.stringify({ ...event, credential: 'unexpected' }));
    assert.equal(controller.signal.aborted, false);
    state.handler(JSON.stringify(event));
    state.handler(JSON.stringify(event));
    assert.equal(controller.signal.aborted, true);
    assert.equal(controller.signal.reason.name, 'AbortError');
    assert.equal(new Set(state.heldKeys.map(key => key.match(/{[^}]+}/)?.[0])).size, 1);
    await admission.release();
    await admission.release();
    assert.deepEqual(state.released, [event.owner]);
  } finally { await control.close(); }
});

test('Lease loss stops execution and missed pubsub cancellation is recovered by heartbeat', async () => {
  for (const renewed of [0, 2]) {
    const { fake, state } = transport();
    const control = createRedisControl(fake, { heartbeatMs: 5, leaseMs: 100 });
    const controller = new AbortController();
    state.renew = renewed;
    const admission = await control.acquire(input, controller);
    assert.ok(admission.allowed);
    try {
      await Promise.race([new Promise<void>(resolve => controller.signal.addEventListener('abort', () => resolve(), { once: true })),
        delay(1000).then(() => { throw new Error('Heartbeat did not stop execution'); })]);
      assert.equal(controller.signal.aborted, true);
      assert.equal(controller.signal.reason instanceof ControlUnavailable, renewed === 0);
      await admission.release();
    } finally { await control.close(); }
  }
});

test('Transport failure aborts active runs; shutdown clears leases locally and closes clients', async () => {
  const { fake, state } = transport();
  const control = createRedisControl(fake);
  const controller = new AbortController();
  await control.acquire(input, controller);
  assert.equal(await control.health(), 'up');
  state.ready = false;
  state.unavailable();
  assert.ok(controller.signal.reason instanceof ControlUnavailable);
  await control.close();
  assert.equal(state.closed, true);
  await assert.rejects(control.acquire(input, new AbortController()), ControlUnavailable);
});
