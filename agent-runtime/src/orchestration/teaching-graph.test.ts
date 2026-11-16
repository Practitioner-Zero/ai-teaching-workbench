import assert from 'node:assert/strict';
import test from 'node:test';
import { AIMessage, AIMessageChunk, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatGenerationChunk } from '@langchain/core/outputs';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { createTeachingGraph, canResumeGraph, type GraphCheckpoint } from './teaching-graph.js';
import { continuationSchema, continueClarification } from './clarification-continuation.js';
import { extractToolResults } from './tool-results.js';

const call = (name: string, id: string) => ({ name, id, args: {} });

test('streamed tool rounds reach a selection form and resume into a confirmation candidate', async () => {
  const questionId = '11111111-1111-4111-8111-111111111111';
  const subjectId = '22222222-2222-4222-8222-222222222222';
  const studentId = '33333333-3333-4333-8333-333333333333';
  const candidateId = '44444444-4444-4444-8444-444444444444';
  const question = { questionId, title: 'Choose a subject', fields: [{
    id: 'subject', label: 'Subject', type: 'select', required: true, source: 'subjects',
    options: [{ value: subjectId, label: 'Math' }],
  }] };
  let saved: GraphCheckpoint | undefined;
  let rounds = 0; let catalogCalls = 0; let candidateCalls = 0;
  const catalog = tool(async () => { catalogCalls++; return JSON.stringify({ subjects: question.fields[0].options }); },
    { name: 'get_workspace_catalog', description: 'catalog fixture', schema: z.object({}) });
  const clarify = tool(async () => JSON.stringify({ kind: 'CLARIFICATION', question }),
    { name: 'request_clarification', description: 'clarification fixture', schema: z.object({}) });
  const prepare = tool(async ({ subject }) => {
    assert.equal(subject, subjectId); candidateCalls++;
    return JSON.stringify({ kind: 'LESSON_CANDIDATE', candidate: { id: candidateId,
      status: 'READY_FOR_CONFIRMATION', expiresAt: '2030-01-01T00:00:00Z', preview: {
        subject: { id: subjectId, name: 'Math' }, lessonType: 'ONE_TO_ONE',
        participants: [{ id: studentId, displayName: 'Fixture student' }],
        plannedStartAt: '2029-12-01T10:00:00+08:00', plannedDurationMinutes: 60,
      } } });
  }, { name: 'create_lesson_candidate', description: 'candidate fixture', schema: z.object({ subject: z.string() }) });
  class StreamingModel extends BaseChatModel {
    _llmType() { return 'streamed-clarification-fixture'; }
    async _generate(): Promise<never> { throw new Error('Expected framework streaming'); }
    async *_streamResponseChunks(messages: BaseMessage[], _options: this['ParsedCallOptions'], manager?: CallbackManagerForLLMRun) {
      rounds++;
      if (rounds === 2) assert.equal(messages.at(-1)?.name, catalog.name);
      if (rounds === 3) assert.equal(messages.at(-1)?.name, clarify.name);
      if (rounds === 4) {
        const answers = JSON.parse(String(messages.at(-1)?.content));
        assert.deepEqual(answers.clarificationAnswers, { [questionId]: { subject: subjectId } });
        assert.ok(messages.some(message => message.content === 'Arrange a lesson; ask me which subject'));
      }
      const name = rounds === 1 ? catalog.name : rounds === 2 ? clarify.name : rounds === 4 ? prepare.name : undefined;
      const message = name ? new AIMessageChunk({ content: '', id: `round-${rounds}`, tool_call_chunks: [{
        name, id: `call-${rounds}`, args: JSON.stringify(rounds === 4 ? { subject: subjectId } : {}),
        index: 0, type: 'tool_call_chunk',
      }] }) : new AIMessageChunk({ content: rounds === 3 ? 'Choose a subject to continue' : 'Ready for your confirmation', id: `round-${rounds}` });
      const chunk = new ChatGenerationChunk({ text: typeof message.content === 'string' ? message.content : '', message });
      yield chunk;
      await manager?.handleLLMNewToken(chunk.text, undefined, undefined, undefined, undefined, { chunk });
    }
  }
  const model = new StreamingModel({});
  const tools = [catalog, clarify, prepare];
  const save = async (checkpoint: GraphCheckpoint) => { saved = structuredClone(checkpoint); };
  const first = await createTeachingGraph(model, tools, 'Fixture policy', { save }).stream(
    { messages: [{ role: 'user', content: 'Arrange a lesson; ask me which subject' }] }, { streamMode: ['messages', 'values'] });
  for await (const _event of first) { /* Consume the actual LangGraph streaming path. */ }
  assert.ok(saved);
  assert.equal(saved.phase, 'done');
  const readMessages = () => saved!.messages.map(message => ({ ...message, getType: () => message.type,
    content: message.data.content, name: message.data.name, status: message.data.status as string | undefined }));
  const result = extractToolResults(readMessages());
  assert.equal(result.clarification?.fields[0].type, 'select');
  assert.deepEqual(result.clarification?.fields[0].options, question.fields[0].options);
  assert.equal(result.candidates.length, 0);
  const continuation = continueClarification(continuationSchema.parse({
    rootRequestId: candidateId, answeredQuestionIds: [], questionIds: result.questionIds,
    bindings: result.clarificationBindings, targetTaskIds: [], graph: saved,
  }), { subject: subjectId });
  const second = await createTeachingGraph(model, tools, 'Fixture policy', { checkpoint: continuation.graph, save })
    .stream({ messages: [] }, { streamMode: ['messages', 'values'] });
  for await (const _event of second) { /* Resume without replaying completed work. */ }
  const completed = extractToolResults(readMessages(), continuation.answeredQuestionIds);
  assert.equal(completed.clarification, undefined);
  assert.equal(completed.candidates[0]?.id, candidateId);
  assert.equal(completed.candidates[0]?.status, 'READY_FOR_CONFIRMATION');
  assert.equal(saved.phase, 'done');
  assert.equal(catalogCalls, 1); assert.equal(candidateCalls, 1); assert.equal(rounds, 5);
});
test('durable graph skips receipted tools and resumes a completed graph without the model', async () => {
  let saved: GraphCheckpoint | undefined; let executions = 0; let rounds = 0;
  const selected = tool(async () => { executions++; return 'prepared'; }, { name: 'create_lesson_candidate', description: 'prepare', schema: z.object({}) });
  const model = { invoke: async () => ++rounds === 1 ? new AIMessage({ content: '', tool_calls: [call(selected.name, 'a')] }) : new AIMessage('Done') };
  await assert.rejects(createTeachingGraph(model, [selected], '', { save: async checkpoint => {
    saved = structuredClone(checkpoint);
    if (checkpoint.phase === 'tools' && Object.keys(checkpoint.receipts).length) throw new Error('Simulated lost acknowledgement');
  } }).invoke({ messages: [{ role: 'user', content: 'Arrange' }] }));
  assert.ok(saved); assert.equal(executions, 1);
  await createTeachingGraph(model, [selected], '', { checkpoint: saved, save: async checkpoint => { saved = structuredClone(checkpoint); } }).invoke({ messages: [] });
  assert.equal(executions, 1); assert.equal(rounds, 2); assert.equal(saved.phase, 'done');
  await createTeachingGraph({ invoke: async () => { throw new Error('Must not call model'); } }, [], '', { checkpoint: saved, save: async () => {} }).invoke({ messages: [] });
});

