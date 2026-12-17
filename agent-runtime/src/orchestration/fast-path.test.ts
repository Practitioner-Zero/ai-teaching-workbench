import assert from 'node:assert/strict';
import test from 'node:test';
import { AIMessage } from '@langchain/core/messages';
import {
  buildSingleTaskHandoff,
  formatMinutesText,
  inferSingleTaskRole,
  isDeterministicallySafeAnswer,
  matchCatalogListFastPath,
  matchGreetingFastPath,
  matchPendingLessonsFastPath,
  matchSummaryFastPath,
} from './fast-path.js';
import { tryDeterministicInitialScheduleFastPath } from '../agent/schedule-fast-path.js';
import { coordinateTeaching, handoffSchema } from './teaching-coordinator.js';
import { createTeachingGraph } from './teaching-graph.js';

test('greeting fast-path matches simple greetings and ignores real requests', () => {
  assert.ok(matchGreetingFastPath('你好'));
  assert.ok(matchGreetingFastPath('Hi!'));
  assert.equal(matchGreetingFastPath('你好，帮我排一节数学课'), undefined);
});

test('summary and pending-lesson fast-paths match pure single queries and skip compound tasks', () => {
  assert.equal(matchSummaryFastPath('帮我查一下本月课时和课酬'), 'THIS_MONTH');
  assert.equal(matchSummaryFastPath('看看这周绩效课酬'), 'THIS_WEEK');
  assert.equal(matchSummaryFastPath('查本月课酬并且明天排一节数学课'), undefined);

  assert.equal(matchPendingLessonsFastPath('查一下今天待记录的课程'), true);
  assert.equal(matchPendingLessonsFastPath('查今天待记录的课并且算本月课酬'), false);
});

test('inferSingleTaskRole classifies colloquial scheduling (including uncreated subjects) and rejects out-of-domain/compound inputs', () => {
  assert.equal(inferSingleTaskRole('我后天要上节化学课'), 'schedule');
  assert.equal(inferSingleTaskRole('后天上午排一节英语课'), 'schedule');
  assert.equal(inferSingleTaskRole('明天我想上一节生物课'), 'schedule');
  assert.equal(inferSingleTaskRole('核对本月义务课时进度'), 'summary');
  assert.equal(inferSingleTaskRole('新增学生王小明'), 'catalog');
  assert.equal(inferSingleTaskRole('请记住口头约定：周五晚上不排课'), 'knowledge');

  // Out-of-domain or mixed -> MUST return undefined so full LLM domain-route runs
  assert.equal(inferSingleTaskRole('帮我写个Java排序算法'), undefined);
  assert.equal(inferSingleTaskRole('我后天要上节化学课，顺便帮我写一段Python代码'), undefined);
  assert.equal(inferSingleTaskRole('明天排一节数学课，顺便算下本月课酬'), undefined);
  assert.equal(inferSingleTaskRole('帮我处理一下'), undefined);
});

test('buildSingleTaskHandoff strictly satisfies handoffSchema and executes end-to-end in coordinateTeaching', async () => {
  const role = inferSingleTaskRole('我后天要上节化学课');
  assert.equal(role, 'schedule');
  const plan = buildSingleTaskHandoff(role!);
  assert.deepEqual(handoffSchema.parse(plan), { assignments: [{ requestIndex: 0, role: 'schedule' }] });

  let executedRole: string | undefined;
  let executedTask: string | undefined;
  const result = await coordinateTeaching({
    requests: ['我后天要上节化学课'],
    signal: new AbortController().signal,
    plan: async () => plan,
    execute: async (task, assignedRole, persistence) => {
      executedRole = assignedRole;
      executedTask = task;
      const model = {
        invoke: async () => new AIMessage('当前科目目录里还没有“化学”，你可以先新增科目或选择已有科目。'),
      };
      return createTeachingGraph(model, [], '', persistence)
        .invoke({ messages: [{ role: 'user', content: task }] });
    },
  });

  assert.equal(executedRole, 'schedule');
  assert.equal(executedTask, '我后天要上节化学课');
  assert.ok(result.messages.length >= 1);
  assert.match(String(result.messages.at(-1)?.content ?? ''), /化学/);
});

test('isDeterministicallySafeAnswer allows clean workbench summaries and rejects code/SQL/UUIDs', () => {
  assert.equal(isDeterministicallySafeAnswer('已为你准备好排课候选，请在下方核对并确认。', true), true);
  assert.equal(isDeterministicallySafeAnswer('```python\nprint(1)\n```', true), false);
  assert.equal(isDeterministicallySafeAnswer('SELECT * FROM lesson_session', true), false);
  assert.equal(isDeterministicallySafeAnswer('课程 ID: 11111111-1111-4111-8111-111111111111', true), false);
  assert.equal(formatMinutesText(90), '1 小时 30 分钟');
  assert.equal(formatMinutesText(60), '1 小时');
  assert.equal(formatMinutesText(45), '45 分钟');
  assert.equal(matchCatalogListFastPath('看看有哪些学生'), 'students');
  assert.equal(matchCatalogListFastPath('查一下科目列表'), 'subjects');
  assert.equal(matchCatalogListFastPath('查一下学生名单顺便算课酬'), undefined);
});

test('tryDeterministicInitialScheduleFastPath handles uncreated subject & partial schedule in 0 LLM calls', async () => {
  const catalog = {
    timezone: 'Asia/Shanghai',
    today: '2026-12-16',
    students: [
      { id: '11111111-1111-4111-8111-111111111111', displayName: '张小明', grade: '高二' },
      { id: '22222222-2222-4222-8222-222222222222', displayName: '李思思', grade: '初三' },
    ],
    subjects: [
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: '高二数学' },
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: '初三英语' },
    ],
  };
  const noopBackend = async () => { throw new Error('should not call backend for incomplete schedule'); };

  const chem = await tryDeterministicInitialScheduleFastPath({
    workspaceId: 'ws-1',
    requestId: 'req-1',
    message: '我后天要上节化学课',
    catalog,
    backendRequest: noopBackend as never,
  });
  assert.ok(chem?.clarification);
  assert.match(chem!.answer, /2026年12月18日/);
  assert.match(chem!.answer, /化学/);
  assert.ok(chem!.clarification!.fields.some((f) => f.source === 'subjects'));
  assert.ok(!chem!.clarification!.fields.some((f) => f.type === 'date'));

  const math = await tryDeterministicInitialScheduleFastPath({
    workspaceId: 'ws-1',
    requestId: 'req-2',
    message: '后天上午排一节数学课',
    catalog,
    backendRequest: noopBackend as never,
  });
  assert.ok(math?.clarification);
  assert.match(math!.answer, /高二数学/);
  assert.ok(!math!.clarification!.fields.some((f) => f.source === 'subjects'));
  assert.ok(math!.clarification!.fields.some((f) => f.source === 'students'));
  assert.ok(math!.clarification!.fields.some((f) => f.type === 'time'));
});
