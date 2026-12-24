import { z } from 'zod';

type RerankConfig = { url: string; model: string; timeoutMs: number; apiKey?: string };
const failure = () => Object.assign(new Error('Rule reranking unavailable'), { code: 'KNOWLEDGE_RERANK_UNAVAILABLE' });

export function readRerankConfig(env: Record<string, string | undefined>): RerankConfig | undefined {
  const values = [env.RERANK_URL, env.RERANK_MODEL, env.RERANK_TIMEOUT_MS, env.RERANK_API_KEY];
  if (values.every(value => value === undefined || value === '')) return undefined;
  const model = z.string().trim().min(1).max(200).parse(env.RERANK_MODEL);
  const url = new URL(z.string().min(1).parse(env.RERANK_URL));
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) throw failure();
  const timeoutMs = env.RERANK_TIMEOUT_MS === undefined || env.RERANK_TIMEOUT_MS === '' ? 5000 : Number(env.RERANK_TIMEOUT_MS);
  z.number().int().min(100).max(20000).parse(timeoutMs);
  const apiKey = env.RERANK_API_KEY?.trim() || undefined;
  return apiKey ? { url: url.toString(), model, timeoutMs, apiKey } : { url: url.toString(), model, timeoutMs };
}

/** OpenAI-style /rerank endpoint; deployment and model identity are explicit. */
export function createHttpReranker(config: RerankConfig, request: typeof fetch = fetch) {
  return async (query: string, candidates: Array<{ id: string; title: string; content: string }>, signal?: AbortSignal): Promise<string[]> => {
    const controller = new AbortController();
    const cancel = () => controller.abort(signal?.reason);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException('Reranking timed out', 'TimeoutError')), config.timeoutMs);
    const bounded = controller.signal;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      bounded.throwIfAborted();
      if (!candidates.length) return [];
      if (candidates.length > 20 || new Set(candidates.map(item => item.id)).size !== candidates.length) throw failure();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
      const response = await request(config.url, { method: 'POST', redirect: 'error', signal: bounded,
        headers,
        body: JSON.stringify({ model: config.model, query, documents: candidates.map(item => item.title + '\n' + item.content), top_n: candidates.length }),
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
      const parsed = z.object({ results: z.array(z.object({ index: z.number().int().nonnegative(), relevance_score: z.number().finite() })).max(20) }).parse(JSON.parse(body));
      const indices = parsed.results.map(item => item.index);
      if (indices.length !== candidates.length || new Set(indices).size !== indices.length || indices.some(index => index >= candidates.length)) throw failure();
      return parsed.results.slice().sort((a, b) => b.relevance_score - a.relevance_score || a.index - b.index).map(item => candidates[item.index].id);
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
