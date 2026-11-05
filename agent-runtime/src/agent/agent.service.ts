import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { ControlUnavailable, type Admission } from '../infrastructure/redis-control.js';
import { z } from "zod";
import { ConversationSessionStore, type ConversationTurn } from "../context/session-store.js";
import type { InvocationControl } from './stream-contract.js';
import { clarificationErrors } from '../../../shared/clarification.js';
import { canResumeGraph } from '../orchestration/teaching-graph.js';
import { canResumeCoordinator } from '../orchestration/teaching-coordinator.js';
import { parseDurableResult, executionCheckpointSchema, type ExecutionCheckpoint, type PendingQuestion, type RunClaim } from '../infrastructure/run-store.js';

import { agentRequestSchema, AGENT_SERVICE_OPTIONS, type AgentServiceOptions, type AgentServiceResult, type AgentChatResponse, type AgentMemoryContext, type AgentMemoryStore, type AgentEventLogger, type AgentRunSnapshot, type AgentChatRequest, type AgentInvocationRequest } from './agent.contracts.js';
export type { AgentInvoker, AgentChatRequest, AgentChatResponse, AgentInvocationRequest } from './agent.contracts.js';
const REQUEST_CACHE_TTL_MS = 5 * 60 * 1_000;
const runIdentitySchema = z.object({ workspaceId: z.string().uuid(), conversationId: z.string().uuid(), requestId: z.string().uuid() }).strict();

@Injectable()
export class AgentService implements OnModuleDestroy {
  private readonly sessions: ConversationSessionStore;
  private readonly completedRequests = new Map<string, { expiresAt: number; response: AgentChatResponse }>();
  private readonly activeConversations = new Set<string>();
  private readonly activeRequests = new Map<string, { conversationId: string; controller: AbortController }>();
  private readonly requestInputs = new Map<string, { expiresAt: number; fingerprint: string }>();
  private readonly questions = new Map<string, PendingQuestion>();
  private readonly logEvent: AgentEventLogger;

  constructor(@Inject(AGENT_SERVICE_OPTIONS) private readonly options: AgentServiceOptions) {
    this.sessions = options.sessions ?? new ConversationSessionStore();
    this.logEvent = options.logEvent ?? (() => undefined);
  }

  async readiness() {
    const redis = this.options.redisControl ? await this.options.redisControl.health() : 'disabled';
    return { status: redis === 'down' ? 'unavailable' : 'ready', dependencies: { redis } };
  }

  async onModuleDestroy() {
    await this.options.redisControl?.close();
  }

  async handleChat(body: unknown, headers: { requestedWith?: string; cookie?: string }, control: InvocationControl & { onStart?: () => void } = {}, resume = false): Promise<AgentServiceResult> {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== "XMLHttpRequest") {
      return { status: 403, body: { code: "CSRF_REJECTED", message: "请求来源校验失败。", traceId } };
    }
    const parsed = agentRequestSchema.safeParse(body);
    if (!parsed.success) {
      return { status: 400, body: { code: "INVALID_AGENT_REQUEST", message: "工作区、会话或提问内容不合法。", traceId } };
    }
    try {
      const run = this.options.withRequestContext ?? (async <T>(_cookie: string | undefined, action: () => Promise<T>) => action());
      await run(headers.cookie, async () => this.options.authorizeWorkspace?.(parsed.data.workspaceId));
    } catch (error) {
      const status = getHttpStatus(error);
      return { status: status === 401 || status === 403 ? status : 502, body: {
        code: status === 401 ? "UNAUTHENTICATED" : status === 403 ? "WORKSPACE_FORBIDDEN" : "AGENT_AUTH_CHECK_FAILED",
        message: status === 401 ? "请先登录" : status === 403 ? "无权访问该工作区" : "AI 助手暂时无法验证工作区权限。",
        traceId,
      } };
    }

