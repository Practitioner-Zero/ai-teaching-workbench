import { coordinateTeaching, coordinatorResults, graphMessages, type CoordinatorCheckpoint, type WorkerRole } from '../orchestration/teaching-coordinator.js';
import { isDeterministicallySafeAnswer } from '../orchestration/fast-path.js';
import { buildScheduleClarification } from '../agent/schedule-clarification.js';
import { prepareClarification } from '../agent/clarification-policy.js';
import { DOMAIN_REVIEW_PROMPT, domainRouteSchema, runScopedTeachingRequest } from '../domain/domain-policy.js';
import { createDomainGuard } from '../models/domain-model.js';
import { createModelRuntime, modelUsage } from '../models/model-runtime.js';
import { structuredModel } from '../models/structured-output.js';
import { compactConversationMemory, memorySummaryRawSchema, normalizeMemorySummary, MEMORY_SUMMARY_PROMPT } from '../context/memory-compaction.js';
import { candidateKey, extractToolResults } from '../orchestration/tool-results.js';
import { createHttpRunStore } from './run-store.js';
import { connectRedisControl } from './redis-control.js';
import { createMemoryQuotaGuard, createRedisQuotaGuard } from './quota-guard.js';
import { createOllamaEmbeddings, readEmbeddingConfig } from '../retrieval/ollama-embeddings.js';
import { createMilvusRuleIndex, readMilvusRuleConfig } from '../retrieval/milvus-rule-index.js';
import { createRuleRetriever, extractKnowledgeEvidence } from '../retrieval/knowledge-retrieval.js';
import { createHttpReranker, readRerankConfig } from '../retrieval/http-reranker.js';
import type { AgentServiceOptions } from "../agent/agent.contracts.js";

import { createBackendClient } from './backend-client.js';
import { createTeachingData } from './teaching-data.js';
import { createAgentMemoryStore } from './agent-memory.js';
import { createModelFactory } from '../models/model-factory.js';
import { createTeachingAgentFactory } from '../orchestration/teaching-agent.js';
import { logEvent } from './telemetry.js';
import { messageText } from '../domain/message-text.js';
import { createLlamaRetriever, readLlamaRetrievalConfig } from '../retrieval/llama-retriever.js';
import { createTaskGateway, queueConnection } from './task-queue.js';
import { createDispatchClient } from './worker-dispatch.js';
import { z } from 'zod';
import { continueAfterApproval } from '../orchestration/schedule-student.js';

