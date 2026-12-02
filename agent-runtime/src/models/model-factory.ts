import { ChatOpenAI } from '@langchain/openai';
import { DOMAIN_MODEL_KWARGS } from './domain-model.js';
import { ModelTraceHandler } from './model-tracing.js';
import { logEvent } from '../infrastructure/telemetry.js';
export function createModelFactory(configuration: { model: string; apiKey: string; baseUrl: string }) {
const MODEL_TIMEOUT_MS = 20_000;
function createModel(purpose: 'agent' | 'guard' = 'agent') {
  const isDeepSeek = configuration.model.toLowerCase().includes('deepseek');
  return new ChatOpenAI({ model: configuration.model, apiKey: configuration.apiKey, temperature: 0.1,
    callbacks: [new ModelTraceHandler(logEvent)],
    ...(purpose === 'guard' && isDeepSeek ? { modelKwargs: DOMAIN_MODEL_KWARGS } : {}),
    timeout: MODEL_TIMEOUT_MS, maxRetries: 0, maxTokens: 4096, configuration: { baseURL: configuration.baseUrl } });
}


return createModel;
}
