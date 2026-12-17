import { getCustomModelHeaders, type CustomModelConfig } from '../lib/customModelConfig'

export interface ApiErrorBody {
  code: string
  message: string
  details?: Record<string, unknown>
  traceId?: string
}

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, unknown>
  readonly traceId?: string

  constructor(status: number, body: ApiErrorBody) {
    super(body.message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = body.code
    this.details = body.details
    this.traceId = body.traceId
  }
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
let unauthorizedHandler: (() => void) | undefined
let authGeneration = 0

export function setUnauthorizedHandler(handler?: () => void) {
  authGeneration++
  unauthorizedHandler = handler
}

export const agentStreamUrl = apiBaseUrl + '/api/agent/chat/stream'

// The streaming transport shares authentication with ordinary API requests.
export const agentStreamFetch: typeof fetch = async (input, init) => {
  const generation = authGeneration
  const headers = new Headers(init?.headers)
  for (const [key, value] of Object.entries(getCustomModelHeaders())) {
    headers.set(key, value)
  }
  const response = await fetch(input, { ...init, headers })
  if (response.status === 401 && generation === authGeneration && !init?.signal?.aborted) unauthorizedHandler?.()
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => undefined)
    throw new ApiRequestError(response.status, isApiErrorBody(payload)
      ? payload : { code: 'HTTP_REQUEST_FAILED', message: '' })
  }
  return response
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const generation = authGeneration
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const response = await fetch(`${apiBaseUrl}${normalizedPath}`, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })

  const isJson = response.headers.get('content-type')?.includes('application/json')
  const payload: unknown = response.status === 204
    ? undefined
    : isJson
      ? await response.json()
      : await response.text()

  if (!response.ok) {
    const body = isApiErrorBody(payload)
      ? payload
      : { code: 'HTTP_REQUEST_FAILED', message: `请求失败（HTTP ${response.status}）` }
    const error = new ApiRequestError(response.status, body)
    if (response.status === 401 && generation === authGeneration && !init.signal?.aborted) unauthorizedHandler?.()
    throw error
  }

  return payload as T
}

export const authApi = {
  config: (signal?: AbortSignal) => apiRequest<AuthConfig>('/api/auth/config', { signal }),
  me: (signal?: AbortSignal) => apiRequest<AuthMe>('/api/auth/me', { signal }),
  login: (request: AuthCredentials) => apiRequest<AuthMe>('/api/auth/login', { method: 'POST', body: JSON.stringify(request) }),
  register: (request: AuthCredentials) => apiRequest<AuthMe>('/api/auth/register', { method: 'POST', body: JSON.stringify(request) }),
  sendEmailCode: (email: string, purpose: 'REGISTER' | 'BIND') => apiRequest<SendEmailCodeResponse>('/api/auth/email/send-code', { method: 'POST', body: JSON.stringify({ email, purpose }) }),
  bindEmail: (email: string, code: string) => apiRequest<AuthMe>('/api/auth/email/bind', { method: 'POST', body: JSON.stringify({ email, code }) }),
  logout: () => apiRequest<void>('/api/auth/logout', { method: 'POST' }),
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (!value || typeof value !== 'object') return false
  const body = value as Partial<ApiErrorBody>
  return typeof body.code === 'string' && typeof body.message === 'string'
}

export const workspaceApi = {
  bootstrap: (request: BootstrapRequest, idempotencyKey: string) => apiRequest<BootstrapView>('/api/workspaces/bootstrap', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
  }),
  getBootstrap: (workspaceId: string) => apiRequest<BootstrapView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/bootstrap`),
}

export const catalogApi = {
  createStudent: (workspaceId: string, request: CreateStudentRequest) => apiRequest<StudentOption>(`/api/workspaces/${encodeURIComponent(workspaceId)}/students`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  updateStudent: (workspaceId: string, studentId: string, request: UpdateStudentRequest) => apiRequest<StudentOption>(`/api/workspaces/${encodeURIComponent(workspaceId)}/students/${encodeURIComponent(studentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(request),
  }),
  createSubject: (workspaceId: string, request: CreateSubjectRequest) => apiRequest<SubjectOption>(`/api/workspaces/${encodeURIComponent(workspaceId)}/subjects`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  updateSubject: (workspaceId: string, subjectId: string, request: UpdateSubjectRequest) => apiRequest<SubjectOption>(`/api/workspaces/${encodeURIComponent(workspaceId)}/subjects/${encodeURIComponent(subjectId)}`, {
    method: 'PATCH',
    body: JSON.stringify(request),
  }),
}

