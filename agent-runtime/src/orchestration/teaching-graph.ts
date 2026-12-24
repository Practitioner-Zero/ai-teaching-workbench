import { AIMessage, ToolMessage, mapChatMessagesToStoredMessages, mapStoredMessagesToChatMessages, type BaseMessage } from '@langchain/core/messages';
import { z } from 'zod';
import type { RunnableConfig } from '@langchain/core/runnables';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { Annotation, END, MessagesAnnotation, START, StateGraph } from '@langchain/langgraph';
import { candidateKey } from './tool-results.js';
import { businessFailureMessage } from '../domain/user-errors.js';
import { modelUsage } from '../models/model-runtime.js';
import { prepareModelContext } from '../context/model-context.js';
import { resolveStudentTool } from './schedule-student.js';

const State = Annotation.Root({
  ...MessagesAnnotation.spec,
  rounds: Annotation<number>({ reducer: (_old, next) => next, default: () => 0 }),
  calls: Annotation<number>({ reducer: (_old, next) => next, default: () => 0 }),
  tokens: Annotation<number>({ reducer: (_old, next) => next, default: () => 0 }),
  receipts: Annotation<Record<string, { content: string; failed: boolean }>>({ reducer: (old, next) => ({ ...old, ...next }), default: () => ({}) }),
});
type Model = { invoke(messages: BaseMessage[], config?: RunnableConfig): Promise<BaseMessage> };
const receiptSchema = z.object({ content: z.string(), failed: z.boolean() }).strict();
export const graphCheckpointSchema = z.object({
  version: z.literal(1), phase: z.enum(['reason', 'tools', 'done']),
  messages: z.array(z.object({ type: z.string(), data: z.object({
    content: z.string(), role: z.string().optional(), name: z.string().optional(),
    tool_call_id: z.string().optional(), additional_kwargs: z.record(z.string(), z.unknown()).optional(),
    response_metadata: z.record(z.string(), z.unknown()).optional(), id: z.string().optional(),
  }).passthrough() })),
  rounds: z.number().int().min(0).max(16), calls: z.number().int().min(0).max(40),
  tokens: z.number().int().nonnegative().optional(),
  receipts: z.record(z.string(), receiptSchema), pending: z.string().optional(),
  resolvedStudentIds: z.array(z.string().uuid()).max(40).optional(),
  cancelled: z.literal(true).optional(),
}).strict();
export type GraphCheckpoint = z.infer<typeof graphCheckpointSchema>;
export type GraphPersistence = { checkpoint?: GraphCheckpoint; save: (checkpoint: GraphCheckpoint) => Promise<void> };
// Only reads and backend-idempotent preparation may be replayed after an uncertain outcome.
const replayable = new Set(['request_clarification', 'get_knowledge_rules', 'get_teaching_summary',
  'get_workspace_catalog', 'get_pending_lessons', 'get_scheduled_lessons', 'create_lesson_candidate',
  'create_lesson_mutation_candidate', 'create_confirmation_candidate', 'create_recurring_schedule_candidate',
  'create_student_candidate', 'update_student_candidate', 'create_subject_candidate', 'update_subject_candidate',
  'create_knowledge_rule_candidate', resolveStudentTool]);
export function canResumeGraph(checkpoint: GraphCheckpoint): boolean {
  if (!checkpoint.pending) return true;
  const messages = mapStoredMessagesToChatMessages(checkpoint.messages.map(message => ({ ...message, data: {
    ...message.data, role: message.data.role, name: message.data.name, tool_call_id: message.data.tool_call_id,
  } })));
  const last = messages.at(-1);
  return !!last && AIMessage.isInstance(last) && !!last.tool_calls?.some(call =>
    candidateKey('loop', call.name, call.args) === checkpoint.pending && replayable.has(call.name));
}

