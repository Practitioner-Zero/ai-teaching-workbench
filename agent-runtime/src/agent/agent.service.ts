import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { ControlUnavailable, type Admission } from '../infrastructure/redis-control.js';
import { createMemoryQuotaGuard, type QuotaGuard } from '../infrastructure/quota-guard.js';
import { traceOperation } from '../infrastructure/telemetry.js';
import { z } from "zod";
import { ConversationSessionStore, type ConversationTurn } from "../context/session-store.js";
import { compactConversationMemory } from '../context/memory-compaction.js';
import { customModelConfigSchema, type InvocationControl } from './stream-contract.js';
import { clarificationErrors } from '../../../shared/clarification.js';
import { canResumeGraph } from '../orchestration/teaching-graph.js';
import { canResumeCoordinator } from '../orchestration/teaching-coordinator.js';
import { continueClarification } from '../orchestration/clarification-continuation.js';
import { graphMessages } from '../orchestration/teaching-coordinator.js';
import { extractToolResults } from '../orchestration/tool-results.js';
import { chooseCancel, chooseCreate } from '../orchestration/schedule-student.js';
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
  private readonly quotaGuard: QuotaGuard;

  constructor(@Inject(AGENT_SERVICE_OPTIONS) private readonly options: AgentServiceOptions) {
    this.sessions = options.sessions ?? new ConversationSessionStore();
    this.logEvent = options.logEvent ?? (() => undefined);
    this.quotaGuard = options.quotaGuard ?? createMemoryQuotaGuard({
      globalDailyLimit: options.dailyRequestLimit ?? 0,
      workspaceDailyLimit: options.workspaceDailyRequestLimit ?? 0,
      ipRequestsPerMinute: options.ipRequestsPerMinute ?? 0,
    });
  }

  async readiness() {
    const redis = this.options.redisControl ? await this.options.redisControl.health() : 'disabled';
    const queue = this.options.taskGateway ? await this.options.taskGateway.health() : 'disabled';
    return { status: redis === 'down' || queue === 'down' ? 'unavailable' : 'ready', dependencies: { redis, queue } };
  }

  async onModuleDestroy() {
    try { await this.options.taskGateway?.close(); }
    finally {
      await this.options.redisControl?.close();
      await this.quotaGuard.close();
    }
  }

  async handleChat(body: unknown, headers: { requestedWith?: string; cookie?: string; clientIp?: string }, control: InvocationControl & { onStart?: () => void } = {}, resume = false): Promise<AgentServiceResult> {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== "XMLHttpRequest") {
      return { status: 403, body: { code: "CSRF_REJECTED", message: "请求来源校验失败。", traceId } };
    }
    const ipDecision = await this.quotaGuard.checkIpRate(headers.clientIp);
    if (!ipDecision.allowed) {
      return { status: 429, body: { code: "AGENT_IP_RATE_LIMITED", message: `请求有点频繁，请 ${ipDecision.retryAfterSec} 秒后再试。`, traceId } };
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

    if (this.options.taskGateway) return traceOperation('agent.gateway', { 'request.id': parsed.data.requestId, 'workspace.id': parsed.data.workspaceId },
      () => this.options.taskGateway!.submit(parsed.data, headers.cookie, control, resume), result => result.status === 200);
    const key = `${parsed.data.workspaceId}:${parsed.data.requestId}`;
    if (this.activeRequests.has(key)) return { status: 409, body: { code: 'AGENT_CONVERSATION_BUSY', message: '上一条请求仍在处理，请稍后查看结果。', traceId } };
    const controller = new AbortController();
    this.activeRequests.set(key, { conversationId: parsed.data.conversationId, controller });
    let admission: Admission | undefined;
    try {
      admission = await this.options.redisControl?.acquire(parsed.data, controller);
      if (admission && !admission.allowed) return { status: 429, body: { code: admission.code,
        message: admission.code === 'AGENT_RATE_LIMITED' ? '刚才问得有点密，稍等一会儿再试吧。' : '助手正在处理其他安排，请稍等片刻再试。', traceId } };
      return await traceOperation('agent.request', { 'request.id': parsed.data.requestId, 'workspace.id': parsed.data.workspaceId },
        () => this.executeChat(parsed.data, headers, { ...control, signal: control.signal ? AbortSignal.any([control.signal, controller.signal]) : controller.signal }, traceId, resume), result => result.status === 200);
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

  async handleResume(
    body: unknown,
    headers: { requestedWith?: string; cookie?: string; clientIp?: string },
    control: InvocationControl & { onStart?: () => void } = {},
  ): Promise<AgentServiceResult> {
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
      return await this.handleChat(input, headers, {
        ...control,
        onStart: () => {
          control.onStart?.();
          void control.onProgress?.('resume', '已读取上次进度，正在继续处理…');
        },
      }, true);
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
      const dispatch = await this.options.taskGateway?.lookup(parsed.data, headers.cookie, cancel);
      if (run?.state === 'COMPLETED') {
        if (!run.resultJson) throw new Error('Missing durable result');
        snapshot.response = parseDurableResult(run.resultJson).response;
        snapshot.state = 'COMPLETED';
      } else if (dispatch?.status === 'CANCELLED') {
        snapshot.state = 'CANCELLED';
      } else if (local) {
        if (cancel) local.controller.abort();
        snapshot.state = local.controller.signal.aborted ? 'STOPPING' : 'RUNNING';
      } else if (run?.state === 'FAILED') {
        // Old failure records have no termination marker; never infer cancellation from them.
        const marker = z.object({ version: z.literal(1), termination: z.enum(['FAILED', 'CANCELLED']).optional(), reasonCode: z.string().max(64).optional() }).strict().safeParse(JSON.parse(run.resultJson ?? '{}'));
        snapshot.state = marker.success && marker.data.termination === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
        if (marker.success && marker.data.reasonCode) snapshot.reasonCode = marker.data.reasonCode;
        try {
          const saved = run.checkpointJson ? executionCheckpointSchema.parse(JSON.parse(run.checkpointJson)) : undefined;
          snapshot.resumable = !cancel && !!saved && (!saved.graph || canResumeGraph(saved.graph)) && (!saved.coordinator || canResumeCoordinator(saved.coordinator));
        } catch {
          snapshot.resumable = false;
        }
      } else if (run) {
        snapshot.state = cancel
          ? this.options.redisControl && await this.options.redisControl.cancel(parsed.data) ? 'STOPPING' : 'UNKNOWN'
          : Date.parse(run.leaseUntil) > Date.now() ? 'RUNNING' : 'UNKNOWN';
        const saved = run.checkpointJson ? executionCheckpointSchema.parse(JSON.parse(run.checkpointJson)) : undefined;
        snapshot.resumable = !cancel && Date.parse(run.leaseUntil) <= Date.now() && !!saved && (!saved.graph || canResumeGraph(saved.graph)) && (!saved.coordinator || canResumeCoordinator(saved.coordinator));
      } else if (dispatch) {
        snapshot.state = dispatch.status === 'QUEUED' || dispatch.status === 'RUNNING' ? 'RUNNING' : 'UNKNOWN';
        if (cancel && dispatch.status === 'RUNNING') snapshot.state = this.options.redisControl && await this.options.redisControl.cancel(parsed.data) ? 'STOPPING' : 'UNKNOWN';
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
    let reply = parsed.data.clarification;
    if (!restored && !reply && pending?.question.fields.some(field => field.studentResolution)) {
      const [field] = pending.question.fields;
      const resolution = field.studentResolution;
      const message = input.message.replace(/[。！!\s]+$/u, '');
      if (pending.question.fields.length === 1 && resolution?.type === 'CHOOSE_STUDENT' &&
          ['新增该学生', '新增这个学生', '帮我新增该学生', `新增${resolution.name}`, `帮我新增${resolution.name}这个学生`].includes(message)) {
        reply = { questionId: pending.question.questionId, values: { [field.id]: chooseCreate } };
      } else {
        if (claim?.claimed) await inContext(() => this.options.runStore!.fail(input, claim!.ownerToken)).catch(() => undefined);
        return { status: 422, body: { code: 'AGENT_STUDENT_ACTION_REQUIRED', message: '请先用上面的卡片确认学生，原排课信息已保留。', traceId } };
      }
    }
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
    const createdStudents = new Map<string, string>();
    if (!restored && reply && pending) {
      try {
        for (const field of pending.question.fields) {
          const action = field.studentResolution;
          if (action?.type !== 'WAIT_FOR_STUDENT' || reply.values[field.id] === chooseCancel || createdStudents.has(action.candidateId)) continue;
          const studentId = await inContext(async () => this.options.readCreatedStudent?.(input.workspaceId, action.candidateId));
          if (!studentId) {
            if (claim?.claimed) await inContext(() => this.options.runStore!.fail(input, claim!.ownerToken)).catch(() => undefined);
            return { status: 409, body: { code: 'AGENT_STUDENT_APPROVAL_REQUIRED', message: '请先确认上面的新增学生操作。学生可用后，就能继续原排课。', traceId } };
          }
          createdStudents.set(action.candidateId, studentId);
        }
      } catch (error) {
        if (claim?.claimed) await inContext(() => this.options.runStore!.fail(input, claim!.ownerToken)).catch(() => undefined);
        const status = getHttpStatus(error);
        return { status: status === 401 || status === 403 ? status : 503, body: { code: status === 401 ? 'UNAUTHENTICATED'
          : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'AGENT_STUDENT_RECEIPT_UNAVAILABLE', message: '暂时无法核对学生新增结果，请稍后继续排课。', traceId } };
      }
    }
    let continuation: ReturnType<typeof continueClarification> | undefined;
    try {
      continuation = !restored && reply && pending?.continuation ? continueClarification(pending.continuation, reply.values, createdStudents) : undefined;
    } catch (error) {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      const code = getErrorCode(error) === 'AGENT_CLARIFICATION_INVALID' ? 'AGENT_CLARIFICATION_INVALID' : 'AGENT_CHECKPOINT_UNAVAILABLE';
      return { status: 409, body: { code, message: code === 'AGENT_CLARIFICATION_INVALID'
        ? '补充的信息和原安排对不上，请重新填写后提交。' : '这次补充无法安全接回原任务，请先核对已有安排。', traceId } };
    }
    const invocationInput: AgentInvocationRequest = restored ? restored.input : reply && pending ? { ...parsed.data, message: pending.originalMessage, clarificationAnswers: [...pending.answers, { question: pending.question, values: reply.values }],
      ...(continuation ? { rootRequestId: continuation.rootRequestId, answeredQuestionIds: continuation.answeredQuestionIds } : {}),
    } : parsed.data;
    if (!restored && !control.customModel) {
      const quotaDecision = await this.quotaGuard.consumeDailyQuota(parsed.data.workspaceId);
      if (!quotaDecision.allowed) {
        if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken, 'FAILED', quotaDecision.code)).catch(() => undefined);
        const msg = quotaDecision.code === 'AGENT_WORKSPACE_DAILY_LIMIT_REACHED'
          ? `你今天的免费体验额度（${quotaDecision.limit} 次）已用完，明天会自动恢复；也可以在「我的 → 自定义模型 API」填入个人密钥后不限次使用。`
          : '今天全站的公开体验额度已用完，明天会自动恢复；也可以在「我的 → 自定义模型 API」填入个人密钥后不限次使用。';
        return { status: 429, body: { code: quotaDecision.code, message: msg, traceId } };
      }
    }
    if (this.activeConversations.has(conversationKey)) {
      if (claim?.claimed) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken)).catch(() => undefined);
      return { status: 409, body: { code: 'AGENT_CONVERSATION_BUSY', message: '上一条请求仍在处理，请稍后再试。', traceId } };
    }
    this.activeConversations.add(conversationKey);
    const startedAt = Date.now();
    let checkpointVersion = claim?.checkpointVersion ?? 0;
    let checkpointFailed = false;
    let finalizing = false;
    let snapshot: ExecutionCheckpoint = restored ?? { version: 1, input: invocationInput,
      ...(continuation ? { graph: continuation.graph, coordinator: continuation.coordinator, route: continuation.route, budget: continuation.budget } : {}),
    };
    const saveCheckpoint = async (checkpoint: ExecutionCheckpoint) => {
      try {
        if (claim?.claimed) {
          const updated = await inContext(() => this.options.runStore!.checkpoint(input, claim!.ownerToken, checkpointVersion, checkpoint));
          checkpointVersion = updated.checkpointVersion!;
        }
        snapshot = checkpoint;
      } catch (error) {
        checkpointFailed = true;
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError' || getErrorCode(error)?.startsWith('AGENT_'))) throw error;
        throw Object.assign(new Error('Execution checkpoint unavailable'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
      }
    };
    try {
      control.signal?.throwIfAborted();
      if (claim?.claimed && !restored) await saveCheckpoint(snapshot);
      control.onStart?.();
      const run = this.options.withRequestContext ?? (async <T>(_cookie: string | undefined, action: () => Promise<T>) => action());
      const { memory, invocation, degraded } = await run(headers.cookie, async () => {
        const { memory, degraded } = restored?.context ?? (restored?.memory ? { memory: restored.memory, degraded: false } : await loadMemory(this.options.memoryStore, this.sessions, parsed.data.workspaceId, parsed.data.conversationId, this.logEvent, traceId));
        if (claim?.claimed && !restored?.context) await saveCheckpoint({ ...snapshot, context: { memory, degraded } });
        control.signal?.throwIfAborted();
        const invocation = restored?.final ? restored.final.response : await this.options.invokeAgent(invocationInput, memory, traceId, headers.cookie, { ...control,
            graphPersistence: { checkpoint: snapshot.graph, save: async graph => saveCheckpoint({ ...snapshot, graph }) },
            budgetPersistence: { checkpoint: snapshot.budget, save: async budget => saveCheckpoint({ ...snapshot, budget }) },
            coordinatorPersistence: { checkpoint: snapshot.coordinator, save: async coordinator => saveCheckpoint({ ...snapshot, coordinator }) },
            routePersistence: { checkpoint: snapshot.route, save: async route => saveCheckpoint({ ...snapshot, route }) },
            preparationPersistence: { checkpoint: snapshot.preparation, save: async preparation => saveCheckpoint({ ...snapshot, preparation }) },
        });
        control.signal?.throwIfAborted();
        return { memory, invocation, degraded };
      });
      const payload: AgentChatResponse = restored?.final ? { ...restored.final.response } : { ...invocation, mode: "QUERY_OR_CANDIDATE", traceId };
      if (degraded) payload.notices = [...new Set([...(payload.notices ?? []), 'MEMORY_READ_UNAVAILABLE' as const])];
      const sourceGraphs = snapshot.coordinator ? snapshot.coordinator.tasks.flatMap(task => task.graph ? [task.graph] : []) : snapshot.graph ? [snapshot.graph] : [];
      const questions = extractToolResults(sourceGraphs.flatMap(graphMessages), invocationInput.answeredQuestionIds).questionIds;
      const preparation = snapshot.preparation;
      const questionIds = questions.length ? questions : clarificationQuestionIds(invocation.clarification, preparation);
      const bindings = preparation?.bindings?.length ? preparation.bindings
        : invocation.clarification ? invocation.clarification.fields.map(field => ({ fieldId: field.id, questionId: invocation.clarification!.questionId, sourceFieldId: field.id })) : [];
      const questionTargets = preparation?.questionTargets ?? [];
      const targetTaskIds = preparation?.targetTaskIds ?? [];
      const hasContinuationState = !!snapshot.coordinator || !!snapshot.graph;
      const nextPending: PendingQuestion | undefined = restored?.final ? restored.final.pending : invocation.clarification ? {
        question: invocation.clarification, originalMessage: invocationInput.message, answers: invocationInput.clarificationAnswers ?? [], expiresAt: Date.now() + 30 * 60_000,
        // Without a checkpoint there is nothing safe to reopen; keep the legacy non-resumable question.
        ...(hasContinuationState && bindings.length ? { continuation: { rootRequestId: invocationInput.rootRequestId ?? invocationInput.requestId,
          answeredQuestionIds: invocationInput.answeredQuestionIds ?? [], questionIds, bindings, questionTargets, targetTaskIds,
          coordinator: snapshot.coordinator, graph: snapshot.graph, route: snapshot.route, budget: snapshot.budget } } : {}),
      } : undefined;
      const newTurns: ConversationTurn[] = [
        { role: "user", content: parsed.data.message },
        { role: "assistant", content: invocation.answer },
      ];
      // Freeze business results before optional summarization: recovery never repeats tools.
      finalizing = true;
      if (claim?.claimed && !restored?.final) await saveCheckpoint(executionCheckpointSchema.parse({ ...snapshot, final: { version: 1, response: payload, pending: nextPending } }));
      const memoryUnavailable = () => {
        payload.notices = [...new Set([...(payload.notices ?? []), 'MEMORY_SAVE_UNAVAILABLE' as const])];
        this.logEvent('agent_memory', { traceId, workspaceId: input.workspaceId, status: 'SAVE_FAILED' });
      };
      const rethrowControlFailure = (error: unknown) => {
        control.signal?.throwIfAborted();
        if (checkpointFailed || isServiceIdentityFailure(error) || getErrorCode(error) === 'AGENT_CHECKPOINT_UNAVAILABLE' || [401, 403].includes(getHttpStatus(error))) throw error;
      };
      let nextMemory = restored?.memory;
      if (!nextMemory && !payload.notices?.includes('MEMORY_SAVE_UNAVAILABLE')) {
        try {
          nextMemory = await run(headers.cookie, () => this.options.compactMemory
            ? this.options.compactMemory(memory, newTurns, invocationInput, traceId, { ...control,
              budgetPersistence: { checkpoint: snapshot.budget, save: async budget => saveCheckpoint({ ...snapshot, budget }) } })
            : compactConversationMemory(memory, newTurns));
        } catch (error) { rethrowControlFailure(error); memoryUnavailable(); }
      }
      // Carry final shared usage into a subsequent clarification, including summary attempts.
      if (nextPending?.continuation) nextPending.continuation.budget = snapshot.budget;
      if (claim?.claimed) await saveCheckpoint(executionCheckpointSchema.parse({ ...snapshot, final: { version: 1, response: payload, pending: nextPending }, memory: nextMemory }));
      if (this.options.memoryStore && nextMemory) {
        try {
          const run = this.options.withRequestContext ?? (async <T>(_cookie: string | undefined, action: () => Promise<T>) => action());
          await run(headers.cookie, () => this.options.memoryStore!.save(parsed.data.workspaceId, parsed.data.conversationId, nextMemory));
        } catch (error) { rethrowControlFailure(error); memoryUnavailable(); }
      }
      control.signal?.throwIfAborted();
      const totalDurationMs = Math.max(1, Date.now() - startedAt);
      payload.durationMs = totalDurationMs;
      if (claim?.claimed) await inContext(() => this.options.runStore!.complete(parsed.data, claim!.ownerToken, { version: 1, response: payload, pending: nextPending }));
      if (nextPending) this.questions.set(conversationKey, nextPending);
      else this.questions.delete(conversationKey);
      this.sessions.append(parsed.data.workspaceId, parsed.data.conversationId, newTurns);
      this.completedRequests.set(cacheKey, { expiresAt: Date.now() + REQUEST_CACHE_TTL_MS, response: payload });
      this.logEvent("agent_request", { traceId, workspaceId: parsed.data.workspaceId, requestId: parsed.data.requestId, status: "SUCCESS", durationMs: totalDurationMs });
      return { status: 200, body: payload };
    } catch (error) {
      const coordinationLost = control.signal?.reason instanceof ControlUnavailable;
      const cancelled = control.signal?.aborted === true && !coordinationLost;
      const errorCode = getErrorCode(error);
      const uncertain = coordinationLost || checkpointFailed || finalizing || errorCode === 'AGENT_TOOL_OUTCOME_UNKNOWN';
      const timedOut = !cancelled && isTimeoutError(error);
      const status = getHttpStatus(error);
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      const modelAuthFailed = !cancelled && (errorName === 'AuthenticationError' || errorName === 'PermissionDeniedError' || (Boolean(control.customModel) && (status === 401 || status === 403)));
      const rateLimited = !cancelled && (status === 429 || errorName === 'RateLimitError');
      const budgetExceeded = !cancelled && errorCode === 'AGENT_BUDGET_EXCEEDED';
      const contextExceeded = !cancelled && errorCode === 'AGENT_CONTEXT_EXCEEDED';
      const modelUnavailable = !cancelled && !timedOut && !modelAuthFailed && !rateLimited && (errorName === 'APIConnectionError' || errorName === 'InternalServerError' || errorName === 'NotFoundError');
      const classifiedCode = !modelAuthFailed && status === 401 ? 'UNAUTHENTICATED'
        : !modelAuthFailed && status === 403 ? 'WORKSPACE_FORBIDDEN'
          : uncertain ? 'AGENT_RECOVERY_UNAVAILABLE'
            : cancelled ? 'AGENT_CANCELLED'
              : timedOut ? 'AGENT_REQUEST_TIMEOUT'
                : contextExceeded ? 'AGENT_CONTEXT_EXCEEDED'
                  : budgetExceeded ? 'AGENT_BUDGET_EXCEEDED'
                    : rateLimited ? 'AGENT_RATE_LIMITED'
                      : modelAuthFailed ? 'AGENT_MODEL_AUTH_FAILED'
                        : modelUnavailable ? 'AGENT_MODEL_UNAVAILABLE'
                          : 'AGENT_QUERY_FAILED';
      if (claim?.claimed && !uncertain) await inContext(() => this.options.runStore!.fail(parsed.data, claim!.ownerToken, cancelled ? 'CANCELLED' : 'FAILED', classifiedCode)).catch(() => undefined);
      const zodIssues = error instanceof z.ZodError
        ? error.issues.slice(0, 5).map(issue => `${issue.path.join('.') || '<root>'}:${issue.code}`).join(', ')
        : undefined;
      this.logEvent("agent_error", {
        traceId,
        workspaceId: parsed.data.workspaceId,
        errorName,
        errorCode,
        httpStatus: status,
        ...(zodIssues ? { zodIssues } : {}),
      });
      this.logEvent("agent_request", { traceId, workspaceId: parsed.data.workspaceId, requestId: parsed.data.requestId, status: timedOut ? "TIMEOUT" : "FAILED", durationMs: Date.now() - startedAt });
      if (isServiceIdentityFailure(error)) {
        return { status: 503, body: { code: 'AGENT_RECOVERY_UNAVAILABLE', message: '助手暂时无法保存处理进度，请稍后再试。', traceId } };
      }
      if (coordinationLost) return { status: 503, body: { code: 'AGENT_CONTROL_UNAVAILABLE', message: '刚才连接出现短暂波动，处理已暂停；请先看一眼课表再继续安排。', traceId } };
      const responseStatus = !modelAuthFailed && (status === 401 || status === 403) ? status : rateLimited ? 429 : timedOut ? 504 : 502;
      const humanMessage: Record<string, string> = {
        UNAUTHENTICATED: '登录状态已过期，请重新登录后继续。',
        WORKSPACE_FORBIDDEN: '当前账号无权访问这个工作区。',
        AGENT_RECOVERY_UNAVAILABLE: '刚才连接中断，暂不确定最后一步是否完成；请先核对课表，避免重复排课。',
        AGENT_CANCELLED: '你刚刚暂停了回复或切换了页面，课表与课酬账目未发生改动。',
        AGENT_REQUEST_TIMEOUT: '这次思考等待时间较长，为免久等已自动停下；请先核对已有结果，再继续安排。',
        AGENT_CONTEXT_EXCEEDED: '本次查询涉及的课程数据较多，建议点右上角「+ 新对话」或缩小日期范围后再试。',
        AGENT_BUDGET_EXCEEDED: '这句话包含的安排步骤较多，建议拆成一两句更具体的指令再试。',
        AGENT_RATE_LIMITED: '当前提问较密集或模型通道正忙，稍等几秒再试即可。',
        AGENT_MODEL_AUTH_FAILED: '自定义模型密钥未通过校验或余额不足，请到「我的 → 自定义模型 API」核对。',
        AGENT_MODEL_UNAVAILABLE: '模型服务暂时没有响应，可能是网络波动或通道繁忙；请先核对已有结果，再继续安排。',
        AGENT_QUERY_FAILED: '刚才网络或模型通道出现波动，回复未能完整送达；请先核对已有结果，再继续安排。',
      };
      return { status: responseStatus, body: {
        code: classifiedCode,
        message: humanMessage[classifiedCode] ?? humanMessage.AGENT_QUERY_FAILED,
        traceId,
      } };
    } finally {
      this.activeConversations.delete(conversationKey);
    }
  }

  async handleKnowledgeStatus(body: unknown, headers: { requestedWith?: string; cookie?: string }) {
    return this.handleKnowledgeAction(body, headers, false, async (workspaceId, signal) =>
      this.options.knowledgeStudio!.inspect(workspaceId, signal));
  }

  async handleKnowledgeSync(body: unknown, headers: { requestedWith?: string; cookie?: string }) {
    return this.handleKnowledgeAction(body, headers, false, async (workspaceId, signal) =>
      this.options.knowledgeStudio!.sync(workspaceId, signal));
  }

  async handleKnowledgeSearch(body: unknown, headers: { requestedWith?: string; cookie?: string }) {
    return this.handleKnowledgeAction(body, headers, true, async (workspaceId, signal, query) =>
      this.options.knowledgeStudio!.searchTest(workspaceId, query!, signal));
  }

  async handleKnowledgeParseFile(body: unknown, headers: { requestedWith?: string; cookie?: string }) {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== 'XMLHttpRequest') {
      return { status: 403, body: { code: 'CSRF_REJECTED', message: '请求来源校验失败。', traceId } };
    }
    const parsed = z.object({
      workspaceId: z.string().uuid(),
      filename: z.string().trim().min(1).max(255),
      contentBase64: z.string().min(1).max(21 * 1024 * 1024),
      visionMode: z.enum(['vlm', 'ocr']).optional().default('vlm'),
    }).strict().safeParse(body);
    if (!parsed.success) {
      return { status: 400, body: { code: 'INVALID_DOCUMENT_UPLOAD', message: '文件格式或大小不合规（请控制在 15MB 以内）。', traceId } };
    }
    if (!this.options.knowledgeStudio?.parseDocument) {
      return { status: 503, body: { code: 'DOC_PARSER_UNAVAILABLE', message: '本地文档解析与多模态识别服务暂未启动。', traceId } };
    }
    const signal = AbortSignal.timeout(180_000);
    const inContext = this.options.withRequestContext ?? (async <R>(_cookie: string | undefined, fn: () => Promise<R>) => fn());
    try {
      const data = await inContext(headers.cookie, async () => {
        await this.options.authorizeWorkspace?.(parsed.data.workspaceId);
        return this.options.knowledgeStudio!.parseDocument!(parsed.data.filename, parsed.data.contentBase64, parsed.data.visionMode, signal);
      });
      return { status: 200, body: data };
    } catch (error) {
      const status = getHttpStatus(error);
      return {
        status: status === 401 || status === 403 || status === 400 || status === 413 ? status : 502,
        body: {
          code: status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'DOC_PARSE_FAILED',
          message: status === 401 ? '请先登录' : status === 403 ? '无权访问该工作区' : status === 413 ? '文件超过 15MB 限制，请压缩后再传。' : '文档解析或图片识别没成功，请检查文件是否损坏或加密。',
          traceId,
        },
      };
    }
  }

  async handleSpeechTranscribe(body: unknown, headers: { requestedWith?: string; cookie?: string }) {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== 'XMLHttpRequest') {
      return { status: 403, body: { code: 'CSRF_REJECTED', message: '请求来源校验失败。', traceId } };
    }
    const parsed = z.object({
      workspaceId: z.string().uuid(),
      audioBase64: z.string().min(16).max(14_000_000),
      language: z.string().min(2).max(10).default('zh'),
    }).strict().safeParse(body);
    if (!parsed.success) {
      return { status: 400, body: { code: 'INVALID_SPEECH_REQUEST', message: '语音数据格式无效，请重新录音。', traceId } };
    }
    if (!this.options.transcribeSpeech) {
      return { status: 503, body: { code: 'SPEECH_UNAVAILABLE', message: '本地语音转文字服务暂未启用。', traceId } };
    }
    const signal = AbortSignal.timeout(90_000);
    const inContext = this.options.withRequestContext ?? (async <R>(_cookie: string | undefined, fn: () => Promise<R>) => fn());
    try {
      const data = await inContext(headers.cookie, async () => {
        await this.options.authorizeWorkspace?.(parsed.data.workspaceId);
        return this.options.transcribeSpeech!(parsed.data.audioBase64, parsed.data.language, signal);
      });
      return { status: 200, body: data };
    } catch (error) {
      const status = getHttpStatus(error);
      return {
        status: status === 401 || status === 403 ? status : 502,
        body: {
          code: status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'SPEECH_TRANSCRIBE_FAILED',
          message: status === 401 ? '请先登录' : status === 403 ? '无权访问该工作区' : '本地语音转文字失败，请稍后重试。',
          traceId,
        },
      };
    }
  }

  async handleModelTest(
    body: unknown,
    headers: { requestedWith?: string; cookie?: string },
  ): Promise<{ status: number; body: { ok: true; latencyMs: number; model: string } | { code: string; message: string; traceId: string } }> {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== 'XMLHttpRequest') {
      return { status: 403, body: { code: 'CSRF_REJECTED', message: '请求来源校验失败。', traceId } };
    }
    const schema = z.object({
      workspaceId: z.string().uuid(),
      baseUrl: customModelConfigSchema.shape.baseUrl,
      model: customModelConfigSchema.shape.model,
      apiKey: customModelConfigSchema.shape.apiKey,
    }).strict();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return { status: 400, body: { code: 'INVALID_CUSTOM_MODEL_CONFIG', message: '请完整填写有效的 Base URL、模型名称和 API Key。', traceId } };
    }
    if (!this.options.testModel) {
      return { status: 503, body: { code: 'MODEL_TEST_UNAVAILABLE', message: '当前环境未启用模型连通性测试。', traceId } };
    }
    const signal = AbortSignal.timeout(20_000);
    const inContext = this.options.withRequestContext ?? (async <R>(_cookie: string | undefined, fn: () => Promise<R>) => fn());
    try {
      const data = await inContext(headers.cookie, async () => {
        await this.options.authorizeWorkspace?.(parsed.data.workspaceId);
        return this.options.testModel!({
          baseUrl: parsed.data.baseUrl,
          model: parsed.data.model,
          apiKey: parsed.data.apiKey,
        }, signal);
      });
      return { status: 200, body: data };
    } catch (error) {
      const status = getHttpStatus(error);
      if (status === 401 || status === 403) {
        return {
          status,
          body: {
            code: status === 401 ? 'UNAUTHENTICATED' : 'WORKSPACE_FORBIDDEN',
            message: status === 401 ? '请先登录' : '无权访问该工作区',
            traceId,
          },
        };
      }
      const message = error instanceof Error && error.message ? error.message : '连接模型服务失败，请检查 Base URL、模型名称与 API Key。';
      return {
        status: 502,
        body: { code: 'MODEL_TEST_FAILED', message, traceId },
      };
    }
  }

  private async handleKnowledgeAction<T>(
    body: unknown,
    headers: { requestedWith?: string; cookie?: string },
    requireQuery: boolean,
    action: (workspaceId: string, signal: AbortSignal, query?: string) => Promise<T>,
  ): Promise<{ status: number; body: T | { code: string; message: string; traceId: string } }> {
    const traceId = crypto.randomUUID();
    if (headers.requestedWith !== 'XMLHttpRequest') {
      return { status: 403, body: { code: 'CSRF_REJECTED', message: '请求来源校验失败。', traceId } };
    }
    const schema = requireQuery
      ? z.object({ workspaceId: z.string().uuid(), query: z.string().trim().min(1).max(1000) }).strict()
      : z.object({ workspaceId: z.string().uuid() }).strict();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return { status: 400, body: { code: 'INVALID_AGENT_REQUEST', message: requireQuery ? '请输入有效的检索测试问题。' : '工作区标识不合法。', traceId } };
    }
    if (!this.options.knowledgeStudio) {
      return { status: 503, body: { code: 'KNOWLEDGE_STUDIO_UNAVAILABLE', message: '知识库检索服务暂不可用。', traceId } };
    }
    const signal = AbortSignal.timeout(30_000);
    const inContext = this.options.withRequestContext ?? (async <R>(_cookie: string | undefined, fn: () => Promise<R>) => fn());
    try {
      const data = await inContext(headers.cookie, async () => {
        await this.options.authorizeWorkspace?.(parsed.data.workspaceId);
        const query = 'query' in parsed.data && typeof parsed.data.query === 'string' ? parsed.data.query : undefined;
        return action(parsed.data.workspaceId, signal, query);
      });
      return { status: 200, body: data };
    } catch (error) {
      const status = getHttpStatus(error);
      return {
        status: status === 401 || status === 403 ? status : 502,
        body: {
          code: status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'WORKSPACE_FORBIDDEN' : 'KNOWLEDGE_STUDIO_FAILED',
          message: status === 401 ? '请先登录' : status === 403 ? '无权访问该工作区' : '知识库向量或检索服务暂时不可用，请稍后重试。',
          traceId,
        },
      };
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
    if (isServiceIdentityFailure(error) || getHttpStatus(error) === 401 || getHttpStatus(error) === 403) throw error;
    logEvent("agent_memory", { traceId, workspaceId, status: "LOAD_FAILED" });
    return { memory: { summary: "", recentTurns: sessions.get(workspaceId, conversationId), preferences: [] }, degraded: true };
  }
}

/** Falls back to the rendered question only when no tool receipt named its source question. */
function clarificationQuestionIds(question: AgentChatResponse['clarification'], preparation: ExecutionCheckpoint['preparation']): string[] {
  if (preparation?.questionIds?.length) return preparation.questionIds;
  return question ? [...new Set([question.questionId, ...(preparation?.bindings ?? []).map(binding => binding.questionId)])] : [];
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
