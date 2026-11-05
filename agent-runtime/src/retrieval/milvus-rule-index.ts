import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RULE_CANDIDATE_LIMIT } from './rule-ranking.js';

const configSchema = z.object({
  baseUrl: z.string().url().refine(value => {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && url.pathname === '/' && !url.search && !url.hash;
  }),
  token: z.string().max(1000).optional(),
  timeoutMs: z.number().int().min(1).max(60_000),
  minScore: z.number().min(-1).max(1),
});
export type MilvusRuleConfig = z.infer<typeof configSchema>;
export class KnowledgeRetrievalError extends Error {
  readonly code = 'KNOWLEDGE_RETRIEVAL_UNAVAILABLE';
  constructor() { super('KNOWLEDGE_RETRIEVAL_UNAVAILABLE'); }
}
export function readMilvusRuleConfig(env: NodeJS.ProcessEnv): MilvusRuleConfig | undefined {
  if (!env.KNOWLEDGE_RETRIEVAL_PROVIDER) return undefined;
  const parsed = configSchema.safeParse({ baseUrl: env.MILVUS_BASE_URL, token: env.MILVUS_TOKEN,
    timeoutMs: Number(env.MILVUS_TIMEOUT_MS), minScore: Number(env.KNOWLEDGE_MIN_SCORE) });
  if (env.KNOWLEDGE_RETRIEVAL_PROVIDER !== 'milvus' || !parsed.success) throw new KnowledgeRetrievalError();
  return parsed.data;
}
export type RuleVector = { id: string; workspaceId: string; vector: number[] };
export interface RuleIndex {
  existing(workspaceId: string, ids: string[], signal?: AbortSignal): Promise<Set<string>>;
  upsert(rows: RuleVector[], signal?: AbortSignal): Promise<void>;
  search(workspaceId: string, ids: string[], vector: number[], signal?: AbortSignal): Promise<string[]>;
}
const uuid = z.string().uuid();
const vectorId = z.string().regex(/^[a-f0-9]{64}$/);

/** Only derived vectors and opaque identities live here; the business API owns rule text and permissions. */
export function createMilvusRuleIndex(configuration: MilvusRuleConfig, model: string, dimensions: number, fetcher: typeof fetch = fetch): RuleIndex {
  const config = configSchema.parse(configuration);
  z.number().int().min(1).max(8192).parse(dimensions);
  z.string().min(1).max(200).parse(model);
  // Model changes require a new index, even when dimensions are equal.
  const collectionName = 'teaching_rules_v1_' + createHash('sha256').update(JSON.stringify([model, dimensions])).digest('hex').slice(0, 24);
  const vectorSchema = z.array(z.number().finite()).length(dimensions).refine(values => values.some(value => value !== 0));
  async function request(path: string, body: object, signal?: AbortSignal): Promise<unknown> {
    const scoped = AbortSignal.any([AbortSignal.timeout(config.timeoutMs), ...(signal ? [signal] : [])]);
    try {
      scoped.throwIfAborted();
      const response = await fetcher(new URL('/v2/vectordb/' + path, config.baseUrl), {
        method: 'POST', redirect: 'error', signal: scoped,
        headers: { 'Content-Type': 'application/json', ...(config.token ? { Authorization: 'Bearer ' + config.token } : {}) },
        body: JSON.stringify({ collectionName, ...body }),
      });
      if (!response.ok) { await response.body?.cancel(); throw new KnowledgeRetrievalError(); }
      // Bound response reads; upstream bodies and credentials never enter diagnostics.
      if (!response.body) throw new KnowledgeRetrievalError();
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let size = 0; let text = '';
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 512_000) throw new KnowledgeRetrievalError();
          text += decoder.decode(part.value, { stream: true });
        }
        text += decoder.decode();
      } catch (error) { await reader.cancel().catch(() => {}); throw error; }
      finally { reader.releaseLock(); }
      scoped.throwIfAborted();
      const envelope = z.object({ code: z.literal(0), data: z.unknown() }).parse(JSON.parse(text));
      return envelope.data;
    } catch {
      signal?.throwIfAborted();
      throw new KnowledgeRetrievalError();
    }
  }
  async function ensure(signal?: AbortSignal) {
    const has = () => request('collections/has', {}, signal).then(value => z.object({ has: z.boolean() }).parse(value).has);
    if (!await has()) {
      try {
        await request('collections/create', { dimension: dimensions, metricType: 'COSINE', primaryFieldName: 'id',
          vectorFieldName: 'vector', idType: 'VarChar', autoId: false,
          params: { max_length: '64', enableDynamicField: 'true' } }, signal);
      } catch (error) { if (!await has()) throw error; } // Another instance may have created it.
    }
    const description = z.object({ autoId: z.literal(false), enableDynamicField: z.literal(true), fields: z.array(z.object({
      name: z.string(), primaryKey: z.boolean().optional(), dataType: z.string(),
      params: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
    })) }).parse(await request('collections/describe', {}, signal));
    const primary = description.fields.find(field => field.name === 'id');
    const vector = description.fields.find(field => field.name === 'vector');
    if (primary?.primaryKey !== true || primary.dataType !== 'VarChar' || vector?.dataType !== 'FloatVector'
      || vector.params?.filter(param => param.key === 'dim').length !== 1
      || Number(vector.params.find(param => param.key === 'dim')?.value) !== dimensions) throw new KnowledgeRetrievalError();
  }
  function filter(workspaceId: string, ids: string[]) {
    uuid.parse(workspaceId); z.array(vectorId).min(1).max(200).parse(ids);
    return 'workspaceId == ' + JSON.stringify(workspaceId) + ' and id in ' + JSON.stringify(ids);
  }
  async function guarded<T>(action: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    try { return await action(); } catch { signal?.throwIfAborted(); throw new KnowledgeRetrievalError(); }
  }
  return {
    existing(workspaceId, ids, signal) { return guarded(async () => {
      const expression = filter(workspaceId, ids);
      await ensure(signal);
      const rows = z.array(z.object({ id: vectorId, workspaceId: uuid })).max(200).parse(await request('entities/query',
        { filter: expression, outputFields: ['id', 'workspaceId'], limit: 200, consistencyLevel: 'Strong' }, signal));
      if (rows.some(row => row.workspaceId !== workspaceId || !ids.includes(row.id))) throw new KnowledgeRetrievalError();
      return new Set(rows.map(row => row.id));
    }, signal); },
    upsert(rows, signal) { return guarded(async () => {
      const data = z.array(z.object({ id: vectorId, workspaceId: uuid, vector: vectorSchema }).strict()).min(1).max(8).parse(rows);
      await request('entities/upsert', { data }, signal);
    }, signal); },
    search(workspaceId, ids, vector, signal) { return guarded(async () => {
      const expression = filter(workspaceId, ids); vectorSchema.parse(vector);
      const rows = z.array(z.object({ id: vectorId, workspaceId: uuid, distance: z.number().finite().min(-1.001).max(1.001) })).max(RULE_CANDIDATE_LIMIT)
        .parse(await request('entities/search', { data: [vector], annsField: 'vector', filter: expression,
          outputFields: ['id', 'workspaceId'], limit: RULE_CANDIDATE_LIMIT, consistencyLevel: 'Strong',
          searchParams: { metricType: 'COSINE', params: {} } }, signal));
      if (rows.some(row => row.workspaceId !== workspaceId || !ids.includes(row.id))) throw new KnowledgeRetrievalError();
      return [...new Set(rows.filter(row => row.distance >= config.minScore).map(row => row.id))];
    }, signal); },
  };
}
