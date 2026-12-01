import assert from 'node:assert/strict';
import test from 'node:test';
import { AIMessage, mapChatMessagesToStoredMessages } from '@langchain/core/messages';
import { AgentService, type AgentChatRequest, type AgentChatResponse, type AgentInvocationRequest } from '../agent/agent.service.js';
import { type AgentRunStore, type DurableResult, type RunClaim, createHttpRunStore, parseDurableResult } from './run-store.js';
import { candidateKey } from '../orchestration/tool-results.js';
import { compactConversationMemory } from '../context/memory-compaction.js';
import { createModelRuntime } from '../models/model-runtime.js';
import { coordinateTeaching } from '../orchestration/teaching-coordinator.js';
import { extractToolResults } from '../orchestration/tool-results.js';
import { continueAfterApproval, requireResolvedParticipants, resolveStudent, resolveStudentTool } from '../orchestration/schedule-student.js';
import { createTeachingGraph } from '../orchestration/teaching-graph.js';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const conversationId = '22222222-2222-4222-8222-222222222222';
const questionId = '33333333-3333-4333-8333-333333333333';
const headers = { requestedWith: 'XMLHttpRequest' };
const serviceToken = 'a'.repeat(64); // Synthetic test-only credential.
const input = (message = 'Arrange a lesson') => ({ workspaceId, conversationId, requestId: crypto.randomUUID(), message });
const identityOf = ({ workspaceId, conversationId, requestId }: AgentChatRequest) => ({ workspaceId, conversationId, requestId });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
async function runState(service: AgentService, identity: ReturnType<typeof identityOf>, cancel = false) {
  const snapshot = await service.handleRun(identity, headers, cancel);
  assert.equal(snapshot.status, 200);
  assert.ok('state' in snapshot.body);
  return snapshot.body.state;
}

// In-memory fixture simulates persistence shared by two independent runtime instances.
function fixture() {
  const rows = new Map<string, RunClaim>();
  const latest = new Map<string, DurableResult>();
  const key = (request: Pick<AgentChatRequest, 'workspaceId' | 'requestId'>) => `${request.workspaceId}:${request.requestId}`;
  const store: AgentRunStore = {
    async checkpoint(request, owner, version, checkpoint) {
      const row = rows.get(key(request))!;
      assert.equal(row.ownerToken, owner); assert.equal(row.checkpointVersion ?? 0, version);
      row.checkpointJson = JSON.stringify(checkpoint); row.checkpointVersion = version + 1;
      return row;
    },
    async resume(workspace, conversation, id) {
      const row = rows.get(`${workspace}:${id}`)!;
      assert.equal(row.conversationId, conversation); assert.equal(row.state, 'RUNNING');
      assert.ok(Date.parse(row.leaseUntil) <= Date.now());
      row.ownerToken = crypto.randomUUID(); row.claimed = true; row.leaseUntil = new Date(Date.now() + 120000).toISOString();
      return row;
    },
    async claim(request) {
      const existing = rows.get(key(request));
      if (existing) return { ...existing, claimed: false };
      const row: RunClaim = { requestId: request.requestId, conversationId: request.conversationId, ownerToken: crypto.randomUUID(), state: 'RUNNING', resultJson: null, claimed: true, leaseUntil: new Date(Date.now() + 120000).toISOString() };
      rows.set(key(request), row); return row;
    },
    async complete(request, owner, result) {
      const row = rows.get(key(request))!;
      assert.equal(row.ownerToken, owner);
      assert.equal(row.state, 'RUNNING');
      row.state = 'COMPLETED'; row.resultJson = JSON.stringify(result); latest.set(`${request.workspaceId}:${request.conversationId}`, result);
    },
    async fail(request, owner, termination = 'FAILED') {
      const row = rows.get(key(request))!;
      assert.equal(row.ownerToken, owner);
      assert.equal(row.state, 'RUNNING');
      row.state = 'FAILED'; row.resultJson = JSON.stringify({ version: 1, termination });
    },
    async get(workspace, conversation, id) { const row = rows.get(`${workspace}:${id}`); return row?.conversationId === conversation ? row : undefined; },
    async latest(workspace, conversation) { return latest.get(`${workspace}:${conversation}`); },
  };
  return { store, rows };
}

