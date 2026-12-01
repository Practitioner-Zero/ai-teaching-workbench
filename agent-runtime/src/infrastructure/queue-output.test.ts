import assert from 'node:assert/strict';
import test from 'node:test';
import type { IRedisClient } from 'bullmq';
import { appendQueueOutput, readQueueOutput, withinQueueDeadline } from './queue-output.js';

test('bounded stream append registers once and performs append plus expiry atomically', async () => {
  const definitions: unknown[] = []; const calls: unknown[] = [];
  const redis = { defineCommand: (_name: string, definition: unknown) => definitions.push(definition),
    runCommand: async (name: string, args: unknown[]) => { calls.push([name, args]); } } as unknown as IRedisClient;
  await appendQueueOutput(redis, 'fixture-stream', 'text', 'first');
  await appendQueueOutput(redis, 'fixture-stream', 'failure', 'second');
  assert.equal(definitions.length, 1);
  assert.match(JSON.stringify(definitions), /XADD.*MAXLEN.*2048/);
  assert.match(JSON.stringify(definitions), /EXPIRE.*900/);
  assert.deepEqual(calls, [['teachingOutputV1', ['fixture-stream', 'text', 'first']],
    ['teachingOutputV1', ['fixture-stream', 'failure', 'second']]]);
});

test('stream reads validate event kinds, cursor format and stream identity', async () => {
  const read = (payload: unknown) => readQueueOutput({ xread: async (keys: unknown, options: unknown) => {
    assert.deepEqual(keys, [{ key: 'fixture-stream', id: '1-0' }]);
    assert.deepEqual(options, { COUNT: 100 }); return payload;
  } } as unknown as IRedisClient, 'fixture-stream', '1-0');
  assert.deepEqual(await read(null), []);
  assert.deepEqual(await read([['fixture-stream', [['2-0', ['text', 'hello']]]]]), [{ id: '2-0', kind: 'text', value: 'hello' }]);
  for (const payload of [[['other-stream', []]], [['fixture-stream', [['invalid', ['text', 'hello']]]]],
    [['fixture-stream', [['2-0', ['unknown', 'hello']]]]]]) await assert.rejects(read(payload));
});

test('queue deadline bounds waiting but does not claim to cancel underlying work', async () => {
  assert.equal(await withinQueueDeadline(Promise.resolve(42), 20), 42);
  let resolve!: (value: number) => void;
  const pending = new Promise<number>(done => { resolve = done; });
  await assert.rejects(withinQueueDeadline(pending, 5), /QUEUE_OPERATION_TIMEOUT/);
  resolve(7); assert.equal(await pending, 7);
});
