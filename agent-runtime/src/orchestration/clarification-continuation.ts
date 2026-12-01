import { AIMessage, HumanMessage, mapChatMessagesToStoredMessages } from '@langchain/core/messages';
import { z } from 'zod';
import { graphCheckpointSchema, type GraphCheckpoint } from './teaching-graph.js';
import { coordinatorCheckpointSchema, graphMessages } from './teaching-coordinator.js';
import { domainRouteSchema } from '../domain/domain-policy.js';
import { runtimeBudgetSchema } from '../models/model-runtime.js';
import { clarificationBindingSchema, questionTargetSchema } from '../agent/stream-contract.js';
import { candidateKey, extractToolResults } from './tool-results.js';
import { chooseCancel, chooseCreate, resolveStudentTool } from './schedule-student.js';

// Server-owned state only. The public chat request cannot supply continuation state.
export const continuationSchema = z.object({
  rootRequestId: z.string().uuid(),
  answeredQuestionIds: z.array(z.string().uuid()).max(384),
  questionIds: z.array(z.string().uuid()).max(48),
  bindings: z.array(clarificationBindingSchema).max(48),
  // Server-owned ownership: a question may belong to a task that never carried the tool receipt.
  questionTargets: z.array(questionTargetSchema).max(48).optional(),
  targetTaskIds: z.array(z.string().max(40)).max(20),
  coordinator: coordinatorCheckpointSchema.optional(),
  graph: graphCheckpointSchema.optional(),
  route: domainRouteSchema.optional(), budget: runtimeBudgetSchema.optional(),
}).strict();
export type ClarificationContinuation = z.infer<typeof continuationSchema>;

export function continueClarification(saved: ClarificationContinuation, values: Record<string, string>, createdStudents: ReadonlyMap<string, string> = new Map()) {
  const state = structuredClone(saved);
  const reopen = (graph: GraphCheckpoint, answers: Record<string, Record<string, string>>): GraphCheckpoint => {
    if (graph.phase !== 'done' || graph.pending?.length) throw Object.assign(new Error('Unsafe clarification continuation'), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
    return graphCheckpointSchema.parse({ ...graph, phase: 'reason',
      messages: mapChatMessagesToStoredMessages([...graphMessages(graph), new HumanMessage(JSON.stringify({
        clarificationAnswers: answers, instruction: '补充信息已确认。继续原任务，保留已有候选；只准备尚缺的事项，不要重复创建。',
      }))]),
    });
  };
  const answers: Record<string, Record<string, string>> = {};
  for (const binding of state.bindings) {
    if (!(binding.fieldId in values) || !state.questionIds.includes(binding.questionId)) continue;
    (answers[binding.questionId] ??= {})[binding.sourceFieldId] = values[binding.fieldId];
  }
  if (Object.keys(answers).length !== state.questionIds.length) throw Object.assign(new Error('Incomplete clarification mapping'), { code: 'AGENT_CLARIFICATION_INVALID' });
  const answerFor = (taskId: string | undefined) => {
    if (!taskId) return answers;
    const owned = new Map((state.questionTargets ?? []).filter(target => target.taskId === taskId).map(target => [target.questionId, target.fieldIds]));
    if (!owned.size) return undefined;
    const scoped: Record<string, Record<string, string>> = {};
    const fields = new Map(state.bindings.map(binding => [binding.fieldId, binding.sourceFieldId]));
    const owners = new Map<string, number>();
    for (const target of state.questionTargets ?? []) owners.set(target.questionId, (owners.get(target.questionId) ?? 0) + 1);
    for (const [questionId, fieldIds] of owned) {
      // A tool-issued question carries no field split; use it only when exactly one task owns it.
      const ownedFields = fieldIds?.length ? fieldIds
        : owners.get(questionId) === 1 ? state.bindings.filter(binding => binding.questionId === questionId).map(binding => binding.fieldId) : [];
      for (const fieldId of ownedFields) {
        const sourceFieldId = fields.get(fieldId);
        if (sourceFieldId) (scoped[questionId] ??= {})[sourceFieldId] = values[fieldId];
      }
    }
    return Object.keys(scoped).length ? scoped : undefined;
  };
  if (state.coordinator) {
    const targets = state.coordinator.tasks.filter(task => state.targetTaskIds.includes(task.id));
    if (!targets.length || targets.length !== state.targetTaskIds.length) throw Object.assign(new Error('Clarification task target missing'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
    for (const task of targets) {
      const taskAnswers = answerFor(task.id);
      if (!taskAnswers || !Object.keys(taskAnswers).length) throw Object.assign(new Error('Clarification task state mismatch'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
      if (!task.graph) throw Object.assign(new Error('Clarification task state mismatch'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
      const priorGraph = task.graph;
      const workerMessages = graphMessages(priorGraph);
      const questions = extractToolResults(workerMessages, state.answeredQuestionIds).questions;
      const reopened = reopen(priorGraph, taskAnswers);
      const selectedIds = [...(priorGraph.resolvedStudentIds ?? [])];
      const receipts = { ...reopened.receipts };
      for (const binding of state.bindings) {
        if (!Object.hasOwn(taskAnswers[binding.questionId] ?? {}, binding.sourceFieldId)) continue;
        const resolution = questions.find(question => question.questionId === binding.questionId)?.fields
          .find(field => field.id === binding.sourceFieldId)?.studentResolution;
        if (!resolution) continue;
        if (task.role !== 'schedule') throw Object.assign(new Error('Unexpected student resolution'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
        const choice = values[binding.fieldId];
        if (choice === chooseCancel) {
          task.graph = graphCheckpointSchema.parse({ ...priorGraph, cancelled: true,
            messages: mapChatMessagesToStoredMessages([...workerMessages, new AIMessage('已取消这项排课。')]) });
          break;
        }
        if (resolution.type === 'CHOOSE_STUDENT' && choice === chooseCreate) {
          task.studentPreparation = { name: resolution.name, questionId: binding.questionId };
          task.graph = { ...reopened, resolvedStudentIds: [...new Set(selectedIds)], phase: 'done' };
          break;
        }
        const studentId = z.string().uuid().parse(resolution.type === 'WAIT_FOR_STUDENT' ? createdStudents.get(resolution.candidateId) : choice);
        selectedIds.push(studentId);
        receipts[candidateKey('loop', resolveStudentTool, { name: resolution.name })] = {
          content: JSON.stringify({ kind: 'STUDENT_FOUND', studentId }), failed: false,
        };
      }
      if (task.studentPreparation || task.graph?.cancelled) continue;
      task.status = 'running';
      if (selectedIds.length) delete receipts[candidateKey('loop', 'get_workspace_catalog', {})];
      task.graph = selectedIds.length ? graphCheckpointSchema.parse({ ...reopened, receipts, resolvedStudentIds: [...new Set(selectedIds)],
        messages: mapChatMessagesToStoredMessages([...graphMessages(reopened), new HumanMessage(JSON.stringify({
          resolvedStudentIds: [...new Set(selectedIds)], instruction: '学生身份已由系统核验。将这些学生 ID 用于原排课，再补齐其他缺失信息。',
        }))]) }) : reopened;
    }
  }
  if (state.graph) {
    if (!state.questionIds.length)
      throw Object.assign(new Error('Clarification graph state mismatch'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
    state.graph = reopen(state.graph, answers);
  }
  if (!state.coordinator && !state.graph) throw Object.assign(new Error('Clarification checkpoint missing'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
  return { ...state, answeredQuestionIds: [...new Set([...state.answeredQuestionIds, ...state.questionIds])] };
}
