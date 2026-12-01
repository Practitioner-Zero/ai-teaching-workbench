import assert from 'node:assert/strict';
import { Queue, Worker } from 'bullmq';
import { createTaskProcessor, queueConnection } from '../task-queue.js';
import { appendQueueOutput } from '../queue-output.js';
import type { DispatchClient } from '../worker-dispatch.js';
import type { AgentRunStore, RunClaim } from '../run-store.js';
import { startTracing } from '../tracing-sdk.js';
import { traceOperation } from '../telemetry.js';
import { agentRequestSchema } from '../../agent/agent.contracts.js';

// Transport acceptance only. Authority and model are explicit parent-owned fixtures,
// not PostgreSQL/Spring or a live LLM. No dotenv or application credentials are loaded.
const url = new URL(process.env.REDIS_INTEGRATION_URL!);
assert.equal(url.protocol, 'redis:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.port, '16379');
const name = process.env.TEACHING_TEST_QUEUE!;
assert.match(name, /^teaching-acceptance-[a-f0-9]{32}$/);
assert.ok(process.send);
const sdk = startTracing(process.env);
let sequence = 0;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
function call<T>(method: string, ...args: unknown[]): Promise<T> {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('FIXTURE_RPC_TIMEOUT')); }, 5000);
    pending.set(id, { resolve: value => resolve(value as T), reject, timer });
    process.send!({ id, method, args });
  });
}
const unused = async (): Promise<never> => { throw new Error('UNEXPECTED_FIXTURE_CALL'); };
const dispatch: DispatchClient = { create: unused, lookup: unused, renew: unused, reject: unused,
  claim: id => call('claim', id), finish: (...args) => call('finish', ...args) };
const store: AgentRunStore = { checkpoint: unused, resume: unused, claim: unused, complete: unused, fail: unused, latest: unused,
  get: (...args) => call<RunClaim | undefined>('get', ...args) };
const output = new Queue(name, { connection: queueConnection(url.href) });
output.on('error', () => undefined);
const controllers = new Set<AbortController>();
const processor = createTaskProcessor({ dispatch, runStore: store, controllers,
  backend: { withWorker: (_lease, action) => action() },
  service: { handleChat: async (input, _headers, control) => {
    const request = agentRequestSchema.parse(input);
    await traceOperation('agent.model', { 'model.name': 'synthetic-model' }, async () => call('execute', request.requestId));
    await traceOperation('agent.tool', { 'tool.name': 'synthetic-rules' }, () =>
      traceOperation('agent.retrieval', {}, async () => undefined));
    await control?.onText?.('synthetic-output');
    return call('complete', request.requestId);
  } },
  publish: async (id, kind, value) => { await appendQueueOutput(await output.client, output.toKey(`output-${id}`), kind, value); },
});
const worker = new Worker(name, async job => {
  try { await processor(job); }
  catch (error) {
    // Pause after the injected receipt loss so the parent can restart this process.
    await worker.pause(true);
    throw error;
  }
}, { connection: { ...queueConnection(url.href), maxRetriesPerRequest: null }, concurrency: 1 });
worker.on('error', () => undefined);
worker.on('failed', () => process.send?.({ event: 'attempt-failed' }));
worker.on('completed', () => process.send?.({ event: 'completed' }));
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  const watchdog = setTimeout(() => process.exit(2), 8000);
  try {
    await worker.close();
    await output.close();
    await sdk?.shutdown();
    process.exitCode = 0;
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { clearTimeout(watchdog); process.disconnect?.(); }
}
process.on('message', (message: any) => {
  if (message?.command === 'close') { void close(); return; }
  const response = pending.get(message?.id);
  if (!response) return;
  pending.delete(message.id); clearTimeout(response.timer);
  if (message.error) response.reject(new Error(message.error));
  else response.resolve(message.value);
});
process.once('disconnect', () => { void close(); });
await worker.waitUntilReady();
if (!closing && process.connected) process.send!({ event: 'ready' });