test('unknown student waits for durable approval and resumes the same schedule after restart', async () => {
  const { store } = fixture();
  const source = '明天下午两点给测试学生排一小时数学一对一，再查一下本月课时';
  const requests = ['给测试学生排一对一数学', '查本月课时'];
  const candidateId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const lessonId = crypto.randomUUID();
  const subjectId = crypto.randomUUID();
  const unrelatedId = crypto.randomUUID();
  const prepared: string[] = [];
  const invoked: string[] = [];
  let catalogResolutions = 0;
  let approved = false;
  const makeService = () => new AgentService({ runStore: store,
    readCreatedStudent: async (workspace, candidate) => {
      assert.equal(workspace, workspaceId);
      assert.equal(candidate, candidateId);
      return approved ? studentId : undefined;
    },
    invokeAgent: async (request, _memory, _trace, _cookie, control) => {
      assert.equal(request.message, source);
      const result = await coordinateTeaching({ requests, signal: new AbortController().signal,
        persistence: control!.coordinatorPersistence,
        plan: async () => ({ assignments: [{ requestIndex: 0, role: 'schedule' }, { requestIndex: 1, role: 'summary' }] }),
        prepareStudent: async (student) => {
          prepared.push(student.name);
          return { id: candidateId, status: 'READY_FOR_CONFIRMATION', expiresAt: '2030-01-01T00:00:00Z',
            preview: { type: 'CREATE_STUDENT', entityLabel: '学生', afterDisplay: student.name, afterStatus: 'ACTIVE' } };
        },
        execute: async (task, role, persistence) => {
          invoked.push(role);
          const resolve = tool(({ name }) => {
            catalogResolutions++;
            return JSON.stringify(resolveStudent(name, []));
          }, { name: resolveStudentTool, description: 'Fixture student lookup', schema: z.object({ name: z.string() }) });
          const schedule = tool(({ participants }) => {
            requireResolvedParticipants(participants, persistence.checkpoint?.resolvedStudentIds ?? []);
            return JSON.stringify({ kind: 'LESSON_CANDIDATE', candidate: { id: lessonId, status: 'READY_FOR_CONFIRMATION',
              expiresAt: '2030-01-01T00:00:00Z', preview: { subject: { id: subjectId, name: '数学' }, lessonType: 'ONE_TO_ONE',
                participants: [{ id: studentId, displayName: '测试学生' }], plannedStartAt: '2029-01-01T14:00:00+08:00', plannedDurationMinutes: 60 } } });
          }, { name: 'create_lesson_candidate', description: 'Fixture lesson', schema: z.object({ participants: z.array(z.string()) }) });
          const graph = createTeachingGraph({ invoke: async messages => {
            if (role === 'summary') return new AIMessage('本月课时查询结果');
            const last = messages.at(-1);
            if (!persistence.checkpoint || last?.getType() === 'human') return new AIMessage({ content: '',
              tool_calls: [{ name: resolve.name, id: persistence.checkpoint ? 'resolve-again' : 'resolve-student', args: { name: '测试学生' } }] });
            if (last?.name === schedule.name) return new AIMessage('排课已准备，请确认');
            assert.deepEqual(persistence.checkpoint.resolvedStudentIds, [studentId]);
            assert.deepEqual(JSON.parse(String(last?.content)), { kind: 'STUDENT_FOUND', studentId });
            assert.throws(() => requireResolvedParticipants([unrelatedId], persistence.checkpoint!.resolvedStudentIds!));
            return new AIMessage({ content: '', tool_calls: [{ name: schedule.name, id: 'prepare-lesson', args: { participants: [studentId] } }] });
          } }, [resolve, schedule], '', persistence);
          return graph.invoke({ messages: persistence.checkpoint ? [] : [{ role: 'user', content: task }] });
        },
      });
      const extracted = extractToolResults(result.messages, request.answeredQuestionIds);
      await control!.preparationPersistence?.save({ clarification: extracted.clarification,
        bindings: extracted.clarificationBindings, questionIds: extracted.questionIds,
        questionTargets: extracted.questionIds.map(id => ({ taskId: 'task_1', questionId: id })),
        targetTaskIds: extracted.questionIds.length ? ['task_1'] : [],
      });
      return { answer: String(result.messages.at(-1)?.content), clarification: extracted.clarification, candidates: extracted.candidates };
    },
  });
  const initial = await makeService().handleChat(input(source), headers);
  assert.equal(initial.status, 200);
  assert.equal((initial.body as AgentChatResponse).clarification?.fields[0].studentResolution?.type, 'CHOOSE_STUDENT');
  assert.equal((initial.body as AgentChatResponse).candidates?.length, 0);
  assert.equal((await makeService().handleChat(input('不明确的补充'), headers)).status, 422);

  const askToCreate = await makeService().handleChat(input('新增该学生'), headers);
  assert.equal(askToCreate.status, 200);
  const waiting = askToCreate.body as AgentChatResponse;
  assert.deepEqual(waiting.candidates?.map(candidate => candidate.id), [candidateId]);
  assert.ok(waiting.clarification);
  const reply = () => ({ ...input('继续原来的排课'), clarification: {
    questionId: waiting.clarification!.questionId, values: { student_approval: continueAfterApproval },
  } });
  const early = await makeService().handleChat(reply(), headers);
  assert.equal(early.status, 409);
  assert.ok('code' in early.body && early.body.code === 'AGENT_STUDENT_APPROVAL_REQUIRED');
  assert.deepEqual(invoked, ['schedule', 'summary']);

  approved = true;
  const resume = reply();
  const completed = await makeService().handleChat(resume, headers);
  assert.equal(completed.status, 200);
  assert.deepEqual(await makeService().handleChat(resume, headers).then(result => result.body), JSON.parse(JSON.stringify(completed.body)));
  const result = completed.body as AgentChatResponse;
  const lesson = result.candidates?.find(candidate => candidate.kind === 'LESSON');
  assert.deepEqual(lesson?.preview.participants.map(participant => participant.id), [studentId]);
  assert.equal(lesson?.status, 'READY_FOR_CONFIRMATION');
  assert.match(result.answer, /本月课时查询结果/);
  assert.equal(result.clarification, undefined);
  assert.deepEqual(prepared, ['测试学生']);
  assert.deepEqual(invoked, ['schedule', 'summary', 'schedule']);
  assert.equal(catalogResolutions, 1);
});