export const lessonGroupApi = {
  list: (workspaceId: string) => apiRequest<LessonGroupView[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lesson-groups`),
  create: (workspaceId: string, request: CreateLessonGroupRequest) => apiRequest<LessonGroupView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lesson-groups`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  update: (workspaceId: string, groupId: string, request: UpdateLessonGroupRequest) => apiRequest<LessonGroupView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lesson-groups/${encodeURIComponent(groupId)}`, {
    method: 'PATCH',
    body: JSON.stringify(request),
  }),
  archive: (workspaceId: string, groupId: string) => apiRequest<LessonGroupView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lesson-groups/${encodeURIComponent(groupId)}/archive`, {
    method: 'POST',
  }),
}

export const dashboardApi = {
  getByDate: (workspaceId: string, date: string) => apiRequest<DashboardView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/dashboard?date=${encodeURIComponent(date)}`),
}

export const lessonApi = {
  list: (workspaceId: string, from: string, to: string) => apiRequest<LessonView[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  create: (workspaceId: string, request: CreateLessonRequest, idempotencyKey: string) => apiRequest<LessonView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
  }),
  update: (workspaceId: string, lessonId: string, request: UpdateLessonRequest) => apiRequest<LessonView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons/${encodeURIComponent(lessonId)}`, {
    method: 'PATCH',
    body: JSON.stringify(request),
  }),
  cancel: (workspaceId: string, lessonId: string, request: CancelLessonRequest) => apiRequest<LessonView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons/${encodeURIComponent(lessonId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  confirm: (workspaceId: string, lessonId: string, request: ConfirmLessonRequest, idempotencyKey: string) => apiRequest<ConfirmLessonResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons/${encodeURIComponent(lessonId)}/confirmation`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
  }),
  previewBatchConfirmation: (workspaceId: string, request: BatchConfirmLessonsRequest) => apiRequest<BatchConfirmationPreviewResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons/batch-confirmation/preview`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  confirmBatch: (workspaceId: string, request: BatchConfirmLessonsRequest, idempotencyKey: string) => apiRequest<BatchConfirmationResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/lessons/batch-confirmation`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
  }),
}

export const recurringScheduleApi = {
  preview: (workspaceId: string, request: RecurringScheduleRequest) => apiRequest<RecurringSchedulePreview>(`/api/workspaces/${encodeURIComponent(workspaceId)}/recurring-schedules/preview`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  create: (workspaceId: string, request: RecurringScheduleRequest, idempotencyKey: string) => apiRequest<RecurringScheduleResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/recurring-schedules`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(request),
  }),
  end: (workspaceId: string, recurringScheduleId: string, effectiveUntil: string) => apiRequest<EndRecurringScheduleResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/recurring-schedules/${encodeURIComponent(recurringScheduleId)}/end`, {
    method: 'POST',
    body: JSON.stringify({ effectiveUntil }),
  }),
}

export const salaryMonthApi = {
  getSummary: (workspaceId: string, month: string) => apiRequest<SalaryMonthResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/salary-months/${encodeURIComponent(month)}`),
  confirmBaseSalary: (workspaceId: string, month: string, request: ConfirmBaseSalaryRequest) => apiRequest<SalaryMonthResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/salary-months/${encodeURIComponent(month)}/base-salary-confirmation`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  adjustPerformancePay: (workspaceId: string, month: string, request: AdjustPerformancePayRequest) => apiRequest<SalaryMonthResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/salary-months/${encodeURIComponent(month)}/performance-pay-adjustment`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  adjustWorkHour: (workspaceId: string, month: string, request: AdjustWorkHourRequest) => apiRequest<SalaryMonthResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/salary-months/${encodeURIComponent(month)}/work-hour-adjustment`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
}

export const compensationRuleApi = {
  list: (workspaceId: string) => apiRequest<CompensationRulesResponse>(`/api/workspaces/${encodeURIComponent(workspaceId)}/compensation-rules`),
  create: (workspaceId: string, request: CompensationRuleRequest) => apiRequest<CompensationRuleView>(`/api/workspaces/${encodeURIComponent(workspaceId)}/compensation-rules`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
}

export const agentApi = {
  conversations: (workspaceId: string, offset = 0, signal?: AbortSignal) => apiRequest<AgentHistoryPage<AgentConversationSummary>>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/conversations?offset=${offset}`, { signal }),
  history: (workspaceId: string, conversationId: string, offset = 0, signal?: AbortSignal) => apiRequest<AgentHistoryPage<AgentHistoryTurn>>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/conversations/${encodeURIComponent(conversationId)}?offset=${offset}`, { signal }),
  rewind: (workspaceId: string, conversationId: string, requestId: string) => apiRequest<{ removed: number }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/conversations/${encodeURIComponent(conversationId)}/rewind`, {
    method: 'POST',
    body: JSON.stringify({ requestId }),
  }),
  deleteConversation: (workspaceId: string, conversationId: string) => apiRequest<{ removed: number }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
  }),
  transcribeSpeech: (workspaceId: string, audioBase64: string, language = 'zh') => apiRequest<{ text: string; durationSec: number; elapsedMs: number; model?: string }>('/api/agent/speech/transcribe', {
    method: 'POST',
    body: JSON.stringify({ workspaceId, audioBase64, language }),
  }),
  status: (request: AgentRunIdentity, signal?: AbortSignal) => apiRequest<AgentRunSnapshot>('/api/agent/runs/status', {
    method: 'POST', body: JSON.stringify(request), signal,
  }),
  cancel: (request: AgentRunIdentity, signal?: AbortSignal) => apiRequest<AgentRunSnapshot>('/api/agent/runs/cancel', {
    method: 'POST', body: JSON.stringify(request), signal,
  }),
  resume: (request: AgentRunIdentity, signal?: AbortSignal) => apiRequest<AgentChatResponse>('/api/agent/runs/resume', {
    method: 'POST', body: JSON.stringify(request), signal,
  }),
  resumeStream: async (
    request: AgentRunIdentity,
    options?: {
      signal?: AbortSignal
      onProgress?: (stage: string, label: string) => void
    },
  ): Promise<AgentChatResponse> => {
    const response = await agentStreamFetch(apiBaseUrl + '/api/agent/runs/resume/stream', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(request),
      signal: options?.signal,
    })
    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('text/event-stream')) {
      return await response.json() as AgentChatResponse
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Missing resume stream body')
    const decoder = new TextDecoder()
    let buffer = ''
    let finalResult: AgentChatResponse | undefined
    let failureError: ApiRequestError | undefined
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split('\n\n')
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        const line = block.split('\n').find((l) => l.startsWith('data: '))
        if (!line) continue
        const raw = line.slice(6).trim()
        if (!raw || raw === '[DONE]') continue
        try {
          const chunk = JSON.parse(raw) as { type?: string; data?: any; errorText?: string }
          if (chunk.type === 'data-progress' && chunk.data?.label) {
            options?.onProgress?.(String(chunk.data.stage ?? ''), String(chunk.data.label))
          } else if (chunk.type === 'data-result' && chunk.data) {
            finalResult = chunk.data as AgentChatResponse
          } else if (chunk.type === 'data-failure' && chunk.data) {
            failureError = new ApiRequestError(Number(chunk.data.status) || 502, {
              code: String(chunk.data.code ?? 'AGENT_QUERY_FAILED'),
              message: '',
              traceId: String(chunk.data.traceId ?? ''),
              details: chunk.data.details,
            })
          } else if (chunk.type === 'error' && chunk.errorText && failureError) {
            failureError = new ApiRequestError(failureError.status, {
              code: failureError.code,
              message: chunk.errorText,
              traceId: failureError.traceId,
              details: failureError.details,
            })
          }
        } catch {
          // Ignore malformed keepalive chunks.
        }
      }
    }
    if (failureError) throw failureError
    if (!finalResult) throw new Error('Incomplete resume stream')
    return finalResult
  },
  chat: (request: AgentChatRequest) => apiRequest<AgentChatResponse>('/api/agent/chat', {
    method: 'POST',
    headers: getCustomModelHeaders(),
    body: JSON.stringify(request),
  }),
  testModel: (workspaceId: string, config: CustomModelConfig) => apiRequest<{ ok: true; latencyMs: number; model: string }>('/api/agent/model/test', {
    method: 'POST',
    body: JSON.stringify({ workspaceId, ...config }),
  }),
}

