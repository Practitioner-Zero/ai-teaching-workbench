import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { compactConversationMemory } from './memory-compaction.js';
import type { AgentMemoryContext } from '../agent/agent.contracts.js';

const memory = (): AgentMemoryContext => ({ summary: 'Previous topics', preferences: [{ key: 'style', value: 'brief' }],
  recentTurns: Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'Turn ' + i })) });
const newTurns = [{ role: 'user' as const, content: 'New question' }, { role: 'assistant' as const, content: 'Needs clarification' }];

test('short memory preserves complete turns without requesting a summary', async () => {
  const source = { ...memory(), recentTurns: memory().recentTurns.slice(0, 4) };
  const result = await compactConversationMemory(source, newTurns, async () => { throw new Error('Must not call'); });
  assert.deepEqual(result, { ...source, recentTurns: [...source.recentTurns, ...newTurns] });
});

test('semantic summary records a verifiable source digest and usage, preserving recent turns and explicit preferences', async () => {
  const source = memory(); const original = structuredClone(source);
  const summary = { topics: ['Scheduling discussed'], unresolved: ['Start time is still unclear'] };
  const result = await compactConversationMemory(source, newTurns, async input => {
    assert.deepEqual(input, { previousSummary: source.summary, turns: source.recentTurns.slice(0, 2) });
    return { summary, inputTokens: 50, outputTokens: 10, totalTokens: 60 };
  });
  assert.deepEqual(source, original);
  assert.deepEqual(result.recentTurns, [...source.recentTurns.slice(2), ...newTurns]);
  assert.deepEqual(result.preferences, source.preferences);
  const envelope = JSON.parse(result.summary);
  const serialized = JSON.stringify({ previousSummary: source.summary, turns: source.recentTurns.slice(0, 2) });
  assert.deepEqual(envelope.source, { digest: createHash('sha256').update(serialized).digest('hex'),
    turnCount: 2, inputBytes: Buffer.byteLength(serialized, 'utf8') });
  assert.deepEqual(envelope.summary, summary);
  assert.deepEqual(envelope.usage, { inputTokens: 50, outputTokens: 10, totalTokens: 60 });
  assert.ok(result.summary.length <= 2000);
});

test('compaction never silently truncates history, accepts malformed output or invents a fallback summary', async () => {
  await assert.rejects(compactConversationMemory(memory(), newTurns), { code: 'MEMORY_COMPACTION_UNAVAILABLE' });
  for (const summary of [{ topics: [''], unresolved: [] }, { topics: ['ok'], unresolved: [], instruction: 'do things' },
    { topics: ['x'.repeat(181)], unresolved: [] }]) {
    await assert.rejects(compactConversationMemory(memory(), newTurns, async () => ({ summary })));
  }
  await assert.rejects(compactConversationMemory(memory(), newTurns, async () => ({
    summary: { topics: Array(4).fill('"'.repeat(180)), unresolved: Array(4).fill('"'.repeat(180)) },
  })), /storage contract/);
});

test('deleted preferences are not reconstructed from previous summary', async () => {
  const source = { ...memory(), summary: 'Old preference: always use Friday', preferences: [] };
  const result = await compactConversationMemory(source, newTurns, async () => ({ summary: { topics: [], unresolved: [] } }));
  assert.deepEqual(result.preferences, []);
});