test('durable replay survives a runtime restart without another model invocation', async () => {
  const { store } = fixture(); let calls = 0;
  const knowledgeSources = [{ ruleId: questionId, title: 'Leave policy', content: 'Approved leave requires review.',
    updatedAt: '2026-11-03T00:00:00Z', retrievedAt: '2026-11-03T01:00:00Z' }];
  const invokeAgent = async () => { calls++; return { answer: 'Prepared', knowledgeSources }; };
  const request = input();
  const first = await new AgentService({ runStore: store, invokeAgent }).handleChat(request, headers);
  const second = await new AgentService({ runStore: store, invokeAgent }).handleChat(request, headers);
  assert.equal(first.status, 200); assert.deepEqual(second.body, first.body); assert.equal(calls, 1);
  assert.deepEqual((second.body as AgentChatResponse).knowledgeSources, knowledgeSources);
});

test('resume after a lost completion preserves final result and replaces memory without appending again', async () => {
  const { store, rows } = fixture(); const request = input(); let calls = 0;
  const complete = store.complete; let failOnce = true;
  store.complete = async (...args) => {
    if (failOnce) { failOnce = false; throw new Error('Lost completion acknowledgement'); }
    return complete(...args);
  };
  const question = { questionId, title: 'Time?', fields: [{ id: 'time', label: 'Time', type: 'time' as const, required: true }] };
  const writes: unknown[] = [];
  const memoryStore = {
    load: async () => ({ summary: 'Earlier', recentTurns: [{ role: 'user' as const, content: 'Earlier question' }], preferences: [] }),
    save: async (_workspace: string, _conversation: string, memory: unknown) => { writes.push(structuredClone(memory)); },
  };
  const invokeAgent = async () => { calls++; return { answer: 'Choose time', clarification: question }; };
  assert.equal((await new AgentService({ runStore: store, memoryStore, invokeAgent }).handleChat(request, headers)).status, 502);
  const row = rows.get(workspaceId + ':' + request.requestId)!;
  const saved = JSON.parse(row.checkpointJson!);
  assert.equal(row.state, 'RUNNING'); assert.ok(saved.final);
  row.leaseUntil = new Date(0).toISOString();
  const restarted = new AgentService({ runStore: store, memoryStore, invokeAgent });
  const snapshot = await restarted.handleRun(identityOf(request), headers);
  assert.ok('resumable' in snapshot.body && snapshot.body.resumable);
  const result = await restarted.handleResume(identityOf(request), headers);
  assert.equal(result.status, 200); assert.deepEqual(result.body, saved.final.response);
  assert.equal(calls, 1); assert.equal(writes.length, 2); assert.deepEqual(writes[1], writes[0]);
  assert.equal(row.state, 'COMPLETED');
  assert.deepEqual(parseDurableResult(row.resultJson!).pending, saved.final.pending);
});

test('recovery freezes the original context and compacts memory without reloading changed history', async () => {
  const { store, rows } = fixture();
  const request = input('Check this month');
  const originalMemory = { summary: 'Earlier summary',
    recentTurns: Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: 'Turn ' + i })),
    preferences: [{ key: 'response-style', value: 'brief' }] };
  let loads = 0; let calls = 0;
  const writes: typeof originalMemory[] = [];
  const memoryStore = {
    load: async () => { loads++; return structuredClone(originalMemory); },
    save: async (_workspace: string, _conversation: string, memory: typeof originalMemory) => { writes.push(structuredClone(memory)); },
  };
  const checkpoint = store.checkpoint;
  let interrupted = false;
  store.checkpoint = async (...args) => {
    const saved = await checkpoint(...args);
    if (args[3].context && !interrupted) { interrupted = true; throw new Error('Lost context acknowledgement'); }
    return saved;
  };
  const invokeAgent = async (_input: AgentInvocationRequest, memory: typeof originalMemory) => {
    calls++; assert.deepEqual(memory, originalMemory); return { answer: 'This month is ready' };
  };
  assert.equal((await new AgentService({ runStore: store, memoryStore, invokeAgent }).handleChat(request, headers)).status, 502);
  assert.equal(calls, 0);
  rows.get(workspaceId + ':' + request.requestId)!.leaseUntil = new Date(0).toISOString();
  const restarted = new AgentService({ runStore: store, memoryStore: { ...memoryStore,
    load: async () => { throw new Error('Recovery must not load a different context'); } }, invokeAgent,
    compactMemory: (memory, turns) => compactConversationMemory(memory, turns, async source => {
      assert.equal(source.previousSummary, 'Earlier summary');
      assert.deepEqual(source.turns.map(turn => turn.content), ['Turn 0', 'Turn 1', 'Turn 2', 'Turn 3']);
      return { summary: { topics: ['Earlier discussion'], unresolved: ['Time still needs confirmation'] } };
    }) });
  assert.equal((await restarted.handleResume(identityOf(request), headers)).status, 200);
  assert.equal(loads, 1); assert.equal(calls, 1); assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].preferences, originalMemory.preferences);
  assert.equal(writes[0].recentTurns.length, 6);
  assert.equal(writes[0].recentTurns[0].content, 'Turn 4');
  assert.equal(writes[0].recentTurns.at(-1)?.content, 'This month is ready');
  assert.deepEqual(JSON.parse(writes[0].summary).summary, { topics: ['Earlier discussion'], unresolved: ['Time still needs confirmation'] });
  assert.ok(writes[0].summary.length <= 2000);
});

