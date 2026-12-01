import assert from 'node:assert/strict';
import test from 'node:test';
import { HumanMessage, ToolMessage, mapChatMessagesToStoredMessages } from '@langchain/core/messages';
import { continuationSchema, continueClarification } from './clarification-continuation.js';
import { mergeClarifications } from './tool-results.js';
import { graphMessages, type CoordinatorCheckpoint } from './teaching-coordinator.js';
import { graphCheckpointSchema } from './teaching-graph.js';

const q1 = '11111111-1111-4111-8111-111111111111';
const q2 = '22222222-2222-4222-8222-222222222222';
const root = '33333333-3333-4333-8333-333333333333';

const question = (questionId: string, fieldId: string) => ({
  questionId, title: '补完整排课', fields: [{ id: fieldId, label: '科目', type: 'select' as const, required: true,
    source: 'subjects' as const, options: [{ value: 's', label: '语文' }] }],
});

function graphWithQuestion(questionId: string, fieldId: string) {
  const messages = [
    new HumanMessage('安排一节语文课'),
    new ToolMessage({ content: JSON.stringify({ kind: 'CLARIFICATION', question: question(questionId, fieldId) }),
      name: 'request_clarification', tool_call_id: 'call_1', status: 'success' }),
  ];
  return graphCheckpointSchema.parse({ version: 1, phase: 'done', messages: mapChatMessagesToStoredMessages(messages),
    rounds: 1, calls: 1, receipts: {} });
}

function checkpoint(): CoordinatorCheckpoint {
  return { version: 1, requests: ['安排第一节语文课', '安排第二节语文课'], tasks: [
    { id: 'task_1', input: '安排第一节语文课', role: 'schedule', status: 'done', graph: graphWithQuestion(q1, 'lesson_1_subject') },
    { id: 'task_2', input: '安排第二节语文课', role: 'schedule', status: 'done', graph: graphWithQuestion(q2, 'lesson_2_subject') },
  ] };
}

function savedCheckpoint(values: { questionIds?: string[]; bindings?: unknown[]; questionTargets?: unknown[]; targetTaskIds?: string[] } = {}) {
  return continuationSchema.parse({
    rootRequestId: root, answeredQuestionIds: [], questionIds: values.questionIds ?? [q1, q2],
    bindings: values.bindings ?? [
      { fieldId: 'lesson_1_subject', questionId: q1, sourceFieldId: 'lesson_1_subject' },
      { fieldId: 'lesson_2_subject', questionId: q2, sourceFieldId: 'lesson_2_subject' },
    ],
    questionTargets: values.questionTargets ?? [
      { questionId: q1, taskId: 'task_1', fieldIds: ['lesson_1_subject'] },
      { questionId: q2, taskId: 'task_2', fieldIds: ['lesson_2_subject'] },
    ],
    targetTaskIds: values.targetTaskIds ?? ['task_1', 'task_2'],
    coordinator: checkpoint(),
  });
}

test('merged clarification keeps original field bindings for a single question', () => {
  const merged = mergeClarifications([question(q1, 'subject')]);
  assert.equal(merged.clarification?.questionId, q1);
  assert.deepEqual(merged.bindings, [{ fieldId: 'subject', questionId: q1, sourceFieldId: 'subject' }]);
});

test('merged clarification renames fields but preserves their source questions', () => {
  const merged = mergeClarifications([question(q1, 'subject'), question(q2, 'students')]);
  assert.deepEqual(merged.clarification?.fields.map(field => field.id), ['q1_f1', 'q2_f1']);
  assert.deepEqual(merged.bindings, [
    { fieldId: 'q1_f1', questionId: q1, sourceFieldId: 'subject' },
    { fieldId: 'q2_f1', questionId: q2, sourceFieldId: 'students' },
  ]);
});

test('continuation sends each worker only the answers owned by its task', () => {
  const saved = savedCheckpoint();
  const result = continueClarification(saved, { lesson_1_subject: '语文', lesson_2_subject: '数学' });
  const reopened = result.coordinator!.tasks;
  assert.deepEqual(reopened.map(task => task.status), ['running', 'running']);
  const injected = (index: number) => JSON.parse(String(graphMessages(reopened[index].graph!).at(-1)?.content)).clarificationAnswers;
  assert.deepEqual(injected(0), { [q1]: { lesson_1_subject: '语文' } });
  assert.deepEqual(injected(1), { [q2]: { lesson_2_subject: '数学' } });
  assert.equal(reopened[0].graph?.phase, 'reason');
  // The saved checkpoint itself is never mutated.
  assert.equal(saved.coordinator!.tasks[0].status, 'done');
  assert.deepEqual(result.answeredQuestionIds, [q1, q2]);
});

