import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { context, propagation, ROOT_CONTEXT } from '@opentelemetry/api';
import { startTracing } from './tracing-sdk.js';
import { traceOperation } from './telemetry.js';

test('official SDK exports correlated spans across a queued handoff without private contents', async () => {
  const batches: unknown[] = [];
  const receiver = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    assert.ok(String(request.headers['content-type']).startsWith('application/json'));
    batches.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{}');
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  const address = receiver.address();
  assert.ok(address && typeof address !== 'string');
  const sdk = startTracing({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:' + address.port + '/v1/traces' });
  assert.ok(sdk);
  try {
    await traceOperation('agent.request', { 'request.id': 'synthetic-request' }, async () => {
      const carrier: Record<string, string> = {};
      propagation.inject(context.active(), carrier);
      assert.match(carrier.traceparent, /^[a-f0-9-]+$/);
      // Re-extraction from ROOT simulates the independent Worker process boundary.
      await context.with(propagation.extract(ROOT_CONTEXT, carrier), () => traceOperation('agent.worker', {}, async () => {
        await traceOperation('agent.model', { 'model.name': 'synthetic-model' }, async () => undefined);
        await traceOperation('agent.tool', { 'tool.name': 'get_rules' }, async () =>
          traceOperation('agent.retrieval', {}, async () => undefined));
        await assert.rejects(traceOperation('agent.model.failed', {}, async () => {
          throw new Error('private-exception secret-api-key private-prompt');
        }));
        await traceOperation('agent.retrieval.failed', {}, async () => false, value => value);
      }));
    });
  } finally {
    try { await sdk.shutdown(); }
    finally { receiver.closeAllConnections(); await new Promise<void>(resolve => receiver.close(() => resolve())); }
  }
  const wire = JSON.stringify(batches);
  assert.doesNotMatch(wire, /private-exception|secret-api-key|private-prompt/);
  const spans = (batches as any[]).flatMap(batch => batch.resourceSpans.flatMap((resource: any) =>
    resource.scopeSpans.flatMap((scope: any) => scope.spans)));
  assert.equal(spans.length, 7);
  assert.equal(new Set(spans.map(span => span.traceId)).size, 1);
  const root = spans.find(span => span.name === 'agent.request');
  const worker = spans.find(span => span.name === 'agent.worker');
  assert.equal(worker.parentSpanId, root.spanId);
  assert.equal(spans.find(span => span.name === 'agent.retrieval').parentSpanId,
    spans.find(span => span.name === 'agent.tool').spanId);
  for (const name of ['agent.model.failed', 'agent.retrieval.failed'])
    assert.equal(spans.find(span => span.name === name).status.code, 2);
});
