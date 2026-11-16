import assert from 'node:assert/strict';
import test from 'node:test';
import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage, mapStoredMessagesToChatMessages, type StoredMessage } from '@langchain/core/messages';
import { estimateContextBytes, prepareModelContext } from './model-context.js';

test('completed streamed tool calls survive framework trimming without changing raw history', async () => {
  const request = new AIMessageChunk({ content: '', tool_call_chunks: [
    { name: 'catalog', id: 'a', args: '{}', index: 0, type: 'tool_call_chunk' },
    { name: 'rules', id: 'b', args: '{"subject":"math"}', index: 1, type: 'tool_call_chunk' },
  ] });
  const history = [new HumanMessage('Arrange both'), request,
    new ToolMessage({ content: 'catalog', tool_call_id: 'a' }),
    new ToolMessage({ content: 'rules', tool_call_id: 'b' })];
  const before = JSON.stringify(history);
  const selected = await prepareModelContext('policy', history);
  assert.deepEqual(selected.slice(1), history);
  assert.equal(selected[2], request);
  assert.deepEqual(request.tool_calls?.map(call => call.id), ['a', 'b']);
  assert.equal(JSON.stringify(history), before);
});

test('restored checkpoints keep redundant stored message types out of the safety comparison', async () => {
  const stored = [
    { type: 'human', data: { content: 'Arrange a lesson' } },
    { type: 'ai', data: { type: 'ai', content: '', tool_calls: [
      { id: 'call_1', name: 'get_workspace_catalog', args: {}, type: 'tool_call' },
    ], invalid_tool_calls: [] } },
    { type: 'tool', data: { content: 'catalog', tool_call_id: 'call_1', name: 'get_workspace_catalog' } },
  ] as unknown as StoredMessage[];
  const history = mapStoredMessagesToChatMessages(stored);
  const selected = await prepareModelContext('policy', history);
  assert.deepEqual(selected.slice(1), history);
});

test('checkpoint-restored messages keep valid chunks and reject inconsistent or malformed chunks', async () => {
  const complete = new AIMessageChunk({ content: '', tool_call_chunks: [
    { name: 'catalog', id: 'a', args: '{}', index: 0, type: 'tool_call_chunk' },
  ] });
  const restore = (args: string) => new AIMessage({ content: '', tool_calls: complete.tool_calls,
    ...{ tool_call_chunks: [{ name: 'catalog', id: 'a', args, index: 0, type: 'tool_call_chunk' }] },
  });
  const reply = new ToolMessage({ content: 'catalog', tool_call_id: 'a' });
  const restored = restore('{}');
  const history = [new HumanMessage('Arrange'), restored, reply];
  const before = JSON.stringify(history);
  assert.equal((await prepareModelContext('policy', history))[2], restored);
  assert.equal(JSON.stringify(history), before);
  for (const args of ['{"different":true}', 'not-json']) {
    await assert.rejects(prepareModelContext('policy', [new HumanMessage('Arrange'), restore(args), reply]),
      { code: 'AGENT_CONTEXT_INVALID' });
  }
});

test('framework trimming keeps system, current request and complete parallel tool replies', async () => {
  const current = [new HumanMessage('Arrange both'), new AIMessage({ content: '', tool_calls: [
    { id: 'a', name: 'catalog', args: {} }, { id: 'b', name: 'rules', args: {} },
  ] }), new ToolMessage({ content: 'catalog', tool_call_id: 'a' }),
  new ToolMessage({ content: 'rules', tool_call_id: 'b' })];
  const history = [new HumanMessage('old'.repeat(1000)), new AIMessage('old response'), ...current];
  const before = JSON.stringify(history);
  const selected = await prepareModelContext('policy', history, 1000);
  assert.equal(selected[0].content, 'policy');
  assert.deepEqual(selected.slice(1), current);
  assert.ok(estimateContextBytes(selected) <= 1000);
  assert.equal(JSON.stringify(history), before);
});

test('old tool rounds cannot become orphaned after trimming', async () => {
  const old = [new HumanMessage('old'.repeat(500)), new AIMessage({ content: '',
    tool_calls: [{ id: 'a', name: 'catalog', args: {} }] }),
  new ToolMessage({ content: 'result', tool_call_id: 'a' }), new AIMessage('finished')];
  const current = new HumanMessage('new request');
  const selected = await prepareModelContext('policy', [...old, current], 350);
  assert.deepEqual(selected.slice(1), [current]);
});

test('oversized current request or tool result fails rather than silently dropping instructions', async () => {
  await assert.rejects(prepareModelContext('policy', [new HumanMessage('long'.repeat(100))], 100),
    { code: 'AGENT_CONTEXT_EXCEEDED' });
  await assert.rejects(prepareModelContext('policy', [new HumanMessage('current'),
    new AIMessage({ content: '', tool_calls: [{ id: 'a', name: 'catalog', args: {} }] }),
    new ToolMessage({ content: 'large'.repeat(100), tool_call_id: 'a' })], 300),
  { code: 'AGENT_CONTEXT_EXCEEDED' });
});

test('missing, duplicate and orphan tool replies fail before model invocation', async () => {
  const request = new AIMessage({ content: '', tool_calls: [{ id: 'a', name: 'catalog', args: {} }] });
  const reply = new ToolMessage({ content: 'result', tool_call_id: 'a' });
  for (const history of [[request], [reply], [request, reply, reply], [request, new HumanMessage('new')]]) {
    await assert.rejects(prepareModelContext('policy', history), { code: 'AGENT_CONTEXT_INVALID' });
  }
});

test('system prompt and every active tool round must fit without partial content', async () => {
  const history = [new HumanMessage('current'),
    new AIMessage({ content: '', tool_calls: [{ id: 'a', name: 'catalog', args: {} }] }),
    new ToolMessage({ content: 'first', tool_call_id: 'a' }),
    new AIMessage({ content: '', tool_calls: [{ id: 'b', name: 'rules', args: {} }] }),
    new ToolMessage({ content: 'second', tool_call_id: 'b' })];
  const exact = estimateContextBytes(await prepareModelContext('policy', history));
  assert.deepEqual((await prepareModelContext('policy', history, exact)).slice(1), history);
  await assert.rejects(prepareModelContext('policy', history, exact - 1), { code: 'AGENT_CONTEXT_EXCEEDED' });
  await assert.rejects(prepareModelContext('large policy'.repeat(100), [new HumanMessage('hi')], 100),
    { code: 'AGENT_CONTEXT_EXCEEDED' });
});

test('byte sizing is explicit for Unicode and invalid limits fail closed', async () => {
  assert.ok(estimateContextBytes([new HumanMessage('学生')]) > estimateContextBytes([new HumanMessage('ab')]));
  for (const limit of [0, -1, 1.5, NaN, Infinity]) {
    await assert.rejects(prepareModelContext('policy', [new HumanMessage('hi')], limit),
      { code: 'AGENT_CONTEXT_INVALID' });
  }
});
