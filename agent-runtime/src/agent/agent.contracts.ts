import { z } from 'zod';
import { ConversationSessionStore, type ConversationTurn } from '../context/session-store.js';
import type { AgentClarification, CustomModelConfig, InvocationControl } from './stream-contract.js';
import { clarificationReplySchema } from './stream-contract.js';
import type { AgentControl } from '../infrastructure/redis-control.js';
import type { AgentRunStore } from '../infrastructure/run-store.js';
export type AgentRunSnapshot = {
  requestId: string; conversationId: string;
  state: 'RUNNING' | 'STOPPING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'UNKNOWN' | 'NOT_FOUND';
  reasonCode?: string;
  response?: AgentChatResponse;
  resumable?: boolean;
};

export const agentRequestSchema = z.object({
  workspaceId: z.string().uuid(),
  conversationId: z.string().uuid(),
  requestId: z.string().uuid(),
  message: z.string().trim().min(1).max(1_000),
  clarification: clarificationReplySchema.optional(),
});

export type AgentChatRequest = z.infer<typeof agentRequestSchema>;
export type ClarificationAnswer = { question: AgentClarification; values: Record<string, string> };
// Internal model context is separate from the bounded original business request.
export type AgentInvocationRequest = AgentChatRequest & { clarificationAnswers?: ClarificationAnswer[]; rootRequestId?: string; answeredQuestionIds?: string[] };

export type LessonCandidate = {
  kind: "LESSON";
  id: string;
  status: "READY_FOR_CONFIRMATION";
  preview: {
    subject: { id: string; name: string };
    lessonType: "ONE_TO_ONE" | "GROUP";
    participants: Array<{ id: string; displayName: string }>;
    plannedStartAt: string;
    plannedDurationMinutes: number;
  };
  expiresAt: string;
};

export type ConfirmationCandidate = {
  kind: "CONFIRMATION";
  id: string;
  status: "READY_FOR_CONFIRMATION";
  preview: {
    lesson: {
      id: string;
      subject: { name: string };
      lessonType: "ONE_TO_ONE" | "GROUP";
      participants: Array<{ id: string; displayName: string }>;
      plannedStartAt: string;
    };
    outcomeCode: string;
    actualDurationMinutes: number;
    actualAttendeeStudentIds: string[];
    teacherConfirmedHeadcount: number;
    countedMinutes: number;
    obligationMinutes: number;
    performanceMinutes: number;
    performancePay: { amountFen?: number | null; calculationStatus: string };
  };
  expiresAt: string;
};

export type RecurringScheduleCandidate = {
  kind: "RECURRING";
  id: string;
  status: "READY_FOR_CONFIRMATION";
  preview: {
    subject: { id: string; name: string };
    lessonType: "ONE_TO_ONE" | "GROUP";
    participants: Array<{ id: string; displayName: string }>;
    schedule: {
      effectiveFrom: string;
      effectiveUntil: string;
      weekdays: number[];
      occurrenceCount: number;
      occurrences: Array<{ plannedStartAt: string; plannedDurationMinutes: number }>;
      conflicts: Array<{ plannedStartAt: string; conflictingLessonId: string; conflictingLessonStartAt: string }>;
    };
  };
  expiresAt: string;
};

export type CatalogMutationCandidate = {
  kind: "CATALOG";
  id: string;
  status: "READY_FOR_CONFIRMATION" | "EXECUTED";
  preview: {
    type: "CREATE_STUDENT" | "UPDATE_STUDENT" | "CREATE_SUBJECT" | "UPDATE_SUBJECT";
    entityLabel: string;
    beforeDisplay?: string | null;
    afterDisplay: string;
    beforeStatus?: string | null;
    afterStatus: string;
  };
  expiresAt: string;
};

export type KnowledgeRuleCandidate = {
  kind: "KNOWLEDGE_RULE";
  id: string;
  status: "READY_FOR_CONFIRMATION" | "EXECUTED";
  preview: { title: string; content: string };
  expiresAt: string;
};

export type LessonMutationCandidate = {
  kind: "LESSON_MUTATION";
  id: string;
  status: "READY_FOR_CONFIRMATION" | "EXECUTED";
  preview: {
    type: "UPDATE" | "CANCEL";
    before: LessonCandidate["preview"] & { id: string; status: string; version: number };
    after?: LessonCandidate["preview"];
    reason?: string;
  };
  expiresAt: string;
};

