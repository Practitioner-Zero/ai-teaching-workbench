import type { IRedisClient } from 'bullmq';
import { z } from 'zod';

// Output is ephemeral text, unlike the reference-only job payload. Append and TTL
// must be atomic so a crash cannot leave an unbounded, permanent output stream.
const command = 'teachingOutputV1';
const registered = new WeakSet<IRedisClient>();
const streamSchema = z.array(z.tuple([z.string(), z.array(z.tuple([
  z.string().regex(/^\d+-\d+$/), z.tuple([z.enum(['text', 'failure']), z.string()]),
]))])).nullable();

export async function appendQueueOutput(redis: IRedisClient, key: string, kind: 'text' | 'failure', value: string) {
  if (!registered.has(redis)) {
    redis.defineCommand(command, { numberOfKeys: 1, lua: `
      local id = redis.call('XADD', KEYS[1], 'MAXLEN', '=', 2048, '*', ARGV[1], ARGV[2])
      redis.call('EXPIRE', KEYS[1], 900)
      return id
    ` });
    registered.add(redis);
  }
  await redis.runCommand(command, [key, kind, value]);
}

export async function readQueueOutput(redis: IRedisClient, key: string, cursor: string) {
  const streams = streamSchema.parse(await redis.xread([{ key, id: cursor }], { COUNT: 100 }));
  if (!streams) return [];
  if (streams.length !== 1 || streams[0][0] !== key) throw new Error('INVALID_QUEUE_OUTPUT_STREAM');
  return streams[0][1].map(([id, [kind, value]]) => ({ id, kind, value }));
}

export async function withinQueueDeadline<T>(operation: Promise<T>, timeoutMs = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('QUEUE_OPERATION_TIMEOUT')), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
