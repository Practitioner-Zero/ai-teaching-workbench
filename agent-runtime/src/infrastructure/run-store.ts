import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { AgentChatRequest, AgentChatResponse, ClarificationAnswer } from '../agent/agent.contracts.js';
import { clarificationPreparationSchema, clarificationSchema, clarificationReplySchema, validateClarificationReply } from '../agent/stream-contract.js';
import { agentCandidateSchema } from '../orchestration/tool-results.js';
import { knowledgeSourceSchema } from '../retrieval/knowledge-retrieval.js';
import { graphCheckpointSchema } from '../orchestration/teaching-graph.js';
import { runtimeBudgetSchema } from '../models/model-runtime.js';
import { coordinatorCheckpointSchema } from '../orchestration/teaching-coordinator.js';
import { domainRouteSchema } from '../domain/domain-policy.js';
import { continuationSchema } from '../orchestration/clarification-continuation.js';
import { taskResultSchema } from '../orchestration/teaching-coordinator.js';

const savedAnswerSchema = z.object({ question: clarificationSchema, values: z.record(z.string(), z.string().max(500)) }).superRefine((answer, context) => {
  if (!validateClarificationReply(answer.question, answer.values)) context.addIssue({ code: 'custom', message: 'Invalid saved answer' });
});
const executionInputSchema = z.object({
  workspaceId: z.string().uuid(), conversationId: z.string().uuid(), requestId: z.string().uuid(),
  message: z.string().min(1).max(1000), clarification: clarificationReplySchema.optional(),
  clarificationAnswers: z.array(savedAnswerSchema).max(8).optional(),
  rootRequestId: z.string().uuid().optional(), answeredQuestionIds: z.array(z.string().uuid()).max(384).optional(),
}).strict();

const pendingSchema = z.object({
  question: clarificationSchema, originalMessage: z.string().max(1000),
  answers: z.array(savedAnswerSchema).max(8),
  expiresAt: z.number().int().positive(),
  continuation: continuationSchema.optional(),
});
const durableSchema = z.object({
  version: z.literal(1),
  response: z.object({
    answer: z.string().max(32000), mode: z.literal('QUERY_OR_CANDIDATE'), traceId: z.string().uuid(),
    candidate: agentCandidateSchema.optional(), candidates: z.array(agentCandidateSchema).max(40).optional(),
    clarification: clarificationSchema.optional(),
    steps: z.array(taskResultSchema).max(20).optional(),
    knowledgeSources: z.array(knowledgeSourceSchema).max(20).optional(),
    notices: z.array(z.enum(['MEMORY_READ_UNAVAILABLE', 'MEMORY_SAVE_UNAVAILABLE'])).max(2).optional(),
    durationMs: z.number().int().min(0).optional(),
  }).strict(),
  pending: pendingSchema.optional(),
}).strict().superRefine((result, context) => {
  if (JSON.stringify(result.pending?.question) !== JSON.stringify(result.response.clarification))
    context.addIssue({ code: 'custom', message: 'Checkpoint question mismatch' });
  const candidates = result.response.candidates;
  if (candidates && new Set(candidates.map((candidate) => candidate.id)).size !== candidates.length)
    context.addIssue({ code: 'custom', message: 'Duplicate saved candidate identity' });
});
// Durable envelope is versioned independently from the public UI transport.
export const executionCheckpointSchema = z.object({ version: z.literal(1), input: executionInputSchema,
  graph: graphCheckpointSchema.optional(), final: durableSchema.optional(),
  budget: runtimeBudgetSchema.optional(),
  coordinator: coordinatorCheckpointSchema.optional(),
  route: domainRouteSchema.optional(),
  preparation: clarificationPreparationSchema.optional(),
  context: z.object({ memory: z.object({ summary: z.string(), recentTurns: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })),
    preferences: z.array(z.object({ key: z.string(), value: z.string() })) }), degraded: z.boolean() }).strict().optional(),
  memory: z.object({ summary: z.string(), recentTurns: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })),
    preferences: z.array(z.object({ key: z.string(), value: z.string() })) }).optional(),
}).strict();
export type ExecutionCheckpoint = z.infer<typeof executionCheckpointSchema>;
export type PendingQuestion = z.infer<typeof pendingSchema>;
export type DurableResult = { version: 1; response: AgentChatResponse; pending?: PendingQuestion };
export type RunClaim = { requestId: string; conversationId: string; ownerToken: string; state: 'RUNNING' | 'COMPLETED' | 'FAILED'; resultJson: string | null; claimed: boolean; leaseUntil: string; checkpointJson?: string | null; checkpointVersion?: number };
const claimSchema = z.object({ requestId: z.string().uuid(), conversationId: z.string().uuid(), ownerToken: z.string().uuid(), state: z.enum(['RUNNING', 'COMPLETED', 'FAILED']), resultJson: z.string().nullable(), claimed: z.boolean(), leaseUntil: z.string().datetime({ offset: true }), checkpointJson: z.string().nullable().optional(), checkpointVersion: z.number().int().min(0).optional() });
export interface AgentRunStore {
  checkpoint(input: AgentChatRequest, ownerToken: string, expectedVersion: number, checkpoint: ExecutionCheckpoint): Promise<RunClaim>;
  resume(workspaceId: string, conversationId: string, requestId: string): Promise<RunClaim>;
  claim(input: AgentChatRequest): Promise<RunClaim>;
  complete(input: AgentChatRequest, ownerToken: string, result: DurableResult): Promise<void>;
  fail(input: AgentChatRequest, ownerToken: string, termination?: 'FAILED' | 'CANCELLED', reasonCode?: string): Promise<void>;
  get(workspaceId: string, conversationId: string, requestId: string): Promise<RunClaim | undefined>;
  latest(workspaceId: string, conversationId: string): Promise<DurableResult | undefined>;
}

