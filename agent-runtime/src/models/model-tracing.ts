import { AsyncLocalStorage } from 'node:async_hooks';
import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { BaseMessage } from '@langchain/core/messages';
import type { LLMResult } from '@langchain/core/outputs';
import type { Serialized } from '@langchain/core/load/serializable';

type Fields = Record<string, string | number>;
export const modelTraceContext = new AsyncLocalStorage<Fields>();

/** Metadata-only local tracing. Never forward provider payloads or error messages. */
export class ModelTraceHandler extends BaseCallbackHandler {
  name = 'teaching_metadata_trace';
  // These synchronous local callbacks must run in the invocation's async context.
  // The shared background callback queue can inherit a different request's context.
  awaitHandlers = true;
  private runs = new Map<string, { started: number; fields: Fields }>();
  constructor(private readonly log: (event: string, fields: Fields) => void) { super(); }
  handleChatModelStart(_model: Serialized, _messages: BaseMessage[][], runId: string, parentRunId?: string) {
    this.runs.set(runId, { started: Date.now(), fields: { ...modelTraceContext.getStore(), runId, ...(parentRunId ? { parentRunId } : {}) } });
  }
  handleLLMEnd(output: LLMResult, runId: string) {
    const message = output.generations[0]?.[0];
    const usage = message && 'message' in message ? (message.message as BaseMessage & { usage_metadata?: Record<string, unknown> }).usage_metadata : undefined;
    const fields: Fields = {};
    if (usage && ['input_tokens', 'output_tokens', 'total_tokens'].every(key => Number.isSafeInteger(usage[key]) && Number(usage[key]) >= 0)) {
      fields.inputTokens = Number(usage.input_tokens); fields.outputTokens = Number(usage.output_tokens); fields.totalTokens = Number(usage.total_tokens);
    }
    this.finish(runId, 'SUCCESS', fields);
  }
  handleLLMError(_error: Error, runId: string) { this.finish(runId, 'FAILED'); }
  private finish(runId: string, status: string, usage: Fields = {}) {
    const run = this.runs.get(runId); this.runs.delete(runId);
    if (run) this.log('agent_langchain_model', { ...run.fields, durationMs: Date.now() - run.started, status, ...usage });
  }
}
