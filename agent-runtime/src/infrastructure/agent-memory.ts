import type { AgentMemoryStore, AgentMemoryContext } from '../agent/agent.contracts.js';
import type { BackendRequest } from './backend-client.js';
type AgentMemoryResponse = {
  summary: string;
  recentTurns: Array<{ role: "user" | "assistant"; content: string }>;
  preferences: Array<{ key: string; value: string }>;
};

export function createAgentMemoryStore(backendRequest: BackendRequest): AgentMemoryStore {
  return {
    async load(workspaceId, conversationId): Promise<AgentMemoryContext> {
      const memory = await backendRequest<AgentMemoryResponse>(
        `/api/workspaces/${workspaceId}/agent/memory/conversations/${conversationId}`,
      );
      return { summary: memory.summary, recentTurns: memory.recentTurns, preferences: memory.preferences };
    },
    async save(workspaceId, conversationId, memory) {
      await backendRequest(`/api/workspaces/${workspaceId}/agent/memory/conversations/${conversationId}`, {
        method: "PUT",
        body: JSON.stringify({ summary: memory.summary || "近期对话尚未压缩。", recentTurns: memory.recentTurns }),
      });
    },
  };
}
