import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryQuotaGuard } from './quota-guard.js';
import { AgentService } from '../agent/agent.service.js';

test('QuotaGuard enforces per-IP sliding window rate limit', async () => {
  const guard = createMemoryQuotaGuard({ ipRequestsPerMinute: 2 });
  assert.deepEqual(await guard.checkIpRate('1.2.3.4'), { allowed: true });
  assert.deepEqual(await guard.checkIpRate('1.2.3.4'), { allowed: true });
  const blocked = await guard.checkIpRate('1.2.3.4');
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) assert.ok(blocked.retryAfterSec >= 1);
  // Different IP is unaffected
  assert.deepEqual(await guard.checkIpRate('5.6.7.8'), { allowed: true });
  await guard.close();
});

test('QuotaGuard enforces per-workspace and global daily quotas independently', async () => {
  const guard = createMemoryQuotaGuard({ workspaceDailyLimit: 2, globalDailyLimit: 3 });

  const w1a = await guard.consumeDailyQuota('ws-1');
  assert.equal(w1a.allowed, true);
  const w1b = await guard.consumeDailyQuota('ws-1');
  assert.equal(w1b.allowed, true);

  // ws-1 hits per-workspace daily limit
  const w1c = await guard.consumeDailyQuota('ws-1');
  assert.equal(w1c.allowed, false);
  if (!w1c.allowed) assert.equal(w1c.code, 'AGENT_WORKSPACE_DAILY_LIMIT_REACHED');

  // ws-2 can still use 1 request (global count becomes 3)
  const w2a = await guard.consumeDailyQuota('ws-2');
  assert.equal(w2a.allowed, true);

  // ws-2 now hits global daily limit (3)
  const w2b = await guard.consumeDailyQuota('ws-2');
  assert.equal(w2b.allowed, false);
  if (!w2b.allowed) assert.equal(w2b.code, 'AGENT_DAILY_LIMIT_REACHED');
  await guard.close();
});

test('AgentService enforces workspace daily quota and bypasses it for BYOK customModel', async () => {
  const service = new AgentService({
    invokeAgent: async () => ({ answer: 'ok' }),
    workspaceDailyRequestLimit: 1,
    dailyRequestLimit: 10,
    ipRequestsPerMinute: 10,
  });

  const wsId = '11111111-1111-4111-8111-111111111111';
  const convId = '22222222-2222-4222-8222-222222222222';
  const makeBody = (reqId: string) => ({ workspaceId: wsId, conversationId: convId, requestId: reqId, message: '你好' });

  const first = await service.handleChat(makeBody('33333333-3333-4333-8333-333333333331'), { requestedWith: 'XMLHttpRequest', clientIp: '9.9.9.9' });
  assert.equal(first.status, 200);

  const second = await service.handleChat(makeBody('33333333-3333-4333-8333-333333333332'), { requestedWith: 'XMLHttpRequest', clientIp: '9.9.9.9' });
  assert.equal(second.status, 429);
  assert.equal('code' in second.body ? second.body.code : '', 'AGENT_WORKSPACE_DAILY_LIMIT_REACHED');

  // With user's own BYOK customModel, daily quota is bypassed!
  const byok = await service.handleChat(
    makeBody('33333333-3333-4333-8333-333333333333'),
    { requestedWith: 'XMLHttpRequest', clientIp: '9.9.9.9' },
    { customModel: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: 'sk-user-key-12345678' } },
  );
  assert.equal(byok.status, 200);
  await service.onModuleDestroy();
});
