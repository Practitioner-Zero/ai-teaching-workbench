import { Queue, Worker, UnrecoverableError } from 'bullmq';
import { setTimeout as delay } from 'node:timers/promises';
import { context, propagation } from '@opentelemetry/api';
import { z } from 'zod';
import type { AgentChatRequest, AgentServiceResult, AgentServiceOptions } from '../agent/agent.contracts.js';
import { agentRequestSchema } from '../agent/agent.contracts.js';
import { AgentService } from '../agent/agent.service.js';
import type { InvocationControl } from '../agent/stream-contract.js';
import { createWorkerLease, type DispatchClient, type RunIdentity } from './worker-dispatch.js';
import { executionCheckpointSchema, parseDurableResult, type AgentRunStore } from './run-store.js';
import type { createBackendClient } from './backend-client.js';
import { canResumeGraph } from '../orchestration/teaching-graph.js';
import { canResumeCoordinator } from '../orchestration/teaching-coordinator.js';
import { traceOperation } from './telemetry.js';
import { ControlUnavailable } from './redis-control.js';
import { appendQueueOutput, readQueueOutput, withinQueueDeadline } from './queue-output.js';

// Jobs contain references only; expiring output streams also contain bounded text.
// Original input, permissions and durable outcomes remain in PostgreSQL.
export const queuedTaskSchema = z.object({ version: z.literal(1), dispatchId: z.string().uuid(),
  workspaceId: z.string().uuid(), requestId: z.string().uuid(), conversationId: z.string().uuid(),
  traceparent: z.string().regex(/^[\da-f]{2}-[\da-f]{32}-[\da-f]{16}-[\da-f]{2}$/).optional(),
}).strict();
export type QueuedTask = z.infer<typeof queuedTaskSchema>;
export interface TaskGateway {
  submit(input: AgentChatRequest, cookie: string | undefined, control: InvocationControl & { onStart?: () => void }, resume: boolean): Promise<AgentServiceResult>;
  lookup(input: RunIdentity, cookie: string | undefined, cancel: boolean): ReturnType<DispatchClient['lookup']>;
  health(): Promise<'up' | 'down'>;
  close(): Promise<void>;
}
export function queueConnection(url: string) {
  const value = new URL(url);
  if (!['redis:', 'rediss:'].includes(value.protocol)) throw new Error('INVALID_QUEUE_URL');
  const db = value.pathname.length > 1 ? Number(value.pathname.slice(1)) : 0;
  if (!Number.isInteger(db) || db < 0) throw new Error('INVALID_QUEUE_DATABASE');
  return { host: value.hostname, port: Number(value.port || 6379), db,
    ...(value.username ? { username: decodeURIComponent(value.username) } : {}),
    ...(value.password ? { password: decodeURIComponent(value.password) } : {}),
    ...(value.protocol === 'rediss:' ? { tls: {} } : {}),
    connectTimeout: 1500, commandTimeout: 8000, enableOfflineQueue: true, maxRetriesPerRequest: 1 };
}
function failure(code: string, status = 503): AgentServiceResult {
  return { status, body: { code, message: '这次处理暂时未能确认，请稍后查看进度。', traceId: crypto.randomUUID() } };
}
function streamKey(queue: Queue, id: string) { return queue.toKey(`output-${id}`); }

// Queue.disconnect awaits client initialization; that can hang while Redis is down.
// BullMQ exposes forced connection close to subclasses, including before ready.
class OwnedQueue extends Queue {
  override async close() {
    await this.connection.close(true);
    await super.close();
  }
}