export type AgentCandidate = LessonCandidate | ConfirmationCandidate | RecurringScheduleCandidate | CatalogMutationCandidate | KnowledgeRuleCandidate | LessonMutationCandidate;

export type AgentChatResponse = {
  answer: string;
  mode: "QUERY_OR_CANDIDATE";
  candidate?: AgentCandidate;
  candidates?: AgentCandidate[];
  steps?: import('../orchestration/teaching-coordinator.js').TaskResult[];
  clarification?: AgentClarification;
  knowledgeSources?: import('../retrieval/knowledge-retrieval.js').KnowledgeSource[];
  notices?: Array<'MEMORY_READ_UNAVAILABLE' | 'MEMORY_SAVE_UNAVAILABLE'>;
  durationMs?: number;
  traceId: string;
};

export type AgentMemoryContext = {
  summary: string;
  recentTurns: ConversationTurn[];
  preferences: Array<{ key: string; value: string }>;
};

export type AgentMemoryStore = {
  load(workspaceId: string, conversationId: string): Promise<AgentMemoryContext>;
  save(workspaceId: string, conversationId: string, memory: AgentMemoryContext): Promise<void>;
};

export type AgentInvoker = (input: AgentInvocationRequest, memory: AgentMemoryContext, traceId: string, cookie?: string, control?: InvocationControl) => Promise<Omit<AgentChatResponse, "mode" | "traceId">>;

export type AgentEventLogger = (event: string, fields: Record<string, string | number>) => void;

export type AgentServiceOptions = {
  invokeAgent: AgentInvoker;
  compactMemory?: (memory: AgentMemoryContext, turns: ConversationTurn[], input: AgentChatRequest, traceId: string, control: InvocationControl) => Promise<AgentMemoryContext>;
  sessions?: ConversationSessionStore;
  memoryStore?: AgentMemoryStore;
  runStore?: AgentRunStore;
  redisControl?: AgentControl;
  taskGateway?: import('../infrastructure/task-queue.js').TaskGateway;
  logEvent?: AgentEventLogger;
  dailyRequestLimit?: number;
  workspaceDailyRequestLimit?: number;
  ipRequestsPerMinute?: number;
  quotaGuard?: import('../infrastructure/quota-guard.js').QuotaGuard;
  withRequestContext?: <T>(cookie: string | undefined, action: () => Promise<T>) => Promise<T>;
  authorizeWorkspace?: (workspaceId: string) => Promise<void>;
  readCreatedStudent?: (workspaceId: string, candidateId: string) => Promise<string | undefined>;
  transcribeSpeech?: (audioBase64: string, language: string, signal?: AbortSignal) => Promise<{ text: string; durationSec: number; elapsedMs: number; model?: string }>;
  testModel?: (config: CustomModelConfig, signal?: AbortSignal) => Promise<{ ok: true; latencyMs: number; model: string }>;
  knowledgeStudio?: {
    inspect: (workspaceId: string, signal?: AbortSignal) => Promise<import('../retrieval/knowledge-retrieval.js').KnowledgeIndexStatus>;
    sync: (workspaceId: string, signal?: AbortSignal) => Promise<import('../retrieval/knowledge-retrieval.js').KnowledgeSyncResult>;
    searchTest: (workspaceId: string, query: string, signal?: AbortSignal) => Promise<import('../retrieval/knowledge-retrieval.js').KnowledgeSearchTestResult>;
    parseDocument?: (filename: string, contentBase64: string, visionMode: 'vlm' | 'ocr', signal?: AbortSignal) => Promise<{
      filename: string;
      format: string;
      markdown: string;
      stats: { pages: number; tables: number; ocrImages: number; chars: number; elapsedMs: number; visionEngine?: string };
    }>;
  };
};
export const AGENT_SERVICE_OPTIONS = Symbol("AGENT_SERVICE_OPTIONS");

export type AgentServiceResult = {
  status: number;
  body: AgentChatResponse | { code: string; message: string; traceId: string; details?: { fieldErrors: Record<string, string> } };
};