export const agentCandidateApi = {
  status: (workspaceId: string, candidateId: string, signal?: AbortSignal) => apiRequest<AgentCandidateStatus>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/candidates/${encodeURIComponent(candidateId)}/status`, { signal }),
  executeLesson: (workspaceId: string, candidateId: string) => apiRequest<AgentLessonCandidate>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/lesson-candidates/${encodeURIComponent(candidateId)}/execute`, {
    method: 'POST',
  }),
  executeConfirmation: (workspaceId: string, lessonId: string, candidateId: string) => apiRequest<AgentConfirmationCandidate>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/lesson-confirmation-candidates/${encodeURIComponent(lessonId)}/${encodeURIComponent(candidateId)}/execute`, {
    method: 'POST',
  }),
  executeRecurringSchedule: (workspaceId: string, candidateId: string) => apiRequest<AgentRecurringScheduleCandidate>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/recurring-schedule-candidates/${encodeURIComponent(candidateId)}/execute`, {
    method: 'POST',
  }),
  executeCatalogMutation: (workspaceId: string, candidateId: string) => apiRequest<AgentCatalogMutationCandidate>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/catalog-mutation-candidates/${encodeURIComponent(candidateId)}/execute`, {
    method: 'POST',
  }),
  executeKnowledgeRule: (workspaceId: string, candidateId: string) => apiRequest<AgentKnowledgeRuleCandidate>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/knowledge-rule-candidates/${encodeURIComponent(candidateId)}/execute`, {
    method: 'POST',
  }),
  executeLessonMutation: (workspaceId: string, candidateId: string) => apiRequest<AgentLessonMutationCandidate>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/lesson-mutation-candidates/${encodeURIComponent(candidateId)}/execute`, {
    method: 'POST',
  }),
}

export const knowledgeRuleApi = {
  list: (workspaceId: string) => apiRequest<KnowledgeRule[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/knowledge-rules`),
  create: (workspaceId: string, request: CreateKnowledgeRuleRequest) => apiRequest<KnowledgeRule>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/knowledge-rules`, {
    method: 'POST',
    body: JSON.stringify(request),
  }),
  createBatch: (workspaceId: string, items: CreateKnowledgeRuleRequest[]) => apiRequest<KnowledgeRule[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/knowledge-rules/batch`, {
    method: 'POST',
    body: JSON.stringify({ items }),
  }),
  update: (workspaceId: string, ruleId: string, request: UpdateKnowledgeRuleRequest) => apiRequest<KnowledgeRule>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/knowledge-rules/${encodeURIComponent(ruleId)}`, {
    method: 'PATCH',
    body: JSON.stringify(request),
  }),
  delete: (workspaceId: string, ruleId: string) => apiRequest<void>(`/api/workspaces/${encodeURIComponent(workspaceId)}/agent/knowledge-rules/${encodeURIComponent(ruleId)}`, {
    method: 'DELETE',
  }),
}

export const knowledgeStudioApi = {
  status: (workspaceId: string) => apiRequest<KnowledgeIndexStatus>('/api/agent/knowledge/status', {
    method: 'POST',
    body: JSON.stringify({ workspaceId }),
  }),
  sync: (workspaceId: string) => apiRequest<KnowledgeSyncResult>('/api/agent/knowledge/sync', {
    method: 'POST',
    body: JSON.stringify({ workspaceId }),
  }),
  search: (workspaceId: string, query: string) => apiRequest<KnowledgeSearchTestResult>('/api/agent/knowledge/search', {
    method: 'POST',
    body: JSON.stringify({ workspaceId, query }),
  }),
  parseFile: (workspaceId: string, filename: string, contentBase64: string, visionMode: 'vlm' | 'ocr' = 'vlm') => apiRequest<KnowledgeDocumentParseResult>('/api/agent/knowledge/parse-file', {
    method: 'POST',
    body: JSON.stringify({ workspaceId, filename, contentBase64, visionMode }),
  }),
}

import type {
  BootstrapRequest,
  BootstrapView,
  CancelLessonRequest,
  CompensationRuleRequest,
  CompensationRulesResponse,
  CompensationRuleView,
  ConfirmBaseSalaryRequest,
  AdjustPerformancePayRequest,
  AdjustWorkHourRequest,
  AgentChatRequest,
  AgentChatResponse,
  AgentCandidateStatus,
  AgentRunIdentity,
  AgentConversationSummary,
  AgentHistoryTurn,
  AgentHistoryPage,
  AgentRunSnapshot,
  AgentConfirmationCandidate,
  AgentCatalogMutationCandidate,
  AgentKnowledgeRuleCandidate,
  AgentLessonMutationCandidate,
  AgentLessonCandidate,
  AgentRecurringScheduleCandidate,
  BatchConfirmationPreviewResponse,
  BatchConfirmationResponse,
  BatchConfirmLessonsRequest,
  CreateStudentRequest,
  CreateSubjectRequest,
  ConfirmLessonRequest,
  ConfirmLessonResponse,
  CreateLessonRequest,
  DashboardView,
  LessonView,
  RecurringSchedulePreview,
  RecurringScheduleRequest,
  RecurringScheduleResponse,
  EndRecurringScheduleResponse,
  SalaryMonthResponse,
  StudentOption,
  SubjectOption,
  UpdateLessonRequest,
  UpdateStudentRequest,
  UpdateSubjectRequest,
  CreateKnowledgeRuleRequest,
  KnowledgeRule,
  UpdateKnowledgeRuleRequest,
  KnowledgeIndexStatus,
  KnowledgeSyncResult,
  KnowledgeSearchTestResult,
  KnowledgeDocumentParseResult,
  AuthConfig,
  AuthMe,
  AuthCredentials,
  SendEmailCodeResponse,
  CreateLessonGroupRequest,
  LessonGroupView,
  UpdateLessonGroupRequest,
} from './types'