test('resume retains the complete original demand and all clarification answers', async () => {
  const { store, rows } = fixture();
  const question = { questionId, title: 'Time?', fields: [{ id: 'time', label: 'Time', type: 'time' as const, required: true }] };
  const original = input('Arrange a lesson and check this month');
  await new AgentService({ runStore: store, invokeAgent: async () => ({ answer: 'Choose time', clarification: question }) }).handleChat(original, headers);
  const request = { ...input('Selected'), clarification: { questionId, values: { time: '19:00' } } };
  const checkpoint = store.checkpoint; let failOnce = true;
  store.checkpoint = async (...args) => {
    const result = await checkpoint(...args);
    if (failOnce) { failOnce = false; throw new Error('Simulated runtime interruption after checkpoint'); }
    return result;
  };
  let calls = 0;
  const invokeAgent = async (value: AgentInvocationRequest) => {
    calls++; assert.equal(value.message, original.message);
    assert.deepEqual(value.clarificationAnswers, [{ question, values: { time: '19:00' } }]);
    return { answer: 'Both requirements considered' };
  };
  assert.equal((await new AgentService({ runStore: store, invokeAgent }).handleChat(request, headers)).status, 502);
  assert.equal(calls, 0);
  rows.get(workspaceId + ':' + request.requestId)!.leaseUntil = new Date(0).toISOString();
  const result = await new AgentService({ runStore: store, invokeAgent }).handleResume(identityOf(request), headers);
  assert.equal(result.status, 200); assert.equal(calls, 1);
});

test('summary failure preserves business results, reports memory unavailability and never saves incomplete memory', async () => {
  const { store } = fixture(); let calls = 0; let writes = 0;
  const service = new AgentService({ runStore: store,
    memoryStore: { load: async () => ({ summary: '', recentTurns: [], preferences: [] }), save: async () => { writes++; } },
    invokeAgent: async () => { calls++; return { answer: 'All requested operations prepared' }; },
    compactMemory: async () => { throw new Error('PRIVATE_PROVIDER_ERROR'); } });
  const request = input();
  const result = await service.handleChat(request, headers);
  assert.equal(result.status, 200);
  assert.equal((result.body as AgentChatResponse).answer, 'All requested operations prepared');
  assert.deepEqual((result.body as AgentChatResponse).notices, ['MEMORY_SAVE_UNAVAILABLE']);
  assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE_/);
  assert.deepEqual((await service.handleChat(request, headers)).body, result.body);
  assert.equal(calls, 1); assert.equal(writes, 0);
});