const TOOL_PROGRESS_LABELS: Record<string, string> = {
  get_teaching_summary: '正在查询课时与课酬数据…',
  get_workspace_catalog: '正在读取学生与科目目录…',
  get_pending_lessons: '正在核对待记录课程…',
  get_scheduled_lessons: '正在查阅已排课程…',
  get_knowledge_rules: '正在检索教学规则库…',
  request_clarification: '正在生成补充信息表单…',
  resolve_schedule_student: '正在核对学生信息…',
  create_lesson_candidate: '正在生成待确认排课卡片…',
  create_recurring_schedule_candidate: '正在生成周期排课预览…',
  create_lesson_mutation_candidate: '正在准备改课/取消候选…',
  create_confirmation_candidate: '正在生成课后记录候选…',
  create_student_candidate: '正在准备新增学生候选…',
  update_student_candidate: '正在准备学生变更候选…',
  create_subject_candidate: '正在准备新增科目候选…',
  update_subject_candidate: '正在准备科目变更候选…',
  create_knowledge_rule_candidate: '正在准备规则保存候选…',
};

/** Explicit bounded model → sequential tools → model loop; business writes remain approvals. */
export function createTeachingGraph(
  model: Model,
  tools: StructuredToolInterface[],
  prompt: string,
  persistence?: GraphPersistence,
  onProgress?: (stage: string, label: string) => Promise<void> | void,
) {
  const directory = new Map(tools.map((item) => [item.name, item]));
  const restored = persistence?.checkpoint ? graphCheckpointSchema.parse(persistence.checkpoint) : undefined;
  const save = async (state: typeof State.State, phase: GraphCheckpoint['phase'], pending?: string) => {
    try {
      await persistence?.save(graphCheckpointSchema.parse({ version: 1, phase, messages: mapChatMessagesToStoredMessages(state.messages), rounds: state.rounds, calls: state.calls, tokens: state.tokens, receipts: state.receipts, resolvedStudentIds: restored?.resolvedStudentIds, ...(pending ? { pending } : {}) }));
    } catch (error) {
      if (isControlFailure(error)) throw error;
      throw Object.assign(new Error('Graph checkpoint unavailable'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
    }
  };
  return new StateGraph(State)
    .addNode('restore', () => restored ? { messages: mapStoredMessagesToChatMessages(restored.messages.map(message => ({ ...message, data: {
      ...message.data, role: message.data.role, name: message.data.name, tool_call_id: message.data.tool_call_id,
    } }))), rounds: restored.rounds, calls: restored.calls, tokens: restored.tokens ?? 0, receipts: restored.receipts } : {})
    .addNode('reason', async (state, config) => {
      config.signal?.throwIfAborted();
      if (state.rounds >= 16) throw Object.assign(new Error('Agent iteration budget reached'), { code: 'AGENT_BUDGET_EXCEEDED' });
      if (state.tokens >= 240_000) throw Object.assign(new Error('Model token budget reached'), { code: 'AGENT_BUDGET_EXCEEDED' });
      const input = await prepareModelContext(prompt, state.messages);
      config.signal?.throwIfAborted();
      if (state.rounds > 0) {
        await onProgress?.('compose', '已拿到业务数据，正在整理最终回复…');
      }
      const response = await model.invoke(input, config);
      const tokens = state.tokens + (modelUsage(response).totalTokens ?? 0);
      if (tokens >= 240_000) {
        // Persist the consumed budget before stopping; recovery must not reset it.
        await save({ ...state, tokens, rounds: state.rounds + 1 }, 'reason');
        throw Object.assign(new Error('Model token budget reached'), { code: 'AGENT_BUDGET_EXCEEDED' });
      }
      if ('finish_reason' in response.response_metadata && response.response_metadata.finish_reason === 'length') throw Object.assign(new Error('Model output truncated'), { code: 'AGENT_OUTPUT_INCOMPLETE' });
      const calls = state.calls + (AIMessage.isInstance(response) ? response.tool_calls?.length ?? 0 : 0);
      if (calls > 40) throw Object.assign(new Error('Tool budget reached'), { code: 'AGENT_BUDGET_EXCEEDED' });
      await save({ ...state, messages: [...state.messages, response], rounds: state.rounds + 1, calls, tokens }, AIMessage.isInstance(response) && response.tool_calls?.length ? 'tools' : 'done');
      return { messages: [response], rounds: state.rounds + 1, calls, tokens };
    })
    .addNode('tools', async (state, config) => {
      const last = state.messages.at(-1);
      if (!last || !AIMessage.isInstance(last)) throw new Error('Expected AI tool request');
      const messages: ToolMessage[] = [];
      const receipts = { ...state.receipts };
      let calls = state.calls;
      for (const call of last.tool_calls ?? []) {
        config.signal?.throwIfAborted();
        if (!call.id) throw new Error('Missing tool call identity');
        const key = candidateKey('loop', call.name, call.args);
        let receipt = receipts[key];
        if (!receipt) {
          if (restored?.pending === key && !replayable.has(call.name))
            throw Object.assign(new Error('Tool outcome requires reconciliation'), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
          await save({ ...state, calls, receipts }, 'tools', key);
          try {
            const selected = directory.get(call.name);
            if (!selected) throw Object.assign(new Error('Unknown capability'), { status: 400 });
            const resolveCalls = last.tool_calls?.filter(item => item.name === resolveStudentTool) ?? [];
            const hasConflictingWithResolve = resolveCalls.length > 0 && (
              resolveCalls.length > 1 || last.tool_calls!.some(item => item.name !== resolveStudentTool && item.name !== 'get_workspace_catalog' && item.name !== 'get_scheduled_lessons')
            );
            if (hasConflictingWithResolve)
              throw Object.assign(new Error('Resolve one student before further tools'), { status: 422 });
            await onProgress?.(`tool:${call.name}`, TOOL_PROGRESS_LABELS[call.name] ?? '正在处理教学数据…');
            const result = await selected.invoke(call.args, config);
            receipt = { content: typeof result === 'string' ? result : JSON.stringify(result), failed: false };
          } catch (error) {
            config.signal?.throwIfAborted();
            if (isControlFailure(error)) throw error;
            const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 0;
            if (status === 401 || status === 403) throw error;
            if (persistence && !replayable.has(call.name) && directory.has(call.name))
              throw Object.assign(new Error('Tool outcome requires reconciliation'), { code: 'AGENT_TOOL_OUTCOME_UNKNOWN' });
            config.signal?.throwIfAborted();
            const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
            receipt = { content: JSON.stringify({ kind: 'TOOL_FAILURE', tool: call.name, message: businessFailureMessage(status, code), completed: false }), failed: true };
          }
          if (!receipt.failed) {
            receipts[key] = receipt;
          }
          await save({ ...state, calls, receipts }, 'tools');
        }
        messages.push(new ToolMessage({ content: receipt.content, tool_call_id: call.id, name: call.name, status: receipt.failed ? 'error' : 'success' }));
      }
      const alsoCheckedSchedule = messages.some(message => message.name === 'get_scheduled_lessons');
      if (needsStudentChoice(messages) && !alsoCheckedSchedule) {
        const output = [...messages, new AIMessage('请先选定这节课的学生，选好后我会继续原来的安排。')];
        await save({ ...state, messages: [...state.messages, ...output], calls, receipts }, 'done');
        return { messages: output, calls, receipts };
      }
      await save({ ...state, messages: [...state.messages, ...messages], calls, receipts }, 'reason');
      return { messages, calls, receipts };
    })
    .addEdge(START, 'restore')
    .addConditionalEdges('restore', () => restored?.phase === 'done' ? END : restored?.phase === 'tools' ? 'tools' : 'reason', ['reason', 'tools', END])
    .addConditionalEdges('reason', (state) => {
      const last = state.messages.at(-1);
      return last && AIMessage.isInstance(last) && last.tool_calls?.length ? 'tools' : END;
    }, ['tools', END])
    .addConditionalEdges('tools', (state) => AIMessage.isInstance(state.messages.at(-1)!) ? END : 'reason', [END, 'reason'])
    .compile();
}

function needsStudentChoice(messages: ToolMessage[]): boolean {
  return messages.some(message => message.name === resolveStudentTool && message.status === 'success'
    && typeof message.content === 'string' && JSON.parse(message.content).kind === 'CLARIFICATION');
}

export function isControlFailure(error: unknown): boolean {
  return error instanceof Error && (['AbortError', 'TimeoutError'].includes(error.name) ||
    ('code' in error && typeof error.code === 'string' && error.code.startsWith('AGENT_')));
}
