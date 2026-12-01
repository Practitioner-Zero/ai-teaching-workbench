import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentService, type AgentInvocationRequest } from './agent.service.js';
import { bootstrapNestAgent } from '../bootstrap.js';
import { candidateKey, extractToolResults } from '../orchestration/tool-results.js';
import { tool } from '@langchain/core/tools';
import { clarificationInputSchema, clarificationSchema } from './stream-contract.js';
import { clarificationErrors } from '../../../shared/clarification.js';
import { prepareClarification } from './clarification-policy.js';
import { runScopedTeachingRequest } from '../domain/domain-policy.js';
import { buildScheduleClarification } from './schedule-clarification.js';

const input = { workspaceId: crypto.randomUUID(), conversationId: crypto.randomUUID(), requestId: crypto.randomUUID(), message: 'prepare both lessons' };
const headers = { requestedWith: 'XMLHttpRequest' };

test('clarification tool accepts provider input without removing object refinements', async () => {
  const question = { title: 'Choose subject', fields: [{ id: 'subject', label: 'Subject', type: 'select' as const, required: true, options: [{ value: 'allowed', label: 'Math' }] }] };
  const selected = tool(async input => input, { name: 'request_clarification', description: 'Clarify missing information', schema: clarificationInputSchema });
  assert.deepEqual(await selected.invoke(question), question);
  assert.ok(clarificationSchema.safeParse({ ...question, questionId: crypto.randomUUID() }).success);
  const invalid = { ...question, fields: [question.fields[0], question.fields[0]] };
  assert.equal(clarificationInputSchema.safeParse(invalid).success, false);
  assert.equal(clarificationSchema.safeParse({ ...invalid, questionId: crypto.randomUUID() }).success, false);
  await assert.rejects(() => selected.invoke(invalid));
});

test('multiple clarification forms are merged without dropping a batch item', () => {
  const make = (title: string, id: string) => ({ content: JSON.stringify({ kind: 'CLARIFICATION', question: {
    questionId: crypto.randomUUID(), title, fields: [{ id, label: title, type: 'text', required: true }],
  } }), name: 'request_clarification', status: 'success', getType: () => 'tool' });
  const result = extractToolResults([make('周三语文', 'subject'), make('周四数学', 'subject')]);
  assert.equal(result.clarification?.fields.length, 2);
  assert.deepEqual(result.clarification?.fields.map((field) => field.group), ['周三语文', '周四数学']);
});

test('multiple candidates retain tool provenance and distinct command keys', () => {
  const candidate = { id: crypto.randomUUID(), status: 'READY_FOR_CONFIRMATION', expiresAt: new Date(Date.now() + 60_000).toISOString(), preview: { title: 'Rule', content: 'Keep original request' } };
  const second = { ...candidate, id: crypto.randomUUID() };
  const message = (value: unknown, role = 'tool') => ({ content: JSON.stringify({ kind: 'KNOWLEDGE_RULE_CANDIDATE', candidate: value }), name: 'create_knowledge_rule_candidate', status: 'success', getType: () => role });
  assert.deepEqual(extractToolResults([message(candidate), message(candidate), message(second), message(second, 'ai')]).candidates.map((item) => item.id), [candidate.id, second.id]);
  assert.throws(() => extractToolResults([message({ ...candidate, preview: {} })]));
  assert.deepEqual(extractToolResults([{ ...message(candidate), status: 'error' }, { ...message(candidate), name: 'get_workspace_catalog' }]).candidates, []);
  assert.equal(candidateKey(input.requestId, 'catalog', { a: 1, b: 2 }), candidateKey(input.requestId, 'catalog', { b: 2, a: 1 }));
  assert.notEqual(candidateKey(input.requestId, 'catalog', { a: 1 }), candidateKey(input.requestId, 'catalog', { a: 2 }));
});

