import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'redis';
import { connectRedisControl, type Admission, type RunIdentity } from './redis-control.js';

// Opt in only against a disposable local Redis, never the application REDIS_URL.
const url = process.env.REDIS_INTEGRATION_URL;
test('two Redis control instances coordinate through a real server', {
  skip: !url, timeout: 20_000,
}, async t => {
  const endpoint = new URL(url!);
  assert.equal(endpoint.protocol, 'redis:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname),
    'Use a disposable Redis bound to loopback');
  assert.ok(endpoint.port && endpoint.port !== '6379', 'Use a dedicated test port');
  const admin = createClient({ url, disableOfflineQueue: true,
    socket: { connectTimeout: 1000, reconnectStrategy: false } });
  admin.on('error', () => undefined);
  const controls: ReturnType<typeof connectRedisControl>[] = [];
  const admitted: Extract<Admission, { allowed: true }>[] = [];
  const ownedKeys = new Set<string>();
  const baseKey = (workspaceId: string) => 'teaching:agent:{' + workspaceId + '}';
  const identity = (workspaceId: string = randomUUID(), conversationId: string = randomUUID()): RunIdentity => {
    const input = { workspaceId, conversationId, requestId: randomUUID() };
    for (const suffix of ['slots', 'rate', 'conversation:' + conversationId,
      'request:' + conversationId + ':' + input.requestId, 'cancel:' + conversationId + ':' + input.requestId]) {
      ownedKeys.add(baseKey(workspaceId) + ':' + suffix);
    }
    return input;
  };
  const acquire = async (instance: number, input: RunIdentity, controller = new AbortController()) => {
    const result = await controls[instance].acquire(input, controller);
    if (result.allowed) admitted.push(result);
    return result;
  };
  const allowed = (result: Admission) => {
    assert.ok(result.allowed, 'Expected admission');
    return result;
  };
  const denied = (result: Admission, code: string) => {
    assert.equal(result.allowed, false);
    if (!result.allowed) {
      assert.equal(result.code, code);
      assert.ok(result.retryAfterMs > 0);
    }
  };
  try {
    await admin.connect();
    controls.push(connectRedisControl(url!), connectRedisControl(url!));
    const deadline = Date.now() + 4000;
    while ((await Promise.all(controls.map(control => control.health()))).some(status => status !== 'up')) {
      assert.ok(Date.now() < deadline, 'Redis controls did not become ready');
      await delay(25);
    }

    await t.test('atomic shared concurrency, conversation exclusion and workspace isolation', async () => {
      const tenant = randomUUID();
      const candidates = Array.from({ length: 6 }, () => identity(tenant));
      const results = await Promise.all(candidates.map((input, index) => acquire(index % 2, input)));
      assert.equal(results.filter(result => result.allowed).length, 2);
      for (const result of results.filter(result => !result.allowed)) denied(result, 'AGENT_CONCURRENCY_LIMITED');
      for (const result of results) if (result.allowed) await result.release();
      const first = identity(tenant);
      const held = allowed(await acquire(0, first));
      denied(await acquire(1, identity(tenant, first.conversationId)), 'AGENT_CONCURRENCY_LIMITED');
      const isolated = allowed(await acquire(1, identity(randomUUID(), first.conversationId)));
      await isolated.release();
      await held.release();
      await allowed(await acquire(1, identity(tenant, first.conversationId))).release();
    });

    await t.test('remote cancellation checks workspace, conversation and request', async () => {
      const input = identity();
      const controller = new AbortController();
      const held = allowed(await acquire(0, input, controller));
      assert.equal(await controls[1].cancel(identity(randomUUID(), input.conversationId)), false);
      assert.equal(await controls[1].cancel(identity(input.workspaceId)), false);
      assert.equal(await controls[1].cancel(identity(input.workspaceId, input.conversationId)), false);
      assert.equal(controller.signal.aborted, false);
      assert.equal(await controls[1].cancel(input), true);
      const deadline = Date.now() + 2000;
      while (!controller.signal.aborted && Date.now() < deadline) await delay(10);
      assert.equal(controller.signal.aborted, true);
      assert.equal(controller.signal.reason.name, 'AbortError');
      await held.release();
      assert.equal(await controls[1].cancel(input), false);
    });

    await t.test('expired owner cannot release a replacement lease', async () => {
      const input = identity();
      const old = allowed(await acquire(0, input));
      const base = baseKey(input.workspaceId);
      // Accelerate server-side expiry of this test lease only; heartbeat is five seconds.
      await admin.multi().pExpire(base + ':slots', 1)
        .pExpire(base + ':request:' + input.conversationId + ':' + input.requestId, 1)
        .pExpire(base + ':conversation:' + input.conversationId, 1).exec();
      await delay(30);
      const replacementInput = identity(input.workspaceId, input.conversationId);
      const replacement = allowed(await acquire(1, replacementInput));
      await old.release();
      denied(await acquire(0, identity(input.workspaceId, input.conversationId)), 'AGENT_CONCURRENCY_LIMITED');
      assert.equal(await controls[0].cancel(replacementInput), true);
      await replacement.release();
    });

    await t.test('rate budget is shared across instances', async () => {
      const tenant = randomUUID();
      for (let index = 0; index < 20; index++) {
        await allowed(await acquire(index % 2, identity(tenant))).release();
      }
      denied(await acquire(1, identity(tenant)), 'AGENT_RATE_LIMITED');
      await allowed(await acquire(0, identity())).release();
    });
  } finally {
    // Only keys whose random identities were generated here are removed. No FLUSHDB/SCAN.
    try {
      for (const result of admitted) await result.release();
    } finally {
      await Promise.all(controls.map(control => control.close()));
      try {
        if (admin.isReady && ownedKeys.size) await admin.unlink([...ownedKeys]);
      } finally {
        if (admin.isOpen) admin.destroy();
      }
    }
  }
});
