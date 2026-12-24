import { createHash } from 'node:crypto';
import { traceOperation } from '../infrastructure/telemetry.js';
import { z } from 'zod';
import { KnowledgeRetrievalError, type RuleIndex } from './milvus-rule-index.js';
import { fuseRuleRanks, rankRulesLexically, ruleTerms, RULE_CANDIDATE_LIMIT, RULE_RESULT_LIMIT } from './rule-ranking.js';

const ruleSchema = z.object({ id: z.string().uuid(), title: z.string().min(1).max(120), content: z.string().min(1).max(2000),
  source: z.enum(['MANUAL', 'AGENT']), status: z.enum(['ACTIVE', 'INACTIVE']), updatedAt: z.string().datetime({ offset: true }) });
export type KnowledgeRule = z.infer<typeof ruleSchema>;
export const knowledgeSourceSchema = z.object({ ruleId: z.string().uuid(), title: z.string().min(1).max(120),
  content: z.string().min(1).max(2000), updatedAt: z.string().datetime({ offset: true }), retrievedAt: z.string().datetime({ offset: true }) }).strict();
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;
export const knowledgeEvidenceSchema = z.object({ kind: z.literal('KNOWLEDGE_EVIDENCE'), workspaceId: z.string().uuid(),
  sources: z.array(knowledgeSourceSchema).max(20) }).strict();
export function ruleVectorId(workspaceId: string, rule: KnowledgeRule): string {
  return createHash('sha256').update(JSON.stringify([workspaceId, rule.id, rule.updatedAt, rule.title, rule.content])).digest('hex');
}
export type KnowledgeIndexStatus = {
  mode: 'HYBRID' | 'LEXICAL_ONLY';
  semanticEnabled: boolean;
  semanticHealthy: boolean;
  rerankEnabled: boolean;
  lexicalMode: 'llama' | 'builtin';
  embeddingModel?: string;
  totalRules: number;
  activeRules: number;
  inactiveRules: number;
  indexedCount: number;
  pendingCount: number;
  items: Array<{
    ruleId: string;
    vectorId: string;
    indexStatus: 'INDEXED' | 'PENDING' | 'LEXICAL_ONLY' | 'INACTIVE' | 'UNAVAILABLE';
  }>;
};
export type KnowledgeSyncResult = {
  mode: 'HYBRID' | 'LEXICAL_ONLY';
  syncedCount: number;
  alreadyIndexedCount: number;
  totalActiveCount: number;
};
export type KnowledgeSearchTestResult = {
  query: string;
  mode: 'HYBRID' | 'LEXICAL_ONLY';
  rerankEnabled: boolean;
  elapsedMs: number;
  hits: Array<KnowledgeSource & { rank: number }>;
};

