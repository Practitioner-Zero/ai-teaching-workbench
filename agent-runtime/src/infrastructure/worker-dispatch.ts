import { z } from 'zod';
import type { BackendRequest, WorkerRequestContext } from './backend-client.js';
import type { AgentChatRequest } from '../agent/agent.contracts.js';
import { ControlUnavailable } from './redis-control.js';

const dispatchSchema = z.object({
  dispatchId: z.string().uuid(), workspaceId: z.string().uuid(), requestId: z.string().uuid(),
  conversationId: z.string().uuid(), status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED']),
  expiresAt: z.string().datetime({ offset: true }),
});
const claimSchema = z.object({ dispatch: dispatchSchema, inputJson: z.string(), leaseToken: z.string().uuid(),
  grantToken: z.string().min(32), leaseUntil: z.string().datetime({ offset: true }), grantExpiresAt: z.string().datetime({ offset: true }) });
export type Dispatch = z.infer<typeof dispatchSchema>;
export type DispatchClaim = z.infer<typeof claimSchema>;
export type RunIdentity = Pick<AgentChatRequest, 'workspaceId' | 'requestId' | 'conversationId'>;

export function createDispatchClient(request: BackendRequest, serviceToken: string) {
  const post = <T>(path: string, body?: unknown) => request<T>(`/api/agent/worker-dispatches${path}`, {
    method: 'POST', headers: { 'X-Agent-Service-Token': serviceToken }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    create: async (input: AgentChatRequest) => dispatchSchema.parse(await post('', { workspaceId: input.workspaceId,
      conversationId: input.conversationId, requestId: input.requestId, inputJson: JSON.stringify(input) })),
    lookup: async (input: RunIdentity, cancel = false) => {
      const value = await post<unknown>(cancel ? '/cancel' : '/status', input);
      return z.object({ dispatch: dispatchSchema.nullable() }).parse(value).dispatch ?? undefined;
    },
    claim: async (id: string) => claimSchema.parse(await post(`/${id}/claim`)),
    renew: async (id: string, leaseToken: string) => claimSchema.parse(await post(`/${id}/renew`, { leaseToken })),
    finish: async (id: string, leaseToken: string, status: 'COMPLETED' | 'FAILED' | 'CANCELLED') => { await post(`/${id}/finish`, { leaseToken, status }); },
    reject: async (id: string, leaseToken: string) => { await post(`/${id}/reject`, { leaseToken }); },
  };
}
export type DispatchClient = ReturnType<typeof createDispatchClient>;

// The same mutex fences request completion, grant rotation and finish. No stale grant
// can be sent after a renewal, including requests concurrent with the heartbeat.
export function createWorkerLease(initial: DispatchClaim, client: DispatchClient, controller: AbortController) {
  let current = initial;
  let tail: Promise<unknown> = Promise.resolve();
  let closed = false;
  const exclusive = <T>(action: () => Promise<T>): Promise<T> => {
    const result = tail.then(action);
    tail = result.catch(() => undefined);
    return result;
  };
  const renew = async () => {
    try {
      controller.signal.throwIfAborted();
      current = await client.renew(current.dispatch.dispatchId, current.leaseToken);
    } catch (error) {
      controller.abort(new ControlUnavailable());
      throw error;
    }
  };
  const context: WorkerRequestContext = { use: action => exclusive(async () => {
    if (closed) throw new Error('Worker lease closed');
    controller.signal.throwIfAborted();
    if (Date.parse(current.grantExpiresAt) - Date.now() < 12_000) await renew();
    return action({ dispatchId: current.dispatch.dispatchId, grantToken: current.grantToken });
  }) };
  const timer = setInterval(() => {
    void exclusive(async () => { if (!closed) await renew(); }).catch(() => {
      controller.abort(new ControlUnavailable());
    });
  }, 10_000);
  timer.unref();
  return { context,
    reject: () => exclusive(async () => {
      if (closed) throw new Error('Worker lease closed');
      controller.signal.throwIfAborted();
      await client.reject(current.dispatch.dispatchId, current.leaseToken);
    }),
    finish: (status: 'COMPLETED' | 'FAILED' | 'CANCELLED') => exclusive(async () => {
      if (closed) throw new Error('Worker lease closed');
      await client.finish(current.dispatch.dispatchId, current.leaseToken, status);
    }),
    close: async () => { closed = true; clearInterval(timer); await tail; },
  };
}
