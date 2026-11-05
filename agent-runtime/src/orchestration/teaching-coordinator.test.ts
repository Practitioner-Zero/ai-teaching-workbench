import assert from 'node:assert/strict';
import test from 'node:test';
import { AIMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { coordinateTeaching, workerCanUse, type CoordinatorCheckpoint } from './teaching-coordinator.js';
import { createTeachingGraph, type GraphCheckpoint } from './teaching-graph.js';

const signal = () => new AbortController().signal;
const requests = ['安排语文课', '查本月课时'];
const assignments = [{ requestIndex: 0, role: 'schedule' }, { requestIndex: 1, role: 'summary' }];

test('handoff rejects missing, duplicate, unknown and malformed assignments before any worker', async () => {
  for (const plan of [{ assignments: assignments.slice(0, 1) }, { assignments: [assignments[0], assignments[0]] },
    { assignments: [assignments[0], { requestIndex: 2, role: 'summary' }] },
    { assignments: [{ requestIndex: 0, role: 'admin' }, assignments[1]] }, {}]) {
    let workers = 0;
    await assert.rejects(coordinateTeaching({ requests, signal: signal(), plan: async () => plan,
      execute: async () => { workers++; return { messages: [] }; } }), { code: 'AGENT_PLAN_INCOMPLETE' });
    assert.equal(workers, 0);
  }
});

test('worker capability boundaries prevent cross-role business operations', () => {
  assert.equal(workerCanUse('schedule', 'create_lesson_candidate'), true);
  assert.equal(workerCanUse('summary', 'create_lesson_candidate'), false);
  assert.equal(workerCanUse('schedule', 'remember_response_style'), false);
  assert.equal(workerCanUse('knowledge', 'get_knowledge_rules'), true);
  assert.equal(workerCanUse('help', 'get_workspace_catalog'), false);
});

test('durable recovery reuses completed worker graphs and resumes only unfinished work', async () => {
  let saved: CoordinatorCheckpoint | undefined;
  let plans = 0;
  const counts = { schedule: 0, summary: 0, tools: 0 };
  let interrupted = false;
  const candidate = tool(async () => { counts.tools++; return '待确认课程'; }, {
    name: 'create_lesson_candidate', description: 'Prepare a candidate', schema: z.object({}),
  });
  const execute: Parameters<typeof coordinateTeaching>[0]['execute'] = async (input, role, persistence) => {
    if (role === 'summary' && !interrupted) { interrupted = true; throw new Error('simulated process stop'); }
    let rounds = 0;
    const model = { invoke: async () => {
      if (role === 'schedule') counts.schedule++; else counts.summary++;
      return role === 'schedule' && ++rounds === 1
        ? new AIMessage({ content: '', tool_calls: [{ name: candidate.name, id: 'candidate', args: {} }] })
        : new AIMessage(role === 'schedule' ? '请确认课程' : '已查询课时');
    } };
    return createTeachingGraph(model, role === 'schedule' ? [candidate] : [], '', persistence)
      .invoke({ messages: persistence.checkpoint ? [] : [{ role: 'user', content: input }] });
  };
  const persistence = { save: async (value: CoordinatorCheckpoint) => { saved = structuredClone(value); } };
  const plan = async () => { plans++; return { assignments }; };
  await assert.rejects(coordinateTeaching({ requests, signal: signal(), plan, execute, persistence }), /process stop/);
  assert.equal(saved?.tasks[0].status, 'done');
  assert.equal(saved?.tasks[1].status, 'running');
  const result = await coordinateTeaching({ requests, signal: signal(), plan, execute,
    persistence: { ...persistence, checkpoint: saved } });
  assert.deepEqual(counts, { schedule: 2, summary: 1, tools: 1 });
  assert.equal(plans, 1);
  assert.equal(saved?.tasks.every(task => task.status === 'done'), true);
  assert.match(String(result.messages.at(-1)?.content), /1\. 安排语文课\n请确认课程\n\n2\. 查本月课时\n已查询课时/);
  await assert.rejects(coordinateTeaching({ requests: ['修改原需求'], signal: signal(), plan, execute,
    persistence: { ...persistence, checkpoint: saved } }), { code: 'AGENT_PLAN_INCOMPLETE' });
});

test('cancellation after a worker does not start the next worker', async () => {
  const controller = new AbortController(); let workers = 0;
  await assert.rejects(coordinateTeaching({ requests, signal: controller.signal, plan: async () => ({ assignments }),
    execute: async (_input, _role, persistence) => {
      workers++;
      const result = await createTeachingGraph({ invoke: async () => new AIMessage('待确认') }, [], '', persistence)
        .invoke({ messages: [] });
      controller.abort(); return result;
    },
  }), { name: 'AbortError' });
  assert.equal(workers, 1);
});

test('checkpoint failure stops before worker side effects and preserves control errors', async () => {
  let workers = 0;
  for (const error of [new Error('disk failed'), Object.assign(new Error('stop'), { code: 'AGENT_BUDGET_EXCEEDED' })]) {
    await assert.rejects(coordinateTeaching({ requests, signal: signal(), plan: async () => ({ assignments }),
      persistence: { save: async () => { throw error; } }, execute: async () => { workers++; return { messages: [] }; },
    }), { code: 'code' in error ? error.code : 'AGENT_CHECKPOINT_UNAVAILABLE' });
  }
  assert.equal(workers, 0);
});

test('shared tool allowance cannot reset when handing work to another worker', async () => {
  let workers = 0;
  await assert.rejects(coordinateTeaching({ requests, signal: signal(), plan: async () => ({ assignments }),
    execute: async (_input, _role, persistence) => {
      workers++;
      const graph: GraphCheckpoint = { version: 1, phase: 'done', messages: [], rounds: 1, calls: 21, receipts: {} };
      await persistence.save(graph);
      return { messages: [] };
    },
  }), { code: 'AGENT_BUDGET_EXCEEDED' });
  assert.equal(workers, 2);
});

test('unknown outcome of non-idempotent tool is never replayed by recovery', async () => {
  let saved: CoordinatorCheckpoint | undefined;
  const preference = tool(async () => { throw new Error('connection lost after write'); }, {
    name: 'remember_response_style', description: 'Save preference', schema: z.object({}),
  });
  const execute: Parameters<typeof coordinateTeaching>[0]['execute'] = async (_input, _role, persistence) =>
    createTeachingGraph({ invoke: async () => new AIMessage({ content: '',
      tool_calls: [{ name: preference.name, id: 'preference', args: {} }] }) }, [preference], '', persistence).invoke({ messages: [] });
  await assert.rejects(coordinateTeaching({ requests: ['记住简短回答'], signal: signal(),
    plan: async () => ({ assignments: [{ requestIndex: 0, role: 'preferences' }] }), execute,
    persistence: { save: async value => { saved = structuredClone(value); } },
  }), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
  assert.ok(saved?.tasks[0].graph?.pending);
  let resumed = 0;
  await assert.rejects(coordinateTeaching({ requests: ['记住简短回答'], signal: signal(), plan: async () => { throw new Error('must not replan'); },
    execute: async () => { resumed++; return { messages: [] }; }, persistence: { checkpoint: saved, save: async () => {} },
  }), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
  assert.equal(resumed, 0);
});
