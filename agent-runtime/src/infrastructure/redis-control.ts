import { createClient } from 'redis';
import { z } from 'zod';

export type RunIdentity = { workspaceId: string; conversationId: string; requestId: string };
const cancellationSchema = z.object({ workspaceId: z.string().uuid(), conversationId: z.string().uuid(),
  requestId: z.string().uuid(), owner: z.string().uuid() }).strict();
export type CancelEvent = z.infer<typeof cancellationSchema>;
export class ControlUnavailable extends Error {
  constructor() { super('Agent coordination unavailable'); this.name = 'ControlUnavailable'; }
}
export type Admission = { allowed: false; code: 'AGENT_RATE_LIMITED' | 'AGENT_CONCURRENCY_LIMITED'; retryAfterMs: number }
  | { allowed: true; release(): Promise<void> };
export interface AgentControl {
  acquire(input: RunIdentity, controller: AbortController): Promise<Admission>;
  cancel(input: RunIdentity): Promise<boolean>;
  health(): Promise<'up' | 'down'>;
  close(): Promise<void>;
}

// Keys share a Redis Cluster hash slot. Redis controls admission, never business ownership.
const ACQUIRE = `
local nowParts = redis.call('TIME')
local now = nowParts[1] * 1000 + math.floor(nowParts[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if redis.call('EXISTS', KEYS[2]) == 1 or redis.call('EXISTS', KEYS[3]) == 1 then return {2, tonumber(ARGV[2])} end
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return {2, tonumber(ARGV[2])} end
redis.call('ZREMRANGEBYSCORE', KEYS[4], '-inf', now - tonumber(ARGV[4]))
if redis.call('ZCARD', KEYS[4]) >= tonumber(ARGV[5]) then
  local oldest = redis.call('ZRANGE', KEYS[4], 0, 0, 'WITHSCORES')
  return {1, math.max(1, tonumber(oldest[2]) + tonumber(ARGV[4]) - now)}
end
redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[2])
redis.call('SET', KEYS[3], ARGV[1], 'PX', ARGV[2])
redis.call('ZADD', KEYS[1], now + tonumber(ARGV[2]), ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
redis.call('ZADD', KEYS[4], now, ARGV[1])
redis.call('PEXPIRE', KEYS[4], ARGV[4])
return {0, 0}`;
const RENEW = `
if redis.call('GET', KEYS[2]) ~= ARGV[1] or redis.call('GET', KEYS[3]) ~= ARGV[1] then return 0 end
if redis.call('GET', KEYS[4]) == ARGV[1] then return 2 end
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('PEXPIRE', KEYS[2], ARGV[2])
redis.call('PEXPIRE', KEYS[3], ARGV[2])
redis.call('ZADD', KEYS[1], now + tonumber(ARGV[2]), ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1`;
const RELEASE = `
redis.call('ZREM', KEYS[1], ARGV[1])
for i = 2, 4 do
  if redis.call('GET', KEYS[i]) == ARGV[1] then redis.call('DEL', KEYS[i]) end
end
return 1`;
const CANCEL = `
local owner = redis.call('GET', KEYS[1])
if not owner then return 0 end
local event = cjson.decode(ARGV[1])
event.owner = owner
redis.call('SET', KEYS[2], owner, 'PX', ARGV[2])
redis.call('PUBLISH', ARGV[3], cjson.encode(event))
return 1`;