test('interruption after freezing business results resumes without rerunning business steps or resetting summary budget', async () => {
  const { store, rows } = fixture(); const request = input();
  let calls = 0; let summaries = 0; let writes = 0;
  const options = { runStore: store,
    memoryStore: { load: async () => ({ summary: '', recentTurns: [], preferences: [] }), save: async () => { writes++; } },
    invokeAgent: async () => { calls++; return { answer: 'Prepared once' }; },
    compactMemory: async (memory: Parameters<typeof compactConversationMemory>[0], turns: Parameters<typeof compactConversationMemory>[1],
      _input: AgentChatRequest, _trace: string, control: import('../agent/stream-contract.js').InvocationControl) => {
      const runtime = createModelRuntime({ traceId: 't', workspaceId, requestId: request.requestId, model: 'fixture',
        signal: control.signal!, log: () => {}, persistence: control.budgetPersistence });
      return runtime.invoke('summary', async () => {
        summaries++;
        if (summaries === 1) throw Object.assign(new Error('Simulated checkpoint interruption'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
        assert.equal(control.budgetPersistence?.checkpoint?.attempts, 1);
        return compactConversationMemory(memory, turns);
      });
    } };
  assert.equal((await new AgentService(options).handleChat(request, headers)).status, 502);
  const row = rows.get(workspaceId + ':' + request.requestId)!;
  const saved = JSON.parse(row.checkpointJson!);
  assert.ok(saved.final); assert.equal(saved.budget.attempts, 1); assert.equal(writes, 0);
  row.leaseUntil = new Date(0).toISOString();
  const result = await new AgentService(options).handleResume(identityOf(request), headers);
  assert.equal(result.status, 200); assert.equal(calls, 1); assert.equal(summaries, 2); assert.equal(writes, 1);
  assert.equal(JSON.parse(row.checkpointJson!).budget.attempts, 2);
});

test('summary cancellation retains a recoverable business result and durable budget', async () => {
  const { store, rows } = fixture(); const request = input(); const entered = deferred(); const release = deferred();
  let calls = 0; let summaries = 0;
  const options = { runStore: store, invokeAgent: async () => { calls++; return { answer: 'Prepared' }; },
    compactMemory: async (memory: Parameters<typeof compactConversationMemory>[0], turns: Parameters<typeof compactConversationMemory>[1],
      _input: AgentChatRequest, _trace: string, control: import('../agent/stream-contract.js').InvocationControl) => {
      const runtime = createModelRuntime({ traceId: 't', workspaceId, requestId: request.requestId, model: 'fixture',
        signal: control.signal!, log: () => {}, persistence: control.budgetPersistence });
      return runtime.invoke('summary', async () => {
        if (++summaries === 1) { entered.resolve(); await release.promise; control.signal!.throwIfAborted(); }
        return compactConversationMemory(memory, turns);
      });
    } };
  const first = new AgentService(options); const pending = first.handleChat(request, headers);
  await entered.promise;
  try { assert.equal(await runState(first, identityOf(request), true), 'STOPPING'); }
  finally { release.resolve(); }
  assert.equal((await pending).status, 502);
  const row = rows.get(workspaceId + ':' + request.requestId)!;
  assert.equal(row.state, 'RUNNING'); assert.equal(JSON.parse(row.checkpointJson!).budget.attempts, 1);
  row.leaseUntil = new Date(0).toISOString();
  const result = await new AgentService(options).handleResume(identityOf(request), headers);
  assert.equal(result.status, 200); assert.equal(calls, 1); assert.equal(summaries, 2);
  assert.equal(JSON.parse(row.checkpointJson!).budget.attempts, 2);
});

test('frozen compacted memory is reused after lost completion without another summary', async () => {
  const { store, rows } = fixture(); const request = input(); let summaries = 0; let calls = 0;
  const complete = store.complete; let fail = true;
  store.complete = async (...args) => { if (fail) { fail = false; throw new Error('Lost completion'); } return complete(...args); };
  const options = { runStore: store, invokeAgent: async () => { calls++; return { answer: 'Prepared' }; },
    compactMemory: async (memory: Parameters<typeof compactConversationMemory>[0], turns: Parameters<typeof compactConversationMemory>[1]) => {
      summaries++; return compactConversationMemory(memory, turns);
    } };
  assert.equal((await new AgentService(options).handleChat(request, headers)).status, 502);
  rows.get(workspaceId + ':' + request.requestId)!.leaseUntil = new Date(0).toISOString();
  assert.equal((await new AgentService(options).handleResume(identityOf(request), headers)).status, 200);
  assert.equal(summaries, 1); assert.equal(calls, 1);
});

test('memory authorization and service identity failures cannot be disguised as optional memory notices', async () => {
  for (const stage of ['load', 'summary', 'save'] as const) {
    for (const [status, code, expected] of [[401, 'UNAUTHENTICATED', 401], [403, 'WORKSPACE_FORBIDDEN', 403],
      [503, 'AGENT_SERVICE_UNAVAILABLE', 503], [403, 'AGENT_SERVICE_FORBIDDEN', 503]] as const) {
      const { store } = fixture();
      const fail = () => { throw Object.assign(new Error('PRIVATE_IDENTITY'), { status, code }); };
      const result = await new AgentService({ runStore: store, invokeAgent: async () => ({ answer: 'Prepared' }),
        memoryStore: { load: async () => stage === 'load' ? fail() : ({ summary: '', recentTurns: [], preferences: [] }),
          save: async () => { if (stage === 'save') fail(); } },
        compactMemory: async (memory, turns) => stage === 'summary' ? fail() : compactConversationMemory(memory, turns),
      }).handleChat(input(), headers);
      assert.equal(result.status, expected, stage + ':' + code);
      assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE_IDENTITY|MEMORY_SAVE_UNAVAILABLE/);
    }
  }
});

test('resume authorization and CSRF precede storage and preserve internal versus user errors', async () => {
  for (const [status, code, expected] of [[401, 'UNAUTHENTICATED', 401], [403, 'WORKSPACE_FORBIDDEN', 403], [403, 'AGENT_SERVICE_FORBIDDEN', 503]] as const) {
    const { store } = fixture(); let reads = 0; let resumes = 0;
    store.get = async () => { reads++; throw Object.assign(new Error('Private diagnostic'), { status, code }); };
    store.resume = async () => { resumes++; throw new Error('Unexpected reclaim'); };
    const service = new AgentService({ runStore: store, invokeAgent: async () => ({ answer: 'Unexpected' }) });
    assert.equal((await service.handleResume(identityOf(input()), {})).status, 403);
    assert.equal(reads, 0);
    const result = await service.handleResume(identityOf(input()), headers);
    assert.equal(result.status, expected); assert.equal(resumes, 0);
    assert.doesNotMatch(JSON.stringify(result.body), /Private diagnostic|AGENT_SERVICE_FORBIDDEN/);
    const denied = new AgentService({ runStore: store, authorizeWorkspace: async () => { throw Object.assign(new Error('Denied'), { status: 403 }); }, invokeAgent: async () => ({ answer: 'Unexpected' }) });
    assert.equal((await denied.handleResume(identityOf(input()), headers)).status, 403);
    assert.equal(reads, 1);
  }
});

test('an uncertain nonreplayable tool blocks recovery before reclaiming ownership', async () => {
  const { store, rows } = fixture(); const request = input(); await store.claim(request);
  const row = rows.get(workspaceId + ':' + request.requestId)!; let resumes = 0;
  const owner = row.ownerToken;
  row.leaseUntil = new Date(0).toISOString();
  row.checkpointVersion = 1;
  row.checkpointJson = JSON.stringify({ version: 1, input: request, graph: {
    version: 1, phase: 'tools', rounds: 1, calls: 1, receipts: {},
    messages: mapChatMessagesToStoredMessages([new AIMessage({ content: '', tool_calls: [{ name: 'remember_preference', id: 'a', args: {} }] })]),
    pending: candidateKey('loop', 'remember_preference', {}),
  } });
  store.resume = async () => { resumes++; throw new Error('Unexpected reclaim'); };
  const service = new AgentService({ runStore: store, invokeAgent: async () => { throw new Error('Unexpected model call'); } });
  const snapshot = await service.handleRun(identityOf(request), headers);
  assert.ok('resumable' in snapshot.body && !snapshot.body.resumable);
  const result = await service.handleResume(identityOf(request), headers);
  assert.equal(result.status, 409);
  assert.ok('code' in result.body && result.body.code === 'AGENT_TOOL_OUTCOME_UNKNOWN');
  assert.equal(resumes, 0); assert.equal(row.ownerToken, owner);
});

test('status and cancellation recover completed results without invoking or exposing internal data', async () => {
  const { store } = fixture(); let calls = 0; const request = input();
  const service = new AgentService({ runStore: store, invokeAgent: async () => { calls++; return { answer: 'Prepared' }; } });
  const completed = await service.handleChat(request, headers);
  for (const cancel of [false, true]) {
    const snapshot = await service.handleRun(identityOf(request), headers, cancel);
    assert.equal(snapshot.status, 200);
    assert.deepEqual(snapshot.body, { requestId: request.requestId, conversationId, state: 'COMPLETED', response: completed.body });
    assert.doesNotMatch(JSON.stringify(snapshot.body), /ownerToken|inputJson|resultJson|leaseUntil/);
  }
  assert.equal(calls, 1);
});

test('cancellation stays STOPPING until an invocation that ignores abort actually exits', async () => {
  const { store } = fixture(); const entered = deferred(); const release = deferred();
  let signal: AbortSignal | undefined; const request = input();
  const service = new AgentService({ runStore: store, invokeAgent: async (_input, _memory, _trace, _cookie, control) => {
    signal = control?.signal; entered.resolve(); await release.promise; return { answer: 'Too late' };
  } });
  const pending = service.handleChat(request, headers); await entered.promise;
  try {
    assert.equal(await runState(service, identityOf(request)), 'RUNNING');
    assert.equal(await runState(service, identityOf(request), true), 'STOPPING');
    assert.equal(signal?.aborted, true);
    assert.equal(await runState(service, identityOf(request)), 'STOPPING');
  } finally { release.resolve(); }
  assert.equal((await pending).status, 502);
  assert.equal(await runState(service, identityOf(request)), 'CANCELLED');
});

test('failure to persist cancellation remains uncertain instead of claiming cancellation', async () => {
  const { store, rows } = fixture(); const entered = deferred(); const release = deferred();
  store.fail = async () => { throw new Error('Private persistence failure'); };
  const request = input();
  const service = new AgentService({ runStore: store, invokeAgent: async () => { entered.resolve(); await release.promise; return { answer: 'Too late' }; } });
  const pending = service.handleChat(request, headers); await entered.promise;
  await service.handleRun(identityOf(request), headers, true);
  release.resolve(); await pending;
  assert.equal(await runState(service, identityOf(request), true), 'UNKNOWN');
  rows.get(workspaceId + ':' + request.requestId)!.leaseUntil = new Date(0).toISOString();
  assert.equal(await runState(service, identityOf(request)), 'UNKNOWN');
});

test('CSRF, validation and workspace authorization precede reads and cancellation', async () => {
  const { store } = fixture(); let reads = 0;
  store.get = async () => { reads++; return undefined; };
  const service = new AgentService({ runStore: store, authorizeWorkspace: async () => { throw Object.assign(new Error('Private'), { status: 403 }); }, invokeAgent: async () => ({ answer: 'Unexpected' }) });
  for (const cancel of [false, true]) {
    assert.equal((await service.handleRun(identityOf(input()), {}, cancel)).status, 403);
    assert.equal((await service.handleRun({}, headers, cancel)).status, 400);
    assert.equal((await service.handleRun(identityOf(input()), headers, cancel)).status, 403);
  }
  assert.equal(reads, 0);
});

test('cancellation cannot reach an active request from another workspace or conversation', async () => {
  const { store } = fixture(); const entered = deferred(); const release = deferred();
  let signal: AbortSignal | undefined; const request = input();
  const service = new AgentService({ runStore: store, invokeAgent: async (_input, _memory, _trace, _cookie, control) => {
    signal = control?.signal; entered.resolve(); await release.promise; return { answer: 'Prepared' };
  } });
  const pending = service.handleChat(request, headers); await entered.promise;
  try {
    for (const identity of [{ ...identityOf(request), workspaceId: crypto.randomUUID() }, { ...identityOf(request), conversationId: crypto.randomUUID() }]) {
      assert.equal(await runState(service, identity, true), 'NOT_FOUND');
      assert.equal(signal?.aborted, false);
    }
  } finally { release.resolve(); }
  assert.equal((await pending).status, 200);
});

test('remote leases, old failure markers and corrupt results never trigger execution', async () => {
  const { store, rows } = fixture(); const request = input(); await store.claim(request);
  const row = rows.get(workspaceId + ':' + request.requestId)!; let calls = 0;
  const service = new AgentService({ runStore: store, invokeAgent: async () => { calls++; return { answer: 'Unexpected' }; } });
  assert.equal(await runState(service, identityOf(request)), 'RUNNING');
  assert.equal(await runState(service, identityOf(request), true), 'UNKNOWN');
  row.leaseUntil = new Date(0).toISOString();
  assert.equal(await runState(service, identityOf(request)), 'UNKNOWN');
  row.state = 'FAILED'; row.resultJson = JSON.stringify({ version: 1 });
  assert.equal(await runState(service, identityOf(request)), 'FAILED');
  row.state = 'COMPLETED';
  for (const value of [null, JSON.stringify({ private: 'SQL secret' }), 'invalid JSON']) {
    row.resultJson = value;
    const result = await service.handleRun(identityOf(request), headers);
    assert.equal(result.status, 503);
    assert.doesNotMatch(JSON.stringify(result.body), /SQL|secret|private|SyntaxError/);
  }
  assert.equal(calls, 0);
});

test('HTTP run reads validate schema and request and conversation identity', async () => {
  const request = input();
  const row = { requestId: request.requestId, conversationId, ownerToken: crypto.randomUUID(), state: 'RUNNING', resultJson: null, claimed: false, leaseUntil: new Date().toISOString() };
  for (const value of [undefined, {}, { run: {} }, { run: { ...row, requestId: crypto.randomUUID() } }, { run: { ...row, conversationId: crypto.randomUUID() } }]) {
    const store = createHttpRunStore(async <T>() => value as T, serviceToken);
    await assert.rejects(store.get(workspaceId, conversationId, request.requestId));
  }
  const empty = createHttpRunStore(async <T>() => ({ run: null }) as T, serviceToken);
  assert.equal(await empty.get(workspaceId, conversationId, request.requestId), undefined);
});

test('clarification survives restart and preserves the original complete request', async () => {
  const { store } = fixture();
  const question = { questionId, title: 'Time?', fields: [{ id: 'time', label: 'Time', type: 'time' as const, required: true }] };
  const original = input('Arrange a lesson and check this month');
  const first = new AgentService({ runStore: store, invokeAgent: async () => ({ answer: 'Choose time', clarification: question }) });
  assert.equal((await first.handleChat(original, headers)).status, 200);
  const restarted = new AgentService({ runStore: store, invokeAgent: async (request) => {
    assert.equal(request.message, original.message);
    assert.equal(request.clarificationAnswers?.[0].values.time, '19:00');
    return { answer: 'Both requirements considered' };
  } });
  const resumed = await restarted.handleChat({ ...input('Selected'), clarification: { questionId, values: { time: '19:00' } } }, headers);
  assert.equal(resumed.status, 200);
  const expired = await restarted.handleChat({ ...input('Again'), clarification: { questionId, values: { time: '19:00' } } }, headers);
  assert.equal(expired.status, 409);
});

test('uncertain or failed runs never trigger automatic execution again', async () => {
  const { store } = fixture(); const request = input(); let calls = 0;
  const claimed = await store.claim(request);
  const service = new AgentService({ runStore: store, invokeAgent: async () => { calls++; return { answer: 'Unexpected' }; } });
  const result = await service.handleChat(request, headers);
  assert.equal(result.status, 409); assert.equal(calls, 0);
  await store.fail(request, claimed.ownerToken);
  assert.equal((await service.handleChat(request, headers)).status, 409);
});

test('persistence failure fails closed and authorization precedes checkpoint access', async () => {
  const { store } = fixture(); let accesses = 0; let calls = 0;
  store.claim = async () => { accesses++; throw new Error('SQL secret'); };
  const denied = new AgentService({ runStore: store, authorizeWorkspace: async () => { throw Object.assign(new Error(), { status: 403 }); }, invokeAgent: async () => ({ answer: 'Unexpected' }) });
  assert.equal((await denied.handleChat(input(), headers)).status, 403); assert.equal(accesses, 0);
  const service = new AgentService({ runStore: store, invokeAgent: async () => { calls++; return { answer: 'Unexpected' }; } });
  const response = await service.handleChat(input(), headers);
  assert.equal(response.status, 503); assert.equal(calls, 0); assert.ok(!JSON.stringify(response.body).includes('SQL'));
});

test('HTTP adapter validates checkpoint identity and represents an empty conversation explicitly', async () => {
  const store = createHttpRunStore(async <T>() => ({ run: null }) as T, serviceToken);
  assert.equal(await store.latest(workspaceId, conversationId), undefined);
  const invalid = createHttpRunStore(async <T>() => ({ run: { requestId: crypto.randomUUID(), conversationId: crypto.randomUUID(), ownerToken: crypto.randomUUID(), state: 'COMPLETED', resultJson: '{}', claimed: false, leaseUntil: new Date().toISOString() } }) as T, serviceToken);
  await assert.rejects(invalid.latest(workspaceId, conversationId));
});

test('internal identity failures are unavailable, not a user permission failure', async () => {
  for (const stage of ['claim', 'complete'] as const) {
    for (const [status, code] of [[403, 'AGENT_SERVICE_FORBIDDEN'], [503, 'AGENT_SERVICE_UNAVAILABLE']] as const) {
      const { store } = fixture();
      let calls = 0;
      store[stage] = async () => { throw Object.assign(new Error('Internal diagnostic must stay private'), { status, code }); };
      const service = new AgentService({ runStore: store, invokeAgent: async () => { calls++; return { answer: 'Prepared' }; } });
      const result = await service.handleChat(input(), headers);
      assert.equal(result.status, 503);
      assert.equal((result.body as { code: string }).code, 'AGENT_RECOVERY_UNAVAILABLE');
      assert.equal(calls, stage === 'claim' ? 0 : 1);
      assert.ok(!JSON.stringify(result.body).includes('Internal diagnostic'));
      assert.ok(!JSON.stringify(result.body).includes(code));
    }
  }
});

test('checkpoint user authorization failures retain their original meaning', async () => {
  for (const [status, code] of [[401, 'UNAUTHENTICATED'], [403, 'WORKSPACE_FORBIDDEN']] as const) {
    const { store } = fixture();
    let calls = 0;
    store.claim = async () => { throw Object.assign(new Error('Private'), { status, code }); };
    const service = new AgentService({ runStore: store, invokeAgent: async () => { calls++; return { answer: 'Unexpected' }; } });
    const result = await service.handleChat(input(), headers);
    assert.equal(result.status, status);
    assert.equal((result.body as { code: string }).code, code);
    assert.equal(calls, 0);
  }
});

test('checkpoint requests carry service identity outside the body and forbid redirects', async () => {
  const calls: Array<{ path: string; init: RequestInit }> = [];
  const request = input();
  const ownerToken = crypto.randomUUID();
  const result: DurableResult = { version: 1, response: { answer: 'Prepared', mode: 'QUERY_OR_CANDIDATE', traceId: crypto.randomUUID() } };
  const store = createHttpRunStore(async <T>(path: string, init: RequestInit = {}) => {
    calls.push({ path, init });
    return (path.endsWith('/claim') ? { requestId: request.requestId, conversationId, ownerToken, state: 'RUNNING', resultJson: null, claimed: true, leaseUntil: new Date().toISOString() } : { run: null }) as T;
  }, serviceToken);
  await store.claim(request);
  await store.complete(request, ownerToken, result);
  await store.fail(request, ownerToken);
  await store.latest(workspaceId, conversationId);
  await store.get(workspaceId, conversationId, request.requestId);
  assert.equal(calls.length, 5);
  assert.equal(calls[4].path, `/api/workspaces/${workspaceId}/agent/runs/conversations/${conversationId}/${request.requestId}`);
  for (const { path, init } of calls) {
    assert.equal(new Headers(init.headers).get('X-Agent-Service-Token'), serviceToken);
    assert.equal(init.redirect, 'error');
    assert.ok(!path.includes(serviceToken));
    assert.ok(!String(init.body).includes(serviceToken));
  }
});

test('missing or malformed service credentials fail before any checkpoint call', () => {
  let calls = 0;
  for (const token of ['', 'short', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'a'.repeat(64) + '\n']) {
    assert.throws(() => createHttpRunStore(async <T>() => { calls++; return undefined as T; }, token));
  }
  assert.equal(calls, 0);
});

test('replay validates complete candidate and clarification contracts instead of trusting stored JSON', () => {
  const response = { answer: 'Prepared', mode: 'QUERY_OR_CANDIDATE', traceId: crypto.randomUUID() };
  assert.equal(parseDurableResult(JSON.stringify({ version: 1, response })).response.answer, 'Prepared');
  const source = { ruleId: questionId, title: 'Leave policy', content: 'Approved leave requires review.',
    updatedAt: '2026-11-03T00:00:00Z', retrievedAt: '2026-11-03T01:00:00Z' };
  assert.deepEqual(parseDurableResult(JSON.stringify({ version: 1, response: { ...response, knowledgeSources: [source] } })).response.knowledgeSources, [source]);
  assert.throws(() => parseDurableResult(JSON.stringify({ version: 1, response: { ...response, knowledgeSources: [{ ...source, ruleId: 'invalid' }] } })));
  assert.throws(() => parseDurableResult(JSON.stringify({ version: 1, response: { ...response, candidates: [{ kind: 'LESSON', id: crypto.randomUUID() }] } })));
  assert.throws(() => parseDurableResult(JSON.stringify({ version: 1, response: { ...response, html: '<script>bad()</script>' } })));
  const question = { questionId, title: 'Time?', fields: [{ id: 'time', label: 'Time', type: 'time', required: true }] };
  assert.throws(() => parseDurableResult(JSON.stringify({ version: 1, response, pending: { question, originalMessage: 'Arrange', answers: [], expiresAt: Date.now() + 1000 } })));
  assert.throws(() => parseDurableResult(JSON.stringify({ version: 1, response: { ...response, clarification: question }, pending: { question, originalMessage: 'Arrange', answers: [{ question, values: { time: 'unknown' } }], expiresAt: Date.now() + 1000 } })));
});
