import { randomUUID } from 'node:crypto';
import { createOllamaEmbeddings } from './ollama-embeddings.js';
import { createLlamaRetriever } from './llama-retriever.js';
import { createHttpReranker } from './http-reranker.js';
import { createMilvusRuleIndex } from './milvus-rule-index.js';
import { createRuleRetriever, ruleVectorId, type KnowledgeRule } from './knowledge-retrieval.js';
import { teacherRules, teacherQueries } from './rule-ranking.fixtures.js';
import { evaluateRuleRanking, fuseRuleRanks } from './rule-ranking.js';

// Explicit opt-in experiment: fixed synthetic rules, local services, no business API or dotenv.
const workspace = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const rules: KnowledgeRule[] = teacherRules.map((rule, index) => ({ ...rule,
  id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(index + 1).padStart(12, '0')}`,
  source: 'MANUAL', status: 'ACTIVE', updatedAt: '2026-11-05T00:00:00Z',
}));
const shortIds = new Map(rules.map((rule, index) => [rule.id, teacherRules[index].id]));
const vectorIds = rules.map(rule => ruleVectorId(workspace, rule));
const collectionPrefix = 'teaching_eval_';
const milvusUrl = 'http://127.0.0.1:19530';
type Rankings = Record<string, string[]>;
type EvaluationRow = { query: string; relevant: string[]; rankings: Rankings;
  metrics: Record<string, ReturnType<typeof evaluateRuleRanking>>; durationMs: number };

export class TestCollectionCleanupError extends Error {
  constructor(readonly collection: string, cause: unknown) {
    super('TEST_COLLECTION_CLEANUP_FAILED', { cause });
  }
}

export function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length || [...a, ...b].some(value => !Number.isFinite(value)))
    throw new Error('INVALID_EVALUATION_VECTOR');
  const norm = Math.hypot(...a) * Math.hypot(...b);
  if (!norm) throw new Error('INVALID_EVALUATION_VECTOR');
  return a.reduce((sum, value, index) => sum + value * b[index], 0) / norm;
}

/** Test-only transport rewrites collection identity; never alters production model identity. */
export function isolatedMilvusTransport(collection: string, request: typeof fetch = fetch): typeof fetch {
  if (!/^teaching_eval_[a-f0-9]{32}$/.test(collection)) throw new Error('INVALID_TEST_COLLECTION');
  const allowed = new Set(['collections/has', 'collections/create', 'collections/describe',
    'entities/query', 'entities/upsert', 'entities/search']);
  return async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/v2/vectordb/', '');
    if (url.origin !== milvusUrl || url.search || url.hash || url.username || url.password
      || !allowed.has(path) || init?.method !== 'POST' || init.redirect !== 'error')
      throw new Error('EVALUATION_SCOPE_REJECTED');
    const body = JSON.parse(String(init.body));
    if (!/^teaching_rules_v1_[a-f0-9]{24}$/.test(body.collectionName))
      throw new Error('EVALUATION_SCOPE_REJECTED');
    return request(url, { ...init, body: JSON.stringify({ ...body, collectionName: collection }) });
  };
}

async function collectionRequest(action: 'has' | 'create' | 'drop', collection: string,
  request: typeof fetch, signal?: AbortSignal) {
  const response = await request(`${milvusUrl}/v2/vectordb/collections/${action}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collectionName: collection, ...(action === 'create' ? {
      dimension: 1024, metricType: 'COSINE', primaryFieldName: 'id', vectorFieldName: 'vector',
      idType: 'VarChar', autoId: false, params: { max_length: '64', enableDynamicField: 'true' },
    } : {}) }),
  });
  if (!response.ok) throw new Error('TEST_COLLECTION_REQUEST_FAILED');
  const payload = await response.json() as { code: number; data?: { has?: boolean } };
  if (payload.code !== 0) throw new Error('TEST_COLLECTION_REQUEST_FAILED');
  if (action === 'has' && typeof payload.data?.has !== 'boolean') throw new Error('INVALID_COLLECTION_RESPONSE');
  return payload.data;
}

/** Cleanup ignores task cancellation, but retains its own bounded deadline. */
export async function withTestCollection<T>(collection: string, signal: AbortSignal,
  action: () => Promise<T>, request: typeof fetch = fetch): Promise<T> {
  if (!/^teaching_eval_[a-f0-9]{32}$/.test(collection)) throw new Error('INVALID_TEST_COLLECTION');
  signal.throwIfAborted();
  if ((await collectionRequest('has', collection, request, signal))?.has) throw new Error('TEST_COLLECTION_COLLISION');
  signal.throwIfAborted();
  try {
    // A create timeout has an ambiguous outcome: this unique identity still needs cleanup.
    await collectionRequest('create', collection, request, signal);
    signal.throwIfAborted();
    return await action();
  } finally {
    try {
      await collectionRequest('drop', collection, request);
      if ((await collectionRequest('has', collection, request))?.has) throw new Error('COLLECTION_STILL_EXISTS');
      console.error('本轮测试集合已删除并核验不存在。');
    } catch (cause) { throw new TestCollectionCleanupError(collection, cause); }
  }
}

