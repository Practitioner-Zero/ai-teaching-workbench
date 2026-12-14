export interface CustomModelConfig {
  baseUrl: string
  model: string
  apiKey: string
}

export interface CustomModelPreset {
  id: string
  label: string
  baseUrl: string
  model: string
}

export const CUSTOM_MODEL_PRESETS: CustomModelPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'qwen', label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'siliconflow', label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
]

const STORAGE_KEY = 'kejian.customLlmConfig'

export function readCustomModelConfig(): CustomModelConfig | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CustomModelConfig>
    const baseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : ''
    const model = typeof parsed.model === 'string' ? parsed.model.trim() : ''
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : ''
    if (!baseUrl || !model || !apiKey) return null
    return { baseUrl, model, apiKey }
  } catch {
    return null
  }
}

export function saveCustomModelConfig(config: CustomModelConfig): CustomModelConfig {
  const normalized: CustomModelConfig = {
    baseUrl: config.baseUrl.trim(),
    model: config.model.trim(),
    apiKey: config.apiKey.trim(),
  }
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
  return normalized
}

export function clearCustomModelConfig(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

export function getCustomModelHeaders(): Record<string, string> {
  const config = readCustomModelConfig()
  if (!config) return {}
  return {
    'X-Custom-Llm-Base-Url': config.baseUrl,
    'X-Custom-Llm-Model': config.model,
    'X-Custom-Llm-Api-Key': config.apiKey,
  }
}
