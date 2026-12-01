import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatOpenAI } from '@langchain/openai';
import { ModelTraceHandler } from './model-tracing.js';
import { createModelRuntime } from './model-runtime.js';

test('official model callbacks record usage and isolated correlation metadata without prompts, replies or errors', async () => {
  const events: Array<{ event: string; fields: Record<string, string | number> }> = [];
  const callback = new ModelTraceHandler((event, fields) => events.push({ event, fields }));
  const create = (fail = false) => new ChatOpenAI({ model: 'fixture', apiKey: 'PRIVATE_KEY', maxRetries: 0, callbacks: [callback],
    configuration: { baseURL: 'https://provider.invalid/v1', fetch: async () => {
      if (fail) return new Response(JSON.stringify({ error: { message: 'PRIVATE_ERROR', type: 'bad_request' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify({ id: 'fixture', object: 'chat.completion', created: 1, model: 'fixture',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'PRIVATE_REPLY' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }), { headers: { 'Content-Type': 'application/json' } });
    } } });
  const invoke = (id: string, fail = false) => createModelRuntime({ traceId: id, workspaceId: 'workspace-' + id, requestId: id,
    model: 'fixture', signal: new AbortController().signal, log: () => {} }).invoke('summary', () => create(fail).invoke('PRIVATE_PROMPT'));
  await Promise.all([invoke('first'), invoke('second')]);
  await assert.rejects(invoke('failure', true));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.length, 3);
  for (const id of ['first', 'second', 'failure']) {
    const entry = events.find(event => event.fields.traceId === id)!;
    assert.ok(entry); assert.equal(entry.event, 'agent_langchain_model');
    assert.equal(entry.fields.requestId, id); assert.equal(entry.fields.workspaceId, 'workspace-' + id);
    assert.equal(entry.fields.purpose, 'summary');
    assert.equal(entry.fields.status, id === 'failure' ? 'FAILED' : 'SUCCESS');
    assert.equal(entry.fields.totalTokens, id === 'failure' ? undefined : 5);
    assert.equal(typeof entry.fields.durationMs, 'number');
  }
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE_|provider.invalid/);
});