export async function evaluateLocalRetrieval(useMilvus: boolean, signal: AbortSignal) {
  const embedding = createOllamaEmbeddings({ baseUrl: 'http://127.0.0.1:11434',
    model: 'bge-m3-cpu:latest', dimensions: 1024, timeoutMs: 120000 });
  const lexical = createLlamaRetriever({ url: 'http://127.0.0.1:18083/retrieve', timeoutMs: 5000 });
  const rerank = createHttpReranker({ url: 'http://127.0.0.1:18082/rerank',
    model: 'BAAI/bge-reranker-v2-m3', timeoutMs: 20000 });
  const collection = collectionPrefix + randomUUID().replaceAll('-', '');
  const index = useMilvus ? createMilvusRuleIndex({ baseUrl: milvusUrl, timeoutMs: 8000, minScore: 0.35 },
    embedding.model, embedding.dimensions, isolatedMilvusTransport(collection)) : undefined;
  const rows: EvaluationRow[] = [];
  const evaluate = async () => {
    const documents = await embedding.embed(rules.map(rule => rule.title + '\n' + rule.content), { signal });
    if (index) {
      await index.existing(workspace, vectorIds, signal);
      await index.upsert(rules.map((rule, i) => ({ id: vectorIds[i], workspaceId: workspace, vector: documents.vectors[i] })), signal);
    }
    for (const item of teacherQueries) {
      signal.throwIfAborted();
      const started = performance.now();
      const { vectors } = await embedding.embed([item.query], { signal });
      const vector = index
        ? (await index.search(workspace, vectorIds, vectors[0], signal)).map(id => rules[vectorIds.indexOf(id)].id)
        : rules.map((rule, i) => ({ id: rule.id, score: cosine(vectors[0], documents.vectors[i]) }))
          .filter(hit => hit.score >= 0.35).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).map(hit => hit.id);
      const bm25 = await lexical(item.query, rules, signal);
      const fused = fuseRuleRanks([vector, bm25]);
      const candidates = fused.map(id => rules.find(rule => rule.id === id)!);
      const reranked = candidates.length ? await rerank(item.query, candidates, signal) : [];
      const rankings = Object.fromEntries(Object.entries({ bm25, vector, fused, reranked })
        .map(([stage, ids]) => [stage, ids.map(id => {
          const short = shortIds.get(id);
          if (!short) throw new Error('UNEXPECTED_RULE_ID');
          return short;
        })]));
      rows.push({ query: item.query, relevant: item.relevant, rankings,
        metrics: Object.fromEntries(Object.entries(rankings).map(([stage, ids]) =>
          [stage, evaluateRuleRanking(ids, item.relevant, 3)])), durationMs: Math.round(performance.now() - started) });
      console.error(`完成合成查询 ${rows.length}/${teacherQueries.length}`);
    }
    // Exercise the actual production assembly, including source verification and result limits.
    if (index) {
      const retriever = createRuleRetriever({ load: async () => rules, semantic: { index, embed: embedding.embed }, lexical, rerank });
      const evidence = await retriever.retrieve(workspace, teacherQueries[0].query, signal);
      if (evidence.sources[0]?.ruleId !== rules[0].id) throw new Error('PRODUCTION_ASSEMBLY_CHECK_FAILED');
    }
    const positive = rows.filter(row => row.relevant.length);
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    return { fixtureOnly: true, fullChainVerified: !!index,
      vectorEngine: index ? 'milvus' : 'exact_cosine_in_process_NOT_milvus',
      rules: rules.length, queries: rows.length, k: 3, minCosine: 0.35,
      summary: Object.fromEntries(['bm25', 'vector', 'fused', 'reranked'].map(stage => [stage, {
        recallAt3: mean(positive.map(row => row.metrics[stage].recallAtK!)),
        mrrAt3: mean(positive.map(row => row.metrics[stage].reciprocalRank)),
        ndcgAt3: mean(positive.map(row => row.metrics[stage].ndcgAtK!)),
        correctEmpty: rows.filter(row => !row.relevant.length && row.metrics[stage].correctEmpty).length,
        emptyQueries: rows.length - positive.length,
      }])), rows };
  };
  return index ? withTestCollection(collection, signal, evaluate) : evaluate();
}