    const key = `${parsed.data.workspaceId}:${parsed.data.requestId}`;
    if (this.activeRequests.has(key)) return { status: 409, body: { code: 'AGENT_CONVERSATION_BUSY', message: '上一条请求仍在处理，请稍后查看结果。', traceId } };
    const controller = new AbortController();
    this.activeRequests.set(key, { conversationId: parsed.data.conversationId, controller });
    let admission: Admission | undefined;
    try {
      admission = await this.options.redisControl?.acquire(parsed.data, controller);
      if (admission && !admission.allowed) return { status: 429, body: { code: admission.code,
        message: admission.code === 'AGENT_RATE_LIMITED' ? '刚才问得有点密，稍等一会儿再试吧。' : '助手正在处理其他安排，请稍等片刻再试。', traceId } };
      return await this.executeChat(parsed.data, headers, { ...control, signal: control.signal ? AbortSignal.any([control.signal, controller.signal]) : controller.signal }, traceId, resume);
    } catch (error) {
      if (!(error instanceof ControlUnavailable)) throw error;
      return { status: 503, body: { code: 'AGENT_CONTROL_UNAVAILABLE', message: '助手暂时无法接着处理，请稍后再试。', traceId } };
    } finally {
      if (admission?.allowed) await admission.release().catch(() => {
        this.logEvent('agent_coordination', { traceId, workspaceId: parsed.data.workspaceId, status: 'RELEASE_FAILED' });
      });
      this.activeRequests.delete(key);
    }
  }

  async handleResume(body: unknown, headers: { requestedWith?: string; cookie?: string }): Promise<AgentServiceResult> {
    const traceId = crypto.randomUUID();
    const identity = runIdentitySchema.safeParse(body);
    if (headers.requestedWith !== 'XMLHttpRequest') return { status: 403, body: { code: 'CSRF_REJECTED', message: '请重新打开页面后再试。', traceId } };
    if (!identity.success || !this.options.runStore) return { status: 400, body: { code: 'INVALID_AGENT_REQUEST', message: '暂时无法继续这次处理。', traceId } };
    const { workspaceId, conversationId, requestId } = identity.data;
    try {
      const inContext = this.options.withRequestContext ?? (async <T>(_cookie: string | undefined, action: () => Promise<T>) => action());
      const run = await inContext(headers.cookie, async () => {
        await this.options.authorizeWorkspace?.(workspaceId);
        return this.options.runStore!.get(workspaceId, conversationId, requestId);
      });
      if (!run?.checkpointJson) throw new Error('Missing checkpoint');
      const saved = executionCheckpointSchema.parse(JSON.parse(run.checkpointJson));
      if ((saved.graph && !canResumeGraph(saved.graph)) || (saved.coordinator && !canResumeCoordinator(saved.coordinator))) return { status: 409, body: { code: 'AGENT_TOOL_OUTCOME_UNKNOWN', message: '有一步操作的结果还需要核对，暂时不能继续。', traceId } };
      const input = agentRequestSchema.parse(saved.input);
      if (input.workspaceId !== workspaceId || input.conversationId !== conversationId || input.requestId !== requestId) throw new Error('Run identity mismatch');
      return await this.handleChat(input, headers, {}, true);
    } catch (error) {
      const status = isServiceIdentityFailure(error) ? 503 : getHttpStatus(error);
      return { status: status === 401 || status === 403 || status === 409 ? status : 503, body: { code: status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'AGENT_RECOVERY_UNAVAILABLE', message: '暂时无法继续，请先核对处理结果。', traceId } };
    }
  }

  async handleRun(body: unknown, headers: { requestedWith?: string; cookie?: string }, cancel = false): Promise<{ status: number; body: AgentRunSnapshot | { code: string; message: string; traceId: string } }> {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== 'XMLHttpRequest') return { status: 403, body: { code: 'CSRF_REJECTED', message: '请求来源校验失败。', traceId } };
    const parsed = runIdentitySchema.safeParse(body);
    if (!parsed.success) return { status: 400, body: { code: 'INVALID_AGENT_REQUEST', message: '处理记录信息不完整。', traceId } };
    const { workspaceId, conversationId, requestId } = parsed.data;
    const inContext = <T>(action: () => Promise<T>) => (this.options.withRequestContext ?? (async (_cookie: string | undefined, fn: () => Promise<T>) => fn()))(headers.cookie, action);
    try {
      await inContext(async () => this.options.authorizeWorkspace?.(workspaceId));
      if (!this.options.runStore) throw new Error('Run persistence unavailable');
      const run = await inContext(() => this.options.runStore!.get(workspaceId, conversationId, requestId));
      const active = this.activeRequests.get(`${workspaceId}:${requestId}`);
      const local = active?.conversationId === conversationId ? active : undefined;
      const snapshot: AgentRunSnapshot = { requestId, conversationId, state: 'NOT_FOUND' };
      if (run?.state === 'COMPLETED') {
        if (!run.resultJson) throw new Error('Missing durable result');
        snapshot.response = parseDurableResult(run.resultJson).response;
        snapshot.state = 'COMPLETED';
      } else if (local) {
        if (cancel) local.controller.abort();
        snapshot.state = local.controller.signal.aborted ? 'STOPPING' : 'RUNNING';
      } else if (run?.state === 'FAILED') {
        // Old failure records have no termination marker; never infer cancellation from them.
        const marker = z.object({ version: z.literal(1), termination: z.enum(['FAILED', 'CANCELLED']).optional() }).strict().safeParse(JSON.parse(run.resultJson ?? '{}'));
        snapshot.state = marker.success && marker.data.termination === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
      } else if (run) {
        snapshot.state = cancel
          ? this.options.redisControl && await this.options.redisControl.cancel(parsed.data) ? 'STOPPING' : 'UNKNOWN'
          : Date.parse(run.leaseUntil) > Date.now() ? 'RUNNING' : 'UNKNOWN';
        const saved = run.checkpointJson ? executionCheckpointSchema.parse(JSON.parse(run.checkpointJson)) : undefined;
        snapshot.resumable = !cancel && Date.parse(run.leaseUntil) <= Date.now() && !!saved && (!saved.graph || canResumeGraph(saved.graph)) && (!saved.coordinator || canResumeCoordinator(saved.coordinator));
      }
      return { status: 200, body: snapshot };
    } catch (error) {
      const status = isServiceIdentityFailure(error) ? 503 : getHttpStatus(error);
      return { status: status === 401 || status === 403 ? status : 503, body: {
        code: status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'AGENT_RECOVERY_UNAVAILABLE',
        message: '暂时无法核对这次处理，请稍后查看。', traceId,
      } };
    }
  }

  private async executeChat(input: AgentChatRequest, headers: { requestedWith?: string; cookie?: string }, control: InvocationControl & { onStart?: () => void }, traceId: string, resume = false): Promise<AgentServiceResult> {
    const parsed = { data: input };
    pruneCompletedRequests(this.completedRequests);
    for (const [key, value] of this.requestInputs) if (value.expiresAt <= Date.now()) this.requestInputs.delete(key);
    const cacheKey = `${parsed.data.workspaceId}:${parsed.data.requestId}`;
    let claim: RunClaim | undefined;
    const inContext = <T>(action: () => Promise<T>) => (this.options.withRequestContext ?? (async (_cookie: string | undefined, fn: () => Promise<T>) => fn()))(headers.cookie, action);
    try {
      if (this.options.runStore) claim = await inContext(() => resume
        ? this.options.runStore!.resume(input.workspaceId, input.conversationId, input.requestId)
        : this.options.runStore!.claim(parsed.data));
    } catch (error) {
      const status = isServiceIdentityFailure(error) ? 503 : getHttpStatus(error);
      return { status: status === 401 || status === 403 || status === 409 ? status : 503, body: {
        code: status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : status === 409 ? getErrorCode(error) : 'AGENT_RECOVERY_UNAVAILABLE',
        message: '暂时无法确认这次处理的状态，请稍后再试。', traceId,
      } };
    }
    if (claim && !claim.claimed) {
      if (claim.state === 'COMPLETED' && claim.resultJson) {
        try {
          const saved = parseDurableResult(claim.resultJson);
          control.onStart?.();
          await control.onText?.(saved.response.answer);
          return { status: 200, body: saved.response };
        } catch { /* A corrupt checkpoint must not trigger a new execution. */ }
      }
      return { status: 409, body: { code: 'AGENT_RUN_NOT_REPLAYABLE', message: '这次处理尚未确认结束，暂未重复执行。请先核对待确认操作，再重新发起需求。', traceId } };
    }
    const cached = this.options.runStore ? undefined : this.completedRequests.get(cacheKey);
    const fingerprint = JSON.stringify([parsed.data.conversationId, parsed.data.message, parsed.data.clarification]);
    const previousInput = this.requestInputs.get(cacheKey);
    if (!resume && previousInput && previousInput.fingerprint !== fingerprint) return { status: 409, body: { code: 'AGENT_REQUEST_CONFLICT', message: '这次提问已发生变化，请重新发送。', traceId } };
    this.requestInputs.set(cacheKey, { expiresAt: Date.now() + REQUEST_CACHE_TTL_MS, fingerprint });
    if (cached && cached.expiresAt > Date.now()) {
      this.logEvent("agent_request", { traceId, workspaceId: parsed.data.workspaceId, requestId: parsed.data.requestId, status: "IDEMPOTENT_REPLAY" });
      control.onStart?.();
      await control.onText?.(cached.response.answer);
      return { status: 200, body: cached.response };
    }

    const conversationKey = parsed.data.workspaceId + ':' + parsed.data.conversationId;
    let restored: ExecutionCheckpoint | undefined;
    try {
      if (resume) {
        restored = executionCheckpointSchema.parse(JSON.parse(claim!.checkpointJson!));
        if (restored.input.workspaceId !== input.workspaceId || restored.input.conversationId !== input.conversationId || restored.input.requestId !== input.requestId) throw new Error('Checkpoint identity mismatch');
      }
    } catch {
      return { status: 503, body: { code: 'AGENT_RECOVERY_UNAVAILABLE', message: '暂时无法找回处理进度，请先核对已有安排。', traceId } };
    }
    for (const [key, value] of this.questions) if (value.expiresAt <= Date.now()) this.questions.delete(key);
    let pending = this.questions.get(conversationKey);
    try {
      if (this.options.runStore && !restored) pending = (await inContext(() => this.options.runStore!.latest(parsed.data.workspaceId, parsed.data.conversationId)))?.pending;
    } catch {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      return { status: 503, body: { code: 'AGENT_RECOVERY_UNAVAILABLE', message: '暂时无法找回上次补充的信息，请稍后再试。', traceId } };
    }
    if (pending && pending.expiresAt <= Date.now()) pending = undefined;
    const reply = parsed.data.clarification;
    if (!restored && reply && (!pending || pending.question.questionId !== reply.questionId)) {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      return { status: 409, body: { code: 'AGENT_CLARIFICATION_EXPIRED', message: '这个补充问题已过期，请重新发起需求。', traceId } };
    }
    const fieldErrors = !restored && reply && pending ? clarificationErrors(pending.question, reply.values) : {};
    if (Object.keys(fieldErrors).length) {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      return { status: 422, body: { code: 'AGENT_CLARIFICATION_INVALID', message: '还有几处需要补充，已填写的内容都在。', details: { fieldErrors }, traceId } };
    }
    if (!restored && reply && pending && pending.answers.length >= 8) {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      return { status: 409, body: { code: 'AGENT_CLARIFICATION_LIMIT', message: '这项需求已补充多次，请拆成较小的安排后重新发送。', traceId } };
    }
    const invocationInput: AgentInvocationRequest = restored ? restored.input : reply && pending ? { ...parsed.data, message: pending.originalMessage, clarificationAnswers: [...pending.answers, { question: pending.question, values: reply.values }] } : parsed.data;
    if (this.activeConversations.has(conversationKey)) {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      return { status: 409, body: { code: 'AGENT_CONVERSATION_BUSY', message: '上一条请求仍在处理，请稍后再试。', traceId } };
    }
    this.activeConversations.add(conversationKey);
    const startedAt = Date.now();
    let checkpointVersion = claim?.checkpointVersion ?? 0;
    let checkpointFailed = false;
    let finalizing = false;
    let snapshot: ExecutionCheckpoint = restored ?? { version: 1, input: invocationInput };
    const saveCheckpoint = async (checkpoint: ExecutionCheckpoint) => {
      try {
        const updated = await inContext(() => this.options.runStore!.checkpoint(input, claim!.ownerToken, checkpointVersion, checkpoint));
        checkpointVersion = updated.checkpointVersion!;
        snapshot = checkpoint;
      } catch (error) {
        checkpointFailed = true;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError' || getErrorCode(error)?.startsWith('AGENT_'))) throw error;
        throw Object.assign(new Error('Execution checkpoint unavailable'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
      }
    };
    try {
      control.signal?.throwIfAborted();
      if (claim?.claimed && !restored) await saveCheckpoint({ version: 1, input: invocationInput });
      control.onStart?.();
      const run = this.options.withRequestContext ?? (async <T>(_cookie: string | undefined, action: () => Promise<T>) => action());
      const { memory, invocation, degraded } = await run(headers.cookie, async () => {
        const { memory, degraded } = restored?.context ?? (restored?.memory ? { memory: restored.memory, degraded: false } : await loadMemory(this.options.memoryStore, this.sessions, parsed.data.workspaceId, parsed.data.conversationId, this.logEvent, traceId));
        if (claim?.claimed && !restored?.context) await saveCheckpoint({ ...snapshot, context: { memory, degraded } });
        control.signal?.throwIfAborted();
        const invocation = restored?.final ? restored.final.response : await this.options.invokeAgent(invocationInput, memory, traceId, headers.cookie, { ...control,
          ...(claim?.claimed ? {
            graphPersistence: { checkpoint: restored?.graph, save: async graph => saveCheckpoint({ ...snapshot, graph }) },
            budgetPersistence: { checkpoint: restored?.budget, save: async budget => saveCheckpoint({ ...snapshot, budget }) },
            coordinatorPersistence: { checkpoint: restored?.coordinator, save: async coordinator => saveCheckpoint({ ...snapshot, coordinator }) },
            routePersistence: { checkpoint: restored?.route, save: async route => saveCheckpoint({ ...snapshot, route }) },
            preparationPersistence: { checkpoint: restored?.preparation, save: async preparation => saveCheckpoint({ ...snapshot, preparation }) },
          } : {}),
        });
        control.signal?.throwIfAborted();
        return { memory, invocation, degraded };
      });
      const payload: AgentChatResponse = restored?.final ? { ...restored.final.response } : { ...invocation, mode: "QUERY_OR_CANDIDATE", traceId };
      if (degraded) payload.notices = ['MEMORY_READ_UNAVAILABLE'];
      const nextPending = restored?.final ? restored.final.pending : invocation.clarification ? { question: invocation.clarification, originalMessage: invocationInput.message, answers: invocationInput.clarificationAnswers ?? [], expiresAt: Date.now() + 30 * 60_000 } : undefined;
      const newTurns: ConversationTurn[] = [
        { role: "user", content: parsed.data.message },
        { role: "assistant", content: invocation.answer },
      ];
      const nextMemory = restored?.memory ?? compactMemory(memory, newTurns);
      // Freeze the result and the exact memory write before either external write.
      // Recovery repeats a replacement with identical data, never appends the turn again.
      finalizing = true;
      if (claim?.claimed) await saveCheckpoint(executionCheckpointSchema.parse({ ...snapshot, final: { version: 1, response: payload, pending: nextPending }, memory: nextMemory }));
      if (this.options.memoryStore) {
        try {
          const run = this.options.withRequestContext ?? (async <T>(_cookie: string | undefined, action: () => Promise<T>) => action());
          await run(headers.cookie, () => this.options.memoryStore!.save(parsed.data.workspaceId, parsed.data.conversationId, nextMemory));
        } catch {
          this.logEvent("agent_memory", { traceId, workspaceId: parsed.data.workspaceId, status: "SAVE_FAILED" });
          payload.notices = [...(payload.notices ?? []), 'MEMORY_SAVE_UNAVAILABLE'];
        }
      }
      control.signal?.throwIfAborted();
      if (claim?.claimed) await inContext(() => this.options.runStore!.complete(parsed.data, claim!.ownerToken, { version: 1, response: payload, pending: nextPending }));
      if (nextPending) this.questions.set(conversationKey, nextPending);
      else this.questions.delete(conversationKey);
      this.sessions.append(parsed.data.workspaceId, parsed.data.conversationId, newTurns);
      this.completedRequests.set(cacheKey, { expiresAt: Date.now() + REQUEST_CACHE_TTL_MS, response: payload });
      this.logEvent("agent_request", { traceId, workspaceId: parsed.data.workspaceId, requestId: parsed.data.requestId, status: "SUCCESS", durationMs: Date.now() - startedAt });
      return { status: 200, body: payload };
    } catch (error) {
      const coordinationLost = control.signal?.reason instanceof ControlUnavailable;
      const cancelled = control.signal?.aborted === true && !coordinationLost;
      const uncertain = checkpointFailed || finalizing || getErrorCode(error) === 'AGENT_TOOL_OUTCOME_UNKNOWN';
      if (claim?.claimed && !uncertain) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken, cancelled ? 'CANCELLED' : 'FAILED')).catch(() => undefined);
      const timedOut = !cancelled && isTimeoutError(error);
      this.logEvent("agent_error", {
        traceId,
        workspaceId: parsed.data.workspaceId,
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorCode: getErrorCode(error),
        httpStatus: getHttpStatus(error),
      });
      this.logEvent("agent_request", { traceId, workspaceId: parsed.data.workspaceId, requestId: parsed.data.requestId, status: timedOut ? "TIMEOUT" : "FAILED", durationMs: Date.now() - startedAt });
      const status = getHttpStatus(error);
      if (isServiceIdentityFailure(error)) {
        return { status: 503, body: { code: 'AGENT_RECOVERY_UNAVAILABLE', message: '助手暂时无法保存处理进度，请稍后再试。', traceId } };
      }
      if (coordinationLost && !uncertain) return { status: 503, body: { code: 'AGENT_CONTROL_UNAVAILABLE', message: '助手暂时中断了处理，请先核对已有结果，再继续安排。', traceId } };
      return { status: status === 401 || status === 403 ? status : timedOut ? 504 : 502, body: {
        code: status === 401 ? "UNAUTHENTICATED" : status === 403 ? "WORKSPACE_FORBIDDEN" : uncertain ? 'AGENT_RECOVERY_UNAVAILABLE' : cancelled ? 'AGENT_CANCELLED' : timedOut ? "AGENT_REQUEST_TIMEOUT" : "AGENT_QUERY_FAILED",
        message: status === 401 ? "请先登录" : status === 403 ? "无权访问该工作区" : uncertain ? '这次处理的结果还需要核对，已收到的内容会保留，请先找回结果。' : cancelled ? '已停止本次回复，未执行待确认的操作。' : timedOut ? "AI 助手响应超时，请稍后重试或使用人工页面继续操作。" : "AI 助手暂时无法完成请求，已收到的内容会保留，请稍后重试。",
        traceId,
      } };
    } finally {
      this.activeConversations.delete(conversationKey);
    }
  }
}

