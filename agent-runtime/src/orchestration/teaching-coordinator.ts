import { z } from 'zod';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import { canResumeGraph, graphCheckpointSchema, isControlFailure, type GraphPersistence } from './teaching-graph.js';
import { extractToolResults } from './tool-results.js';
import { mapStoredMessagesToChatMessages } from '@langchain/core/messages';

export const taskResultSchema = z.object({
  id: z.string(), label: z.string().max(2000),
  status: z.enum(['NEEDS_INPUT', 'AWAITING_CONFIRMATION', 'RESULT_RETURNED', 'NEEDS_REVIEW']),
  candidateIds: z.array(z.string().uuid()).max(40),
}).strict();
export type TaskResult = z.infer<typeof taskResultSchema>;
export function graphMessages(graph: z.infer<typeof graphCheckpointSchema>) {
  return mapStoredMessagesToChatMessages(graph.messages.map(message => ({ ...message, data: {
    ...message.data, role: message.data.role, name: message.data.name, tool_call_id: message.data.tool_call_id,
  } })));
}
export function coordinatorResults(checkpoint: CoordinatorCheckpoint, answeredQuestionIds: string[] = [], targetTaskIds: string[] = []): TaskResult[] {
  return checkpoint.tasks.map(task => {
    const messages = task.graph ? graphMessages(task.graph) : [];
    const result = extractToolResults(messages, answeredQuestionIds);
    const failed = messages.some(message => message.getType() === 'tool' && 'status' in message && message.status === 'error');
    const evidence = messages.some(message => message.getType() === 'tool' && 'status' in message && message.status === 'success' && message.name !== 'request_clarification');
    return { id: task.id, label: task.input, candidateIds: result.candidates.map(candidate => candidate.id),
      status: result.clarification || targetTaskIds.includes(task.id) ? 'NEEDS_INPUT' : failed || task.status !== 'done' ? 'NEEDS_REVIEW'
        : result.candidates.length ? 'AWAITING_CONFIRMATION' : evidence || task.role === 'help' ? 'RESULT_RETURNED' : 'NEEDS_REVIEW' };
  });
}

export const workerRoleSchema = z.enum(['schedule', 'records', 'catalog', 'knowledge', 'summary', 'preferences', 'help']);
export type WorkerRole = z.infer<typeof workerRoleSchema>;
export const handoffSchema = z.object({ assignments: z.array(z.object({
  requestIndex: z.number().int().min(0).max(19), role: workerRoleSchema,
}).strict()).min(1).max(20) }).strict();
export const coordinatorCheckpointSchema = z.object({ version: z.literal(1),
  requests: z.array(z.string().min(1).max(2000)).min(1).max(20),
  tasks: z.array(z.object({ id: z.string(), input: z.string().min(1).max(2000), role: workerRoleSchema,
    status: z.enum(['pending', 'running', 'done']), graph: graphCheckpointSchema.optional(),
  }).strict()).min(1).max(20),
}).strict().superRefine((value, context) => {
  if (value.tasks.length !== value.requests.length || value.tasks.some((task, i) =>
    task.id !== `task_${i + 1}` || task.input !== value.requests[i] ||
    (task.status === 'done' && task.graph?.phase !== 'done')))
    context.addIssue({ code: 'custom', message: 'Incomplete coordinator coverage' });
});
export type CoordinatorCheckpoint = z.infer<typeof coordinatorCheckpointSchema>;
export type CoordinatorPersistence = { checkpoint?: CoordinatorCheckpoint; save(checkpoint: CoordinatorCheckpoint): Promise<void> };
export function canResumeCoordinator(checkpoint: CoordinatorCheckpoint): boolean {
  return checkpoint.tasks.every(task => !task.graph || canResumeGraph(task.graph));
}
const common = ['request_clarification', 'get_workspace_catalog'];
const capabilities: Record<WorkerRole, string[]> = {
  schedule: [...common, 'get_scheduled_lessons', 'create_lesson_candidate', 'create_lesson_mutation_candidate', 'create_recurring_schedule_candidate'],
  records: [...common, 'get_pending_lessons', 'create_confirmation_candidate'],
  catalog: [...common, 'create_student_candidate', 'update_student_candidate', 'create_subject_candidate', 'update_subject_candidate'],
  knowledge: [...common, 'get_knowledge_rules', 'create_knowledge_rule_candidate'],
  summary: [...common, 'get_teaching_summary'],
  preferences: ['request_clarification', 'remember_response_style', 'forget_response_style'],
  help: ['request_clarification'],
};
export function workerCanUse(role: WorkerRole, tool: string): boolean { return capabilities[role].includes(tool); }

