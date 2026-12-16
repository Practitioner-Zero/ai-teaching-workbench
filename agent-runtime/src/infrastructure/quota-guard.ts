import { createClient } from 'redis';

export type QuotaGuardOptions = {
  globalDailyLimit?: number;
  workspaceDailyLimit?: number;
  ipRequestsPerMinute?: number;
  timeZone?: string;
  prefix?: string;
};

export type IpRateDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

export type DailyQuotaDecision =
  | { allowed: true; workspaceRemaining?: number; globalRemaining?: number }
  | { allowed: false; code: 'AGENT_WORKSPACE_DAILY_LIMIT_REACHED' | 'AGENT_DAILY_LIMIT_REACHED'; limit: number };

export interface QuotaGuard {
  checkIpRate(clientIp?: string): Promise<IpRateDecision>;
  consumeDailyQuota(workspaceId: string): Promise<DailyQuotaDecision>;
  close(): Promise<void>;
}

function todayKey(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * In-memory QuotaGuard (per-IP 60s sliding window + per-workspace & global daily limits).
 * Used in local single-node mode and unit tests, and as a fallback if Redis is unavailable.
 */
export function createMemoryQuotaGuard(options: QuotaGuardOptions = {}): QuotaGuard {
  const globalLimit = options.globalDailyLimit ?? 0;
  const workspaceLimit = options.workspaceDailyLimit ?? 0;
  const ipLimit = options.ipRequestsPerMinute ?? 0;
  const tz = options.timeZone ?? 'Asia/Shanghai';

  let currentDay = '';
  let globalCount = 0;
  const workspaceCounts = new Map<string, number>();
  const ipWindows = new Map<string, number[]>();

  const resetIfNewDay = () => {
    const today = todayKey(tz);
    if (today !== currentDay) {
      currentDay = today;
      globalCount = 0;
      workspaceCounts.clear();
    }
  };

  return {
    async checkIpRate(clientIp?: string): Promise<IpRateDecision> {
      if (ipLimit <= 0 || !clientIp?.trim()) return { allowed: true };
      const ip = clientIp.trim();
      const now = Date.now();
      const windowMs = 60_000;
      const list = (ipWindows.get(ip) ?? []).filter((ts) => now - ts < windowMs);
      if (list.length >= ipLimit) {
        const retryAfterSec = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
        ipWindows.set(ip, list);
        return { allowed: false, retryAfterSec };
      }
      list.push(now);
      ipWindows.set(ip, list);
      return { allowed: true };
    },

    async consumeDailyQuota(workspaceId: string): Promise<DailyQuotaDecision> {
      resetIfNewDay();
      const wsUsed = workspaceCounts.get(workspaceId) ?? 0;
      if (workspaceLimit > 0 && wsUsed >= workspaceLimit) {
        return { allowed: false, code: 'AGENT_WORKSPACE_DAILY_LIMIT_REACHED', limit: workspaceLimit };
      }
      if (globalLimit > 0 && globalCount >= globalLimit) {
        return { allowed: false, code: 'AGENT_DAILY_LIMIT_REACHED', limit: globalLimit };
      }
      workspaceCounts.set(workspaceId, wsUsed + 1);
      globalCount += 1;
      return {
        allowed: true,
        ...(workspaceLimit > 0 ? { workspaceRemaining: Math.max(0, workspaceLimit - (wsUsed + 1)) } : {}),
        ...(globalLimit > 0 ? { globalRemaining: Math.max(0, globalLimit - globalCount) } : {}),
      };
    },

    async close() {
      workspaceCounts.clear();
      ipWindows.clear();
    },
  };
}

/**
 * Redis-backed persistent QuotaGuard so daily quotas survive restarts and work across instances.
 * Falls back to in-memory tracking if Redis is temporarily unreachable.
 */
export function createRedisQuotaGuard(redisUrl: string, options: QuotaGuardOptions = {}): QuotaGuard {
  const globalLimit = options.globalDailyLimit ?? 0;
  const workspaceLimit = options.workspaceDailyLimit ?? 0;
  const ipLimit = options.ipRequestsPerMinute ?? 0;
  const tz = options.timeZone ?? 'Asia/Shanghai';
  const prefix = options.prefix ?? 'teaching:quota';
  const fallback = createMemoryQuotaGuard(options);

  const client = createClient({ url: redisUrl });
  client.on('error', () => { /* Fallback handles transient Redis errors. */ });
  void client.connect().catch(() => undefined);

  return {
    async checkIpRate(clientIp?: string): Promise<IpRateDecision> {
      if (ipLimit <= 0 || !clientIp?.trim()) return { allowed: true };
      if (!client.isReady) return fallback.checkIpRate(clientIp);
      try {
        const minuteBucket = Math.floor(Date.now() / 60_000);
        const key = `${prefix}:ip:${clientIp.trim()}:${minuteBucket}`;
        const count = await client.incr(key);
        if (count === 1) await client.expire(key, 90);
        if (count > ipLimit) {
          const ttl = await client.ttl(key);
          return { allowed: false, retryAfterSec: Math.max(1, ttl > 0 ? ttl : 60) };
        }
        return { allowed: true };
      } catch {
        return fallback.checkIpRate(clientIp);
      }
    },

    async consumeDailyQuota(workspaceId: string): Promise<DailyQuotaDecision> {
      if (workspaceLimit <= 0 && globalLimit <= 0) return { allowed: true };
      if (!client.isReady) return fallback.consumeDailyQuota(workspaceId);
      try {
        const day = todayKey(tz);
        const wsKey = `${prefix}:ws:${workspaceId}:${day}`;
        const globalKey = `${prefix}:global:${day}`;
        let wsCount = 0;
        if (workspaceLimit > 0) {
          wsCount = await client.incr(wsKey);
          if (wsCount === 1) await client.expire(wsKey, 36 * 3600);
          if (wsCount > workspaceLimit) {
            await client.decr(wsKey);
            return { allowed: false, code: 'AGENT_WORKSPACE_DAILY_LIMIT_REACHED', limit: workspaceLimit };
          }
        }
        let globalCount = 0;
        if (globalLimit > 0) {
          globalCount = await client.incr(globalKey);
          if (globalCount === 1) await client.expire(globalKey, 36 * 3600);
          if (globalCount > globalLimit) {
            await client.decr(globalKey);
            if (workspaceLimit > 0) await client.decr(wsKey);
            return { allowed: false, code: 'AGENT_DAILY_LIMIT_REACHED', limit: globalLimit };
          }
        }
        return {
          allowed: true,
          ...(workspaceLimit > 0 ? { workspaceRemaining: Math.max(0, workspaceLimit - wsCount) } : {}),
          ...(globalLimit > 0 ? { globalRemaining: Math.max(0, globalLimit - globalCount) } : {}),
        };
      } catch {
        return fallback.consumeDailyQuota(workspaceId);
      }
    },

    async close() {
      await fallback.close();
      if (client.isOpen) await client.quit().catch(() => undefined);
    },
  };
}