async function loadMemory(
  memoryStore: AgentMemoryStore | undefined,
  sessions: ConversationSessionStore,
  workspaceId: string,
  conversationId: string,
  logEvent: AgentEventLogger,
  traceId: string,
): Promise<{ memory: AgentMemoryContext; degraded: boolean }> {
  if (!memoryStore) return { memory: { summary: "", recentTurns: sessions.get(workspaceId, conversationId), preferences: [] }, degraded: false };
  try {
    return { memory: await memoryStore.load(workspaceId, conversationId), degraded: false };
  } catch (error) {
    if (getHttpStatus(error) === 401 || getHttpStatus(error) === 403) throw error;
    logEvent("agent_memory", { traceId, workspaceId, status: "LOAD_FAILED" });
    return { memory: { summary: "", recentTurns: sessions.get(workspaceId, conversationId), preferences: [] }, degraded: true };
  }
}

function compactMemory(memory: AgentMemoryContext, newTurns: ConversationTurn[]): AgentMemoryContext {
  const allTurns = [...memory.recentTurns, ...newTurns].filter((turn) => turn.content.trim().length > 0);
  const dropped = allTurns.slice(0, -6);
  return {
    preferences: memory.preferences,
    recentTurns: allTurns.slice(-6),
    summary: appendSummary(memory.summary, dropped),
  };
}

function appendSummary(existing: string, dropped: ConversationTurn[]): string {
  if (dropped.length === 0) return existing || "近期对话尚未压缩。";
  const snippets = dropped.map((turn) => `${turn.role === "user" ? "教师" : "助手"}：${turn.content.replace(/\s+/g, " ").slice(0, 180)}`);
  return [...(existing === "近期对话尚未压缩。" ? [] : [existing]), ...snippets].join("\n").slice(-2_000);
}

function isTimeoutError(error: unknown) {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function isServiceIdentityFailure(error: unknown) {
  const code = getErrorCode(error);
  return code === 'AGENT_SERVICE_FORBIDDEN' || code === 'AGENT_SERVICE_UNAVAILABLE';
}

function getHttpStatus(error: unknown) {
  return error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : 0;
}

function getErrorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "UNKNOWN";
}

function pruneCompletedRequests(cache: Map<string, { expiresAt: number; response: AgentChatResponse }>) {
  const now = Date.now();
  for (const [key, value] of cache) {
    if (value.expiresAt <= now) cache.delete(key);
  }
}