export function parseDurableResult(value: string): DurableResult {
  // Schema validation does not grant authority: execution still validates the backend-owned candidate.
  return durableSchema.parse(JSON.parse(value));
}

export function createHttpRunStore(request: <T>(path: string, init?: RequestInit) => Promise<T>, serviceToken: string): AgentRunStore {
  if (serviceToken.length !== 64 || !/^[0-9a-f]{64}$/.test(serviceToken)) throw new Error('TEACHING_AGENT_SERVICE_TOKEN must contain 64 lowercase hexadecimal characters');
  // Only the checkpoint adapter owns this credential; never forward a browser-supplied header.
  const authenticated = <T>(path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('X-Agent-Service-Token', serviceToken);
    return request<T>(path, { ...init, headers, redirect: 'error' });
  };
  const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/agent/runs`;
  return {
    async checkpoint(input, ownerToken, expectedVersion, checkpoint) {
      executionCheckpointSchema.parse(checkpoint);
      const result = claimSchema.parse(await authenticated(`${base(input.workspaceId)}/${input.requestId}/checkpoint`, { method: 'PUT', body: JSON.stringify({ ownerToken, expectedVersion, checkpointJson: JSON.stringify(checkpoint) }) }));
      if (result.requestId !== input.requestId || result.conversationId !== input.conversationId || result.ownerToken !== ownerToken || result.state !== 'RUNNING' || result.checkpointVersion !== expectedVersion + 1) throw new Error('Checkpoint ownership mismatch');
      return result;
    },
    async resume(workspaceId, conversationId, requestId) {
      const result = claimSchema.parse(await authenticated(`${base(workspaceId)}/${requestId}/resume`, { method: 'POST', body: JSON.stringify({ conversationId }) }));
      if (result.requestId !== requestId || result.conversationId !== conversationId || !result.claimed || result.state !== 'RUNNING' || !result.checkpointJson || result.checkpointVersion === undefined) throw new Error('Invalid resume claim');
      return result;
    },
    async claim(input) {
      const fingerprint = createHash('sha256').update(JSON.stringify([input.conversationId, input.message, input.clarification])).digest('hex');
      const result = claimSchema.parse(await authenticated(`${base(input.workspaceId)}/${input.requestId}/claim`, { method: 'POST', body: JSON.stringify({ conversationId: input.conversationId, fingerprint, inputJson: JSON.stringify(input) }) }));
      if (result.requestId !== input.requestId || result.conversationId !== input.conversationId) throw new Error('Run identity mismatch');
      return result;
    },
    async complete(input, ownerToken, result) {
      parseDurableResult(JSON.stringify(result));
      await authenticated(`${base(input.workspaceId)}/${input.requestId}/result`, { method: 'PUT', body: JSON.stringify({ ownerToken, state: 'COMPLETED', resultJson: JSON.stringify(result) }) });
    },
    async fail(input, ownerToken, termination = 'FAILED', reasonCode) {
      await authenticated(`${base(input.workspaceId)}/${input.requestId}/result`, { method: 'PUT', body: JSON.stringify({ ownerToken, state: 'FAILED', resultJson: JSON.stringify({ version: 1, termination, ...(reasonCode ? { reasonCode } : {}) }) }) });
    },
    async get(workspaceId, conversationId, requestId) {
      const envelope = z.object({ run: claimSchema.nullable() }).parse(await authenticated<unknown>(`${base(workspaceId)}/conversations/${conversationId}/${requestId}`));
      const run = envelope.run;
      if (!run) return undefined;
      if (run.requestId !== requestId || run.conversationId !== conversationId) throw new Error('Run identity mismatch');
      return run;
    },
    async latest(workspaceId, conversationId) {
      const envelope = z.object({ run: claimSchema.nullable() }).parse(await authenticated<unknown>(`${base(workspaceId)}/conversations/${conversationId}/latest`));
      if (envelope.run === null) return undefined;
      const parsed = envelope.run;
      if (parsed.conversationId !== conversationId || parsed.state !== 'COMPLETED' || !parsed.resultJson) throw new Error('Invalid checkpoint');
      return parseDurableResult(parsed.resultJson);
    },
  };
}