/** Workers share one model runtime, cancellation signal and durable task ledger. */
export async function coordinateTeaching(options: {
  requests: string[]; signal: AbortSignal; persistence?: CoordinatorPersistence;
  plan: () => Promise<unknown>;
  execute: (input: string, role: WorkerRole, persistence: GraphPersistence) => Promise<{ messages: BaseMessage[] }>;
}) {
  const save = async (value: CoordinatorCheckpoint) => {
    try { await options.persistence?.save(coordinatorCheckpointSchema.parse(value)); }
    catch (error) {
      if (isControlFailure(error)) throw error;
      throw Object.assign(new Error('Coordinator checkpoint unavailable'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
    }
  };
  options.signal.throwIfAborted();
  let state = options.persistence?.checkpoint ? coordinatorCheckpointSchema.parse(options.persistence.checkpoint) : undefined;
  if (state && JSON.stringify(state.requests) !== JSON.stringify(options.requests))
    throw Object.assign(new Error('Task plan mismatch'), { code: 'AGENT_PLAN_INCOMPLETE' });
  if (!state) {
    const parsed = handoffSchema.safeParse(await options.plan());
    if (!parsed.success) throw Object.assign(new Error('Invalid task assignment'), { code: 'AGENT_PLAN_INCOMPLETE' });
    const plan = parsed.data;
    if (plan.assignments.length !== options.requests.length ||
      new Set(plan.assignments.map(item => item.requestIndex)).size !== options.requests.length ||
      plan.assignments.some(item => item.requestIndex >= options.requests.length))
      throw Object.assign(new Error('Incomplete task assignment'), { code: 'AGENT_PLAN_INCOMPLETE' });
    state = coordinatorCheckpointSchema.parse({ version: 1, requests: options.requests, tasks: options.requests.map((input, i) => ({
      id: `task_${i + 1}`, input, role: plan.assignments.find(item => item.requestIndex === i)!.role, status: 'pending',
    })) });
    await save(state);
  }
  if (!canResumeCoordinator(state)) throw Object.assign(new Error('Unknown tool outcome'), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
  const messages: BaseMessage[] = [];
  const reports: string[] = [];
  for (let i = 0; i < state.tasks.length; i++) {
    options.signal.throwIfAborted();
    const task = state.tasks[i];
    task.status = task.status === 'done' ? 'done' : 'running';
    await save(state);
    // A completed graph returns its stored messages without invoking the model or tools.
    const result = await options.execute(task.input, task.role, { checkpoint: task.graph, save: async graph => {
      if (state!.tasks.reduce((sum, item, index) => sum + (index === i ? graph.calls : item.graph?.calls ?? 0), 0) > 40)
        throw Object.assign(new Error('Shared tool budget exhausted'), { code: 'AGENT_BUDGET_EXCEEDED' });
      task.graph = graph;
      await save(state!);
    } });
    options.signal.throwIfAborted();
    if (task.graph?.phase !== 'done') throw Object.assign(new Error('Missing completion checkpoint'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
    task.status = 'done';
    await save(state);
    messages.push(...result.messages);
    const last = result.messages.at(-1);
    const text = typeof last?.content === 'string' ? last.content : '';
    const failed = result.messages.some(message => message.getType() === 'tool' && 'status' in message && message.status === 'error');
    reports.push(`${i + 1}. ${task.input}\n${failed ? '这项有一步未完成，请核对下面的结果后重试。\n' : ''}${text}`);
  }
  messages.push(new AIMessage(reports.join('\n\n')));
  return { messages };
}