test('pending nonreplayable tool is blocked and saving progress precedes side effects', async () => {
  let saved: GraphCheckpoint | undefined; let calls = 0;
  const selected = tool(async () => { calls++; throw new Error('Connection lost'); }, { name: 'remember_preference', description: 'write', schema: z.object({}) });
  const model = { invoke: async () => new AIMessage({ content: '', tool_calls: [call(selected.name, 'a')] }) };
  await assert.rejects(createTeachingGraph(model, [selected], '', { save: async checkpoint => { saved = structuredClone(checkpoint); } }).invoke({ messages: [] }), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
  assert.ok(saved); assert.equal(canResumeGraph(saved), false); assert.equal(calls, 1);
  await assert.rejects(createTeachingGraph(model, [selected], '', { checkpoint: saved, save: async () => {} }).invoke({ messages: [] }), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
  assert.equal(calls, 1);
  await assert.rejects(createTeachingGraph(model, [selected], '', { save: async () => { throw new Error('Storage unavailable'); } }).invoke({ messages: [] }));
  assert.equal(calls, 1);
});
test('graph isolates failed operations, keeps other results and deduplicates calls', async () => {
  let successCalls = 0;
  let round = 0;
  const ok = tool(async () => { successCalls++; return JSON.stringify({ prepared: true }); }, { name: 'prepare', description: 'prepare', schema: z.object({}) });
  const fail = tool(async () => { throw new Error('SELECT secret FROM private'); }, { name: 'fail', description: 'fail', schema: z.object({}) });
  const model = { invoke: async () => ++round === 1 ? new AIMessage({ content: '', tool_calls: [call('fail', 'a'), call('prepare', 'b')] }) : round === 2 ? new AIMessage({ content: '', tool_calls: [call('prepare', 'c')] }) : new AIMessage('One prepared; one failed') };
  const result = await createTeachingGraph(model, [ok, fail], 'test').invoke({ messages: [{ role: 'user', content: 'both' }] });
  const receipts = result.messages.filter((item) => ToolMessage.isInstance(item));
  assert.equal(receipts.length, 3);
  assert.equal(receipts[0].status, 'error');
  assert.ok(!String(receipts[0].content).includes('SELECT'));
  assert.equal(successCalls, 1);
  assert.equal(result.rounds, 3);
});

test('graph streams visible deltas before the final state is available', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  class StreamingModel extends BaseChatModel {
    _llmType() { return 'isolated-stream-fixture'; }
    async _generate(): Promise<never> { throw new Error('Non-streaming path must not run'); }
    async *_streamResponseChunks(_messages: BaseMessage[], _options: this['ParsedCallOptions'], manager?: CallbackManagerForLLMRun) {
      const firstChunk = new ChatGenerationChunk({ text: 'First', message: new AIMessageChunk({ content: 'First', id: 'reply' }) });
      yield firstChunk;
      await manager?.handleLLMNewToken('First', undefined, undefined, undefined, undefined, { chunk: firstChunk });
      await gate;
      const secondChunk = new ChatGenerationChunk({ text: ' second', message: new AIMessageChunk({ content: ' second', id: 'reply' }) });
      yield secondChunk;
      await manager?.handleLLMNewToken(' second', undefined, undefined, undefined, undefined, { chunk: secondChunk });
    }
  }
  const stream = await createTeachingGraph(new StreamingModel({}), [], 'test').stream({ messages: [{ role: 'user', content: 'stream' }] }, { streamMode: ['messages', 'values'] });
  let text = '';
  let complete = false;
  let firstObserved!: () => void;
  const first = new Promise<void>((resolve) => { firstObserved = resolve; });
  const collecting = (async () => {
    for await (const [mode, value] of stream) {
      if (mode === 'messages') {
        text += value[0].content;
        firstObserved();
      }
    }
    complete = true;
  })();
  try {
    await Promise.race([first, new Promise((_, reject) => setTimeout(() => reject(new Error('No incremental output')), 2000))]);
    assert.equal(text, 'First');
    assert.equal(complete, false);
  } finally { release(); await collecting; }
  assert.equal(text, 'First second');
});

test('reasoning and tool budgets terminate repeated plans', async () => {
  let rounds = 0;
  const looping = { invoke: async () => { rounds++; return new AIMessage({ content: '', tool_calls: [call('missing', String(rounds))] }); } };
  await assert.rejects(createTeachingGraph(looping, [], '').invoke({ messages: [] }, { recursionLimit: 30 }), (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AGENT_BUDGET_EXCEEDED');
  assert.equal(rounds, 10);
  const many = { invoke: async () => new AIMessage({ content: '', tool_calls: Array.from({ length: 41 }, (_, i) => call('missing', String(i))) }) };
  await assert.rejects(createTeachingGraph(many, [], '').invoke({ messages: [] }), (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AGENT_BUDGET_EXCEEDED');
});
test('truncated calls, authorization loss and cancellation fail closed', async () => {
  let calls = 0;
  const safe = tool(async () => { calls++; return 'ok'; }, { name: 'prepare', description: 'prepare', schema: z.object({}) });
  const truncated = { invoke: async () => new AIMessage({ content: '', tool_calls: [call('prepare', 'a')], response_metadata: { finish_reason: 'length' } }) };
  await assert.rejects(createTeachingGraph(truncated, [safe], '').invoke({ messages: [] }));
  assert.equal(calls, 0);
  const denied = tool(async () => { throw Object.assign(new Error('denied'), { status: 403 }); }, { name: 'denied', description: 'denied', schema: z.object({}) });
  await assert.rejects(createTeachingGraph({ invoke: async () => new AIMessage({ content: '', tool_calls: [call('denied', 'a')] }) }, [denied], '').invoke({ messages: [] }));
  await assert.rejects(createTeachingGraph(truncated, [safe], '').invoke({ messages: [] }, { signal: AbortSignal.abort() }));
});

test('reported token budget persists across recovery and blocks tool effects', async () => {
  let saved: GraphCheckpoint | undefined; let executions = 0; let modelCalls = 0;
  const selected = tool(async () => { executions++; return 'prepared'; }, { name: 'create_lesson_candidate', description: 'prepare', schema: z.object({}) });
  const model = { invoke: async () => { modelCalls++; return new AIMessage({ content: '', tool_calls: [call(selected.name, 'a')],
    usage_metadata: { input_tokens: 119999, output_tokens: 1, total_tokens: 120000 } }); } };
  await assert.rejects(createTeachingGraph(model, [selected], '', { save: async checkpoint => { saved = structuredClone(checkpoint); } })
    .invoke({ messages: [] }), { code: 'AGENT_BUDGET_EXCEEDED' });
  assert.ok(saved); assert.equal(saved.tokens, 120000); assert.equal(executions, 0);
  await assert.rejects(createTeachingGraph(model, [selected], '', { checkpoint: saved, save: async () => {} })
    .invoke({ messages: [] }), { code: 'AGENT_BUDGET_EXCEEDED' });
  assert.equal(modelCalls, 1); assert.equal(executions, 0);
});