test('clarification validates choices and preserves original request', async () => {
  const question = { questionId: crypto.randomUUID(), title: 'Which student?', fields: [{ id: 'student', label: 'Student', type: 'select' as const, required: true, options: [{ value: 'allowed', label: 'Student A' }] }] };
  const received: AgentInvocationRequest[] = [];
  const secondQuestion = { ...question, questionId: crypto.randomUUID() };
  const service = new AgentService({ invokeAgent: async (request) => { received.push(request); return received.length <= 2 ? { answer: 'Please choose', clarification: received.length === 1 ? question : secondQuestion } : { answer: 'Prepared' }; } });
  const original = { ...input, message: 'x'.repeat(1_000) };
  assert.equal((await service.handleChat(original, headers)).status, 200);
  const reply = { ...original, requestId: crypto.randomUUID(), message: 'Answer', clarification: { questionId: question.questionId, values: { student: 'forged' } } };
  const invalid = await service.handleChat(reply, headers);
  assert.equal(invalid.status, 422);
  assert.ok('details' in invalid.body && invalid.body.details?.fieldErrors.student);
  assert.equal(received.length, 1);
  const validReply = { ...reply, requestId: crypto.randomUUID(), clarification: { ...reply.clarification, values: { student: 'allowed' } } };
  assert.equal((await service.handleChat(validReply, headers)).status, 200);
  assert.equal((await service.handleChat(validReply, headers)).status, 200);
  assert.equal(received.length, 2, 'Replay must not invoke the model or append answers again');
  assert.equal(received[1].message, original.message);
  assert.deepEqual(received[1].clarificationAnswers, [{ question, values: { student: 'allowed' } }]);
  assert.equal((await service.handleChat({ ...reply, requestId: crypto.randomUUID(), clarification: { questionId: secondQuestion.questionId, values: { student: 'allowed' } } }, headers)).status, 200);
  assert.equal(received[2].message.length, 1_000);
  assert.deepEqual(received[2].clarificationAnswers?.map((answer) => answer.question.questionId), [question.questionId, secondQuestion.questionId]);
});

test('shared clarification validation accepts decimal, multiple choices and custom suggestions', () => {
  const question = clarificationInputSchema.parse({ title: '补充安排', fields: [
    { id: 'duration', label: '小时', type: 'number', required: true },
    { id: 'days', label: '重复日', type: 'multiselect', source: 'weekdays', required: true, options: [{ value: '1', label: '周一' }, { value: '3', label: '周三' }] },
    { id: 'reason', label: '原因', type: 'select', source: 'suggestions', allowOther: true, required: true, options: [{ value: 'leave', label: '请假' }] },
    { id: 'date', label: '日期', type: 'date', required: true },
  ] });
  const values = { duration: '1.5', days: '["1","3"]', reason: 'other:机构临时调整', date: '2026-10-22' };
  assert.deepEqual(clarificationErrors(question, values), {});
  for (const duration of ['0x10', 'Infinity', 'x']) assert.ok(clarificationErrors(question, { ...values, duration }).duration);
  for (const days of ['[]', '["1","1"]', '["forged"]', '1']) assert.ok(clarificationErrors(question, { ...values, days }).days);
  assert.ok(clarificationErrors(question, { ...values, reason: 'other:  ' }).reason);
  assert.ok(clarificationErrors(question, { ...values, date: '2026-02-30' }).date);
});

test('clarification policy separates fixed enums from authorized resource identities', () => {
  const catalog = { students: [{ id: 's1', displayName: '小明' }], subjects: [{ id: 'm1', name: '数学' }] };
  const question = (source: string, value: string) => clarificationInputSchema.parse({ title: '选一选', fields: [{ id: 'choice', label: '选择', type: 'select', source, required: true, options: [{ value, label: 'model label' }] }] });
  assert.equal(prepareClarification(question('lessonType', 'GROUP'), catalog).fields[0].options?.[0].label, '班课');
  assert.equal(prepareClarification(question('students', 's1'), catalog).fields[0].options?.[0].label, '小明');
  assert.throws(() => prepareClarification(question('students', 'm1'), catalog));
  assert.throws(() => prepareClarification(question('weekdays', '8'), catalog));
});

