import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { context, propagation, ROOT_CONTEXT, trace } from '@opentelemetry/api';
import { startTracing } from './tracing-sdk.js';
import { traceOperation } from './telemetry.js';

// Explicit opt-in against the dedicated acceptance Collector only. No dotenv,
// application credentials, business APIs or production trace files are loaded.
const enabled = process.env.OTEL_COLLECTOR_INTEGRATION === 'true';
const evidenceFile = new URL('../../../output/harness-acceptance/otel/traces.jsonl', import.meta.url);
type Span = { traceId: string; spanId: string; parentSpanId?: string; name: string; status?: { code?: number } };

async function readTrace(traceId: string): Promise<Span[]> {
  try {
    const info = await stat(evidenceFile);
    assert.ok(info.isFile() && info.size <= 32 * 1024 * 1024, 'Acceptance evidence exceeds read limit');
    const contents = await readFile(evidenceFile, 'utf8');
    const result: Span[] = [];
    const lines = contents.split('\n');
    // An actively written final line may be incomplete; retry on the next poll.
    for (const line of lines.slice(0, -1)) {
      if (!line.trim()) continue;
      const batch = JSON.parse(line);
      assert.ok(Array.isArray(batch.resourceSpans), 'Invalid OTLP evidence');
      for (const resource of batch.resourceSpans) for (const scope of resource.scopeSpans ?? []) {
        for (const span of scope.spans ?? []) if (span.traceId === traceId) {
          assert.doesNotMatch(JSON.stringify(span), /private-collector-prompt|synthetic-collector-key|private-collector-output/);
          result.push(span);
        }
      }
    }
    return result;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

test('official SDK exports correlated redacted spans through the real acceptance Collector to disk',
  { skip: !enabled, timeout: 25_000 }, async () => {
  const sdk = startTracing({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:4318/v1/traces',
    OTEL_SERVICE_NAME: 'acceptance-collector-probe' });
  assert.ok(sdk);
  let traceId = '';
  try {
    await traceOperation('acceptance.gateway', {}, async () => {
      traceId = trace.getSpan(context.active())!.spanContext().traceId;
      const carrier: Record<string, string> = {};
      propagation.inject(context.active(), carrier);
      await context.with(propagation.extract(ROOT_CONTEXT, carrier), () =>
        traceOperation('acceptance.worker', {}, async () => {
          await traceOperation('acceptance.model', { 'model.name': 'synthetic-model' }, async () => 'private-collector-output');
          await traceOperation('acceptance.tool', { 'tool.name': 'synthetic-rule-query' }, () =>
            traceOperation('acceptance.retrieval', {}, async () => undefined));
          await assert.rejects(traceOperation('acceptance.failure', {}, async () => {
            throw new Error('private-collector-prompt synthetic-collector-key');
          }));
        }));
    });
  } finally { await sdk.shutdown(); }
  assert.match(traceId, /^[a-f0-9]{32}$/);
  const deadline = Date.now() + 10_000;
  let spans = await readTrace(traceId);
  while (spans.length < 6 && Date.now() < deadline) { await delay(100); spans = await readTrace(traceId); }
  assert.equal(spans.length, 6, 'Collector must persist all six spans for this run');
  const span = (name: string) => {
    const matches = spans.filter(item => item.name === 'acceptance.' + name);
    assert.equal(matches.length, 1, 'Missing or duplicate span: ' + name);
    return matches[0];
  };
  assert.equal(span('worker').parentSpanId, span('gateway').spanId);
  for (const name of ['model', 'tool', 'failure']) assert.equal(span(name).parentSpanId, span('worker').spanId);
  assert.equal(span('retrieval').parentSpanId, span('tool').spanId);
  assert.equal(span('failure').status?.code, 2);
});
