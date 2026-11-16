import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Queue } from 'bullmq';
import { context, propagation } from '@opentelemetry/api';
import { queueConnection, queuedTaskSchema } from './task-queue.js';
import { readQueueOutput } from './queue-output.js';
import type { RunClaim } from './run-store.js';
import { startTracing } from './tracing-sdk.js';
import { traceOperation } from './telemetry.js';

const redisUrl = process.env.REDIS_INTEGRATION_URL;
test('real Redis and an independent Worker reconcile a lost receipt after process restart',
  { skip: !redisUrl, timeout: 140_000 }, async () => {
  const endpoint = new URL(redisUrl!);
  assert.equal(endpoint.origin, 'null');
  assert.equal(endpoint.protocol, 'redis:');
  assert.equal(endpoint.hostname, '127.0.0.1');
  assert.equal(endpoint.port, '16379');
  assert.equal(endpoint.pathname, '');
  assert.equal(endpoint.username + endpoint.password + endpoint.search + endpoint.hash, '');
  const batches: any[] = [];
  const receiver = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    batches.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}');
  });
  receiver.listen(0, '127.0.0.1'); await once(receiver, 'listening');
  const address = receiver.address(); assert.ok(address && typeof address !== 'string');
  const traceEndpoint = `http://127.0.0.1:${address.port}/v1/traces`;
  const sdk = startTracing({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: traceEndpoint });
  assert.ok(sdk);
  let tracingShutdown: Promise<void> | undefined;
  const closeTracing = () => tracingShutdown ??= sdk.shutdown();
  const name = 'teaching-acceptance-' + randomUUID().replaceAll('-', '');
  const task = { version: 1 as const, dispatchId: randomUUID(), workspaceId: randomUUID(),
    requestId: randomUUID(), conversationId: randomUUID() };
  const input = { workspaceId: task.workspaceId, requestId: task.requestId, conversationId: task.conversationId, message: 'private-synthetic-prompt' };
  const queue = new Queue(name, { connection: queueConnection(redisUrl!) });
  queue.on('error', () => undefined);
  let run: RunClaim | undefined;
  let executions = 0; let receipts = 0;
  const children: ChildProcess[] = [];
  const events = new Map<ChildProcess, Set<string>>();
  const spawnErrors = new Map<ChildProcess, Error>();
  const diagnostics = new Map<ChildProcess, string>();
  const outputKey = queue.toKey(`output-${task.dispatchId}`);
  async function waitFor(child: ChildProcess, event: string) {
    // A separate tsx process must cold-load the graph and model adapters as well.
    const deadline = Date.now() + (event === 'ready' ? 45_000 : 20_000);
    while (!events.get(child)?.has(event)) {
      if (spawnErrors.has(child)) throw spawnErrors.get(child);
      assert.equal(child.exitCode, null, 'Worker exited before ' + event + ': ' + (diagnostics.get(child) ?? ''));
      assert.equal(child.signalCode, null, 'Worker was terminated before ' + event);
      assert.ok(Date.now() < deadline, 'Worker did not report ' + event);
      await delay(25);
    }
  }
  async function stop(child: ChildProcess) {
    if (child.exitCode !== null || child.signalCode !== null || spawnErrors.has(child)) return;
    const exit = once(child, 'exit');
    const timeout = setTimeout(() => child.kill(), 10_000);
    if (child.connected) child.send({ command: 'close' });
    try { assert.equal((await exit)[0], 0, 'Worker shutdown must flush traces: ' + (diagnostics.get(child) ?? '')); }
    finally { clearTimeout(timeout); }
  }
  function start() {
    // Inherit only OS/runtime paths, never provider keys or application credentials.
    const env: NodeJS.ProcessEnv = { REDIS_INTEGRATION_URL: redisUrl, TEACHING_TEST_QUEUE: name,
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: traceEndpoint, OTEL_SERVICE_NAME: 'acceptance-worker' };
    for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key];
    const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./fixtures/queue-process-worker.ts', import.meta.url))],
      { cwd: fileURLToPath(new URL('../../', import.meta.url)), env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    children.push(child); events.set(child, new Set());
    child.on('error', error => { spawnErrors.set(child, error); });
    child.stdout?.resume();
    child.stderr?.on('data', chunk => diagnostics.set(child, ((diagnostics.get(child) ?? '') + chunk.toString()).slice(-8000)));
    child.on('message', (message: any) => {
      if (message.event) { events.get(child)!.add(message.event); return; }
      let value: unknown; let error: string | undefined;
      try {
        const args = message.args;
        switch (message.method) {
          case 'claim':
            assert.equal(args[0], task.dispatchId);
            value = { dispatch: { ...task, status: 'RUNNING', expiresAt: new Date(Date.now() + 120_000).toISOString() },
              inputJson: JSON.stringify(input), leaseToken: task.dispatchId, grantToken: 'synthetic-grant'.repeat(4),
              leaseUntil: new Date(Date.now() + 60_000).toISOString(), grantExpiresAt: new Date(Date.now() + 60_000).toISOString() };
            break;
          case 'get':
            assert.deepEqual(args, [task.workspaceId, task.conversationId, task.requestId]); value = run; break;
          case 'execute':
            assert.equal(args[0], task.requestId); executions++; break;
          case 'complete': {
            assert.equal(args[0], task.requestId);
            const body = { answer: 'synthetic-output', mode: 'QUERY_OR_CANDIDATE', traceId: task.dispatchId };
            run = { requestId: task.requestId, conversationId: task.conversationId, ownerToken: task.dispatchId,
              state: 'COMPLETED', claimed: false, leaseUntil: new Date().toISOString(), resultJson: JSON.stringify({ version: 1, response: body }) };
            value = { status: 200, body }; break;
          }
          case 'finish':
            assert.deepEqual(args, [task.dispatchId, task.dispatchId, 'COMPLETED']);
            if (++receipts === 1) throw new Error('INJECTED_RECEIPT_CONNECTION_LOST');
            break;
          default: throw new Error('UNEXPECTED_FIXTURE_RPC');
        }
      } catch (cause) { error = cause instanceof Error ? cause.message : 'FIXTURE_FAILED'; }
      if (child.connected) child.send({ id: message.id, value, error });
    });
    return child;
  }
  try {
    await queue.waitUntilReady();
    const first = start(); await waitFor(first, 'ready');
    await traceOperation('agent.gateway', { 'request.id': task.requestId }, async () => {
      const carrier: Record<string, string> = {}; propagation.inject(context.active(), carrier);
      const payload = queuedTaskSchema.parse({ ...task, traceparent: carrier.traceparent });
      assert.doesNotMatch(JSON.stringify(payload), /private-synthetic-prompt|Cookie|grantToken/);
      const job = await queue.add('acceptance', payload, { jobId: task.dispatchId, attempts: 2, backoff: { type: 'fixed', delay: 500 } });
      await waitFor(first, 'attempt-failed'); await stop(first);
      assert.equal(executions, 1); assert.equal(receipts, 1);
      const second = start(); await waitFor(second, 'ready'); await waitFor(second, 'completed'); await stop(second);
      assert.equal(await job.getState(), 'completed');
      assert.equal(executions, 1, 'Restart must not replay completed model or tools');
      assert.equal(receipts, 2);
      assert.deepEqual((await readQueueOutput(await queue.client, outputKey, '0-0')).map(event => [event.kind, event.value]),
        [['text', 'synthetic-output']]);
      const redis = await queue.client;
      redis.defineCommand('acceptanceOutputTtl', { numberOfKeys: 1, lua: "return redis.call('TTL', KEYS[1])", readOnly: true });
      assert.ok(Number(await redis.runCommand('acceptanceOutputTtl', [outputKey])) > 0);
    });
    await closeTracing();
    const wire = JSON.stringify(batches);
    assert.doesNotMatch(wire, /private-synthetic-prompt|synthetic-grant|synthetic-output/);
    const spans = batches.flatMap(batch => batch.resourceSpans.flatMap((resource: any) => resource.scopeSpans.flatMap((scope: any) => scope.spans)));
    assert.equal(new Set(spans.map(span => span.traceId)).size, 1);
    const gateway = spans.find(span => span.name === 'agent.gateway'); assert.ok(gateway);
    const workers = spans.filter(span => span.name === 'agent.worker'); assert.equal(workers.length, 2);
    for (const worker of workers) assert.equal(worker.parentSpanId, gateway.spanId);
    for (const name of ['agent.model', 'agent.tool', 'agent.retrieval']) assert.equal(spans.filter(span => span.name === name).length, 1);
    assert.ok(workers.some(span => span.status.code === 2));
  } finally {
    try { for (const child of children) await stop(child); }
    finally {
      try {
        // Exact, randomly named test queue only. Never flush Redis or touch application keys.
        await (await queue.client).del(outputKey);
        await queue.obliterate({ force: false });
      } finally {
        await queue.close(); await closeTracing(); receiver.closeAllConnections();
        await new Promise<void>(resolve => receiver.close(() => resolve()));
      }
    }
  }
});