// Small transport seam permits deterministic fault tests without a running Redis.
export interface RedisTransport {
  ready(): boolean;
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
  ping(): Promise<unknown>;
  listen(handler: (value: string) => void, unavailable: () => void): void;
  close(): Promise<void>;
}
export function createRedisControl(transport: RedisTransport, options: {
  prefix?: string; concurrency?: number; requestsPerMinute?: number; leaseMs?: number; heartbeatMs?: number;
} = {}): AgentControl {
  const prefix = options.prefix ?? 'teaching:agent';
  const concurrency = options.concurrency ?? 2;
  const rate = options.requestsPerMinute ?? 20;
  const leaseMs = options.leaseMs ?? 30_000;
  const heartbeatMs = options.heartbeatMs ?? 5_000;
  if (!/^[a-zA-Z0-9:_-]{1,80}$/.test(prefix) || ![concurrency, rate, leaseMs, heartbeatMs].every(Number.isSafeInteger)
      || concurrency < 1 || rate < 1 || heartbeatMs < 1 || leaseMs < heartbeatMs * 3) throw new Error('Invalid Redis control configuration');
  const channel = `${prefix}:cancel`;
  const active = new Map<string, { input: RunIdentity; controller: AbortController; timer?: NodeJS.Timeout }>();
  let closed = false;
  const ready = () => !closed && transport.ready();
  const abortAll = () => { for (const item of active.values()) item.controller.abort(new ControlUnavailable()); };
  transport.listen(value => {
    let parsed: unknown;
    try { parsed = JSON.parse(value); } catch { return; }
    const event = cancellationSchema.safeParse(parsed);
    if (!event.success) return;
    const item = active.get(event.data.owner);
    if (item && item.input.workspaceId === event.data.workspaceId && item.input.conversationId === event.data.conversationId
        && item.input.requestId === event.data.requestId) item.controller.abort();
  }, abortAll);
  const keys = (input: RunIdentity) => {
    const base = `${prefix}:{${input.workspaceId}}`;
    return { slots: `${base}:slots`, request: `${base}:request:${input.conversationId}:${input.requestId}`,
      conversation: `${base}:conversation:${input.conversationId}`, rate: `${base}:rate`,
      cancel: `${base}:cancel:${input.conversationId}:${input.requestId}` };
  };
  return {
    async acquire(input, controller) {
      if (!ready()) throw new ControlUnavailable();
      const owner = crypto.randomUUID();
      const k = keys(input);
      const heldKeys = [k.slots, k.request, k.conversation, k.cancel];
      active.set(owner, { input, controller });
      try {
        const reply = await transport.eval(ACQUIRE, [k.slots, k.request, k.conversation, k.rate],
          [owner, String(leaseMs), String(concurrency), '60000', String(rate)]);
        if (!Array.isArray(reply) || reply.length !== 2 || ![0, 1, 2].includes(reply[0])
            || !Number.isFinite(reply[1]) || reply[1] < 0) throw new ControlUnavailable();
        if (reply[0] !== 0) {
          active.delete(owner);
          return { allowed: false, code: reply[0] === 1 ? 'AGENT_RATE_LIMITED' : 'AGENT_CONCURRENCY_LIMITED', retryAfterMs: reply[1] };
        }
        if (!ready()) controller.abort(new ControlUnavailable());
        const tick = async () => {
          if (!active.has(owner) || controller.signal.aborted) return;
          try {
            if (!ready()) throw new ControlUnavailable();
            const renewed = await transport.eval(RENEW, heldKeys, [owner, String(leaseMs)]);
            if (renewed === 2) { controller.abort(); return; }
            if (renewed !== 1) throw new ControlUnavailable();
          } catch { controller.abort(new ControlUnavailable()); return; }
          const item = active.get(owner);
          if (item && !controller.signal.aborted) { item.timer = setTimeout(tick, heartbeatMs); item.timer.unref(); }
        };
        const item = active.get(owner)!;
        item.timer = setTimeout(tick, heartbeatMs);
        item.timer.unref();
        return { allowed: true, async release() {
          const item = active.get(owner);
          if (!item) return;
          clearTimeout(item.timer);
          active.delete(owner);
          // An expired owner must never release another instance's lease.
          await transport.eval(RELEASE, heldKeys, [owner]);
        } };
      } catch { active.delete(owner); throw new ControlUnavailable(); }
    },
    async cancel(input) {
      if (!ready()) throw new ControlUnavailable();
      const k = keys(input);
      const result = await transport.eval(CANCEL, [k.request, k.cancel], [JSON.stringify(input), String(leaseMs), channel]);
      if (result !== 0 && result !== 1) throw new ControlUnavailable();
      return result === 1;
    },
    async health() {
      if (!ready()) return 'down';
      try { return await transport.ping() === 'PONG' && ready() ? 'up' : 'down'; } catch { return 'down'; }
    },
    async close() {
      closed = true;
      abortAll();
      for (const item of active.values()) clearTimeout(item.timer);
      active.clear();
      await transport.close();
    },
  };
}

export function connectRedisControl(url: string): AgentControl {
  // Disable offline queues: stale admission/cancellation commands must not execute after reconnect.
  const client = createClient({ url, disableOfflineQueue: true, commandsQueueMaxLength: 200,
    socket: { connectTimeout: 2_000, reconnectStrategy: retries => Math.min(1_000, 100 + retries * 100) } });
  const subscriber = client.duplicate();
  let message: (value: string) => void = () => undefined;
  let unavailable: () => void = () => undefined;
  let subscribed = false;
  for (const connection of [client, subscriber]) {
    connection.on('error', () => unavailable());
    connection.on('reconnecting', () => unavailable());
    connection.on('end', () => unavailable());
  }
  void client.connect().catch(() => unavailable());
  void subscriber.connect().then(async () => {
    await subscriber.subscribe('teaching:agent:cancel', value => message(value));
    subscribed = true;
  }).catch(() => unavailable());
  return createRedisControl({
    ready: () => subscribed && client.isReady && subscriber.isReady,
    eval: (script, keys, args) => client.withCommandOptions({ timeout: 1_500 }).eval(script, { keys, arguments: args }),
    ping: () => client.withCommandOptions({ timeout: 1_000 }).ping(),
    listen: (handler, onUnavailable) => { message = handler; unavailable = onUnavailable; },
    async close() { for (const connection of [client, subscriber]) if (connection.isOpen) connection.destroy(); },
  });
}
