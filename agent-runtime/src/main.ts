import 'dotenv/config';
import 'reflect-metadata';
import { bootstrapNestAgent } from './bootstrap.js';
import { createRuntimeOptions } from './infrastructure/runtime.js';

async function main() {
  const options = createRuntimeOptions(process.env);
  try {
    const app = await bootstrapNestAgent(options);
    app.enableShutdownHooks();
    console.info(`Teaching agent runtime (NestJS) listening on http://127.0.0.1:${options.port}`);
  } catch (error) {
    await options.serviceOptions.redisControl?.close();
    throw error;
  }
}
void main().catch(() => {
  console.error('Failed to start NestJS agent runtime');
  process.exitCode = 1;
});