export function createTaskGateway(options: { url: string; name?: string; dispatch: DispatchClient;
  backend: ReturnType<typeof createBackendClient>; runStore: AgentRunStore }): TaskGateway {
  const queue = new OwnedQueue(options.name ?? 'teaching-agent', { connection: queueConnection(options.url),
    defaultJobOptions: { attempts: 6, backoff: { type: 'fixed', delay: 30_000 },
      removeOnComplete: { age: 3600, count: 500 }, removeOnFail: { age: 86400, count: 500 } } });
  queue.on('error', () => undefined);
  let closed = false;
  let closing: Promise<void> | undefined;
  const inSession = <T>(cookie: string | undefined, action: () => Promise<T>) => options.backend.withCookie(cookie, action);
  return {
    lookup: (input, cookie, cancel) => inSession(cookie, () => options.dispatch.lookup(input, cancel)),
    health: async () => { try {
      const client = await withinQueueDeadline(queue.client);
      await withinQueueDeadline(client.info());
      return client.status === 'ready' ? 'up' : 'down';
    } catch { return 'down'; } },
    close: () => { closed = true; return closing ??= queue.close(); },
    submit: async (input, cookie, control, resume) => {
      try {
        if (closed) return failure('AGENT_QUEUE_UNAVAILABLE');
        await withinQueueDeadline(queue.waitUntilReady());
        const dispatch = await inSession(cookie, () => options.dispatch.create(input));
        if (dispatch.status === 'CANCELLED') return failure('AGENT_CANCELLED', 409);
        const carrier: Record<string, string> = {}; propagation.inject(context.active(), carrier);
        const payload = queuedTaskSchema.parse({ version: 1, dispatchId: dispatch.dispatchId,
          workspaceId: input.workspaceId, requestId: input.requestId, conversationId: input.conversationId,
          ...(carrier.traceparent ? { traceparent: carrier.traceparent } : {}) });
        const job = await queue.add('teaching-request', payload, { jobId: dispatch.dispatchId });
        if (resume && await job.getState() === 'failed') await job.retry();
        control.onStart?.();
        let cursor = '0-0';
        const deadline = Date.now() + 15 * 60_000;
        let workerFailure: AgentServiceResult | undefined;
        const drain = async () => {
          const events = await readQueueOutput(await queue.client, streamKey(queue, dispatch.dispatchId), cursor);
          for (const event of events) {
            cursor = event.id;
            if (event.kind === 'text') await control.onText?.(event.value);
            if (event.kind === 'failure') {
              const result = queueFailureSchema.parse(JSON.parse(event.value));
              workerFailure = result;
            }
          }
          return events.length;
        };
        while (!closed && Date.now() < deadline) {
          // Disconnect detaches this reader; cancellation uses the authenticated control API.
          control.signal?.throwIfAborted();
          await drain();
          const run = await inSession(cookie, () => options.runStore.get(input.workspaceId, input.conversationId, input.requestId));
          if (run?.state === 'COMPLETED' && run.resultJson) {
            while (await drain() === 100) { /* Drain committed output before the final result. */ }
            return { status: 200, body: parseDurableResult(run.resultJson).response };
          }
          if (run?.state === 'FAILED') {
            const state = await job.getState();
            if (state === 'completed' || state === 'failed') {
              while (await drain() === 100) { /* Worker publishes validation failure before finishing. */ }
              return workerFailure ?? failure('AGENT_RUN_FAILED', 409);
            }
          }
          const status = await inSession(cookie, () => options.dispatch.lookup(input));
          if (status?.status === 'CANCELLED') return failure('AGENT_CANCELLED', 409);
          if (['FAILED', 'EXPIRED'].includes(status?.status ?? '') || await job.getState() === 'failed') {
            while (await drain() === 100) { /* Preserve structured field errors. */ }
            return workerFailure ?? failure('AGENT_WORKER_UNAVAILABLE');
          }
          await delay(1000, undefined, { signal: control.signal });
        }
        return failure('AGENT_RESULT_PENDING', 504);
      } catch (error) {
        if (control.signal?.aborted) throw error;
        const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 503;
        return failure(status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'AGENT_QUEUE_UNAVAILABLE', [401, 403, 409].includes(status) ? status : 503);
      }
    },
  };
}

