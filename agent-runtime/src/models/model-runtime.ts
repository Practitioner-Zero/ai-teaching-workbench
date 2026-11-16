import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { usageSource } from './structured-output.js';
import { modelTraceContext } from './model-tracing.js';
import { traceOperation } from '../infrastructure/telemetry.js';

export const runtimeBudgetSchema = z.object({ attempts: z.number().int().min(0).max(24), tokens: z.number().int().nonnegative() }).strict();
export type RuntimeBudget = z.infer<typeof runtimeBudgetSchema>;
export type BudgetPersistence = { checkpoint?: RuntimeBudget; save: (budget: RuntimeBudget) => Promise<void> };

type Fields = Record<string, string | number>;
type ModelRuntimeOptions = {
  traceId: string; workspaceId: string; requestId: string; model: string; signal: AbortSignal;
  log: (event: string, fields: Fields) => void;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
  persistence?: BudgetPersistence;
};

// One request owns its attempt budget. Tool calls never pass through this retry boundary.
export function createModelRuntime(options: ModelRuntimeOptions) {
  let { attempts, tokens } = runtimeBudgetSchema.parse(options.persistence?.checkpoint ?? { attempts: 0, tokens: 0 });
  const wait = options.wait ?? (async (ms, signal) => { await delay(ms, undefined, { signal }); });
  const save = async () => {
    try { await options.persistence?.save({ attempts, tokens }); }
    catch (error) {
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError' || ('code' in error && String(error.code).startsWith('AGENT_')))) throw error;
      throw Object.assign(new Error('Budget checkpoint unavailable'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
    }
  };
  return {
    async invoke<T>(purpose: 'route' | 'reason' | 'review' | 'schedule_intent' | 'handoff' | 'summary', operation: () => Promise<T>): Promise<T> {
      for (let attempt = 1; ; attempt++) {
        options.signal.throwIfAborted();
        if (attempts >= 24) throw Object.assign(new Error('Model attempt budget exhausted'), { code: 'AGENT_BUDGET_EXCEEDED' });
        if (tokens >= 120_000) throw Object.assign(new Error('Model token budget exhausted'), { code: 'AGENT_BUDGET_EXCEEDED' });
        attempts++;
        // Reserve before the provider call: a lost acknowledgement cannot replenish the budget.
        await save();
        options.signal.throwIfAborted();
        const started = Date.now();
        let result: T;
        try { result = await traceOperation('agent.model', { 'model.name': options.model, 'model.purpose': purpose, 'model.attempt': attempt, 'request.id': options.requestId },
          () => modelTraceContext.run({ traceId: options.traceId, workspaceId: options.workspaceId, requestId: options.requestId, purpose }, operation)); } catch (error) {
          const status = httpStatus(error);
          const retry = !options.signal.aborted && attempt < 2 && retryable(error, status);
          const fields: Fields = { traceId: options.traceId, workspaceId: options.workspaceId, requestId: options.requestId,
            model: options.model, purpose, attempt, totalAttempts: attempts, durationMs: Date.now() - started,
            status: options.signal.aborted ? 'CANCELLED' : retry ? 'RETRY' : 'FAILED', httpStatus: status };
          options.log('agent_model', fields);
          options.signal.throwIfAborted();
          if (!retry) throw error;
          const retryAfter = retryDelay(error);
          // A long provider cooldown must not consume the entire interactive request.
          if (retryAfter > 5000) throw error;
          await wait(retryAfter, options.signal);
          continue;
        }
        tokens += modelUsage(result).totalTokens ?? 0;
        await save();
        options.signal.throwIfAborted();
        options.log('agent_model', { traceId: options.traceId, workspaceId: options.workspaceId, requestId: options.requestId,
          model: options.model, purpose, attempt, totalAttempts: attempts, durationMs: Date.now() - started, status: 'SUCCESS',
          ...modelUsage(result) });
        return result;
      }
    },
  };
}

export function modelUsage(result: unknown): { usageKnown: number; inputTokens?: number; outputTokens?: number; totalTokens?: number } {
  result = usageSource(result);
  if (!result || typeof result !== 'object' || !('usage_metadata' in result)) return { usageKnown: 0 };
  const usage = result.usage_metadata;
  if (!usage || typeof usage !== 'object' || !('input_tokens' in usage) || !('output_tokens' in usage) || !('total_tokens' in usage)) return { usageKnown: 0 };
  const valid = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (!valid(usage.input_tokens) || !valid(usage.output_tokens) || !valid(usage.total_tokens)) return { usageKnown: 0 };
  return { usageKnown: 1, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, totalTokens: usage.total_tokens };
}

function httpStatus(error: unknown): number {
  return error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 0;
}
function retryable(error: unknown, status: number): boolean {
  if (status) return status === 429 || status === 408 || [500, 502, 503, 504].includes(status);
  return error instanceof Error && ['APIConnectionError', 'APIConnectionTimeoutError', 'TimeoutError'].includes(error.name);
}
function retryDelay(error: unknown): number {
  if (error && typeof error === 'object' && 'headers' in error) {
    const headers = error.headers;
    const value = headers instanceof Headers ? headers.get('retry-after')
      : headers && typeof headers === 'object' && 'retry-after' in headers ? headers['retry-after'] : undefined;
    if (typeof value === 'string') {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
      const date = Date.parse(value);
      if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    }
  }
  return 300 + Math.floor(Math.random() * 300);
}