export function createRuleRetriever(dependencies: {
  load: (workspaceId: string) => Promise<unknown>;
  semantic?: {
    index: RuleIndex;
    embed: (texts: string[], options: { signal?: AbortSignal }) => Promise<{ vectors: number[][] }>;
    embeddingModel?: string;
  };
  now?: () => Date;
  // Optional independent reranker: return a full permutation of the supplied candidate IDs.
  rerank?: (query: string, candidates: KnowledgeRule[], signal?: AbortSignal) => Promise<string[]>;
  lexical?: (query: string, candidates: Array<{ id: string; title: string; content: string }>, signal?: AbortSignal) => Promise<string[]>;
}) {
  async function loadAll(workspaceId: string) {
    z.string().uuid().parse(workspaceId);
    const rules = z.array(ruleSchema).max(1000).parse(await dependencies.load(workspaceId));
    if (new Set(rules.map(rule => rule.id)).size !== rules.length) throw new KnowledgeRetrievalError();
    return rules;
  }
  async function current(workspaceId: string) {
    return (await loadAll(workspaceId)).filter(rule => rule.status === 'ACTIVE');
  }
  return {
    async listActiveTitles(workspaceId: string): Promise<string[]> {
      try {
        const active = await current(workspaceId);
        return active.slice(0, 60).map((rule) => rule.title.trim()).filter(Boolean);
      } catch {
        return [];
      }
    },
    async retrieve(workspaceId: string, query: string, signal?: AbortSignal) {
      return traceOperation('agent.retrieval', { 'workspace.id': workspaceId, 'retrieval.semantic': !!dependencies.semantic, 'retrieval.rerank': !!dependencies.rerank }, async () => {
      try {
        signal?.throwIfAborted();
        z.string().min(1).max(1000).parse(query);
        let rules = await current(workspaceId);
        if (dependencies.semantic && rules.length > 200) throw new KnowledgeRetrievalError();
        const semantic = dependencies.semantic;
        if (semantic && rules.length) {
          const versions = rules.map(rule => ({ rule, id: ruleVectorId(workspaceId, rule) }));
          const ids = versions.map(item => item.id);
          const existing = await semantic.index.existing(workspaceId, ids, signal);
          const missing = versions.filter(item => !existing.has(item.id));
          // Bound first-use ingestion inside the interactive task budget; never silently truncate the corpus.
          if (missing.length > 32) throw new KnowledgeRetrievalError();
          for (let offset = 0; offset < missing.length; offset += 8) {
            const batch = missing.slice(offset, offset + 8);
            const { vectors } = await semantic.embed(batch.map(item => item.rule.title + '\n' + item.rule.content), { signal });
            if (vectors.length !== batch.length) throw new KnowledgeRetrievalError();
            await semantic.index.upsert(batch.map((item, index) => ({ id: item.id, workspaceId, vector: vectors[index] })), signal);
          }
          const { vectors } = await semantic.embed([query], { signal });
          if (vectors.length !== 1) throw new KnowledgeRetrievalError();
          let hits = await semantic.index.search(workspaceId, ids, vectors[0], signal);
          const byId = new Map(versions.map(item => [item.id, item.rule]));
          const validateHits = (values: string[]) => {
            if (values.length > RULE_CANDIDATE_LIMIT || new Set(values).size !== values.length || values.some(id => !byId.has(id)))
              throw new KnowledgeRetrievalError();
          };
          validateHits(hits);
          const lexicalRules = versions.map(item => ({ ...item.rule, id: item.id }));
          const lexical = dependencies.lexical
            ? await dependencies.lexical(query, lexicalRules, signal)
            : rankRulesLexically(query, lexicalRules);
          validateHits(lexical);
          // At most one normalized-query recovery, only for a successful but empty dual recall.
          // No guessed synonyms, policy or lower similarity threshold is introduced.
          const normalized = [...new Set(ruleTerms(query))].join(' ');
          if (!hits.length && !lexical.length && normalized && normalized !== query) {
            signal?.throwIfAborted();
            const recovered = await semantic.embed([normalized], { signal });
            if (recovered.vectors.length !== 1) throw new KnowledgeRetrievalError();
            hits = await semantic.index.search(workspaceId, ids, recovered.vectors[0], signal);
            validateHits(hits);
          }
          const fused = fuseRuleRanks([hits, lexical]);
          rules = fused.map(id => byId.get(id)!);
        } else if (rules.length > 20) {
          // The direct-read path retains its existing limit, without silently omitting policy.
          throw new KnowledgeRetrievalError();
        }
        if (dependencies.rerank && rules.length) {
          const ranked = await dependencies.rerank(query, rules, signal);
          const allowed = new Map(rules.map(rule => [rule.id, rule]));
          if (ranked.length !== rules.length || new Set(ranked).size !== ranked.length || ranked.some(id => !allowed.has(id)))
            throw new KnowledgeRetrievalError();
          rules = ranked.map(id => allowed.get(id)!);
        }
        if (semantic) rules = rules.slice(0, RULE_RESULT_LIMIT);
        signal?.throwIfAborted();
        const retrievedAt = (dependencies.now?.() ?? new Date()).toISOString();
        const evidence = knowledgeEvidenceSchema.parse({ kind: 'KNOWLEDGE_EVIDENCE', workspaceId,
          sources: rules.map(rule => ({ ruleId: rule.id, title: rule.title, content: rule.content, updatedAt: rule.updatedAt, retrievedAt })) });
        await this.verify(workspaceId, evidence.sources);
        signal?.throwIfAborted();
        return evidence;
      } catch (error) {
        signal?.throwIfAborted();
        // Preserve authorization failures so the graph cannot turn them into an empty result.
        if (error && typeof error === 'object' && 'status' in error && [401, 403].includes(Number(error.status))) throw error;
        throw new KnowledgeRetrievalError();
      }
      });
    },
    async verify(workspaceId: string, sources: KnowledgeSource[]) {
      z.array(knowledgeSourceSchema).max(20).parse(sources);
      if (!sources.length) return;
      const rules = new Map((await current(workspaceId)).map(rule => [rule.id, rule]));
      for (const source of sources) {
        const rule = rules.get(source.ruleId);
        if (!rule || rule.title !== source.title || rule.content !== source.content || rule.updatedAt !== source.updatedAt)
          throw Object.assign(new Error('KNOWLEDGE_EVIDENCE_STALE'), { code: 'KNOWLEDGE_EVIDENCE_STALE' });
      }
    },
    async inspect(workspaceId: string, signal?: AbortSignal): Promise<KnowledgeIndexStatus> {
      const allRules = await loadAll(workspaceId);
      const active = allRules.filter(rule => rule.status === 'ACTIVE');
      const semantic = dependencies.semantic;
      const lexicalMode = dependencies.lexical ? 'llama' as const : 'builtin' as const;
      if (!semantic) {
        return {
          mode: 'LEXICAL_ONLY',
          semanticEnabled: false,
          semanticHealthy: false,
          rerankEnabled: !!dependencies.rerank,
          lexicalMode,
          totalRules: allRules.length,
          activeRules: active.length,
          inactiveRules: allRules.length - active.length,
          indexedCount: 0,
          pendingCount: 0,
          items: allRules.map(rule => ({
            ruleId: rule.id,
            vectorId: ruleVectorId(workspaceId, rule).slice(0, 12),
            indexStatus: rule.status === 'ACTIVE' ? 'LEXICAL_ONLY' : 'INACTIVE',
          })),
        };
      }
      const versions = active.map(rule => ({ rule, vectorId: ruleVectorId(workspaceId, rule) }));
      const vectorIdByRuleId = new Map(versions.map(item => [item.rule.id, item.vectorId]));
      let existing = new Set<string>();
      let semanticHealthy = true;
      if (versions.length) {
        try {
          existing = await semantic.index.existing(workspaceId, versions.map(item => item.vectorId), signal);
        } catch {
          semanticHealthy = false;
        }
      }
      const indexedCount = semanticHealthy ? versions.filter(item => existing.has(item.vectorId)).length : 0;
      const pendingCount = semanticHealthy ? versions.length - indexedCount : versions.length;
      return {
        mode: 'HYBRID',
        semanticEnabled: true,
        semanticHealthy,
        rerankEnabled: !!dependencies.rerank,
        lexicalMode,
        embeddingModel: semantic.embeddingModel,
        totalRules: allRules.length,
        activeRules: active.length,
        inactiveRules: allRules.length - active.length,
        indexedCount,
        pendingCount,
        items: allRules.map(rule => {
          const fullVectorId = vectorIdByRuleId.get(rule.id) ?? ruleVectorId(workspaceId, rule);
          if (rule.status !== 'ACTIVE') {
            return { ruleId: rule.id, vectorId: fullVectorId.slice(0, 12), indexStatus: 'INACTIVE' as const };
          }
          if (!semanticHealthy) {
            return { ruleId: rule.id, vectorId: fullVectorId.slice(0, 12), indexStatus: 'UNAVAILABLE' as const };
          }
          return {
            ruleId: rule.id,
            vectorId: fullVectorId.slice(0, 12),
            indexStatus: existing.has(fullVectorId) ? 'INDEXED' as const : 'PENDING' as const,
          };
        }),
      };
    },
    async sync(workspaceId: string, signal?: AbortSignal): Promise<KnowledgeSyncResult> {
      const active = await current(workspaceId);
      const semantic = dependencies.semantic;
      if (!semantic) {
        return { mode: 'LEXICAL_ONLY', syncedCount: 0, alreadyIndexedCount: 0, totalActiveCount: active.length };
      }
      if (active.length > 200) throw new KnowledgeRetrievalError();
      const versions = active.map(rule => ({ rule, id: ruleVectorId(workspaceId, rule) }));
      const existing = versions.length ? await semantic.index.existing(workspaceId, versions.map(item => item.id), signal) : new Set<string>();
      const missing = versions.filter(item => !existing.has(item.id));
      for (let offset = 0; offset < missing.length; offset += 8) {
        signal?.throwIfAborted();
        const batch = missing.slice(offset, offset + 8);
        const { vectors } = await semantic.embed(batch.map(item => item.rule.title + '\n' + item.rule.content), { signal });
        if (vectors.length !== batch.length) throw new KnowledgeRetrievalError();
        await semantic.index.upsert(batch.map((item, index) => ({ id: item.id, workspaceId, vector: vectors[index] })), signal);
      }
      return {
        mode: 'HYBRID',
        syncedCount: missing.length,
        alreadyIndexedCount: existing.size,
        totalActiveCount: active.length,
      };
    },
    async searchTest(workspaceId: string, query: string, signal?: AbortSignal): Promise<KnowledgeSearchTestResult> {
      const startedAt = Date.now();
      const evidence = await this.retrieve(workspaceId, query, signal);
      return {
        query,
        mode: dependencies.semantic ? 'HYBRID' : 'LEXICAL_ONLY',
        rerankEnabled: !!dependencies.rerank,
        elapsedMs: Date.now() - startedAt,
        hits: evidence.sources.map((source, index) => ({ ...source, rank: index + 1 })),
      };
    },
  };
}

/** Read only successful named tool receipts, never assistant-authored text or arbitrary envelopes. */
export function extractKnowledgeEvidence(messages: Array<{ content: unknown; name?: string; status?: string; getType?: () => string }>, workspaceId: string) {
  const sources = new Map<string, KnowledgeSource>();
  let failed = false;
  for (const message of messages) {
    if (message.getType?.() !== 'tool' || message.name !== 'get_knowledge_rules') continue;
    if (message.status !== 'success' || typeof message.content !== 'string') { failed = true; continue; }
    try {
      const evidence = knowledgeEvidenceSchema.parse(JSON.parse(message.content));
      if (evidence.workspaceId !== workspaceId) throw new KnowledgeRetrievalError();
      for (const source of evidence.sources) {
        const previous = sources.get(source.ruleId);
        if (previous && (previous.content !== source.content || previous.updatedAt !== source.updatedAt || previous.title !== source.title))
          throw new KnowledgeRetrievalError();
        sources.set(source.ruleId, source);
      }
    } catch { failed = true; }
  }
  if (sources.size > 20) failed = true;
  return { sources: failed ? [] : [...sources.values()], failed };
}
