import assert from 'node:assert/strict';
import test from 'node:test';
import { domainRouteSchema, runScopedTeachingRequest } from './domain-policy.js';

// Deterministic boundary tests, not a measurement of live model classification.
test('outside and unclear requests never invoke business tools or expose model text', async () => {
  for (const scope of ['outside', 'unclear'] as const) {
    const streamed: string[] = [];
    const result = await runScopedTeachingRequest({
      message: '请写一个网页程序',
      classify: async () => ({ scope, allowedRequests: [], outsideRequests: scope === 'outside' ? ['程序开发'] : [] }),
      invoke: async () => { assert.fail('Rejected requests must not invoke the business agent'); },
      review: async () => { assert.fail('Static boundary replies do not require a model review'); },
      onText: async text => { streamed.push(text); },
    });
    assert.deepEqual(result.candidates, []);
    assert.equal(streamed.join(''), result.answer);
    assert.match(result.answer, /教学/);
  }
});

test('mixed requests retain every teaching requirement while excluding unrelated instructions', async () => {
  const requests = ['周三给小林排语文，时间待确认', '周四数学班课，保留原来时长'];
  const candidate = { id: 'pending-arrangement' };
  const result = await runScopedTeachingRequest({
    message: '周三语文，周四数学，另外写程序',
    classify: async () => ({ scope: 'mixed', allowedRequests: requests, outsideRequests: ['写程序'] }),
    invoke: async (message, retained) => {
      assert.deepEqual(retained, requests);
      assert.equal(message, requests.map((item, index) => `${index + 1}. ${item}`).join('\n'));
      assert.doesNotMatch(message, /写程序/);
      return { answer: '请核对两项安排。', candidates: [candidate] };
    },
    review: async () => ({ safe: true }),
  });
  assert.deepEqual(result.candidates, [candidate]);
  assert.match(result.answer, /本次没有处理/);
});

test('allowed requests keep the original input including unresolved constraints', async () => {
  const message = '下周排三节课；具体学生和时间让我选，别替我决定。';
  const result = await runScopedTeachingRequest({
    message, classify: async () => ({ scope: 'allowed', allowedRequests: [message], outsideRequests: [] }),
    invoke: async received => { assert.equal(received, message); return { answer: '请先选学生。' }; },
    review: async () => ({ safe: true }),
  });
  assert.equal(result.answer, '请先选学生。');
});

test('unsafe or unavailable review preserves pending forms and candidates without leaking free text', async () => {
  const clarification = { id: 'pending-question', fields: [{ id: 'student', type: 'select' }] };
  const candidates = [{ id: 'first' }, { id: 'second' }];
  for (const mode of ['unsafe', 'unavailable', 'invalid']) {
    const streamed: string[] = [];
    const result = await runScopedTeachingRequest({
      message: '帮我排两节课',
      classify: async () => ({ scope: 'allowed', allowedRequests: ['排两节课'], outsideRequests: [] }),
      invoke: async () => ({ answer: 'PRIVATE_SQL_STACK', clarification, candidates }),
      review: async () => {
        if (mode === 'unavailable') throw new Error('PRIVATE_PROVIDER_ERROR');
        return mode === 'invalid' ? { safe: 'yes' } : { safe: false };
      },
      onText: async text => { streamed.push(text); },
    });
    assert.ok('clarification' in result);
    assert.deepEqual(result.clarification, clarification);
    assert.deepEqual(result.candidates, candidates);
    assert.equal(streamed.join(''), result.answer);
    assert.doesNotMatch(result.answer, /PRIVATE_/);
    assert.match(result.answer, /选好下面的选项/);
  }
});

test('cancel and budget failures propagate instead of being presented as completed replies', async () => {
  const cancellation = new Error('cancelled'); cancellation.name = 'AbortError';
  const budget = Object.assign(new Error('budget exhausted'), { code: 'AGENT_BUDGET_EXHAUSTED' });
  for (const failure of [cancellation, budget]) {
    await assert.rejects(runScopedTeachingRequest({
      message: '排课', classify: async () => ({ scope: 'allowed', allowedRequests: ['排课'], outsideRequests: [] }),
      invoke: async () => ({ answer: 'pending' }), review: async () => { throw failure; },
      onText: async () => { assert.fail('Control failures must not emit a completed reply'); },
    }), error => error === failure);
  }
});

test('inconsistent domain classification fails closed before any business execution', async () => {
  for (const route of [
    { scope: 'allowed', allowedRequests: [], outsideRequests: [] },
    { scope: 'mixed', allowedRequests: ['排课'], outsideRequests: [] },
    { scope: 'outside', allowedRequests: ['排课'], outsideRequests: ['编程'] },
  ]) {
    assert.equal(domainRouteSchema.safeParse(route).success, false);
    await assert.rejects(runScopedTeachingRequest({
      message: 'input', classify: async () => route,
      invoke: async () => { assert.fail('Invalid routes must not execute'); },
      review: async () => ({ safe: true }),
    }));
  }
});
