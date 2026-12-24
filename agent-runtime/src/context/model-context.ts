import { AIMessage, AIMessageChunk, HumanMessage, SystemMessage, ToolMessage, trimMessages, type BaseMessage } from '@langchain/core/messages';
import { isDeepStrictEqual } from 'node:util';

// Application limit on serialized message bytes, not a model window or token count.
// Tool schemas/protocol overhead are outside this measure; provider limits still apply.
export const MODEL_INPUT_BYTE_LIMIT = 120_000;
export function estimateContextBytes(messages: BaseMessage[]): number {
  return messages.reduce((total, message) => total + 16 + Buffer.byteLength(JSON.stringify({
    role: message.getType(), content: message.content, name: message.name,
    ...(AIMessage.isInstance(message) ? { calls: message.tool_calls } : {}),
    ...(ToolMessage.isInstance(message) ? { callId: message.tool_call_id } : {}),
  }), 'utf8'), 0);
}

function contextFailure(code: 'AGENT_CONTEXT_EXCEEDED' | 'AGENT_CONTEXT_INVALID'): never {
  throw Object.assign(new Error('Model context cannot be prepared safely'), { code });
}

function validateToolPairs(messages: BaseMessage[]) {
  const pending = new Set<string>();
  for (const message of messages) {
    if (ToolMessage.isInstance(message)) {
      if (!pending.delete(message.tool_call_id)) contextFailure('AGENT_CONTEXT_INVALID');
    } else {
      if (pending.size) contextFailure('AGENT_CONTEXT_INVALID');
      if (AIMessage.isInstance(message)) {
        for (const call of message.tool_calls ?? []) {
          if (!call.id || pending.has(call.id)) contextFailure('AGENT_CONTEXT_INVALID');
          pending.add(call.id);
        }
      }
    }
  }
  if (pending.size) contextFailure('AGENT_CONTEXT_INVALID');
}

/** Select model input only; never replace raw conversation or checkpoint state. */
export async function prepareModelContext(prompt: string, history: BaseMessage[], maxBytes = MODEL_INPUT_BYTE_LIMIT) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) contextFailure('AGENT_CONTEXT_INVALID');
  validateToolPairs(history);
  const system = new SystemMessage(prompt);
  let current = history.length - 1;
  while (current >= 0 && !HumanMessage.isInstance(history[current])) current--;
  // The whole active request, including all its tool rounds, is mandatory.
  const required = current < 0 ? history : history.slice(current);
  if (estimateContextBytes([system, ...required]) > maxBytes) contextFailure('AGENT_CONTEXT_EXCEEDED');
  const selected = await trimMessages([system, ...history], {
    maxTokens: maxBytes, tokenCounter: estimateContextBytes, strategy: 'last',
    includeSystem: true, allowPartial: false, ...(current >= 0 ? { startOn: 'human' as const } : {}),
  });
  // trimMessages reconstructs messages; compare their wire data, not object identity.
  const original = [system, ...history.slice(history.length - (selected.length - 1))];
  const wireData = (messages: BaseMessage[]) => JSON.parse(JSON.stringify(messages.map(message => {
    let stored = message.toDict();
    const normalized = { ...stored.data } as typeof stored.data & { type?: unknown };
    if ('type' in normalized) {
      // Framework trimming may reinsert the envelope type into message data.
      if (normalized.type !== stored.type) contextFailure('AGENT_CONTEXT_INVALID');
      delete normalized.type;
      stored = { ...stored, data: normalized };
    }
    // Trimming/checkpoint restoration can drop transport chunks or their indexes.
    // Ignore that redundant field only when it exactly reproduces complete calls.
    if (AIMessage.isInstance(message) && 'tool_call_chunks' in stored.data &&
        Array.isArray(stored.data.tool_call_chunks)) {
      const reconstructed = new AIMessageChunk({ content: '', tool_call_chunks: stored.data.tool_call_chunks });
      if (reconstructed.invalid_tool_calls?.length ||
          !isDeepStrictEqual(reconstructed.tool_calls, message.tool_calls)) contextFailure('AGENT_CONTEXT_INVALID');
      const { tool_call_chunks: _chunks, ...data } = stored.data;
      return { ...stored, data };
    }
    return stored;
  })));
  if (selected.length < required.length + 1 || !isDeepStrictEqual(wireData(selected), wireData(original)))
    contextFailure('AGENT_CONTEXT_INVALID');
  validateToolPairs(original);
  if (estimateContextBytes(original) > maxBytes) contextFailure('AGENT_CONTEXT_EXCEEDED');
  return original;
}
