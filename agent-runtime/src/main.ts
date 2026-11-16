import 'dotenv/config';
import 'reflect-metadata';
import { bootstrapNestAgent } from './bootstrap.js';
import { createRuntimeOptions } from './infrastructure/runtime.js';
import { startTracing } from './infrastructure/tracing-sdk.js';

async function main() {
  const tracing = startTracing(process.env);
  process.once('SIGTERM', () => { void tracing?.shutdown(); });
  process.once('SIGINT', () => { void tracing?.shutdown(); });
  let options: ReturnType<typeof createRuntimeOptions> | undefined;
  try {
    options = createRuntimeOptions(process.env);
    const app = await bootstrapNestAgent(options);
    app.enableShutdownHooks();
    console.info(`Teaching agent runtime (NestJS) listening on http://127.0.0.1:${options.port}`);
  } catch (error) {
    try { await options?.serviceOptions.taskGateway?.close(); }
    finally {
      try { await options?.serviceOptions.redisControl?.close(); }
      finally { await tracing?.shutdown(); }
    }
    throw error;
  }
}
void main().catch(() => {
  console.error('Failed to start NestJS agent runtime');
  process.exitCode = 1;
});
