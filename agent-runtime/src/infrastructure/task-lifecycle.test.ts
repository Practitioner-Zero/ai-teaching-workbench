import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTaskGateway } from './task-queue.js';
import { createBackendClient } from './backend-client.js';
import { createDispatchClient } from './worker-dispatch.js';
import { createHttpRunStore } from './run-store.js';
import { startWorkerProcess } from '../worker.js';

// Dedicated children prove shutdown releases real socket/reconnect handles.
// No Redis, model or business API is contacted successfully in this test.
const childMode = process.env.TEACHING_LIFECYCLE_CHILD;
if (childMode === 'gateway' || childMode === 'worker') {
  process.send?.('loaded');
  process.disconnect?.();
}
if (childMode === 'gateway') {
  const serviceToken = 'a'.repeat(64);
  const backend = createBackendClient('http://127.0.0.1:1', serviceToken);
  const gateway = createTaskGateway({ url: process.env.REDIS_URL!, backend,
    dispatch: createDispatchClient(backend.request, serviceToken),
    runStore: createHttpRunStore(backend.request, serviceToken) });
  const health = gateway.health();
  await new Promise(resolve => setTimeout(resolve, 50));
  await Promise.all([gateway.close(), gateway.close()]);
  assert.equal(await health, 'down');
} else if (childMode === 'worker') {
  await startWorkerProcess().catch(() => { console.error('Teaching Agent Worker startup failed'); process.exitCode = 1; });
} else {
  test('gateway and Worker exit with unavailable Redis instead of reconnecting forever', { timeout: 80_000 }, async () => {
    const server = createServer();
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    await new Promise<void>(resolve => server.close(() => resolve()));
    const cwd = fileURLToPath(new URL('../../', import.meta.url));
    for (const mode of ['gateway', 'worker']) {
      const env: NodeJS.ProcessEnv = { ...process.env, TEACHING_LIFECYCLE_CHILD: mode,
        DOTENV_CONFIG_PATH: 'lifecycle-test-does-not-load-local-secrets.env',
        REDIS_URL: `redis://127.0.0.1:${address.port}`, AGENT_QUEUE_ENABLED: 'true',
        TEACHING_BACKEND_BASE_URL: 'http://127.0.0.1:1', TEACHING_AGENT_SERVICE_TOKEN: 'a'.repeat(64),
        DEEPSEEK_MODEL: 'synthetic-model', DEEPSEEK_API_KEY: 'synthetic-key', DEEPSEEK_BASE_URL: 'http://127.0.0.1:1',
      };
      for (const key of Object.keys(env)) {
        if (/^(OTEL_|TEACHING_EMBEDDING|TEACHING_MILVUS|TEACHING_RERANK|TEACHING_LLAMA)/.test(key)) delete env[key];
      }
      const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url)],
        { cwd, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
      assert.ok(child.stdout && child.stderr);
      let output = '';
      child.stdout.on('data', value => { output += String(value); });
      child.stderr.on('data', value => { output += String(value); });
      let timedOut = false;
      // Compilation/module loading is distinct from the Redis shutdown deadline.
      let timer = setTimeout(() => { timedOut = true; child.kill(); }, 30_000);
      child.once('message', message => {
        assert.equal(message, 'loaded');
        clearTimeout(timer);
        timer = setTimeout(() => { timedOut = true; child.kill(); }, 8500);
      });
      try {
        const [code] = await once(child, 'exit');
        assert.equal(timedOut, false, `${mode} did not release its connections: ${output}`);
        assert.equal(code, mode === 'gateway' ? 0 : 1, output);
        assert.doesNotMatch(output, /UnhandledPromiseRejection|synthetic-key|synthetic-token/);
        if (mode === 'worker') assert.match(output, /Worker startup failed/);
      } finally { clearTimeout(timer); if (child.exitCode === null) child.kill(); }
    }
  });
}
