import { ruleTerms, RULE_CANDIDATE_LIMIT } from './rule-ranking.js';
import { z } from 'zod';

type LlamaRetrievalConfig = { url: string; timeoutMs: number };
const failure = () => Object.assign(new Error('Rule lexical retrieval unavailable'), { code: 'KNOWLEDGE_LEXICAL_UNAVAILABLE' });

export function readLlamaRetrievalConfig(env: Record<string, string | undefined>): LlamaRetrievalConfig | undefined {
  const values = [env.LLAMA_RETRIEVAL_URL, env.LLAMA_RETRIEVAL_TIMEOUT_MS];
  if (values.every(value => value === undefined)) return undefined;
  const url = new URL(z.string().min(1).parse(env.LLAMA_RETRIEVAL_URL));
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) throw failure();
  const timeoutMs = env.LLAMA_RETRIEVAL_TIMEOUT_MS === undefined ? 5000 : Number(env.LLAMA_RETRIEVAL_TIMEOUT_MS);
  z.number().int().min(100).max(20000).parse(timeoutMs);
  return { url: url.toString(), timeoutMs };
}

export function createLlamaRetriever(config: LlamaRetrievalConfig, request: typeof fetch = fetch) {
  return async (query: string, candidates: Array<{ id: string; title: string; content: string }>, signal?: AbortSignal): Promise<string[]> => {
    const controller = new AbortController();
    const cancel = () => controller.abort(signal?.reason);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException('Lexical retrieval timed out', 'TimeoutError')), config.timeoutMs);
    const bounded = controller.signal;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      bounded.throwIfAborted();
      if (!candidates.length) return [];
      if (candidates.length > 200 || new Set(candidates.map(item => item.id)).size !== candidates.length) throw failure();
      const response = await request(config.url, { method: 'POST', redirect: 'error', signal: bounded,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents: candidates.map(item => ({ id: item.id, tokens: ruleTerms(item.title + '\n' + item.content) })), queries: [ruleTerms(query)], candidateLimit: RULE_CANDIDATE_LIMIT }),
      });
      reader = response.body?.getReader();
      if (!response.ok || !reader) throw failure();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let bytes = 0;
      let body = '';
      for (;;) {
        bounded.throwIfAborted();
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 2 * 1024 * 1024) throw failure();
        body += decoder.decode(chunk.value, { stream: true });
      }
      body += decoder.decode();
      bounded.throwIfAborted();
      const parsed = z.object({ rankings: z.array(z.array(z.string().min(1)).max(RULE_CANDIDATE_LIMIT)).length(1) }).strict().parse(JSON.parse(body));
      const ids = parsed.rankings[0];
      const allowed = new Set(candidates.map(item => item.id));
      if (new Set(ids).size !== ids.length || ids.some(id => !allowed.has(id))) throw failure();
      return ids;
    } catch {
      signal?.throwIfAborted();
      throw failure();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      await reader?.cancel().catch(() => undefined);
    }
  };
}