export function createRuntimeOptions(env: NodeJS.ProcessEnv, role: 'gateway' | 'worker' = 'gateway') {
function required(name: string) { const value = env[name]; if (!value) throw new Error(`Missing environment variable: ${name}`); return value; }
const configuration = {
  port: Number(env.PORT ?? 18081),
  backendBaseUrl: required("TEACHING_BACKEND_BASE_URL"),
  serviceToken: required("TEACHING_AGENT_SERVICE_TOKEN"),
  model: required("DEEPSEEK_MODEL"),
  guardModel: env.FAST_MODEL?.trim() || undefined,
  apiKey: required("DEEPSEEK_API_KEY"),
  baseUrl: required("DEEPSEEK_BASE_URL"),
};
// Validate before opening any Redis connections.
if (env.AGENT_QUEUE_ENABLED === 'true') {
  if (!env.REDIS_URL) throw new Error('Agent queue requires REDIS_URL');
  queueConnection(env.REDIS_URL);
}

const backend = createBackendClient(configuration.backendBaseUrl, configuration.serviceToken);
// Control traffic must never re-enter the scoped Worker grant mutex.
const dispatchBackend = createBackendClient(configuration.backendBaseUrl);
const dispatch = createDispatchClient(dispatchBackend.request, configuration.serviceToken);
const backendRequest = backend.request;
const backendFetch = backend.request;
const data = createTeachingData(backendRequest);
const { loadWorkspaceCatalog, loadTeachingSummary, loadPendingLessons } = data;
const createModel = createModelFactory(configuration);
const embeddingConfig = readEmbeddingConfig(env);
const retrievalConfig = readMilvusRuleConfig(env);
const rerankConfig = readRerankConfig(env);
const llamaConfig = readLlamaRetrievalConfig(env);
if (llamaConfig && !retrievalConfig) throw new Error('LlamaIndex hybrid retrieval requires semantic retrieval configuration');
if (retrievalConfig && !embeddingConfig) throw new Error('Milvus rule retrieval requires explicit embedding configuration');
const embeddings = embeddingConfig ? createOllamaEmbeddings(embeddingConfig) : undefined;
const ruleRetriever = createRuleRetriever({
  lexical: llamaConfig ? createLlamaRetriever(llamaConfig) : undefined,
  rerank: rerankConfig ? createHttpReranker(rerankConfig) : undefined,
  load: workspaceId => backendFetch(`/api/workspaces/${workspaceId}/agent/knowledge-rules`),
  semantic: retrievalConfig && embeddings ? {
    index: createMilvusRuleIndex(retrievalConfig, embeddings.model, embeddings.dimensions),
    embed: (texts, options) => embeddings.embed(texts, options),
    embeddingModel: embeddings.model,
  } : undefined,
});

const createTeachingQueryAgent = createTeachingAgentFactory({ ...data, backendRequest, ruleRetriever, requestSignal: backend.signal, createModel });
const serviceOptions: AgentServiceOptions = {
  withRequestContext: (cookie, action) => backend.withCookie(cookie, action),
  authorizeWorkspace: async (workspaceId) => { await backendRequest(`/api/workspaces/${workspaceId}/bootstrap`); },
  knowledgeStudio: {
    inspect: (workspaceId, signal) => ruleRetriever.inspect(workspaceId, signal),
    sync: (workspaceId, signal) => ruleRetriever.sync(workspaceId, signal),
    searchTest: (workspaceId, query, signal) => ruleRetriever.searchTest(workspaceId, query, signal),
    parseDocument: async (filename, contentBase64, visionMode, signal) => {
      const parserBaseUrl = (env.DOC_PARSER_URL ?? 'http://127.0.0.1:18083').replace(/\/$/, '');
      const res = await fetch(`${parserBaseUrl}/parse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename, contentBase64, visionMode }),
        signal,
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const detail = typeof (errBody as { detail?: unknown }).detail === 'string' ? (errBody as { detail: string }).detail : 'DOCUMENT_PARSE_FAILED';
        throw Object.assign(new Error(detail), { status: res.status, code: detail });
      }
      return res.json() as Promise<{
        filename: string;
        format: string;
        markdown: string;
        stats: { pages: number; tables: number; ocrImages: number; chars: number; elapsedMs: number; visionEngine?: string };
      }>;
    },
  },
  memoryStore: createAgentMemoryStore(backendRequest),
  runStore: createHttpRunStore(backendRequest, configuration.serviceToken),
  dailyRequestLimit: env.DAILY_AGENT_REQUEST_LIMIT ? Math.max(0, Number(env.DAILY_AGENT_REQUEST_LIMIT) || 0) : 0,
  transcribeSpeech: async (audioBase64, language, signal) => {
    const parserUrl = (env.DOC_PARSER_URL ?? 'http://127.0.0.1:18083').replace(/\/+$/, '');
    const res = await fetch(`${parserUrl}/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, language }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const detail = typeof (errBody as { detail?: unknown }).detail === 'string' ? (errBody as { detail: string }).detail : 'ASR_FAILED';
      throw Object.assign(new Error(detail), { status: res.status, code: detail });
    }
    return res.json() as Promise<{ text: string; durationSec: number; elapsedMs: number; model?: string }>;
  },
  testModel: async (config, signal) => {
    const startedAt = Date.now();
    const probeSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000);
    try {
      const probeModel = createModelFactory(config)('agent');
      await probeModel.invoke([{ role: 'user', content: 'ping' }], { signal: probeSignal });
      return { ok: true as const, latencyMs: Date.now() - startedAt, model: config.model };
    } catch (error) {
      const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 0;
      if (status === 401 || status === 403) {
        throw new Error('API Key 认证失败（401/403），请检查密钥是否正确或余额是否充足。');
      }
      if (status === 404) {
        throw new Error('接口地址或模型名称不存在（404），请检查 Base URL（通常以 /v1 结尾）和模型名。');
      }
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('连接超时（15 秒），请检查网络或 Base URL 是否可达。');
      }
      throw new Error('模型服务调用失败，请检查 Base URL、模型名称、API Key 及账号余额。');
    }
  },
  readCreatedStudent: async (workspaceId, candidateId) => {
    const receipt = z.object({ id: z.string().uuid(), kind: z.literal('CATALOG'),
      status: z.enum(['READY_FOR_CONFIRMATION', 'EXECUTING', 'EXECUTED', 'EXPIRED']), createdStudentId: z.string().uuid().nullish(),
    }).parse(await backendRequest(`/api/workspaces/${workspaceId}/agent/candidates/${candidateId}/status`));
    if (receipt.id !== candidateId) throw new Error('Candidate receipt identity mismatch');
    if (receipt.status !== 'EXECUTED' || !receipt.createdStudentId) return undefined;
    const catalog = await loadWorkspaceCatalog(workspaceId);
    return catalog.students.some(student => student.id === receipt.createdStudentId) ? receipt.createdStudentId : undefined;
  },
  compactMemory: async (memory, turns, input, traceId, control) => {
    const signal = AbortSignal.any([AbortSignal.timeout(20_000), ...(control.signal ? [control.signal] : [])]);
    const activeCreateModel = control.customModel ? createModelFactory(control.customModel) : createModel;
    const activeModelName = control.customModel?.model ?? configuration.model;
    const runtime = createModelRuntime({ traceId, workspaceId: input.workspaceId, requestId: input.requestId,
      model: activeModelName, signal, log: logEvent, persistence: control.budgetPersistence });
    return compactConversationMemory(memory, turns, async source => {
      const summary = await runtime.invoke('summary', () => structuredModel(activeCreateModel('guard'), memorySummaryRawSchema, 'teaching_memory_summary', normalizeMemorySummary).invoke([
        { role: 'system', content: MEMORY_SUMMARY_PROMPT }, { role: 'user', content: JSON.stringify(source) },
      ], { signal }));
      return { summary, ...modelUsage(summary) };
    });
  },
  invokeAgent: async (input, memory, traceId, cookie, control) => backend.withCookie(cookie, async () => {
    const signal = AbortSignal.any([AbortSignal.timeout(120_000), ...(control?.signal ? [control.signal] : [])]);
    return backend.withSignal(signal, async () => {
    const activeCreateModel = control?.customModel ? createModelFactory(control.customModel) : createModel;
    const activeModelName = control?.customModel?.model ?? configuration.model;
    const activeCreateTeachingQueryAgent = control?.customModel
      ? createTeachingAgentFactory({ ...data, backendRequest, ruleRetriever, requestSignal: backend.signal, createModel: activeCreateModel })
      : createTeachingQueryAgent;
    const runtime = createModelRuntime({ traceId, workspaceId: input.workspaceId, requestId: input.requestId, model: activeModelName, signal, log: logEvent, persistence: control?.budgetPersistence });
    const domainGuard = createDomainGuard(activeCreateModel('guard'));
    let lastHadStructuredPayload = false;
    return runScopedTeachingRequest({
      message: input.message,
      classify: async () => {
        if (control?.routePersistence?.checkpoint) return control.routePersistence.checkpoint;
        // Route A: 100% AI-driven unified agent handles domain boundaries & multi-intent directly in one loop.
        const directRoute = domainRouteSchema.parse({ scope: 'allowed', allowedRequests: [input.message.trim()], outsideRequests: [] });
        await control?.routePersistence?.save(directRoute);
        return directRoute;
      },
      invoke: async (scopedMessage, requests) => {
        let checkpoint: CoordinatorCheckpoint | undefined = control?.coordinatorPersistence?.checkpoint;
        const roleProgressLabel = (role: WorkerRole | undefined) => {
          switch (role) {
            case 'schedule': return '正在查阅课表与空档…';
            case 'records': return '正在核对课程记录…';
            case 'summary': return '正在汇总课时与课酬…';
            case 'catalog': return '正在查看学生与科目资料…';
            case 'knowledge': return '正在检索教学规则与备忘…';
            default: return '正在思考并调用工具…';
          }
        };
        const execute = async (task: string, role: WorkerRole | undefined, persistence?: import('../orchestration/teaching-graph.js').GraphPersistence) => {
          await control?.onProgress?.(`reason:${role ?? 'unified'}`, roleProgressLabel(role));
          const agent = await activeCreateTeachingQueryAgent(input.workspaceId, task, input.rootRequestId ?? input.requestId, traceId, memory, persistence, runtime, role, control?.onProgress);
          // Prefetch catalog snapshot so the AI has students/subjects/today immediately without an extra tool round-trip.
          const prefetchedCatalog = !persistence?.checkpoint && (!role || role === 'schedule' || role === 'catalog')
            ? await loadWorkspaceCatalog(input.workspaceId).catch(() => undefined)
            : undefined;
          const modelMessage = JSON.stringify({
            task,
            originalRequest: scopedMessage,
            clarificationAnswers: input.clarificationAnswers ?? [],
            ...(prefetchedCatalog ? { workspaceCatalog: prefetchedCatalog } : {}),
          });
          return agent.invoke({ messages: persistence?.checkpoint ? [] : [...memory.recentTurns, { role: 'user', content: modelMessage }] }, { signal, recursionLimit: 26 });
        };
        // Route A: Run the unified pure-AI agent in a single ReAct loop (no extra handoff/route LLM calls);
        // keep legacy coordinator resume only when resuming an existing multi-worker checkpoint.
        const result = checkpoint
          ? await coordinateTeaching({ requests, signal, persistence: { checkpoint, save: async value => {
            await control?.coordinatorPersistence?.save(value); checkpoint = structuredClone(value);
          } },
            plan: async () => {
              await control?.onProgress?.('handoff', '正在恢复之前的处理进度…');
              return runtime.invoke('handoff', () => domainGuard.handoff.invoke([
                { role: 'system', content: '逐项分配教学工作台任务，每个requestIndex必须出现且仅出现一次。schedule排课改课取消，records课后记录，catalog学生科目资料，knowledge机构规则，summary课时课酬查询，preferences回答偏好，help使用帮助。不要执行任务，不得遗漏、合并或添加事项。' },
                { role: 'user', content: JSON.stringify(requests) },
              ], { signal }));
            },
            execute: (task, role, persistence) => execute(task, role, persistence),
            prepareStudent: ({ name, questionId }) => backendRequest(`/api/workspaces/${input.workspaceId}/agent/catalog-mutation-candidates`, {
              method: 'POST', body: JSON.stringify({ command: { type: 'CREATE_STUDENT', displayName: name },
                sourceMessage: input.message, idempotencyKey: candidateKey(input.rootRequestId ?? input.requestId, 'schedule-student', questionId) }),
            }),
          })
          : await execute(scopedMessage, undefined, control?.graphPersistence);
        const extracted = extractToolResults(result.messages, input.answeredQuestionIds);
        const usedStudentCandidates = new Set(input.clarificationAnswers?.flatMap(({ question, values }) =>
          question.fields.flatMap(field => field.studentResolution?.type === 'WAIT_FOR_STUDENT' && values[field.id] === continueAfterApproval
            ? [field.studentResolution.candidateId] : [])));
        const candidates = extracted.candidates.filter(candidate => !usedStudentCandidates.has(candidate.id));
        let { clarification } = extracted;
        const evidence = extractKnowledgeEvidence(result.messages, input.workspaceId);
        const knowledgeEmpty = result.messages.some(message => message.getType() === 'tool' && message.name === 'get_knowledge_rules')
          && !evidence.failed && evidence.sources.length === 0;
        let knowledgeUnavailable = evidence.failed;
        if (!knowledgeUnavailable) {
          try { await ruleRetriever.verify(input.workspaceId, evidence.sources); }
          catch (error) {
            signal.throwIfAborted();
            if (error && typeof error === 'object' && 'status' in error && [401, 403].includes(Number(error.status))) throw error;
            knowledgeUnavailable = true;
          }
        }
        let generatedClarification = false;
        let clarificationTargetTaskIds = control?.preparationPersistence?.checkpoint?.targetTaskIds ?? [];
        let clarificationBindings = extracted.clarificationBindings;
        let questionTargets = control?.preparationPersistence?.checkpoint?.questionTargets ?? [];
        const persistedPreparation = control?.preparationPersistence?.checkpoint;
        const hasScheduleTask = Boolean(checkpoint && checkpoint.tasks.some((task) => task.role === 'schedule'));
        if (persistedPreparation) {
          clarification = persistedPreparation.clarification ?? clarification;
          clarificationBindings = persistedPreparation.bindings?.length ? persistedPreparation.bindings : clarificationBindings;
        } else if (hasScheduleTask && !clarification && !checkpoint?.tasks.some(task => task.graph?.cancelled)) {
          await control?.onProgress?.('schedule_intent', '正在核对排课必填信息…');
          const now = new Date();
          const timeZone = 'Asia/Shanghai';
          const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
          const weekday = new Intl.DateTimeFormat('zh-CN', { timeZone, weekday: 'long' }).format(now);
          const completeness = await runtime.invoke('schedule_intent', () => domainGuard.scheduleIntent.invoke([
            { role: 'system', content: '你只负责判断教师是否在处理排课，并按每节课列出缺少的字段。不要回答业务，不要猜测任何字段。若不是排课，items必须为空。批量排课要逐节保留。注意：上下文已给出当前日期(today/weekday/timeZone)，教师提到的相对日期（如今天、明天、后天、大后天、本周X、下周X）属于已明确提供 date，不得将 date 列入 missing；口语时间点（如晚上7点、上午9点半、19点）属于已明确提供 time，不得将 time 列入 missing。' },
            { role: 'user', content: JSON.stringify({ today, weekday, timeZone, request: scopedMessage, answers: input.clarificationAnswers, recentContext: memory.recentTurns.slice(-6), preparedCandidates: candidates.map((candidate) => candidate.kind === 'LESSON' ? candidate.preview : undefined).filter(Boolean) }) },
          ], { signal }));
          if (completeness.isScheduleRequest && completeness.items.some((item) => item.missing.length)) {
            // Ownership comes from actual schedule tasks; refuse a positional guess when counts differ.
            const scheduleTasks = checkpoint?.tasks.filter(task => task.role === 'schedule' && task.status === 'done') ?? [];
            if (scheduleTasks.length !== completeness.items.length)
              throw Object.assign(new Error('Schedule clarification target ambiguous'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
            clarificationTargetTaskIds = scheduleTasks.map(task => task.id);
            if (!clarificationTargetTaskIds.length) throw Object.assign(new Error('Schedule clarification target unavailable'), { code: 'AGENT_CHECKPOINT_UNAVAILABLE' });
            const catalog = await loadWorkspaceCatalog(input.workspaceId);
            const generated = buildScheduleClarification(completeness.items);
            const prepared = prepareClarification(generated, catalog);
            clarification = { ...prepared, questionId: crypto.randomUUID() };
            clarificationBindings = prepared.fields.map(field => ({ fieldId: field.id, questionId: clarification!.questionId, sourceFieldId: field.id }));
            // Item order and field ids are generated together, so field ownership is explicit.
            questionTargets = scheduleTasks.map((task, index) => ({ questionId: clarification!.questionId, taskId: task.id,
              fieldIds: prepared.fields.map(field => field.id).filter(id => id.startsWith(`lesson_${index + 1}_`)) }))
              .filter(target => target.fieldIds.length);
            generatedClarification = true;
          }
        }
        const mergedTargets = [...new Set([...questionTargets.map(target => target.taskId), ...clarificationTargetTaskIds])];
        // Tool-asked questions belong to the worker whose receipt produced them.
        const toolTargets = checkpoint?.tasks.flatMap(task => task.graph
          ? extractToolResults(graphMessages(task.graph), input.answeredQuestionIds).questionIds.map(questionId => ({ questionId, taskId: task.id }))
          : []) ?? [];
        const allQuestionTargets = [...questionTargets, ...toolTargets.filter(target =>
          !questionTargets.some(owned => owned.questionId === target.questionId && owned.taskId === target.taskId))];
        const allTargets = [...new Set([...mergedTargets, ...toolTargets.map(target => target.taskId)])];
        if (!persistedPreparation) await control?.preparationPersistence?.save({ clarification,
          questionIds: clarification ? [...new Set([clarification.questionId, ...extracted.questionIds])] : extracted.questionIds,
          bindings: clarificationBindings, questionTargets: allQuestionTargets, targetTaskIds: allTargets });
        const notices = [knowledgeUnavailable
          ? '机构规则这项暂时未能核对，请稍后重试；其他事项的结果已保留。'
          : knowledgeEmpty ? '机构规则这项暂时没有找到依据，相关结论还不能确定。' : '',
          generatedClarification ? '我把每节课要补的信息放在下面了，选好后我们接着安排。' : ''].filter(Boolean);
        lastHadStructuredPayload = Boolean(clarification || candidates.length);
        return { answer: [messageText(result.messages.at(-1)?.content), ...notices].filter(Boolean).join('\n\n'),
          candidate: candidates[0], candidates, clarification, steps: checkpoint ? coordinatorResults(checkpoint, input.answeredQuestionIds, allTargets) : undefined,
          knowledgeSources: knowledgeUnavailable ? [] : evidence.sources };
      },
      review: async (answer) => {
        if (isDeterministicallySafeAnswer(answer, lastHadStructuredPayload)) {
          return { safe: true };
        }
        await control?.onProgress?.('review', '正在复核回复内容…');
        return runtime.invoke('review', () => domainGuard.review.invoke([
          { role: 'system', content: DOMAIN_REVIEW_PROMPT },
          { role: 'user', content: JSON.stringify({ request: input.message, answer }) },
        ], { signal }));
      },
      onText: control?.onText,
    });
    });
  }),
  logEvent,
};

// Open network resources only after all configuration and adapters are valid.
const dispatchRunStore = createHttpRunStore(dispatchBackend.request, configuration.serviceToken);
serviceOptions.redisControl = env.REDIS_URL ? connectRedisControl(env.REDIS_URL) : undefined;
const quotaOptions = {
  globalDailyLimit: Math.max(0, Number(env.AGENT_DAILY_REQUEST_LIMIT ?? env.DAILY_AGENT_REQUEST_LIMIT ?? 0) || 0),
  workspaceDailyLimit: Math.max(0, Number(env.AGENT_WORKSPACE_DAILY_LIMIT ?? 0) || 0),
  ipRequestsPerMinute: Math.max(0, Number(env.AGENT_IP_RATE_LIMIT_PER_MIN ?? 20) || 0),
};
serviceOptions.quotaGuard = env.REDIS_URL
  ? createRedisQuotaGuard(env.REDIS_URL, quotaOptions)
  : createMemoryQuotaGuard(quotaOptions);
try {
  if (env.AGENT_QUEUE_ENABLED === 'true' && role === 'gateway') {
    serviceOptions.taskGateway = createTaskGateway({ url: env.REDIS_URL!, dispatch,
      backend: dispatchBackend, runStore: dispatchRunStore });
  }
} catch (error) {
  void serviceOptions.redisControl?.close();
  throw error;
}
return { port: configuration.port, host: '127.0.0.1', serviceOptions, backend, dispatch };
}
