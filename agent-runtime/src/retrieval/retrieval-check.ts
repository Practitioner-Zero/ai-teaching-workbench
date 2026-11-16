import { createOllamaEmbeddings, readEmbeddingConfig } from './ollama-embeddings.js';
import { createLlamaRetriever, readLlamaRetrievalConfig } from './llama-retriever.js';
import { createHttpReranker, readRerankConfig } from './http-reranker.js';
import { readMilvusRuleConfig } from './milvus-rule-index.js';
import { teacherRules } from './rule-ranking.fixtures.js';

type Stage = 'embedding' | 'bm25' | 'rerank' | 'milvus';
type Status = 'configured' | 'passed' | 'failed' | 'not_configured' | 'cancelled';
export type CheckRow = { stage: Stage; status: Status; code: string; message: string; durationMs: number };
type Options = { live?: boolean; signal?: AbortSignal; request?: typeof fetch };
const messages: Record<Stage, string> = {
  embedding: '向量化', bm25: '词法召回', rerank: '候选重排', milvus: '向量库',
};

/** Explicit diagnostic entry point. Never loads account data or writes a vector index. */
export async function checkRetrieval(env: NodeJS.ProcessEnv, options: Options = {}) {
  const rows: CheckRow[] = [];
  async function check<T>(stage: Stage, read: () => T | undefined,
    endpoint: (config: T) => string, probe?: (config: T) => Promise<unknown>) {
    const started = performance.now();
    const add = (status: Status, code: string, message: string) => rows.push({
      stage, status, code, message, durationMs: Math.round(performance.now() - started),
    });
    if (options.signal?.aborted) { add('cancelled', 'CHECK_CANCELLED', '检查已停止。'); return; }
    let config: T | undefined;
    try { config = read(); }
    catch { add('failed', 'CONFIG_INVALID', messages[stage] + '配置不完整或格式不正确。'); return; }
    if (!config) { add('not_configured', 'NOT_CONFIGURED', messages[stage] + '尚未配置。'); return; }
    if (!options.live || !probe) {
      add('configured', 'CONFIG_VALID', messages[stage] + '配置格式通过，尚未验证实际服务。'); return;
    }
    // Synthetic rule text may only be sent to explicitly configured local services.
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(endpoint(config)).hostname)) {
      add('failed', 'LOCAL_ENDPOINT_REQUIRED', '实际检查仅允许本机地址。'); return;
    }
    try {
      await probe(config);
      options.signal?.throwIfAborted();
      add('passed', 'PROBE_PASSED', messages[stage] + '已返回符合契约的结果。');
    } catch {
      if (options.signal?.aborted) add('cancelled', 'CHECK_CANCELLED', '检查已停止。');
      else add('failed', 'PROBE_FAILED', messages[stage] + '未通过，请检查服务、模型、响应格式或超时配置。');
    }
  }
  const request = options.request ?? fetch;
  const query = '学生请假怎么处理';
  await check('embedding', () => readEmbeddingConfig(env), config => config.baseUrl,
    config => createOllamaEmbeddings(config, request).embed([query], { signal: options.signal }));
  await check('bm25', () => readLlamaRetrievalConfig(env), config => config.url,
    async config => {
      const ids = await createLlamaRetriever(config, request)(query, teacherRules, options.signal);
      if (!ids.includes('leave')) throw new Error('Expected fixture was not recalled');
    });
  await check('rerank', () => readRerankConfig(env), config => config.url,
    config => createHttpReranker(config, request)(query, teacherRules, options.signal));
  await check('milvus', () => readMilvusRuleConfig(env), config => config.baseUrl);
  const failed = rows.some(row => row.status === 'failed' || row.status === 'cancelled');
  return {
    mode: options.live ? 'local_probes' : 'configuration_only', fixtureOnly: true,
    status: failed ? 'failed' : rows.some(row => row.status === 'not_configured') ? 'incomplete' : 'checks_passed',
    fullChainVerified: false, retrievalQualityEvaluated: false,
    notes: ['向量库仅检查配置，不连接、不建集合、不写入数据。',
      '组件检查通过不代表混合检索效果达标；质量评测另用 eval:rules / eval:llama。'],
    rows,
  };
}
