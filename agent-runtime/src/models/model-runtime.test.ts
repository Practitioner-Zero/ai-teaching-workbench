import assert from 'node:assert/strict';
import test from 'node:test';
import { createModelRuntime, modelUsage } from './model-runtime.js';

function fixture(signal = new AbortController().signal) {
  const events: Array<Record<string, string | number>> = [];
  const waits: number[] = [];
  const runtime = createModelRuntime({ traceId: 'trace', workspaceId: 'workspace', requestId: 'request',
    model: 'fixture', signal, log: (_event, fields) => { events.push(fields); },
    wait: async (ms) => { waits.push(ms); signal.throwIfAborted(); } });
  return { runtime, events, waits };
}

test('transient model failures retry once, respect cooldown and redact diagnostics', async () => {
  const { runtime, events, waits } = fixture();
  let attempts = 0;
  const response = { usage_metadata: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } };
  assert.equal(await runtime.invoke('reason', async () => {
    if (++attempts === 1) throw Object.assign(new Error('SECRET prompt SQL key'), { status: 429, headers: new Headers({ 'retry-after': '0.01' }) });
    return response;
  }), response);
  assert.equal(attempts, 2); assert.deepEqual(waits, [10]);
  assert.equal(events[0].status, 'RETRY'); assert.equal(events[1].totalTokens, 100);
  assert.equal(events[1].traceId, 'trace'); assert.equal(events[1].requestId, 'request');
  assert.ok(!JSON.stringify(events).includes('SECRET'));
});

test('auth, invalid input, schema failure and long cooldown never retry', async () => {
  for (const error of [Object.assign(new Error('auth'), { status: 401 }), Object.assign(new Error('forbidden'), { status: 403 }),
    Object.assign(new Error('invalid'), { status: 400 }), new Error('schema parse'),
    Object.assign(new Error('rate limited'), { status: 429, headers: { 'retry-after': '60' } })]) {
    const { runtime, waits } = fixture(); let calls = 0;
    await assert.rejects(runtime.invoke('route', async () => { calls++; throw error; }), candidate => candidate === error);
    assert.equal(calls, 1); assert.equal(waits.length, 0);
  }
});

test('exhausted retry terminates and transport timeout is recoverable', async () => {
  const { runtime, waits } = fixture(); let calls = 0;
  await assert.rejects(runtime.invoke('reason', async () => { calls++; throw Object.assign(new Error('timeout'), { name: 'APIConnectionTimeoutError' }); }));
  assert.equal(calls, 2); assert.equal(waits.length, 1);
});

test('cancel before model or during retry wait never makes another attempt', async () => {
  const controller = new AbortController(); controller.abort();
  let calls = 0;
  await assert.rejects(fixture(controller.signal).runtime.invoke('reason', async () => { calls++; }));
  assert.equal(calls, 0);
  const pending = new AbortController();
  const runtime = createModelRuntime({ traceId: 't', workspaceId: 'w', requestId: 'r', model: 'm',
    signal: pending.signal, log: () => {}, wait: async (_ms, signal) => { pending.abort(); signal.throwIfAborted(); } });
  await assert.rejects(runtime.invoke('reason', async () => { calls++; throw Object.assign(new Error('busy'), { status: 503 }); }));
  assert.equal(calls, 1);
});

test('request attempt budget is shared across route, reason and review', async () => {
  const { runtime } = fixture(); let calls = 0;
  for (let i = 0; i < 24; i++) await runtime.invoke(i === 0 ? 'route' : 'reason', async () => { calls++; return {}; });
  await assert.rejects(runtime.invoke('review', async () => { calls++; }), { code: 'AGENT_BUDGET_EXCEEDED' });
  assert.equal(calls, 24);
});

test('missing or malformed provider usage is unknown, never zero-cost evidence', () => {
  assert.deepEqual(modelUsage({}), { usageKnown: 0 });
  assert.deepEqual(modelUsage({ usage_metadata: { input_tokens: -1, output_tokens: 3, total_tokens: 2 } }), { usageKnown: 0 });
  assert.deepEqual(modelUsage({ usage_metadata: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } }), { usageKnown: 1, inputTokens: 0, outputTokens: 0, totalTokens: 0 });
});

test('durable attempt and token budgets cannot reset after interruption', async () => {
  let saved = { attempts: 23, tokens: 0 }; let providers = 0;
  const make = () => createModelRuntime({ traceId: 't', workspaceId: 'w', requestId: 'r', model: 'm',
    signal: new AbortController().signal, log: () => {},
    persistence: { checkpoint: saved, save: async value => { saved = structuredClone(value); } } });
  await make().invoke('handoff', async () => { providers++; return {}; });
  await assert.rejects(make().invoke('review', async () => { providers++; }), { code: 'AGENT_BUDGET_EXCEEDED' });
  assert.equal(providers, 1); assert.equal(saved.attempts, 24);
  saved = { attempts: 1, tokens: 120000 };
  await assert.rejects(make().invoke('reason', async () => { providers++; }), { code: 'AGENT_BUDGET_EXCEEDED' });
  assert.equal(providers, 1);
});

test('budget persistence must succeed before contacting provider', async () => {
  let providers = 0;
  for (const error of [new Error('storage down'), Object.assign(new Error('cancel'), { name: 'AbortError' }),
    Object.assign(new Error('stop'), { code: 'AGENT_BUDGET_EXCEEDED' })]) {
    const runtime = createModelRuntime({ traceId: 't', workspaceId: 'w', requestId: 'r', model: 'm',
      signal: new AbortController().signal, log: () => {}, persistence: { save: async () => { throw error; } } });
    await assert.rejects(runtime.invoke('route', async () => { providers++; }),
      'code' in error ? { code: error.code } : error.name === 'AbortError' ? { name: 'AbortError' } : { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
  }
  assert.equal(providers, 0);
});