// Both BullMQ and recovery tests execute this exact processor. Redis is transport,
// while PostgreSQL owns the result and determines whether work may be replayed.
export function createTaskProcessor(options: { dispatch: DispatchClient;
  backend: Pick<ReturnType<typeof createBackendClient>, 'withWorker'>; runStore: AgentRunStore;
  service: Pick<AgentService, 'handleChat'>; controllers: Set<AbortController>;
  publish: (dispatchId: string, kind: 'text' | 'failure', value: string) => Promise<void> }) {
  return async (job: { data: unknown; attemptsMade: number }) => {
    const task = queuedTaskSchema.parse(job.data);
    const parent = propagation.extract(context.active(), task.traceparent ? { traceparent: task.traceparent } : {});
    return context.with(parent, () => traceOperation('agent.worker', { 'task.id': task.dispatchId, 'request.id': task.requestId }, async () => {
      let claim;
      try { claim = await options.dispatch.claim(task.dispatchId); }
      catch (error) {
        if (isTerminalDispatchError(error)) throw new UnrecoverableError('WORKER_DISPATCH_ENDED');
        if (error && typeof error === 'object' && 'status' in error && [401, 403].includes(Number(error.status))) throw new UnrecoverableError('WORKER_AUTHORIZATION_REVOKED');
        throw error;
      }
      const controller = new AbortController(); options.controllers.add(controller);
      const lease = createWorkerLease(claim, options.dispatch, controller);
      try {
        const input = agentRequestSchema.parse(JSON.parse(claim.inputJson));
        if (input.workspaceId !== task.workspaceId || input.requestId !== task.requestId || input.conversationId !== task.conversationId)
          throw new UnrecoverableError('WORKER_INPUT_IDENTITY_MISMATCH');
        await options.backend.withWorker(lease.context, async () => {
          const store = options.runStore;
          let run = await store.get(input.workspaceId, input.conversationId, input.requestId);
          // Dispatch and execution leases differ. Never steal an unexpired run.
          if (run?.state === 'RUNNING' && Date.parse(run.leaseUntil) > Date.now()) {
            await delay(Math.min(Date.parse(run.leaseUntil) - Date.now() + 50, 125_000), undefined, { signal: controller.signal });
            run = await store.get(input.workspaceId, input.conversationId, input.requestId);
          }
          let admissionRejected = false;
          if (run?.state !== 'COMPLETED' && run?.state !== 'FAILED') {
            if (run) {
              const saved = executionCheckpointSchema.parse(JSON.parse(run.checkpointJson ?? 'null'));
              if ((saved.graph && !canResumeGraph(saved.graph)) || (saved.coordinator && !canResumeCoordinator(saved.coordinator)))
                throw new UnrecoverableError('WORKER_SIDE_EFFECT_OUTCOME_UNKNOWN');
            }
            let bytes = 0;
            const result = await options.service.handleChat(input, { requestedWith: 'XMLHttpRequest' }, { signal: controller.signal,
              onText: async text => {
                if (job.attemptsMade > 0) return; // Final PG result replaces partial output on recovery.
                bytes += Buffer.byteLength(text);
                if (bytes > 128_000) throw new Error('WORKER_OUTPUT_LIMIT');
                await options.publish(task.dispatchId, 'text', text);
              },
            }, !!run);
            if (result.status !== 200) {
              const safe = queueFailureSchema.parse(result);
              await options.publish(task.dispatchId, 'failure', JSON.stringify(safe));
              admissionRejected = [400, 401, 403, 409, 422, 429].includes(result.status);
            }
          }
          const final = await store.get(input.workspaceId, input.conversationId, input.requestId);
          if (!final && admissionRejected) { await lease.reject(); return; }
          if (final?.state === 'COMPLETED' && final.resultJson) { parseDurableResult(final.resultJson); await lease.finish('COMPLETED'); }
          else if (final?.state === 'FAILED' && final.resultJson) {
            const marker = z.object({ version: z.literal(1), termination: z.enum(['CANCELLED', 'FAILED']) }).strict().parse(JSON.parse(final.resultJson));
            await lease.finish(marker.termination);
          } else throw new Error('WORKER_DURABLE_OUTCOME_UNCONFIRMED');
        });
      } finally {
        try { await lease.close(); } finally { options.controllers.delete(controller); }
      }
    }));
  };
}

export function startTaskWorker(options: { url: string; name?: string; dispatch: DispatchClient;
  backend: ReturnType<typeof createBackendClient>; serviceOptions: AgentServiceOptions }) {
  if (!options.serviceOptions.runStore || options.serviceOptions.taskGateway) throw new Error('INVALID_WORKER_OPTIONS');
  const service = new AgentService(options.serviceOptions);
  const output = new OwnedQueue(options.name ?? 'teaching-agent', { connection: queueConnection(options.url) });
  output.on('error', () => undefined);
  const controllers = new Set<AbortController>();
  const processor = createTaskProcessor({ ...options, service, controllers, runStore: options.serviceOptions.runStore,
    publish: async (id, kind, value) => { await appendQueueOutput(await output.client, streamKey(output, id), kind, value); } });
  const worker = new Worker(options.name ?? 'teaching-agent', processor, { connection: { ...queueConnection(options.url), maxRetriesPerRequest: null }, concurrency: 2,
    lockDuration: 30_000, stalledInterval: 30_000, maxStalledCount: 2 });
  worker.on('error', () => undefined);
  let closing: Promise<void> | undefined;
  return { worker, close: () => closing ??= (async () => {
    for (const controller of controllers) controller.abort(new ControlUnavailable());
    // Stop Redis lock renewal immediately. Aborted work is recovered from PG,
    // never acknowledged as completed merely because this process is shutting down.
    try { await worker.close(true); }
    finally { try { await output.close(); } finally { await service.onModuleDestroy(); } }
  })() };
}

const queueFailureSchema = z.object({ status: z.number().int().min(400).max(599), body: z.object({
  code: z.string().regex(/^[A-Z_]+$/), message: z.string().max(500), traceId: z.string().uuid(),
  details: z.object({ fieldErrors: z.record(z.string(), z.string().max(500)) }).optional(),
}).strict() }).strict();

export function isTerminalDispatchError(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'status' in error && Number(error.status) === 409
    && 'code' in error && ['AGENT_DISPATCH_TERMINAL', 'AGENT_DISPATCH_EXPIRED'].includes(String(error.code));
}
