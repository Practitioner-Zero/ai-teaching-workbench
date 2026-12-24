import { z } from 'zod';

const ollamaConfigSchema = z.object({
  provider: z.literal('ollama').optional(),
  baseUrl: z.string().url().refine(value => {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && url.pathname === '/' && !url.search && !url.hash;
  }),
  model: z.string().trim().min(1).max(200),
  dimensions: z.number().int().min(1).max(8192),
  timeoutMs: z.number().int().min(1).max(300_000),
});

const openaiConfigSchema = z.object({
  provider: z.literal('openai'),
  baseUrl: z.string().url().refine(value => {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && !url.search && !url.hash;
  }),
  apiKey: z.string().trim().min(1).max(1000).optional(),
  model: z.string().trim().min(1).max(200),
  dimensions: z.number().int().min(1).max(8192),
  timeoutMs: z.number().int().min(1).max(300_000),
});

const configSchema = z.union([openaiConfigSchema, ollamaConfigSchema]);

export type OllamaEmbeddingConfig = z.infer<typeof configSchema>;
type FailureCode = 'EMBEDDING_CONFIG_INVALID' | 'EMBEDDING_INPUT_INVALID' | 'EMBEDDING_CANCELLED'
  | 'EMBEDDING_TIMEOUT' | 'EMBEDDING_UNAVAILABLE' | 'EMBEDDING_HTTP_ERROR' | 'EMBEDDING_RESPONSE_INVALID';

// Diagnostics never include document text, provider bodies, URLs or credentials.
export class EmbeddingError extends Error {
  constructor(readonly code: FailureCode, readonly status?: number) {
    super(code);
    this.name = 'EmbeddingError';
  }
}

/** Disabled unless explicitly selected; never silently substitutes a different model. */
export function readEmbeddingConfig(env: NodeJS.ProcessEnv): OllamaEmbeddingConfig | undefined {
  if (env.EMBEDDING_PROVIDER === undefined || env.EMBEDDING_PROVIDER === '') return undefined;
  if (env.EMBEDDING_PROVIDER === 'ollama') {
    return validateConfig({
      baseUrl: env.OLLAMA_BASE_URL,
      model: env.OLLAMA_EMBEDDING_MODEL,
      dimensions: Number(env.OLLAMA_EMBEDDING_DIMENSIONS),
      timeoutMs: Number(env.OLLAMA_EMBEDDING_TIMEOUT_MS),
    });
  }
  if (env.EMBEDDING_PROVIDER === 'openai') {
    return validateConfig({
      provider: 'openai',
      baseUrl: env.OPENAI_EMBEDDING_BASE_URL,
      apiKey: env.OPENAI_EMBEDDING_API_KEY?.trim() || undefined,
      model: env.OPENAI_EMBEDDING_MODEL,
      dimensions: Number(env.OPENAI_EMBEDDING_DIMENSIONS ?? 1024),
      timeoutMs: Number(env.OPENAI_EMBEDDING_TIMEOUT_MS ?? 30_000),
    });
  }
  throw new EmbeddingError('EMBEDDING_CONFIG_INVALID');
}

function validateConfig(config: unknown): OllamaEmbeddingConfig {
  const parsed = configSchema.safeParse(config);
  if (!parsed.success) throw new EmbeddingError('EMBEDDING_CONFIG_INVALID');
  return parsed.data;
}

const inputSchema = z.array(z.string().max(8000).refine(text => text.trim().length > 0)).min(1).max(8)
  .refine(texts => texts.reduce((size, text) => size + text.length, 0) <= 24_000);
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export function createOllamaEmbeddings(configuration: OllamaEmbeddingConfig, fetcher: typeof fetch = fetch) {
  const config = validateConfig(configuration);
  const endpoint = config.provider === 'openai'
    ? new URL(config.baseUrl.endsWith('/embeddings') ? config.baseUrl : `${config.baseUrl.replace(/\/+$/, '')}/embeddings`)
    : new URL('/api/embed', config.baseUrl);
  return {
    model: config.model,
    dimensions: config.dimensions,
    async embed(texts: string[], options: { signal?: AbortSignal } = {}) {
      if (options.signal?.aborted) throw new EmbeddingError('EMBEDDING_CANCELLED');
      const parsed = inputSchema.safeParse(texts);
      if (!parsed.success) throw new EmbeddingError('EMBEDDING_INPUT_INVALID');
      const controller = new AbortController();
      let timedOut = false;
      const cancel = () => controller.abort();
      options.signal?.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, config.timeoutMs);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (config.provider === 'openai' && config.apiKey) {
          headers.Authorization = `Bearer ${config.apiKey}`;
        }
        const requestBody = config.provider === 'openai'
          ? { model: config.model, input: parsed.data, encoding_format: 'float' }
          : { model: config.model, input: parsed.data, truncate: false };
        const response = await fetcher(endpoint, {
          method: 'POST', headers, signal: controller.signal,
          // Truncation would silently change the indexed content. Fail instead.
          redirect: 'error', body: JSON.stringify(requestBody),
        });
        controller.signal.throwIfAborted();
        if (!response.ok) {
          await response.body?.cancel();
          throw new EmbeddingError('EMBEDDING_HTTP_ERROR', response.status);
        }
        const payload = await readPayload(response);
        controller.signal.throwIfAborted();
        if (config.provider === 'openai') {
          const schema = z.object({
            data: z.array(z.object({
              index: z.number().int().nonnegative(),
              embedding: z.array(z.number().finite()).length(config.dimensions).refine(vector => vector.some(value => value !== 0)),
            })).length(parsed.data.length),
          });
          const result = schema.safeParse(payload);
          if (!result.success) throw new EmbeddingError('EMBEDDING_RESPONSE_INVALID');
          const ordered = result.data.data.slice().sort((a, b) => a.index - b.index);
          if (ordered.some((item, index) => item.index !== index)) throw new EmbeddingError('EMBEDDING_RESPONSE_INVALID');
          return { model: config.model, dimensions: config.dimensions, vectors: ordered.map(item => item.embedding) };
        }
        const schema = z.object({ model: z.literal(config.model), embeddings: z.array(
          z.array(z.number().finite()).length(config.dimensions).refine(vector => vector.some(value => value !== 0)),
        ).length(parsed.data.length) });
        const result = schema.safeParse(payload);
        if (!result.success) throw new EmbeddingError('EMBEDDING_RESPONSE_INVALID');
        return { model: config.model, dimensions: config.dimensions, vectors: result.data.embeddings };
      } catch (error) {
        if (options.signal?.aborted) throw new EmbeddingError('EMBEDDING_CANCELLED');
        if (timedOut) throw new EmbeddingError('EMBEDDING_TIMEOUT');
        if (error instanceof EmbeddingError) throw error;
        throw new EmbeddingError('EMBEDDING_UNAVAILABLE');
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', cancel);
      }
    },
  };
}

async function readPayload(response: Response): Promise<unknown> {
  if (!response.body) throw new EmbeddingError('EMBEDDING_RESPONSE_INVALID');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new EmbeddingError('EMBEDDING_RESPONSE_INVALID');
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();
    return JSON.parse(body);
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof SyntaxError || error instanceof TypeError) throw new EmbeddingError('EMBEDDING_RESPONSE_INVALID');
    throw error;
  } finally {
    reader.releaseLock();
  }
}
