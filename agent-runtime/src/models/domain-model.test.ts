import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatOpenAI } from '@langchain/openai';
import { createDomainGuard, DOMAIN_MODEL_KWARGS } from './domain-model.js';

function providerFixture(result: unknown) {
  const requests: Record<string, any>[] = [];
  const model = new ChatOpenAI({
    model: 'provider-contract-fixture', apiKey: 'fixture-only', maxRetries: 0,
    modelKwargs: DOMAIN_MODEL_KWARGS,
    configuration: {
      baseURL: 'https://provider.invalid/v1',
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        requests.push(body);
        const name = body.tool_choice.function.name;
        return new Response(JSON.stringify({
          id: 'fixture', object: 'chat.completion', created: 1, model: 'provider-contract-fixture',
          choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null,
            tool_calls: [{ id: 'call_fixture', type: 'function', function: { name, arguments: JSON.stringify(result) } }] } }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }), { headers: { 'Content-Type': 'application/json' } });
      },
    },
  });
  return { guard: createDomainGuard(model), requests };
}

test('domain guards request forced function calls without unsupported response_format', async () => {
  for (const [key, name, result] of [
    ['route', 'teaching_domain_route', { scope: 'mixed', allowedRequests: ['schedule a lesson'], outsideRequests: ['write code'] }],
    ['review', 'teaching_reply_review', { safe: true }],
    ['scheduleIntent', 'teaching_schedule_completeness', { isScheduleRequest: true, items: [{ label: '周三语文', missing: ['students', 'time', 'duration'] }] }],
  ] as const) {
    const { guard, requests } = providerFixture(result);
    assert.deepEqual(await guard[key].invoke('contract check'), result);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].response_format, undefined);
    assert.deepEqual(requests[0].thinking, { type: 'disabled' });
    assert.deepEqual(requests[0].tool_choice, { type: 'function', function: { name } });
    assert.equal(requests[0].tools[0].function.name, name);
    assert.equal(requests[0].tools[0].function.strict, undefined);
  }
});

test('function calling retains semantic validation and rejects inconsistent routes', async () => {
  const { guard } = providerFixture({ scope: 'allowed', allowedRequests: [], outsideRequests: ['outside'] });
  await assert.rejects(guard.route.invoke('contract check'));
});