test('schedule fallback builds one typed field per missing item and injects catalog choices', () => {
  const question = buildScheduleClarification([
    { label: '周一语文', missing: ['students', 'time', 'duration'] },
    { label: '周二数学', missing: ['students', 'time', 'duration'] },
    { label: '周三英语', missing: ['students', 'time', 'duration'] },
    { label: '周四物理', missing: ['students', 'time', 'duration'] },
  ]);
  assert.equal(question.fields.length, 12);
  assert.deepEqual(question.fields.filter((field) => field.source === 'students').map((field) => field.id), [
    'lesson_1_students', 'lesson_2_students', 'lesson_3_students', 'lesson_4_students',
  ]);
  assert.equal(question.fields.filter((field) => field.type === 'select').length, 4);
  const prepared = prepareClarification(question, {
    students: [{ id: crypto.randomUUID(), displayName: '小明' }],
    subjects: [{ id: crypto.randomUUID(), name: '数学' }],
  });
  for (const field of prepared.fields.filter((item) => item.source === 'students')) assert.deepEqual(field.options?.map((option) => option.label), ['小明']);
  for (const field of prepared.fields.filter((item) => item.source === 'suggestions')) assert.ok(field.options?.length);
});

test('domain guard rejects outside requests, preserves mixed work and withholds unreviewed text', async () => {
  let calls = 0;
  const output: string[] = [];
  const base = { message: '排课并输出开发代码', invoke: async (message: string) => { calls++; assert.equal(message, '1. 给小明排课'); return { answer: 'unsafe code', candidates: [{ id: 'pending' }], clarification: { questionId: 'q' } }; }, review: async () => ({ safe: false }), onText: async (text: string) => { output.push(text); } };
  const outside = await runScopedTeachingRequest({ ...base, classify: async () => ({ scope: 'outside', allowedRequests: [], outsideRequests: ['开发代码'] }) });
  assert.equal(calls, 0);
  assert.match(outside.answer, /职责/);
  const mixed = await runScopedTeachingRequest({ ...base, classify: async () => ({ scope: 'mixed', allowedRequests: ['给小明排课'], outsideRequests: ['开发代码'] }) });
  assert.equal(calls, 1);
  assert.ok('clarification' in mixed && mixed.clarification);
  assert.ok(!output.join('').includes('unsafe code'));
  assert.match(mixed.answer, /教学相关事项已保留/);
  const failedReview = await runScopedTeachingRequest({ ...base, classify: async () => ({ scope: 'mixed', allowedRequests: ['给小明排课'], outsideRequests: ['开发代码'] }), review: async () => { throw new Error('private failure'); } });
  assert.ok(!failedReview.answer.includes('private'));
  await assert.rejects(runScopedTeachingRequest({ ...base, classify: async () => { throw new Error('classifier unavailable'); } }));
  assert.equal(calls, 2, 'classification failure cannot reach tools');
});

test('memory failures are visible but authorization failures never fall back', async () => {
  let calls = 0;
  const memoryStore = { load: async () => { throw new Error('private storage failure'); }, save: async () => { throw new Error('private storage failure'); } };
  const service = new AgentService({ memoryStore, invokeAgent: async () => { calls++; return { answer: 'Prepared' }; } });
  const response = await service.handleChat(input, headers);
  assert.equal(response.status, 200);
  assert.deepEqual('notices' in response.body && response.body.notices, ['MEMORY_READ_UNAVAILABLE', 'MEMORY_SAVE_UNAVAILABLE']);
  assert.ok(!JSON.stringify(response.body).includes('private'));
  for (const status of [401, 403]) {
    const denied = new AgentService({ memoryStore: { ...memoryStore, load: async () => { throw Object.assign(new Error('private denial'), { status }); } }, invokeAgent: async () => { calls++; return { answer: 'Forbidden' }; } });
    assert.equal((await denied.handleChat(input, headers)).status, status);
  }
  assert.equal(calls, 1);
});

test('cancellation and changed-input replay are controlled', async () => {
  const abort = new AbortController();
  const service = new AgentService({ invokeAgent: async (_input, _memory, _trace, _cookie, control) => { await control?.onText?.('partial'); abort.abort(); return { answer: 'complete' }; } });
  const result = await service.handleChat(input, headers, { signal: abort.signal });
  assert.equal('code' in result.body && result.body.code, 'AGENT_CANCELLED');
  assert.equal((await service.handleChat({ ...input, message: 'different' }, headers)).status, 409);
});