test('continuation reopens only the task that owns the answered question', () => {
  const saved = savedCheckpoint({ questionIds: [q2], bindings: [{ fieldId: 'lesson_2_subject', questionId: q2, sourceFieldId: 'lesson_2_subject' }],
    questionTargets: [{ questionId: q2, taskId: 'task_2', fieldIds: ['lesson_2_subject'] }], targetTaskIds: ['task_2'] });
  const result = continueClarification(saved, { lesson_2_subject: '数学' });
  assert.equal(result.coordinator!.tasks[0].status, 'done');
  assert.equal(result.coordinator!.tasks[0].graph?.phase, 'done');
  assert.equal(result.coordinator!.tasks[1].status, 'running');
  assert.deepEqual(result.answeredQuestionIds, [q2]);
});

test('continuation refuses a target task with no owned answer', () => {
  const saved = savedCheckpoint({ questionIds: [q2],
    bindings: [{ fieldId: 'lesson_2_subject', questionId: q2, sourceFieldId: 'lesson_2_subject' }],
    questionTargets: [{ questionId: q2, taskId: 'task_2', fieldIds: ['lesson_2_subject'] }], targetTaskIds: ['task_1'] });
  assert.throws(() => continueClarification(saved, { lesson_1_subject: '语文', lesson_2_subject: '数学' }),
    { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
});

test('post-hoc questions outside tool receipts can still resume their task', () => {
  // One later clarification covers two schedule tasks; the tool receipt names neither.
  const saved = savedCheckpoint({ questionIds: [q2],
    bindings: [{ fieldId: 'lesson_2_subject', questionId: q2, sourceFieldId: 'lesson_2_subject' }],
    questionTargets: [
      { questionId: q2, taskId: 'task_1', fieldIds: ['lesson_2_subject'] },
      { questionId: q2, taskId: 'task_2', fieldIds: ['lesson_2_subject'] },
    ], targetTaskIds: ['task_1', 'task_2'] });
  const result = continueClarification(saved, { lesson_2_subject: '数学' });
  assert.equal(result.coordinator!.tasks[0].status, 'running');
  assert.equal(result.coordinator!.tasks[1].status, 'running');
});

test('missing answers fail before any task is reopened', () => {
  const saved = savedCheckpoint();
  assert.throws(() => continueClarification(saved, { lesson_1_subject: '语文' }), { code: 'AGENT_CLARIFICATION_INVALID' });
});

test('tool-issued question without field splits resumes its single owning task', () => {
  const saved = savedCheckpoint({ questionIds: [q1],
    bindings: [{ fieldId: 'lesson_1_subject', questionId: q1, sourceFieldId: 'lesson_1_subject' }],
    questionTargets: [{ questionId: q1, taskId: 'task_1' }], targetTaskIds: ['task_1'] });
  const result = continueClarification(saved, { lesson_1_subject: '语文' });
  assert.equal(result.coordinator!.tasks[0].status, 'running');
  assert.equal(result.coordinator!.tasks[1].status, 'done');
  const injected = JSON.parse(String(graphMessages(result.coordinator!.tasks[0].graph!).at(-1)?.content)).clarificationAnswers;
  assert.deepEqual(injected, { [q1]: { lesson_1_subject: '语文' } });
});

test('shared tool question without field splits is not guessed across tasks', () => {
  const saved = savedCheckpoint({ questionIds: [q1],
    bindings: [{ fieldId: 'lesson_1_subject', questionId: q1, sourceFieldId: 'lesson_1_subject' }],
    questionTargets: [{ questionId: q1, taskId: 'task_1' }, { questionId: q1, taskId: 'task_2' }],
    targetTaskIds: ['task_1', 'task_2'] });
  assert.throws(() => continueClarification(saved, { lesson_1_subject: '语文' }), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
});
