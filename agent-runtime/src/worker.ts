import 'dotenv/config';
import 'reflect-metadata';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntimeOptions } from './infrastructure/runtime.js';
import { startTaskWorker } from './infrastructure/task-queue.js';
import { startTracing } from './infrastructure/tracing-sdk.js';
import { withinQueueDeadline } from './infrastructure/queue-output.js';

export async function startWorkerProcess() {
  if (process.env.AGENT_QUEUE_ENABLED !== 'true' || !process.env.REDIS_URL) throw new Error('Worker queue configuration missing');
  const tracing = startTracing(process.env);
  let runtime: ReturnType<typeof createRuntimeOptions> | undefined;
  let worker: ReturnType<typeof startTaskWorker> | undefined;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    // Final process boundary: sockets are force-closed below; a stuck external
    // adapter must not leave the deployment waiting indefinitely.
    const deadline = setTimeout(() => {
      console.error('Teaching Agent Worker shutdown timed out');
      process.exit(1);
    }, 12_000);
    deadline.unref();
    try {
      if (worker) await worker.close();
      else await runtime?.serviceOptions.redisControl?.close();
    } finally {
      try { await tracing?.shutdown(); } finally { clearTimeout(deadline); }
    }
  })();
  const stop = () => { void close().catch(() => {
    console.error('Teaching Agent Worker shutdown failed'); process.exitCode = 1;
  }); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    runtime = createRuntimeOptions(process.env, 'worker');
    worker = startTaskWorker({ url: process.env.REDIS_URL, ...runtime });
    await withinQueueDeadline(worker.worker.waitUntilReady());
  } catch (error) {
    await close();
    throw error;
  }
  console.info('Teaching Agent Worker ready');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void startWorkerProcess().catch(() => { console.error('Teaching Agent Worker startup failed'); process.exitCode = 1; });
}
