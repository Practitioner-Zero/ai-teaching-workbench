import { coordinateTeaching, type WorkerRole } from '../orchestration/teaching-coordinator.js';
import { buildScheduleClarification } from '../agent/schedule-clarification.js';
import { prepareClarification } from '../agent/clarification-policy.js';
import { DOMAIN_ROUTE_PROMPT, DOMAIN_REVIEW_PROMPT, domainRouteSchema, runScopedTeachingRequest } from '../domain/domain-policy.js';
import { createDomainGuard } from '../models/domain-model.js';
import { createModelRuntime } from '../models/model-runtime.js';
import { extractToolResults } from '../orchestration/tool-results.js';
import { createHttpRunStore } from './run-store.js';
import { connectRedisControl } from './redis-control.js';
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

export function createRuntimeOptions(env: NodeJS.ProcessEnv) {
function required(name: string) { const value = env[name]; if (!value) throw new Error(`Missing environment variable: ${name}`); return value; }
const configuration = {
  port: Number(env.PORT ?? 18081),
  backendBaseUrl: required("TEACHING_BACKEND_BASE_URL"),
  serviceToken: required("TEACHING_AGENT_SERVICE_TOKEN"),
  model: required("DEEPSEEK_MODEL"),
  apiKey: required("DEEPSEEK_API_KEY"),
  baseUrl: required("DEEPSEEK_BASE_URL"),
};

const backend = createBackendClient(configuration.backendBaseUrl);
const backendRequest = backend.request;
const backendFetch = backend.request;
const data = createTeachingData(backendRequest);
const { loadWorkspaceCatalog } = data;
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
  } : undefined,
});

const createTeachingQueryAgent = createTeachingAgentFactory({ ...data, backendRequest, ruleRetriever, requestSignal: backend.signal, createModel });
const serviceOptions: AgentServiceOptions = {
  redisControl: env.REDIS_URL ? connectRedisControl(env.REDIS_URL) : undefined,
  withRequestContext: (cookie, action) => backend.withCookie(cookie, action),
  authorizeWorkspace: async (workspaceId) => { await backendRequest(`/api/workspaces/${workspaceId}/bootstrap`); },
  memoryStore: createAgentMemoryStore(backendRequest),
  runStore: createHttpRunStore(backendRequest, configuration.serviceToken),
  invokeAgent: async (input, memory, traceId, cookie, control) => backend.withCookie(cookie, async () => {
    const signal = AbortSignal.any([AbortSignal.timeout(60_000), ...(control?.signal ? [control.signal] : [])]);
    return backend.withSignal(signal, async () => {
    const runtime = createModelRuntime({ traceId, workspaceId: input.workspaceId, requestId: input.requestId, model: configuration.model, signal, log: logEvent, persistence: control?.budgetPersistence });
    const domainGuard = createDomainGuard(createModel('guard'));
    return runScopedTeachingRequest({
      message: input.message,
      classify: async () => {
        if (control?.routePersistence?.checkpoint) return control.routePersistence.checkpoint;
        const route = domainRouteSchema.parse(await runtime.invoke('route', () => domainGuard.route.invoke([
        { role: 'system', content: DOMAIN_ROUTE_PROMPT },
        { role: 'user', content: JSON.stringify({ history: memory.recentTurns.slice(-6), request: input.message, answers: input.clarificationAnswers }) },
      ], { signal })));
        await control?.routePersistence?.save(route);
        return route;
      },
      invoke: async (scopedMessage, requests) => {
        const execute = async (task: string, role: WorkerRole | undefined, persistence?: import('../orchestration/teaching-graph.js').GraphPersistence) => {
          const agent = await createTeachingQueryAgent(input.workspaceId, task, input.requestId, traceId, memory, persistence, runtime, role);
          const modelMessage = JSON.stringify({ task, originalRequest: scopedMessage, clarificationAnswers: input.clarificationAnswers ?? [] });
          return agent.invoke({ messages: persistence?.checkpoint ? [] : [...memory.recentTurns, { role: 'user', content: modelMessage }] }, { signal, recursionLimit: 26 });
        };
        // Existing single-graph checkpoints retain their original execution path.
        const result = control?.graphPersistence?.checkpoint
          ? await execute(scopedMessage, undefined, control.graphPersistence)
          : await coordinateTeaching({ requests, signal, persistence: control?.coordinatorPersistence,
            plan: () => runtime.invoke('handoff', () => domainGuard.handoff.invoke([
              { role: 'system', content: '逐项分配教学工作台任务，每个requestIndex必须出现且仅出现一次。schedule排课改课取消，records课后记录，catalog学生科目资料，knowledge机构规则，summary课时课酬查询，preferences回答偏好，help使用帮助。不要执行任务，不得遗漏、合并或添加事项。' },
              { role: 'user', content: JSON.stringify(requests) },
            ], { signal })),
            execute: (task, role, persistence) => execute(task, role, persistence),
          });
        let { candidates, clarification } = extractToolResults(result.messages);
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
        if (control?.preparationPersistence?.checkpoint) {
          clarification = control.preparationPersistence.checkpoint.clarification ?? clarification;
        } else if (!clarification) {
          const completeness = await runtime.invoke('schedule_intent', () => domainGuard.scheduleIntent.invoke([
            { role: 'system', content: '你只负责判断教师是否在处理排课，并按每节课列出缺少的字段。不要回答业务，不要猜测任何字段。若不是排课，items必须为空。批量排课要逐节保留。' },
            { role: 'user', content: JSON.stringify({ request: scopedMessage, answers: input.clarificationAnswers, recentContext: memory.recentTurns.slice(-6), preparedCandidates: candidates.map((candidate) => candidate.kind === 'LESSON' ? candidate.preview : undefined).filter(Boolean) }) },
          ], { signal }));
          if (completeness.isScheduleRequest && completeness.items.some((item) => item.missing.length)) {
            const catalog = await loadWorkspaceCatalog(input.workspaceId);
            const generated = buildScheduleClarification(completeness.items);
            const prepared = prepareClarification(generated, catalog);
            clarification = { ...prepared, questionId: crypto.randomUUID() };
            generatedClarification = true;
          }
        }
        if (!control?.preparationPersistence?.checkpoint) await control?.preparationPersistence?.save({ clarification });
        const notices = [knowledgeUnavailable
          ? '机构规则这项暂时未能核对，请稍后重试；其他事项的结果已保留。'
          : knowledgeEmpty ? '机构规则这项暂时没有找到依据，相关结论还不能确定。' : '',
          generatedClarification ? '我把每节课要补的信息放在下面了，选好后我们接着安排。' : ''].filter(Boolean);
        return { answer: [messageText(result.messages.at(-1)?.content), ...notices].filter(Boolean).join('\n\n'),
          candidate: candidates[0], candidates, clarification, knowledgeSources: knowledgeUnavailable ? [] : evidence.sources };
      },
      review: (answer) => runtime.invoke('review', () => domainGuard.review.invoke([
        { role: 'system', content: DOMAIN_REVIEW_PROMPT },
        { role: 'user', content: JSON.stringify({ request: input.message, answer }) },
      ], { signal })),
      onText: control?.onText,
    });
    });
  }),
  logEvent,
};

return { port: configuration.port, host: '127.0.0.1', serviceOptions };
}