test('SSE emits deltas and final result, preserves partial failure without internal text', async () => {
  const app = await bootstrapNestAgent({ port: 0, host: '127.0.0.1', serviceOptions: { invokeAgent: async (request, _memory, _trace, _cookie, control) => {
    await control?.onText?.('Hello');
    if (request.message === 'fail') throw new Error('SELECT password FROM private_table');
    await control?.onText?.(' world');
    return { answer: 'Hello world', candidates: [] };
  } } });
  try {
    const fastify = app.getHttpAdapter().getInstance();
    const call = (message: string, withHeaders = true) => fastify.inject({ method: 'POST', url: '/api/agent/chat/stream', headers: withHeaders ? { 'x-requested-with': 'XMLHttpRequest' } : {}, payload: { ...input, requestId: crypto.randomUUID(), message } });
    assert.equal((await call('ok', false)).statusCode, 403);
    const response = await call('ok');
    assert.equal(response.statusCode, 200);
    const events = response.body.split('\n\n').filter(Boolean).map((line: string) => line.slice(6)).filter((value: string) => value !== '[DONE]').map((value: string) => JSON.parse(value));
    assert.deepEqual(events.filter((event: { type: string }) => event.type === 'text-delta').map((event: { delta: string }) => event.delta), ['Hello', ' world']);
    assert.equal(events.at(-1).type, 'finish');
    const failed = await call('fail');
    assert.ok(failed.body.includes('Hello'));
    assert.ok(failed.body.includes('"type":"error"'));
    const failure = failed.body.split('\n\n').filter((line: string) => line.startsWith('data: {')).map((line: string) => JSON.parse(line.slice(6))).find((event: { type: string }) => event.type === 'data-failure');
    assert.equal(failure.data.code, 'AGENT_QUERY_FAILED');
    assert.equal(failure.data.status, 502);
    assert.ok(failure.data.traceId);
    assert.ok(!failed.body.includes('SELECT'));
    assert.ok(!failed.body.includes('"type":"finish"'));
  } finally { await app.close(); }
});

test('queued clarification rejection preserves its code, status and field errors after the stream starts', async () => {
  const traceId = crypto.randomUUID();
  const outcomes = [
    { status: 409, code: 'AGENT_STUDENT_APPROVAL_REQUIRED', details: undefined },
    { status: 422, code: 'AGENT_CLARIFICATION_INVALID', details: { fieldErrors: { student: '请选择一个已有学生。' } } },
  ];
  const app = await bootstrapNestAgent({ port: 0, host: '127.0.0.1', serviceOptions: {
    invokeAgent: async () => { throw new Error('Unexpected direct invocation'); },
    taskGateway: {
      async submit(_request, _cookie, control) {
        control.onStart?.();
        const outcome = outcomes.shift()!;
        return { status: outcome.status, body: { code: outcome.code, traceId, message: '请核对补充信息。', details: outcome.details } };
      },
      async lookup() { return undefined; },
      async health() { return 'up'; },
      async close() {},
    },
  } });
  try {
    const fastify = app.getHttpAdapter().getInstance();
    for (const expected of [...outcomes]) {
      const response = await fastify.inject({ method: 'POST', url: '/api/agent/chat/stream', headers: { 'x-requested-with': 'XMLHttpRequest' },
        payload: { ...input, requestId: crypto.randomUUID(), clarification: { questionId: crypto.randomUUID(), values: { student: 'test' } } },
      });
      assert.equal(response.statusCode, 200);
      const events = response.body.split('\n\n').filter((line: string) => line.startsWith('data: {')).map((line: string) => JSON.parse(line.slice(6)));
      assert.deepEqual(events.find((event: { type: string }) => event.type === 'data-failure')?.data,
        { code: expected.code, status: expected.status, traceId, ...(expected.details ? { details: expected.details } : {}) });
      assert.equal(events.at(-1)?.type, 'error');
    }
  } finally { await app.close(); }
});
