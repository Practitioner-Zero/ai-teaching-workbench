import { ChatOpenAI } from '@langchain/openai';
import { DOMAIN_MODEL_KWARGS } from './domain-model.js';
import { ModelTraceHandler } from './model-tracing.js';
import { logEvent } from '../infrastructure/telemetry.js';
export function createModelFactory(configuration: { model: string; guardModel?: string; apiKey: string; baseUrl: string }) {
const MODEL_TIMEOUT_MS = 60_000;
function createModel(purpose: 'agent' | 'guard' = 'agent') {
  const selectedModel = purpose === 'guard' && configuration.guardModel?.trim()
    ? configuration.guardModel.trim()
    : configuration.model;
  const isDeepSeek = selectedModel.toLowerCase().includes('deepseek');
  return new ChatOpenAI({ model: selectedModel, apiKey: configuration.apiKey, temperature: 0.1,
    callbacks: [new ModelTraceHandler(logEvent)],
    ...(purpose === 'guard' && isDeepSeek ? { modelKwargs: DOMAIN_MODEL_KWARGS } : {}),
    timeout: MODEL_TIMEOUT_MS, maxRetries: 0, maxTokens: 4096, configuration: { baseURL: configuration.baseUrl } });
}


return createModel;
}
