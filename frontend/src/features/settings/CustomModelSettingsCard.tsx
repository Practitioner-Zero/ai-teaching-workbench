import { useState } from 'react'
import { CheckCircle2, ChevronDown, Eye, EyeOff, KeyRound, PlugZap, RotateCcw, Shield } from 'lucide-react'
import { agentApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import {
  CUSTOM_MODEL_PRESETS,
  clearCustomModelConfig,
  readCustomModelConfig,
  saveCustomModelConfig,
  type CustomModelConfig,
} from '../../lib/customModelConfig'
import { useWorkspace } from '../../workspace/WorkspaceContext'

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function CustomModelSettingsCard() {
  const { workspaceId } = useWorkspace()
  const [saved, setSaved] = useState<CustomModelConfig | null>(() => readCustomModelConfig())
  const [expanded, setExpanded] = useState(false)
  const [baseUrl, setBaseUrl] = useState(() => saved?.baseUrl ?? CUSTOM_MODEL_PRESETS[0].baseUrl)
  const [model, setModel] = useState(() => saved?.model ?? CUSTOM_MODEL_PRESETS[0].model)
  const [apiKey, setApiKey] = useState(() => saved?.apiKey ?? '')
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  function validateDraft(): CustomModelConfig | null {
    const trimmedUrl = baseUrl.trim()
    const trimmedModel = model.trim()
    const trimmedKey = apiKey.trim()
    if (!trimmedUrl || !isValidHttpUrl(trimmedUrl)) {
      setFeedback({ kind: 'error', text: '请填写有效的 http/https Base URL（通常以 /v1 结尾）。' })
      return null
    }
    if (!trimmedModel) {
      setFeedback({ kind: 'error', text: '请填写模型名称，例如 deepseek-chat 或 qwen-plus。' })
      return null
    }
    if (!trimmedKey) {
      setFeedback({ kind: 'error', text: '请填写对应平台的 API Key。' })
      return null
    }
    return { baseUrl: trimmedUrl, model: trimmedModel, apiKey: trimmedKey }
  }

  async function handleTest() {
    if (!workspaceId) {
      setFeedback({ kind: 'error', text: '请先进入工作区后再测试连接。' })
      return
    }
    const draft = validateDraft()
    if (!draft) return
    setTesting(true)
    setFeedback(null)
    try {
      const result = await agentApi.testModel(workspaceId, draft)
      setFeedback({ kind: 'success', text: `连接成功 · ${result.model}（${result.latencyMs}ms）` })
    } catch (cause) {
      setFeedback({ kind: 'error', text: getRequestError(cause).message })
    } finally {
      setTesting(false)
    }
  }

  function handleSave() {
    const draft = validateDraft()
    if (!draft) return
    const next = saveCustomModelConfig(draft)
    setSaved(next)
    setFeedback({ kind: 'success', text: `已启用自有模型 ${next.model}，下次对话立即生效。` })
  }

  function handleReset() {
    clearCustomModelConfig()
    setSaved(null)
    setApiKey('')
    setFeedback({ kind: 'success', text: '已恢复系统默认模型，本地密钥已清除。' })
  }

  return (
    <section className="settings-group custom-llm-card" aria-label="自定义模型 API">
      <button
        type="button"
        className="custom-llm-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <div className="custom-llm-title">
          <span>AI ENGINE / BYOK</span>
          <h2>
            <KeyRound size={15} aria-hidden="true" />
            自定义模型 API
          </h2>
        </div>
        <div className="custom-llm-status">
          <em className={saved ? 'is-custom' : ''}>
            {saved ? `自有 · ${saved.model}` : '系统默认'}
          </em>
          <ChevronDown size={16} className={expanded ? 'is-open' : ''} aria-hidden="true" />
        </div>
      </button>

      {expanded && (
        <div className="custom-llm-body">
          <div className="custom-llm-presets" role="group" aria-label="常用服务商预设">
            {CUSTOM_MODEL_PRESETS.map((preset) => {
              const active = baseUrl.trim() === preset.baseUrl
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`custom-llm-chip ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    setBaseUrl(preset.baseUrl)
                    setModel(preset.model)
                    setFeedback(null)
                  }}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          <label className="custom-llm-field">
            <span>接口地址（OpenAI 兼容 Base URL）</span>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => { setBaseUrl(e.target.value); setFeedback(null) }}
              placeholder="https://api.deepseek.com/v1"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <label className="custom-llm-field">
            <span>模型名称</span>
            <input
              type="text"
              value={model}
              onChange={(e) => { setModel(e.target.value); setFeedback(null) }}
              placeholder="deepseek-chat / qwen-plus / gpt-4o-mini"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <label className="custom-llm-field">
            <span>API Key</span>
            <div className="custom-llm-key-wrap">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => { setApiKey(e.target.value); setFeedback(null) }}
                placeholder="sk-..."
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="custom-llm-eye"
                aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                onClick={() => setShowKey((prev) => !prev)}
              >
                {showKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              </button>
            </div>
          </label>

          <p className="custom-llm-note">
            <Shield size={13} aria-hidden="true" />
            密钥仅存于当前浏览器本地，不入库、不记日志；启用后不受每日演示额度限制。
          </p>

          {feedback && (
            <p className={`custom-llm-feedback is-${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
              {feedback.kind === 'success' && <CheckCircle2 size={14} aria-hidden="true" />}
              <span>{feedback.text}</span>
            </p>
          )}

          <div className="custom-llm-actions">
            <button type="button" className="custom-llm-btn is-secondary" disabled={testing} onClick={() => void handleTest()}>
              <PlugZap size={14} aria-hidden="true" />
              {testing ? '测试中…' : '测试连接'}
            </button>
            <button type="button" className="custom-llm-btn is-primary" disabled={testing} onClick={handleSave}>
              保存启用
            </button>
            {saved && (
              <button type="button" className="custom-llm-btn is-ghost" disabled={testing} onClick={handleReset}>
                <RotateCcw size={13} aria-hidden="true" />
                恢复默认
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
