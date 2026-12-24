import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowUp, ArrowUpRight, BookmarkPlus, CalendarPlus, Check, ClipboardCheck, Clock, Coins, Copy, Mic, MicOff, PauseCircle, PencilLine, Repeat, RotateCcw, Sparkles, Square, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { agentStreamFetch, agentStreamUrl, agentCandidateApi, agentApi, ApiRequestError } from '../../api/client'
import { describeAgentInterruption, getRequestError } from '../../api/errors'
import type {
  AgentCandidate,
  AgentCandidateStatus,
  AgentChatRequest,
  AgentChatResponse,
  AgentHistoryTurn,
  AgentRunIdentity,
  AgentRunSnapshot,
} from '../../api/types'
import { newIdempotencyKey } from '../../lib/format'
import { useVoiceInput } from '../../lib/useVoiceInput'
import { CandidateCard, formatAgentAnswer } from './AgentCandidateCards'
import { AgentDeckArt, PromptThumbArt, type AgentDeckCategory, type PhotoAssetKey } from '../../components/GlassArtwork'
import { ClarificationForm } from './ClarificationForm'

type ChatMessage = UIMessage<unknown, {
  progress: { stage: string; label: string }
  result: AgentChatResponse
  failure: {
    code: string
    status: number
    traceId: string
    details?: { fieldErrors: Record<string, string> }
  }
}>
type PendingQuestion = { requestId: string; questionId: string }
type SavedRetryTurn = {
  requestId: string
  message: string
  clarification?: AgentChatRequest['clarification']
}

const PRESET_PROMPTS: ReadonlyArray<{
  category: Exclude<AgentDeckCategory, 'all'>
  prompt: string
  meta: string
  photo: PhotoAssetKey
}> = [
  {
    category: 'salary',
    prompt: '这周我上了多少课，绩效课酬是多少？',
    meta: '课时与课酬 · 汇总本周实际授课与绩效试算',
    photo: 'mint-water',
  },
  {
    category: 'hours',
    prompt: '帮我看下本月的义务课时和绩效课时',
    meta: '月度进度 · 核对义务课时达标线与超额分钟',
    photo: 'alpine-lake',
  },
  {
    category: 'schedule',
    prompt: '明天晚上 7 点给小明排一节 90 分钟数学一对一',
    meta: '单次排课 · 自动检查学生科目与时间冲突',
    photo: 'sky-trees',
  },
  {
    category: 'schedule',
    prompt: '从下周起每周三、周六晚上 7 点安排初二英语班课，持续 4 周',
    meta: '周期排课 · 先生成整批预览，确认后再建课',
    photo: 'campus-lawn',
  },
  {
    category: 'hours',
    prompt: '帮我看看最近 7 天还有哪些已结束但待记录的课程',
    meta: '课后跟进 · 快速定位漏记的到课记录',
    photo: 'glass-building',
  },
  {
    category: 'rules',
    prompt: '请帮我记住：周三下午固定教研不排课，补课优先安排在周日上午',
    meta: '口头约定 · 存入规则库供后续排课参考',
    photo: 'cool-forest',
  },
]

const QUICK_INTENTS: ReadonlyArray<{
  label: string
  template: string
  icon: 'single' | 'recurring' | 'pending' | 'salary' | 'rule'
}> = [
  { label: '排单次课', template: '明天晚上 7 点给小明排一节 90 分钟高中数学一对一', icon: 'single' },
  { label: '周期排课', template: '从下周起每周六上午 10 点排一节 90 分钟数学课，连排 4 周', icon: 'recurring' },
  { label: '查待记录', template: '帮我查一下最近有哪些上完还没记录结果的课程', icon: 'pending' },
  { label: '算本月课酬', template: '帮我核对本月的底薪状态、义务课时进度和超额绩效课酬', icon: 'salary' },
  { label: '记口头约定', template: '请记住一条排课约定：周五晚上不排新课', icon: 'rule' },
]

function QuickIntentIcon({ kind }: { kind: (typeof QUICK_INTENTS)[number]['icon'] }) {
  switch (kind) {
    case 'single': return <CalendarPlus size={12} strokeWidth={2} aria-hidden="true" />
    case 'recurring': return <Repeat size={12} strokeWidth={2} aria-hidden="true" />
    case 'pending': return <ClipboardCheck size={12} strokeWidth={2} aria-hidden="true" />
    case 'salary': return <Coins size={12} strokeWidth={2} aria-hidden="true" />
    case 'rule': return <BookmarkPlus size={12} strokeWidth={2} aria-hidden="true" />
  }
}

function messageResult(message: ChatMessage) {
  return message.parts.find((part) => part.type === 'data-result')?.data
}

function messageText(message: ChatMessage) {
  return message.parts
    .filter((part): part is Extract<ChatMessage['parts'][number], { type: 'text' }> => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim()
}

function isClarificationRejection(error: ApiRequestError, answering: boolean) {
  switch (error.code) {
    case 'AGENT_STUDENT_ACTION_REQUIRED': return error.status === 422
    case 'AGENT_STUDENT_APPROVAL_REQUIRED': return answering && error.status === 409
    case 'AGENT_STUDENT_RECEIPT_UNAVAILABLE': return answering && error.status === 503
    case 'AGENT_CLARIFICATION_INVALID': return answering && (error.status === 422 || error.status === 409)
    case 'AGENT_CLARIFICATION_EXPIRED': return answering && error.status === 409
    default: return false
  }
}

export function AgentConversation({ workspaceId, conversationId, history, onLockedChange, olderControl }: {
  workspaceId: string
  conversationId: string
  history: AgentHistoryTurn[]
  onLockedChange: (locked: boolean) => void
  olderControl?: ReactNode
}) {
  const reduceMotion = useReducedMotion()
  const queryClient = useQueryClient()
  const draftKey = 'teaching-workbench-agent-draft:' + workspaceId + ':' + conversationId
  const retryStorageKey = 'teaching-workbench-agent-retry:' + workspaceId + ':' + conversationId
  const reasonStorageKey = 'teaching-workbench-agent-reasons:' + workspaceId + ':' + conversationId
  const [reasonByRequest, setReasonByRequest] = useState<Record<string, string>>(() => readSavedReasons(reasonStorageKey))
  const [failureCode, setFailureCode] = useState<string>()
  const [liveProgressLabel, setLiveProgressLabel] = useState<string>()
  function recordFailureCode(code: string | undefined, reqId = identity.current?.requestId) {
    setFailureCode(code)
    if (!code || !reqId) return
    setReasonByRequest((current) => {
      if (current[reqId] === code) return current
      const next = { ...current, [reqId]: code }
      try { sessionStorage.setItem(reasonStorageKey, JSON.stringify(next)) } catch { /* Ignore storage limits. */ }
      return next
    })
  }
  const [draft, setDraft] = useState(() => {
    try { return sessionStorage.getItem(draftKey) ?? '' } catch { return '' }
  })
  useEffect(() => {
    try {
      if (draft) sessionStorage.setItem(draftKey, draft)
      else sessionStorage.removeItem(draftKey)
    } catch { /* Draft stays in the current page. */ }
  }, [draft, draftKey])

  const [presetCategory, setPresetCategory] = useState<AgentDeckCategory>('all')
  const [copiedId, setCopiedId] = useState<string>()
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingDraft, setEditingDraft] = useState('')
  const [rewinding, setRewinding] = useState(false)
  const rewoundRequestIds = useRef<Set<string>>(new Set())
  const editInputRef = useRef<HTMLTextAreaElement>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [resumable, setResumable] = useState(false)
  const [hasNewReply, setHasNewReply] = useState(false)
  const [initialMessageIds] = useState(() => new Set(historyMessages(history).map((message) => message.id)))
  const [finishedTypingIds, setFinishedTypingIds] = useState<Set<string>>(() => new Set(historyMessages(history).map((message) => message.id)))
  const markTypingDone = (id: string) => {
    setFinishedTypingIds((current) => (current.has(id) ? current : new Set([...current, id])))
  }
  const markTypingActive = (id: string) => {
    setFinishedTypingIds((current) => {
      if (!current.has(id)) return current
      const next = new Set(current)
      next.delete(id)
      return next
    })
  }
  const [acceptedQuestions, setAcceptedQuestions] = useState<Set<string>>(() => {
    const completed = history.filter((turn) => turn.response)
    return new Set(completed.slice(1).flatMap((turn) => turn.response?.clarification ? [turn.response.clarification.questionId] : []))
  })
  const [closedQuestions, setClosedQuestions] = useState<Set<string>>(() => new Set())
  const streamFailure = useRef<ApiRequestError | undefined>(undefined)
  const preflightFailure = useRef<ApiRequestError | undefined>(undefined)
  const [rejectedFields, setRejectedFields] = useState<string[]>([])
  const storageKey = 'teaching-workbench-agent-run:' + workspaceId + ':' + conversationId
  const questionStorageKey = 'teaching-workbench-agent-question:' + workspaceId + ':' + conversationId
  const pendingQuestion = useRef<PendingQuestion | undefined>(readPendingQuestion(questionStorageKey))
  const identity = useRef<AgentRunIdentity | undefined>(
    readRunIdentity(storageKey, workspaceId, conversationId)
      ?? readRunIdentity('teaching-workbench-agent-run:' + workspaceId, workspaceId, conversationId)
      ?? (history[0]?.state === 'RUNNING' ? { workspaceId, conversationId, requestId: history[0].requestId } : undefined),
  )
  const [retryTurn, setRetryTurn] = useState<SavedRetryTurn | undefined>(() =>
    readSavedRetry(retryStorageKey)
      ?? (history[0] && history[0].state !== 'COMPLETED' && history[0].message
        ? { requestId: history[0].requestId, message: history[0].message }
        : undefined),
  )
  const pendingRetryAfterCancel = useRef(false)

  const [runState, setRunState] = useState<AgentRunSnapshot['state'] | undefined>(() => identity.current ? 'UNKNOWN' : undefined)
  const checkingRef = useRef(false)
  const recoveringStream = useRef(false)
  const lifecycle = useRef<AbortController | undefined>(undefined)
  const request = useRef<AgentChatRequest | undefined>(undefined)
  const transcript = useRef<HTMLDivElement>(null)
  const transcriptContent = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const prependPosition = useRef<{ height: number; top: number } | undefined>(undefined)
  const nearBottom = useRef(true)
  const userScrolledUp = useRef(false)
  const lastScrollTop = useRef(0)
  const submitting = useRef(false)
  const turnStartedAt = useRef<number | null>(null)
  const [durationMsByMsgId, setDurationMsByMsgId] = useState<Record<string, number>>({})

  useEffect(() => {
    if (!draft && composer.current) composer.current.style.height = ''
  }, [draft])

  const transport = useMemo(() => new DefaultChatTransport<ChatMessage>({
    api: agentStreamUrl,
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    fetch: async (input, init) => {
      try {
        return await agentStreamFetch(input, init)
      } catch (cause) {
        if (cause instanceof ApiRequestError && isClarificationRejection(cause, !!request.current?.clarification)) {
          preflightFailure.current = cause
        }
        throw cause
      }
    },
    prepareSendMessagesRequest: () => {
      if (!request.current) throw new Error('Missing chat request')
      return { body: request.current }
    },
  }), [])

  const { messages, setMessages, sendMessage, stop, status } = useChat<ChatMessage>({
    id: conversationId,
    messages: historyMessages(history),
    generateId: newIdempotencyKey,
    transport,
    experimental_throttle: 40,
    onData: (part) => {
      if (recoveringStream.current || lifecycle.current?.signal.aborted) return
      if (part.type === 'data-progress' && part.data?.label) {
        setLiveProgressLabel(part.data.label)
      } else if (part.type === 'data-failure') {
        const failure = new ApiRequestError(part.data.status, { ...part.data, message: '' })
        streamFailure.current = failure
        if (isClarificationRejection(failure, !!request.current?.clarification)) preflightFailure.current = failure
        else {
          recordFailureCode(part.data.code)
          setError(getRequestError(failure).message)
        }
      }
    },
    onError: (cause) => {
      if (recoveringStream.current || lifecycle.current?.signal.aborted) return
      if (preflightFailure.current) { rejectClarification(); return }
      const resolved = getRequestError(streamFailure.current ?? cause)
      setRunState(resolved.code === 'AGENT_CANCELLED' ? 'CANCELLED' : 'FAILED')
      recordFailureCode(resolved.code === 'UNKNOWN_ERROR' ? 'AGENT_MODEL_UNAVAILABLE' : resolved.code)
      setError(resolved.message)
    },
    onFinish: ({ message: reply, isAbort, isError, isDisconnect }) => {
      if (isAbort || recoveringStream.current || lifecycle.current?.signal.aborted) return
      if (preflightFailure.current) { rejectClarification(); return }
      if (!isError && !isDisconnect && messageResult(reply)) {
        if (turnStartedAt.current != null) {
          const elapsed = Math.max(1, Date.now() - turnStartedAt.current)
          setDurationMsByMsgId((prev) => ({ ...prev, [reply.id]: elapsed }))
          turnStartedAt.current = null
        }
        acceptClarification()
        setAcceptedQuestionsForNext(reply)
        setRunState('COMPLETED')
        setError('')
        setFailureCode(undefined)
        clearSavedRetry()
        refreshConversationList()
      } else {
        const resolved = streamFailure.current ? getRequestError(streamFailure.current) : undefined
        const nextCode = resolved?.code ?? (isDisconnect ? 'STREAM_INCOMPLETE' : 'AGENT_QUERY_FAILED')
        setRunState(nextCode === 'AGENT_CANCELLED' ? 'CANCELLED' : 'UNKNOWN')
        recordFailureCode(nextCode)
        setError(resolved
          ? resolved.message
          : '刚才网络连接出现波动，回复未能完整送达；已收到的内容已保留，可直接重新生成。')
      }
    },
  })

  const busy = status === 'submitted' || status === 'streaming'
  const unresolved = runState === 'RUNNING' || runState === 'STOPPING' || runState === 'UNKNOWN'
  const blocked = busy || checking || unresolved || rewinding

  const voice = useVoiceInput({
    transcribe: async (audioBase64) => {
      const res = await agentApi.transcribeSpeech(workspaceId, audioBase64, 'zh')
      return res.text
    },
    getCurrentText: () => draft,
    onTranscript: (nextText) => {
      setDraft(nextText)
      requestAnimationFrame(() => {
        if (!composer.current) return
        composer.current.style.height = 'auto'
        composer.current.style.height = Math.min(composer.current.scrollHeight, 120) + 'px'
      })
    },
  })

  useEffect(() => {
    if (blocked && voice.listening) {
      void voice.stop()
    }
  }, [blocked, voice.listening, voice.stop])

  function saveRetryTurn(next: SavedRetryTurn) {
    setRetryTurn(next)
    try { sessionStorage.setItem(retryStorageKey, JSON.stringify(next)) } catch { /* In-memory state remains active. */ }
  }

  function clearSavedRetry() {
    setRetryTurn(undefined)
    try { sessionStorage.removeItem(retryStorageKey) } catch { /* Ignore storage errors. */ }
  }

  function refreshConversationList() {
    void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'agent-conversations'] })
  }

  useEffect(() => {
    onLockedChange(blocked)
    return () => onLockedChange(false)
  }, [blocked, onLockedChange])

  useEffect(() => {
    if (!history.length) return
    const chronological = [...history].reverse().filter((turn) => !rewoundRequestIds.current.has(turn.requestId))
    if (!chronological.length) return
    const historyOrder = new Map(chronological.map((turn, idx) => [turn.requestId, idx]))
    const newSettledIds: string[] = []
    setMessages((current) => {
      const currentIds = new Set(current.map((message) => message.id))
      const missing = chronological.filter((turn) => !currentIds.has('user:' + turn.requestId))
      let upgraded = false
      const updatedCurrent = current.map((msg) => {
        if (msg.id.startsWith('incomplete:')) {
          const reqId = msg.id.slice('incomplete:'.length)
          const match = chronological.find((t) => t.requestId === reqId && t.response)
          if (match?.response) {
            upgraded = true
            newSettledIds.push('recovered:' + reqId)
            return {
              id: 'recovered:' + reqId,
              role: 'assistant' as const,
              parts: [{ type: 'text' as const, text: match.response.answer }, { type: 'data-result' as const, data: match.response }],
            }
          }
        }
        return msg
      })
      if (!missing.length) return upgraded ? updatedCurrent : current

      const firstExistingHistoryIndex = updatedCurrent
        .map((m) => m.id.startsWith('user:') ? historyOrder.get(m.id.slice('user:'.length)) : undefined)
        .find((idx): idx is number => idx !== undefined)

      const olderMissing = firstExistingHistoryIndex === undefined
        ? []
        : missing.filter((t) => (historyOrder.get(t.requestId) ?? 0) < firstExistingHistoryIndex)
      const newerMissing = firstExistingHistoryIndex === undefined
        ? missing
        : missing.filter((t) => (historyOrder.get(t.requestId) ?? 0) >= firstExistingHistoryIndex)

      const olderMsgs = olderMissing.length ? historyMessages([...olderMissing].reverse()) : []
      const newerMsgs = newerMissing.length ? historyMessages([...newerMissing].reverse()) : []
      for (const m of [...olderMsgs, ...newerMsgs]) {
        initialMessageIds.add(m.id)
        newSettledIds.push(m.id)
      }
      if (olderMsgs.length && transcript.current && userScrolledUp.current) {
        prependPosition.current = { height: transcript.current.scrollHeight, top: transcript.current.scrollTop }
      }
      return [...olderMsgs, ...updatedCurrent, ...newerMsgs]
    })
    if (newSettledIds.length) {
      setFinishedTypingIds((prev) => new Set([...prev, ...newSettledIds]))
    }
  }, [history, initialMessageIds, setMessages])

  const latestQuestion = [...messages].reverse().map(messageResult).find(Boolean)?.clarification
  const approvalContinuation = useRef<(candidateId: string) => void>(() => {})
  useLayoutEffect(() => {
    approvalContinuation.current = (candidateId) => {
      if (
        !latestQuestion ||
        latestQuestion.fields.length !== 1 ||
        lifecycle.current?.signal.aborted ||
        acceptedQuestions.has(latestQuestion.questionId) ||
        closedQuestions.has(latestQuestion.questionId)
      ) return
      const [field] = latestQuestion.fields
      if (field.studentResolution?.type === 'WAIT_FOR_STUDENT' && field.studentResolution.candidateId === candidateId) {
        void ask('学生已确认，继续原来的排课。', { questionId: latestQuestion.questionId, values: { [field.id]: 'CONTINUE' } }, true)
      }
    }
  })

  const runStatusMessage = checking
    ? '正在核对刚才的进度…'
    : runState === 'STOPPING'
      ? '正在安全停下…'
      : status === 'submitted'
        ? '收到，正在翻阅课表与账本…'
        : ''

  function acceptClarification(questionId = request.current?.clarification?.questionId ?? answeredQuestionId()) {
    if (questionId) setAcceptedQuestions((current) => new Set([...current, questionId]))
  }

  function answeredQuestionId() {
    const saved = pendingQuestion.current
    return saved && saved.requestId === identity.current?.requestId ? saved.questionId : undefined
  }

  function setAcceptedQuestionsForNext(reply: ChatMessage) {
    const answered = request.current?.clarification?.questionId
    const next = messageResult(reply)?.clarification?.questionId
    if (answered && next && answered !== next) setClosedQuestions((current) => new Set([...current, answered]))
  }

  function rejectClarification() {
    const failure = preflightFailure.current!
    setRunState('FAILED')
    setError(getRequestError(failure).message)
    const fields = failure.details?.fieldErrors
    setRejectedFields(fields && typeof fields === 'object' ? Object.keys(fields) : [])
    const questionId = request.current?.clarification?.questionId
    if (failure.code === 'AGENT_CLARIFICATION_EXPIRED' && questionId) {
      setClosedQuestions((current) => new Set([...current, questionId]))
    }
    identity.current = undefined
    pendingQuestion.current = undefined
    try {
      sessionStorage.removeItem(storageKey)
      sessionStorage.removeItem(questionStorageKey)
    } catch { /* Current tab can still retry. */ }
  }

  const messagesCountRef = useRef(messages.length)
  messagesCountRef.current = messages.length
  const busyRef = useRef(busy)
  busyRef.current = busy
  const prevMessageCountRef = useRef(messages.length)
  const prevBusyRef = useRef(busy)
  const programmaticScrollRef = useRef(false)
  const touchStartYRef = useRef<number | null>(null)

  function scrollLatestIntoView(panel: HTMLDivElement) {
    programmaticScrollRef.current = true
    panel.scrollTop = panel.scrollHeight
    lastScrollTop.current = panel.scrollTop
    nearBottom.current = true
    setHasNewReply(false)
    requestAnimationFrame(() => {
      programmaticScrollRef.current = false
    })
  }

  useLayoutEffect(() => {
    const panel = transcript.current
    const grewMessages = messages.length > prevMessageCountRef.current
    const justFinishedStreaming = prevBusyRef.current && !busy
    prevMessageCountRef.current = messages.length
    prevBusyRef.current = busy
    if (!panel) return
    if (messages.length === 0) {
      panel.scrollTop = 0
      lastScrollTop.current = 0
      return
    }
    if (prependPosition.current) {
      panel.scrollTop = prependPosition.current.top + panel.scrollHeight - prependPosition.current.height
      lastScrollTop.current = panel.scrollTop
      prependPosition.current = undefined
      return
    }
    if (!grewMessages && !justFinishedStreaming && !busy) return
    if (!userScrolledUp.current) {
      scrollLatestIntoView(panel)
    } else if (grewMessages || justFinishedStreaming) {
      setHasNewReply(true)
    }
  }, [messages, status, runState, busy])

  useLayoutEffect(() => {
    const panel = transcript.current
    const content = transcriptContent.current
    if (!panel || !content) return
    let frame = 0
    let height = content.getBoundingClientRect().height
    const observer = new ResizeObserver(() => {
      const nextHeight = content.getBoundingClientRect().height
      const grew = nextHeight > height + 1
      if (messagesCountRef.current === 0) {
        height = nextHeight
        return
      }
      if (userScrolledUp.current && grew && (busyRef.current || nextHeight > panel.clientHeight)) {
        setHasNewReply(true)
      }
      height = nextHeight
      if (panel.clientHeight === 0 || !grew) return
      if (!userScrolledUp.current && messagesCountRef.current > 0 && !frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          if (panel.clientHeight > 0 && !userScrolledUp.current && messagesCountRef.current > 0) {
            scrollLatestIntoView(panel)
          }
        })
      }
    })
    observer.observe(content)
    observer.observe(panel)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    const panel = transcript.current
    if (!panel) return
    const keepFollowing = () => {
      if (panel.clientHeight === 0 || userScrolledUp.current || messagesCountRef.current === 0) return
      requestAnimationFrame(() => { if (panel.clientHeight > 0) scrollLatestIntoView(panel) })
    }
    window.addEventListener('resize', keepFollowing)
    window.visualViewport?.addEventListener('resize', keepFollowing)
    return () => {
      window.removeEventListener('resize', keepFollowing)
      window.visualViewport?.addEventListener('resize', keepFollowing)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => {
      controller.abort()
      void stop()
    }
  }, [stop])

  useEffect(() => {
    if (!identity.current) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => void recover(false, controller.signal), 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (busy || checking || (runState !== 'RUNNING' && runState !== 'STOPPING')) return
    const delay = runState === 'STOPPING' ? 700 : 2200
    const timer = window.setTimeout(() => void recover(), delay)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, checking, runState])

  // If the user clicked "中止并重试", fire the fresh retry as soon as server cancellation settles.
  useEffect(() => {
    if (!pendingRetryAfterCancel.current || blocked) return
    if (runState === 'CANCELLED' || runState === 'FAILED' || runState === 'NOT_FOUND') {
      pendingRetryAfterCancel.current = false
      void retryLastTurn()
    } else if (runState === 'COMPLETED') {
      pendingRetryAfterCancel.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, runState])

  async function ask(text: string, clarification?: AgentChatRequest['clarification'], keepDraft = false) {
    const value = text.trim()
    if (!value || busy || checking || unresolved || submitting.current || checkingRef.current) return
    submitting.current = true
    const nextRequestId = newIdempotencyKey()
    request.current = {
      workspaceId,
      conversationId,
      requestId: nextRequestId,
      message: value,
      ...(clarification ? { clarification } : {}),
    }
    identity.current = { workspaceId, conversationId, requestId: nextRequestId }
    saveRetryTurn({ requestId: nextRequestId, message: value, clarification })
    try { sessionStorage.setItem(storageKey, JSON.stringify(identity.current)) } catch { /* Current-tab recovery remains available. */ }
    try {
      if (clarification) sessionStorage.setItem(questionStorageKey, JSON.stringify({ requestId: nextRequestId, questionId: clarification.questionId }))
      else sessionStorage.removeItem(questionStorageKey)
    } catch { /* Current-tab recovery keeps the same reference. */ }
    pendingQuestion.current = clarification ? { requestId: nextRequestId, questionId: clarification.questionId } : undefined
    setError('')
    setFailureCode(undefined)
    setLiveProgressLabel(undefined)
    streamFailure.current = undefined
    preflightFailure.current = undefined
    setRejectedFields([])
    setRunState('RUNNING')
    setResumable(false)
    if (!keepDraft) setDraft('')
    userScrolledUp.current = false
    nearBottom.current = true
    setHasNewReply(false)
    try {
      turnStartedAt.current = Date.now()
      await sendMessage({ id: 'user:' + nextRequestId, role: 'user', parts: [{ type: 'text', text: value }] })
    } finally {
      submitting.current = false
    }
  }

  async function recover(cancel = false, signal?: AbortSignal, resume = false) {
    const target = identity.current
    if (!target || checkingRef.current) return
    const mountedSignal = lifecycle.current?.signal
    checkingRef.current = true
    setChecking(true)
    setResuming(resume)
    setResumable(false)
    if (resume) {
      turnStartedAt.current = Date.now()
      setRunState('RUNNING')
      setLiveProgressLabel('正在读取上次进度并继续…')
    }
    try {
      const timeout = AbortSignal.timeout(resume ? 120000 : 15000)
      const requestSignal = AbortSignal.any([timeout, ...(signal ? [signal] : []), ...(mountedSignal ? [mountedSignal] : [])])
      const runIdentity = pickRunIdentity(target)
      const snapshot: AgentRunSnapshot = resume
        ? {
            requestId: target.requestId,
            conversationId: target.conversationId,
            state: 'COMPLETED',
            response: await agentApi.resumeStream(runIdentity, {
              signal: requestSignal,
              onProgress: (_stage, label) => setLiveProgressLabel(label),
            }),
          }
        : await (cancel ? agentApi.cancel(runIdentity, requestSignal) : agentApi.status(runIdentity, requestSignal))
      if (requestSignal.aborted || identity.current?.requestId !== target.requestId) return
      if (snapshot.requestId !== target.requestId || snapshot.conversationId !== target.conversationId) throw new Error('Recovery identity mismatch')
      if (cancel || snapshot.state === 'COMPLETED') {
        recoveringStream.current = true
        try { await stop() } finally { recoveringStream.current = false }
      }
      if (signal?.aborted || mountedSignal?.aborted || identity.current?.requestId !== target.requestId) return
      if (snapshot.state === 'COMPLETED') {
        if (!snapshot.response) throw new Error('Missing recovered response')
        acceptClarification(answeredQuestionId())
        const result = snapshot.response
        const recoveredId = 'recovered:' + target.requestId
        if (turnStartedAt.current != null) {
          const elapsed = Math.max(1, Date.now() - turnStartedAt.current)
          setDurationMsByMsgId((prev) => ({ ...prev, [recoveredId]: result.durationMs ?? elapsed }))
          turnStartedAt.current = null
        }
        if (!resume) {
          setFinishedTypingIds((prev) => new Set([...prev, recoveredId]))
        }
        setMessages((current) => {
          const recoveredMsg: ChatMessage = {
            id: recoveredId,
            role: 'assistant',
            parts: [{ type: 'text', text: result.answer }, { type: 'data-result', data: result }],
          }
          const cleaned = current.filter(
            (message) => message.id !== 'recovered:' + target.requestId && message.id !== 'incomplete:' + target.requestId,
          )
          const userIndex = cleaned.findIndex((message) => message.id === 'user:' + target.requestId)
          if (userIndex < 0) return [...cleaned, recoveredMsg]
          const next = [...cleaned]
          if (next[userIndex + 1]?.role === 'assistant') {
            next.splice(userIndex + 1, 1, recoveredMsg)
          } else {
            next.splice(userIndex + 1, 0, recoveredMsg)
          }
          return next
        })
        clearSavedRetry()
      }
      const normalizedState = cancel && snapshot.state === 'NOT_FOUND' ? 'CANCELLED' : snapshot.state
      setRunState(normalizedState)
      if (normalizedState === 'COMPLETED') {
        setFailureCode(undefined)
      } else if (snapshot.reasonCode) {
        recordFailureCode(snapshot.reasonCode, target.requestId)
      } else if (normalizedState === 'CANCELLED') {
        recordFailureCode('AGENT_CANCELLED', target.requestId)
      }
      setResumable(snapshot.resumable === true)
      refreshConversationList()
      setError('')
    } catch (cause) {
      pendingRetryAfterCancel.current = false
      if (!signal?.aborted && !mountedSignal?.aborted && identity.current?.requestId === target.requestId) {
        const resolved = getRequestError(cause)
        setRunState('UNKNOWN')
        recordFailureCode(resolved.code === 'UNKNOWN_ERROR' ? 'AGENT_RECOVERY_UNAVAILABLE' : resolved.code, target.requestId)
        setError(resolved.message)
      }
    } finally {
      checkingRef.current = false
      if (!mountedSignal?.aborted) {
        setChecking(false)
        setResuming(false)
      }
    }
  }

  function fillComposerWithText(value: string) {
    setDraft(value)
    requestAnimationFrame(() => {
      const el = composer.current
      if (!el) return
      el.focus()
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 120) + 'px'
      el.setSelectionRange(value.length, value.length)
    })
  }

  function startInlineEdit(entryId: string, originalText: string) {
    if (blocked) return
    setEditingMessageId(entryId)
    setEditingDraft(originalText)
    setError('')
    requestAnimationFrame(() => {
      const el = editInputRef.current
      if (!el) return
      el.focus()
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 160) + 'px'
      el.setSelectionRange(originalText.length, originalText.length)
    })
  }

  function cancelInlineEdit() {
    setEditingMessageId(null)
    setEditingDraft('')
  }

  async function rewindAndAsk(targetMessageId: string, nextText: string) {
    const value = nextText.trim()
    if (!value || blocked || submitting.current || checkingRef.current) return
    const targetIndex = messages.findIndex((item) => item.id === targetMessageId)
    if (targetIndex < 0) {
      await ask(value, undefined, true)
      return
    }
    const targetRequestId = targetMessageId.startsWith('user:') ? targetMessageId.slice(5) : undefined
    const removedIds = messages
      .slice(targetIndex)
      .filter((item) => item.role === 'user' && item.id.startsWith('user:'))
      .map((item) => item.id.slice(5))
    setRewinding(true)
    setError('')
    try {
      if (targetRequestId) {
        await agentApi.rewind(workspaceId, conversationId, targetRequestId)
      }
      removedIds.forEach((id) => rewoundRequestIds.current.add(id))
      queryClient.removeQueries({ queryKey: ['workspace', workspaceId, 'agent-history', conversationId], exact: true })
      setMessages((current) => {
        const idx = current.findIndex((item) => item.id === targetMessageId)
        return idx >= 0 ? current.slice(0, idx) : current
      })
      setEditingMessageId(null)
      setEditingDraft('')
      identity.current = undefined
      pendingQuestion.current = undefined
      clearSavedRetry()
      try {
        sessionStorage.removeItem(storageKey)
        sessionStorage.removeItem(questionStorageKey)
      } catch { /* Ignore storage errors. */ }
    } catch (cause) {
      setError(getRequestError(cause).message)
      return
    } finally {
      setRewinding(false)
    }
    await ask(value, undefined, true)
  }

  async function retryLastTurn() {
    if (!retryTurn || blocked) return
    const canReuseClarification = retryTurn.clarification
      && latestQuestion?.questionId === retryTurn.clarification.questionId
      && !acceptedQuestions.has(retryTurn.clarification.questionId)
      && !closedQuestions.has(retryTurn.clarification.questionId)
    if (canReuseClarification) {
      // Remove the failed/interrupted trailing turn locally so the retry replaces it cleanly.
      const lastUserIndex = [...messages].map((item) => item.role).lastIndexOf('user')
      if (lastUserIndex >= 0 && messageText(messages[lastUserIndex]) === retryTurn.message.trim()) {
        setMessages((current) => current.slice(0, lastUserIndex))
      }
      await ask(retryTurn.message, retryTurn.clarification)
      return
    }
    const lastUser = [...messages].reverse().find((item) => item.role === 'user')
    if (lastUser) {
      await rewindAndAsk(lastUser.id, retryTurn.message)
      return
    }
    await ask(retryTurn.message)
  }

  async function cancelAndRetry() {
    if (checking) return
    pendingRetryAfterCancel.current = true
    await recover(true)
  }

  async function copyMessage(id: string, text: string) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      window.setTimeout(() => setCopiedId((current) => (current === id ? undefined : current)), 1800)
    } catch { /* Clipboard permission denied; keep quiet. */ }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void ask(draft)
  }

  const visiblePresets = useMemo(
    () => (presetCategory === 'all' ? PRESET_PROMPTS : PRESET_PROMPTS.filter((item) => item.category === presetCategory)),
    [presetCategory],
  )

  const failedHistoryRequestIds = useMemo(
    () => history.filter((turn) => !turn.response && turn.state === 'FAILED').map((turn) => turn.requestId),
    [history],
  )
  const failedRunQueries = useQueries({
    queries: failedHistoryRequestIds.map((reqId) => ({
      queryKey: ['workspace', workspaceId, 'agent-failed-run-reason', conversationId, reqId],
      queryFn: ({ signal }: { signal: AbortSignal }) => agentApi.status({ workspaceId, conversationId, requestId: reqId }, signal),
      enabled: !reasonByRequest[reqId],
      staleTime: Infinity,
      retry: false,
    })),
  })
  const historicalSnapshots = useMemo(() => {
    const map = new Map<string, AgentRunSnapshot>()
    failedHistoryRequestIds.forEach((reqId, idx) => {
      const data = failedRunQueries[idx]?.data
      if (data) map.set(reqId, data)
    })
    return map
  }, [failedHistoryRequestIds, failedRunQueries])

  const lastMessage = messages[messages.length - 1]
  const showThinkingBubble = (busy || runState === 'STOPPING' || checking) && lastMessage?.role === 'user'
  const canDirectRetry = !blocked && Boolean(retryTurn?.message) && (runState === 'CANCELLED' || runState === 'FAILED' || runState === 'NOT_FOUND')

  const latestCompletedTurn = !blocked && lastMessage?.role === 'assistant' ? messageResult(lastMessage) : undefined
  const latestUserEntry = useMemo(() => {
    for (let idx = messages.length - 1; idx >= 0; idx--) {
      if (messages[idx].role === 'user') return messages[idx]
    }
    return undefined
  }, [messages])
  const latestUserText = latestUserEntry ? messageText(latestUserEntry) : ''
  const hasClarificationRejection = Boolean(error) && rejectedFields.length > 0
  const hasTrailingInterruption = !busy && !checking && !hasClarificationRejection && (
    Boolean(error)
    || runState === 'CANCELLED'
    || runState === 'FAILED'
    || runState === 'UNKNOWN'
    || runState === 'NOT_FOUND'
  )

  return (
    <section className="agent-conversation" aria-label="教学助手对话">
      <div
        className="agent-transcript"
        ref={transcript}
        aria-label="会话记录"
        onWheel={(event) => {
          if (event.deltaY < 0) {
            userScrolledUp.current = true
            nearBottom.current = false
          }
        }}
        onTouchStart={(event) => {
          touchStartYRef.current = event.touches[0]?.clientY ?? null
        }}
        onTouchMove={(event) => {
          const y = event.touches[0]?.clientY
          if (touchStartYRef.current !== null && typeof y === 'number' && y - touchStartYRef.current > 14) {
            // Finger dragging downward = scrolling up to read earlier messages
            userScrolledUp.current = true
            nearBottom.current = false
          }
        }}
        onTouchEnd={() => {
          touchStartYRef.current = null
        }}
        onScroll={() => {
          const panel = transcript.current
          if (!panel) return
          if (programmaticScrollRef.current) {
            lastScrollTop.current = panel.scrollTop
            return
          }
          const distanceToBottom = panel.scrollHeight - panel.scrollTop - panel.clientHeight
          if (distanceToBottom < 64) {
            userScrolledUp.current = false
            nearBottom.current = true
            setHasNewReply(false)
          } else if (panel.scrollTop < lastScrollTop.current - 12) {
            userScrolledUp.current = true
            nearBottom.current = false
          }
          lastScrollTop.current = panel.scrollTop
        }}
      >
        <div className="agent-transcript-content" ref={transcriptContent}>
          {olderControl}

          {!messages.length && (
            <div className="agent-empty-stage">
              <section className="agent-hero">
                <AgentDeckArt activeCategory={presetCategory} onSelectCategory={setPresetCategory} />
              </section>
              <section className="agent-suggestions agent-preset-sheet" aria-label="示例提问">
                <div className="agent-preset-sheet-top">
                  <span>试试这样问我</span>
                  <i className="glass-sheet-pill" aria-hidden="true" />
                  <span>改课前都会先让你确认</span>
                </div>
                <div className="agent-preset-tabs" role="tablist" aria-label="提问分类">
                  {([
                    ['all', `全部 ${PRESET_PROMPTS.length}`],
                    ['schedule', '排课'],
                    ['hours', '课时'],
                    ['salary', '课酬'],
                    ['rules', '约定'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={presetCategory === key}
                      className={`agent-preset-tab${presetCategory === key ? ' is-active' : ''}`}
                      onClick={() => setPresetCategory(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="agent-preset-list">
                  {visiblePresets.map((item) => (
                    <div className="agent-preset-row" key={item.prompt}>
                      <button
                        className="agent-preset-main"
                        type="button"
                        disabled={blocked}
                        onClick={() => void ask(item.prompt)}
                      >
                        <PromptThumbArt photo={item.photo} />
                        <span className="agent-preset-copy">
                          <b>{item.prompt}</b>
                          <small>{item.meta}</small>
                        </span>
                      </button>
                      <button
                        className="agent-preset-fill"
                        type="button"
                        disabled={blocked}
                        aria-label={`填入编辑：${item.prompt}`}
                        title="填入输入框修改"
                        onClick={() => fillComposerWithText(item.prompt)}
                      >
                        <PencilLine size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {messages.map((entry, messageIndex) => {
            const result = messageResult(entry)
            const candidates = result?.candidates ?? (result?.candidate ? [result.candidate] : [])
            const animateText = entry.role === 'assistant' && !initialMessageIds.has(entry.id)
            const plainText = messageText(entry)
            const isLastAssistant = entry.role === 'assistant' && messageIndex === messages.length - 1
            const isStreaming = busy && isLastAssistant
            const isIncompleteHistory = entry.id.startsWith('incomplete:')
            const incompleteReqId = isIncompleteHistory ? entry.id.slice('incomplete:'.length) : undefined
            const prevUserEntry = messageIndex > 0 && messages[messageIndex - 1]?.role === 'user' ? messages[messageIndex - 1] : undefined
            const prevUserText = prevUserEntry ? messageText(prevUserEntry) : ''
            const isPartialInterrupted = entry.role === 'assistant' && !isIncompleteHistory && isLastAssistant && !isStreaming && !result && hasTrailingInterruption
            const isTextSettled = entry.role !== 'assistant' || !animateText || (!isStreaming && (!plainText || finishedTypingIds.has(entry.id)))
            const canRegenerateCompleted = isLastAssistant && !blocked && Boolean(result) && Boolean(latestUserText) && candidates.length === 0 && !result?.clarification
            const hasMarkdownTable = plainText.includes('|') && /\|[\s:-]{3,}\|/.test(plainText)

            const turnSnapshot = incompleteReqId ? historicalSnapshots.get(incompleteReqId) : undefined
            const turnReasonCode = (isLastAssistant && failureCode)
              || (incompleteReqId ? reasonByRequest[incompleteReqId] ?? turnSnapshot?.reasonCode : undefined)
            const turnInterruptionState = isLastAssistant && runState ? runState : turnSnapshot?.state

            return (
              <motion.article
                className={`agent-turn${entry.role === 'user' ? ' is-user-turn' : ' is-assistant-turn'}`}
                key={entry.id}
                initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={reduceMotion ? { duration: 0.01 } : { duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              >
                {entry.role === 'assistant' && (
                  <div className="agent-turn-meta">
                    <span className={`agent-avatar-badge${isStreaming ? ' is-thinking' : ''}`} aria-hidden="true">
                      <Sparkles size={11} strokeWidth={2.3} />
                    </span>
                    <span className="agent-role-name">小序</span>
                    {isStreaming && (
                      <span className="agent-role-tag is-live">
                        {runState === 'STOPPING' ? '停止中' : plainText ? '正在回复' : '思考中'}
                      </span>
                    )}
                    {!isStreaming && !!candidates.length && <span className="agent-role-tag">待确认 {candidates.length} 项</span>}
                    {!isStreaming && (durationMsByMsgId[entry.id] ?? result?.durationMs) != null && (
                      <time
                        className="agent-role-duration"
                        aria-label={`本次完整处理耗时 ${formatTurnDuration(durationMsByMsgId[entry.id] ?? result!.durationMs!)}`}
                      >
                        <Clock size={10.5} strokeWidth={2.2} aria-hidden="true" />
                        <span>耗时 {formatTurnDuration(durationMsByMsgId[entry.id] ?? result!.durationMs!)}</span>
                      </time>
                    )}
                  </div>
                )}

                {isIncompleteHistory ? (
                  <InterruptedTurnCard
                    explanation={describeAgentInterruption(turnReasonCode, turnInterruptionState)}
                    canResume={isLastAssistant && resumable && !busy}
                    checking={checking}
                    disabled={blocked && !(isLastAssistant && runState === 'UNKNOWN')}
                    onResume={() => void recover(false, undefined, true)}
                    onRetry={
                      isLastAssistant && runState === 'UNKNOWN' && retryTurn?.message
                        ? () => void cancelAndRetry()
                        : isLastAssistant && canDirectRetry
                          ? () => void retryLastTurn()
                          : prevUserEntry && prevUserText && !blocked
                            ? () => void rewindAndAsk(prevUserEntry.id, prevUserText)
                            : undefined
                    }
                    onEdit={
                      prevUserEntry && prevUserText && !blocked
                        ? () => startInlineEdit(prevUserEntry.id, prevUserText)
                        : isLastAssistant && retryTurn?.message && !blocked
                          ? () => fillComposerWithText(retryTurn.message)
                          : undefined
                    }
                  />
                ) : entry.role === 'user' && editingMessageId === entry.id ? (
                  <div className="agent-inline-editor">
                    <textarea
                      ref={editInputRef}
                      className="agent-inline-editor-input"
                      rows={2}
                      value={editingDraft}
                      disabled={rewinding}
                      aria-label="改写原提问"
                      onChange={(event) => {
                        setEditingDraft(event.target.value)
                        event.target.style.height = 'auto'
                        event.target.style.height = Math.min(event.target.scrollHeight, 160) + 'px'
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          cancelInlineEdit()
                        } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault()
                          void rewindAndAsk(entry.id, editingDraft)
                        }
                      }}
                    />
                    <div className="agent-inline-editor-actions">
                      <span className="agent-inline-editor-hint">重发后将替换此轮及后续回复</span>
                      <div className="agent-inline-editor-btns">
                        <button
                          type="button"
                          className="agent-tool-chip"
                          disabled={rewinding}
                          onClick={cancelInlineEdit}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="agent-inline-editor-submit"
                          disabled={!editingDraft.trim() || rewinding}
                          onClick={() => void rewindAndAsk(entry.id, editingDraft)}
                        >
                          {rewinding ? '处理中…' : '保存并重发'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {isStreaming && !plainText && (
                      <ThinkingStatusCard stopping={runState === 'STOPPING'} progressLabel={liveProgressLabel} />
                    )}

                    {plainText && (
                      <div className={`agent-message ${entry.role === 'user' ? 'user' : 'assistant'}${hasMarkdownTable ? ' has-table' : ''}`}>
                        {entry.parts.map((part, index) => (
                          part.type === 'text' ? (
                            <TypewriterMarkdown
                              key={index}
                              text={part.text}
                              animate={animateText}
                              streaming={isStreaming}
                              knowledgeSources={result?.knowledgeSources}
                              onStart={animateText ? () => markTypingActive(entry.id) : undefined}
                              onComplete={animateText ? () => markTypingDone(entry.id) : undefined}
                            />
                          ) : null
                        ))}
                        {entry.role === 'user' && (
                          <svg className="bubble-tail" width="8" height="13" viewBox="0 0 8 13" fill="none" aria-hidden="true">
                            <path d="M0 0.5C0.6 5.2 2.8 9.4 7.6 12.2C4.2 12.4 1.6 11.4 0 9.6V0.5Z" fill="currentColor" />
                          </svg>
                        )}
                      </div>
                    )}

                    {plainText && isTextSettled && !isPartialInterrupted && (
                      <div className={`agent-bubble-tools${entry.role === 'user' ? ' is-user' : ''}`}>
                        {entry.role === 'user' ? (
                          <button
                            type="button"
                            className="agent-tool-chip"
                            disabled={blocked}
                            onClick={() => startInlineEdit(entry.id, plainText)}
                          >
                            <PencilLine size={11.5} aria-hidden="true" />
                            <span>改写</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="agent-tool-chip"
                              onClick={() => void copyMessage(entry.id, plainText)}
                            >
                              {copiedId === entry.id ? <Check size={11.5} aria-hidden="true" /> : <Copy size={11.5} aria-hidden="true" />}
                              <span>{copiedId === entry.id ? '已复制' : '复制'}</span>
                            </button>
                            {canRegenerateCompleted && latestUserEntry && (
                              <button
                                type="button"
                                className="agent-tool-chip"
                                onClick={() => void rewindAndAsk(latestUserEntry.id, latestUserText)}
                              >
                                <RotateCcw size={11.5} aria-hidden="true" />
                                <span>重新回答</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {isPartialInterrupted && (
                      <InterruptedTurnCard
                        partial
                        explanation={describeAgentInterruption(failureCode, runState)}
                        canResume={resumable && !busy}
                        checking={checking}
                        disabled={checking}
                        onResume={() => void recover(false, undefined, true)}
                        onRetry={
                          runState === 'UNKNOWN' && retryTurn?.message
                            ? () => void cancelAndRetry()
                            : canDirectRetry
                              ? () => void retryLastTurn()
                              : latestUserEntry && latestUserText && !blocked
                                ? () => void rewindAndAsk(latestUserEntry.id, latestUserText)
                                : undefined
                        }
                        onEdit={
                          latestUserEntry && latestUserText && !blocked
                            ? () => startInlineEdit(latestUserEntry.id, latestUserText)
                            : retryTurn?.message && !blocked
                              ? () => fillComposerWithText(retryTurn.message)
                              : undefined
                        }
                      />
                    )}
                  </>
                )}

                {isTextSettled && (
                  <div className="agent-post-reveal">
                    {!!result?.steps?.length && (result.steps.length > 1 || result.steps.some((step) => step.candidateIds.length > 0 || step.status !== 'RESULT_RETURNED')) && (
                      <AgentStepsList steps={result.steps} candidates={candidates} workspaceId={workspaceId} />
                    )}

                    {candidates.map((item) => (
                      <CandidateAction
                        key={item.id}
                        candidate={item}
                        workspaceId={workspaceId}
                        disabled={blocked}
                        onExecuted={(candidateId) => approvalContinuation.current(candidateId)}
                      />
                    ))}

                    {!!result?.knowledgeSources?.length && (
                      <>
                        <div className="agent-rule-citation-bar" aria-label="引用规则快捷跳转">
                          <span className="agent-rule-citation-bar-label">引用规则</span>
                          {result.knowledgeSources.map((source) => (
                            <Link
                              key={source.ruleId}
                              className="agent-rule-citation-link is-pill"
                              to={`/settings/knowledge-rules?ruleId=${encodeURIComponent(source.ruleId)}`}
                              title={`跳转到知识库查看《${source.title}》`}
                            >
                              <span>《{source.title}》</span>
                              <ArrowUpRight size={11.5} aria-hidden="true" />
                            </Link>
                          ))}
                        </div>
                        <details className="agent-knowledge-sources">
                          <summary>查看规则参考 · {result.knowledgeSources.length} 条</summary>
                          <p>这些是回复当时检索的参考，规则可能已更新。点击任意规则可直接跳转定位到教学知识库。</p>
                          {result.knowledgeSources.map((source) => (
                            <section key={source.ruleId}>
                              <div className="agent-knowledge-source-head">
                                <b>{source.title}</b>
                                <Link
                                  className="agent-rule-citation-link is-pill"
                                  to={`/settings/knowledge-rules?ruleId=${encodeURIComponent(source.ruleId)}`}
                                >
                                  <span>定位到规则</span>
                                  <ArrowUpRight size={11} aria-hidden="true" />
                                </Link>
                              </div>
                              <p>{source.content}</p>
                              <small>规则更新时间：{new Date(source.updatedAt).toLocaleString('zh-CN')} · 检索时间：{new Date(source.retrievedAt).toLocaleString('zh-CN')}</small>
                            </section>
                          ))}
                        </details>
                      </>
                    )}

                    {result?.notices?.map((code) => (
                      <p className="agent-safety-note" role="status" key={code}>
                        {code === 'MEMORY_READ_UNAVAILABLE'
                          ? '暂时没能找回之前的对话和表达偏好，本次仅参考当前可用内容。'
                          : '这次对话暂时没能保存，重新打开后可能需要补充说明。'}
                      </p>
                    ))}

                    {result?.clarification && (
                      <ClarificationForm
                        key={result.clarification.questionId}
                        question={result.clarification}
                        draftKey={'teaching-workbench-agent-clarification:' + workspaceId + ':' + conversationId + ':' + result.clarification.questionId}
                        accepted={acceptedQuestions.has(result.clarification.questionId)}
                        rejected={request.current?.clarification?.questionId === result.clarification.questionId ? rejectedFields : undefined}
                        disabled={blocked || acceptedQuestions.has(result.clarification.questionId) || closedQuestions.has(result.clarification.questionId) || latestQuestion?.questionId !== result.clarification.questionId}
                        onReply={(values) => void ask('已补充所选信息，请继续处理原来的完整需求。', { questionId: result.clarification!.questionId, values })}
                      />
                    )}
                  </div>
                )}
              </motion.article>
            )
          })}

          {showThinkingBubble && (
            <motion.article
              className="agent-turn is-assistant-turn"
              role="status"
              initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={reduceMotion ? { duration: 0.01 } : { duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="agent-turn-meta">
                <span className="agent-avatar-badge is-thinking" aria-hidden="true">
                  <Sparkles size={11} strokeWidth={2.3} />
                </span>
                <span className="agent-role-name">小序</span>
                <span className="agent-role-tag is-live">
                  {runState === 'STOPPING' ? '停止中' : resuming ? '继续中' : checking ? '核对中' : '思考中'}
                </span>
              </div>
              <ThinkingStatusCard stopping={runState === 'STOPPING'} checking={checking && !resuming} progressLabel={liveProgressLabel} />
            </motion.article>
          )}

          {hasTrailingInterruption && lastMessage?.role !== 'assistant' && (
            <motion.article
              className="agent-turn is-assistant-turn"
              initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={reduceMotion ? { duration: 0.01 } : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="agent-turn-meta">
                <span className="agent-avatar-badge" aria-hidden="true">
                  <Sparkles size={11} strokeWidth={2.3} />
                </span>
                <span className="agent-role-name">小序</span>
              </div>
              <InterruptedTurnCard
                explanation={describeAgentInterruption(failureCode, runState)}
                canResume={resumable && !busy}
                checking={checking}
                disabled={checking}
                onResume={() => void recover(false, undefined, true)}
                onRetry={
                  runState === 'UNKNOWN' && retryTurn?.message
                    ? () => void cancelAndRetry()
                    : canDirectRetry
                      ? () => void retryLastTurn()
                      : latestUserEntry && latestUserText && !blocked
                        ? () => void rewindAndAsk(latestUserEntry.id, latestUserText)
                        : undefined
                }
                onEdit={
                  latestUserEntry && latestUserText && !blocked
                    ? () => startInlineEdit(latestUserEntry.id, latestUserText)
                    : retryTurn?.message && !blocked
                      ? () => fillComposerWithText(retryTurn.message)
                      : undefined
                }
              />
            </motion.article>
          )}

          {hasClarificationRejection && (
            <div className="agent-message error" role="alert">
              <b>还有信息待补充</b>
              <span>{error}</span>
            </div>
          )}

          {latestCompletedTurn && !latestCompletedTurn.clarification && !busy && (!lastMessage || initialMessageIds.has(lastMessage.id) || finishedTypingIds.has(lastMessage.id)) && (
            <div className="agent-post-reveal">
              <FollowUpChips result={latestCompletedTurn} disabled={blocked} onSelectPrompt={(prompt) => void ask(prompt)} />
            </div>
          )}
        </div>
      </div>

      <div className="agent-composer">
        {hasNewReply && (
          <button
            className="secondary-button agent-new-reply"
            type="button"
            onClick={() => {
              userScrolledUp.current = false
              nearBottom.current = true
              setHasNewReply(false)
              if (transcript.current) scrollLatestIntoView(transcript.current)
            }}
          >
            查看新回复 ↓
          </button>
        )}
        {runStatusMessage && <p className="agent-run-status" role="status">{runStatusMessage}</p>}

        {!blocked && (
          <div className="agent-quick-intents" aria-label="快捷指令模板">
            {QUICK_INTENTS.map((intent) => (
              <button
                key={intent.label}
                type="button"
                className="agent-intent-pill"
                onClick={() => fillComposerWithText(intent.template)}
              >
                <QuickIntentIcon kind={intent.icon} />
                <span>{intent.label}</span>
              </button>
            ))}
          </div>
        )}

        {(voice.listening || voice.transcribing) && (
          <div className="agent-voice-status" role="status" aria-live="polite">
            <i className="agent-voice-pulse" aria-hidden="true" />
            <span>
              {voice.transcribing
                ? '正在本地离线转文字…'
                : `正在录音 ${String(Math.floor(voice.elapsedSec / 60)).padStart(1, '0')}:${String(voice.elapsedSec % 60).padStart(2, '0')} · 说完点麦克风转文字`}
            </span>
          </div>
        )}
        {!voice.listening && !voice.transcribing && voice.voiceError && (
          <div className="agent-voice-status is-error" role="alert">
            <span>{voice.voiceError}</span>
            <button type="button" className="agent-voice-dismiss" aria-label="关闭语音提示" onClick={voice.clearVoiceError}>
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        )}

        <form className={`agent-input-bar${voice.listening ? ' is-listening' : ''}${busy || unresolved ? ' is-busy' : ''}`} onSubmit={(event) => { if (voice.listening) void voice.stop(); submit(event) }}>
          <textarea
            ref={composer}
            className={draft.includes('\n') || draft.length > 18 ? 'is-multiline' : undefined}
            aria-label="告诉小序你的需求"
            value={draft}
            maxLength={1000}
            rows={1}
            enterKeyHint="send"
            placeholder={
              voice.listening
                ? '正在倾听，说完轻点麦克风…'
                : voice.transcribing
                  ? '正在本地转写语音…'
                  : busy || unresolved
                    ? '小序正在思考，点右侧可随时停止…'
                    : '交代排课、记课，或问本月课酬…'
            }
            onChange={(event) => {
              if (voice.voiceError) voice.clearVoiceError()
              const nextValue = event.target.value
              setDraft(nextValue)
              event.currentTarget.style.height = 'auto'
              event.currentTarget.style.height = (nextValue ? Math.min(event.currentTarget.scrollHeight, 120) + 'px' : '')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (voice.listening) void voice.stop()
                void ask(draft)
              }
            }}
          />
          {draft && !busy && !unresolved && (
            <button
              type="button"
              className="agent-clear-draft"
              aria-label="清空输入"
              onClick={() => {
                if (voice.listening) void voice.stop()
                setDraft('')
                if (composer.current) composer.current.style.height = ''
              }}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {!busy && !unresolved && (
            <button
              type="button"
              className={`agent-voice-btn${voice.listening ? ' is-listening' : ''}`}
              aria-label={voice.listening ? '结束录音并转文字' : voice.transcribing ? '正在离线转文字' : '本地离线语音输入'}
              aria-pressed={voice.listening}
              title={voice.supported ? (voice.listening ? '点击结束并转文字' : '本地离线语音输入') : '当前浏览器不支持麦克风录音'}
              disabled={blocked || voice.transcribing}
              onClick={voice.toggle}
            >
              {voice.listening ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
            </button>
          )}
          {busy || unresolved ? (
            <button
              className="agent-stop-btn"
              type="button"
              disabled={checking || runState === 'STOPPING'}
              aria-label="停止回复"
              title="停止回复"
              onClick={() => void recover(true)}
            >
              <Square size={12} fill="currentColor" aria-hidden="true" />
            </button>
          ) : (
            <button
              className={`agent-send-btn${draft.trim() && !blocked ? ' is-ready' : ''}`}
              type="submit"
              aria-label="发送"
              title="发送"
              disabled={blocked || !draft.trim()}
            >
              <ArrowUp size={17} strokeWidth={2.4} aria-hidden="true" />
            </button>
          )}
        </form>
      </div>
    </section>
  )
}

function AgentStepsList({
  steps,
  candidates,
  workspaceId,
}: {
  steps: NonNullable<AgentChatResponse['steps']>
  candidates: AgentCandidate[]
  workspaceId: string
}) {
  const knownById = useMemo(() => new Map(candidates.map((item) => [item.id, item])), [candidates])
  const candidateList = useMemo(() => [...knownById.values()], [knownById])
  const statusQueries = useQueries({
    queries: candidateList.map((candidate) => candidateStatusQuery(candidate, workspaceId)),
  })
  const liveStatuses = useMemo(() => {
    const map = new Map<string, AgentCandidateStatus['status']>()
    candidateList.forEach((candidate, idx) => {
      const data = statusQueries[idx]?.data
      if (data) map.set(candidate.id, data.status)
    })
    return map
  }, [candidateList, statusQueries])

  return (
    <ol className="agent-steps" aria-label="处理步骤">
      {steps.map((step, index) => {
        const knownIds = step.candidateIds.filter((id) => knownById.has(id))
        const allKnown = step.candidateIds.length > 0 && knownIds.length === step.candidateIds.length
        const statuses = knownIds.map((id) => liveStatuses.get(id))
        let label = '待你确认'
        let tone = ''
        if (allKnown && statuses.every((s) => s === 'EXECUTED')) {
          label = '已执行'
          tone = ' is-done'
        } else if (statuses.some((s) => s === 'EXECUTING')) {
          label = '执行中'
        } else if (allKnown && statuses.some((s) => s === 'EXPIRED')) {
          label = '已过期'
          tone = ' is-muted'
        } else if (step.status === 'NEEDS_INPUT') {
          label = '待补充'
        } else if (step.status === 'RESULT_RETURNED') {
          label = '已完成'
          tone = ' is-done'
        } else if (step.status === 'NEEDS_REVIEW') {
          label = '需核对'
        }
        return (
          <li className="agent-step" key={step.id}>
            <span className="agent-step-index" aria-hidden="true">{index + 1}</span>
            <span className="agent-step-label">{step.label}</span>
            <span className={`agent-step-badge${tone}`}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

function FollowUpChips({
  result,
  disabled,
  onSelectPrompt,
}: {
  result: AgentChatResponse
  disabled: boolean
  onSelectPrompt: (prompt: string) => void
}) {
  const candidates = result.candidates ?? (result.candidate ? [result.candidate] : [])
  const hasSchedule = candidates.some((c) => c.kind === 'LESSON' || c.kind === 'RECURRING' || c.kind === 'LESSON_MUTATION')
  const hasConfirmation = candidates.some((c) => c.kind === 'CONFIRMATION')

  if (hasSchedule) {
    return (
      <div className="agent-followup-chips" aria-label="下一步建议">
        <Link className="agent-followup-chip is-link" to="/calendar">
          <span>去排课日历核对</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
        <button type="button" className="agent-followup-chip" disabled={disabled} onClick={() => onSelectPrompt('帮我看一下这周目前的全部排课安排')}>
          查看本周排课
        </button>
      </div>
    )
  }

  if (hasConfirmation) {
    return (
      <div className="agent-followup-chips" aria-label="下一步建议">
        <Link className="agent-followup-chip is-link" to="/statistics">
          <span>查看月度课酬台账</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
        <button type="button" className="agent-followup-chip" disabled={disabled} onClick={() => onSelectPrompt('帮我看下本月的义务课时和绩效课时')}>
          核对本月义务课时
        </button>
      </div>
    )
  }

  return (
    <div className="agent-followup-chips" aria-label="继续追问">
      <button type="button" className="agent-followup-chip" disabled={disabled} onClick={() => onSelectPrompt('帮我看下本月的义务课时和绩效课时')}>
        本月义务与绩效进度
      </button>
      <button type="button" className="agent-followup-chip" disabled={disabled} onClick={() => onSelectPrompt('最近 7 天还有待记录结果的课吗？')}>
        检查待记录课程
      </button>
    </div>
  )
}

/** Reveal newly received assistant text progressively without changing the stored message. */
function TypewriterMarkdown({
  text,
  animate,
  streaming = false,
  knowledgeSources,
  onStart,
  onComplete,
}: {
  text: string
  animate: boolean
  streaming?: boolean
  knowledgeSources?: AgentChatResponse['knowledgeSources']
  onStart?: () => void
  onComplete?: () => void
}) {
  const [visibleLength, setVisibleLength] = useState(animate ? 0 : text.length)
  const visibleRef = useRef(animate ? 0 : text.length)
  const previousText = useRef(text)
  const streamingRef = useRef(streaming)
  streamingRef.current = streaming
  const onStartRef = useRef(onStart)
  onStartRef.current = onStart
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    const target = text
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!animate || reducedMotion) {
      visibleRef.current = target.length
      setVisibleLength(target.length)
      setTyping(false)
      previousText.current = target
      if (!streaming) onCompleteRef.current?.()
      return
    }
    if (!target.startsWith(previousText.current)) {
      visibleRef.current = 0
      setVisibleLength(0)
    }
    previousText.current = target
    if (visibleRef.current >= target.length) {
      setTyping(false)
      if (!streaming && target.length > 0) {
        onCompleteRef.current?.()
      }
      return
    }
    setTyping(true)
    onStartRef.current?.()
    let frame = 0
    let last = performance.now()
    let budgetMs = 0
    const tick = (now: number) => {
      const pending = target.length - visibleRef.current
      if (pending <= 0) {
        setTyping(false)
        if (!streamingRef.current && target.length > 0) {
          onCompleteRef.current?.()
        }
        return
      }
      // Comfortable Chinese reading rhythm: ~28 chars/sec (36ms/char), gently faster on very long replies.
      const msPerChar = pending > 360 ? 20 : pending > 180 ? 28 : 36
      budgetMs += Math.min(64, Math.max(0, now - last))
      last = now
      const step = Math.floor(budgetMs / msPerChar)
      if (step > 0) {
        budgetMs -= step * msPerChar
        const next = Math.min(target.length, visibleRef.current + step)
        visibleRef.current = next
        setVisibleLength(next)
        if (next >= target.length) {
          setTyping(false)
          if (!streamingRef.current && target.length > 0) {
            onCompleteRef.current?.()
          }
          return
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [animate, streaming, text])

  const skipToEnd = () => {
    if (!typing) return
    visibleRef.current = text.length
    setVisibleLength(text.length)
    setTyping(false)
    if (!streamingRef.current && text.length > 0) {
      onCompleteRef.current?.()
    }
  }

  return (
    <div
      className={typing ? 'agent-markdown agent-typing' : 'agent-markdown'}
      data-typing={typing ? 'true' : undefined}
      onClick={typing ? skipToEnd : undefined}
      title={typing ? '轻触可立即显示全文' : undefined}
    >
      {formatAgentAnswer(typing ? text.slice(0, visibleLength) : text, knowledgeSources)}
    </div>
  )
}

function readRunIdentity(key: string, workspaceId: string, conversationId: string): AgentRunIdentity | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as AgentRunIdentity | null
    if (
      saved?.workspaceId === workspaceId &&
      saved.conversationId === conversationId &&
      typeof saved.requestId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(saved.requestId)
    ) {
      return { workspaceId, conversationId, requestId: saved.requestId }
    }
  } catch { /* A browser cache is not an authoritative result. */ }
}

function readPendingQuestion(key: string): PendingQuestion | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PendingQuestion | null
    if (
      saved &&
      typeof saved.requestId === 'string' &&
      typeof saved.questionId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(saved.requestId) &&
      /^[0-9a-f-]{36}$/i.test(saved.questionId)
    ) return saved
  } catch { /* Ignore an unreadable local marker. */ }
}

function readSavedRetry(key: string): SavedRetryTurn | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as SavedRetryTurn | null
    if (saved && typeof saved.requestId === 'string' && typeof saved.message === 'string' && saved.message.trim()) {
      return {
        requestId: saved.requestId,
        message: saved.message,
        ...(saved.clarification ? { clarification: saved.clarification } : {}),
      }
    }
  } catch { /* Ignore invalid retry draft. */ }
}

function formatTurnDuration(ms: number): string {
  const safeMs = Math.max(100, ms)
  if (safeMs < 60_000) return `${(safeMs / 1000).toFixed(1)}s`
  const totalSec = Math.round(safeMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}分${String(secs).padStart(2, '0')}秒`
}

function ThinkingStatusCard({
  stopping = false,
  checking = false,
  progressLabel,
}: {
  stopping?: boolean
  checking?: boolean
  progressLabel?: string
}) {
  const [elapsedMs, setElapsedMs] = useState(0)
  useEffect(() => {
    const started = Date.now()
    setElapsedMs(0)
    const timer = window.setInterval(() => setElapsedMs(Date.now() - started), 100)
    return () => window.clearInterval(timer)
  }, [stopping, checking])

  const stageLabel = stopping
    ? '正在安全停下，不会改动你的课表…'
    : checking
      ? '正在核对刚才的处理进度…'
      : progressLabel || '正在连接小序…'

  return (
    <div className="agent-thinking-card" role="status" aria-live="polite">
      <div className="agent-thinking-head">
        <span className="agent-thinking-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="agent-thinking-shimmer">{stageLabel}</span>
        {elapsedMs >= 100 && !stopping && (
          <time className="agent-thinking-timer" aria-label={`已等待 ${formatTurnDuration(elapsedMs)}`}>
            {formatTurnDuration(elapsedMs)}
          </time>
        )}
      </div>
      {!stopping && (
        <div className="agent-thinking-skeleton" aria-hidden="true">
          <i className="is-long" />
          <i className="is-short" />
        </div>
      )}
    </div>
  )
}

function InterruptedTurnCard({
  explanation,
  partial = false,
  canResume = false,
  checking = false,
  disabled = false,
  onResume,
  onRetry,
  onEdit,
}: {
  explanation: ReturnType<typeof describeAgentInterruption>
  partial?: boolean
  canResume?: boolean
  checking?: boolean
  disabled?: boolean
  onResume?: () => void
  onRetry?: () => void
  onEdit?: () => void
}) {
  return (
    <div className={`agent-interrupted-card is-${explanation.tone}${partial ? ' is-partial' : ''}`} role="status">
      <div className="agent-interrupted-head">
        <span className="agent-interrupted-icon" aria-hidden="true">
          {explanation.tone === 'paused' ? <PauseCircle size={15} strokeWidth={2.2} /> : <AlertCircle size={15} strokeWidth={2.2} />}
        </span>
        <b>{explanation.title}</b>
      </div>
      <p>{explanation.detail}</p>
      {(canResume || onRetry || onEdit) && (
        <div className="agent-interrupted-actions">
          {canResume && onResume && (
            <button className="agent-interrupted-btn is-primary" type="button" disabled={checking} onClick={onResume}>
              从上次进度继续
            </button>
          )}
          {onRetry && (
            <button className={`agent-interrupted-btn${canResume ? '' : ' is-primary'}`} type="button" disabled={disabled} onClick={onRetry}>
              <RotateCcw size={13} aria-hidden="true" />
              <span>重新生成</span>
            </button>
          )}
          {onEdit && (
            <button className="agent-interrupted-btn" type="button" disabled={disabled} onClick={onEdit}>
              <PencilLine size={13} aria-hidden="true" />
              <span>改写提问</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function readSavedReasons(key: string): Record<string, string> {
  try {
    const raw = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') return {}
    const clean: Record<string, string> = {}
    for (const [reqId, code] of Object.entries(raw)) {
      if (typeof code === 'string' && code.length <= 64) clean[reqId] = code
    }
    return clean
  } catch {
    return {}
  }
}

function pickRunIdentity(identity: AgentRunIdentity): AgentRunIdentity {
  return { workspaceId: identity.workspaceId, conversationId: identity.conversationId, requestId: identity.requestId }
}

function historyMessages(history: AgentHistoryTurn[]): ChatMessage[] {
  return [...history].reverse().flatMap((turn): ChatMessage[] => [
    { id: 'user:' + turn.requestId, role: 'user', parts: [{ type: 'text', text: turn.message || '这条提问暂时无法显示。' }] },
    turn.response
      ? {
          id: 'recovered:' + turn.requestId,
          role: 'assistant',
          parts: [{ type: 'text', text: turn.response.answer }, { type: 'data-result', data: turn.response }],
        }
      : turn.state === 'RUNNING'
        ? {
            id: 'recovered:' + turn.requestId,
            role: 'assistant',
            parts: [{ type: 'text', text: '正在核对这条安排的处理进度…' }],
          }
        : {
            id: 'incomplete:' + turn.requestId,
            role: 'assistant',
            parts: [],
          },
  ])
}

function CandidateAction({ candidate, workspaceId, disabled, onExecuted }: {
  candidate: AgentCandidate
  workspaceId: string
  disabled: boolean
  onExecuted: (candidateId: string) => void
}) {
  const queryClient = useQueryClient()
  const [dismissed, setDismissed] = useState(false)
  const queryKey = ['workspace', workspaceId, 'agent-candidate-status', candidate.id]
  const state = useQuery({ ...candidateStatusQuery(candidate, workspaceId) })
  const executed = state.data?.status === 'EXECUTED'
  const deadlinePassed = useExpired(state.data?.expiresAt ?? candidate.expiresAt)
  const expired = !executed && state.data?.status !== 'EXECUTING' && (state.data?.status === 'EXPIRED' || (state.data?.status === 'READY_FOR_CONFIRMATION' && deadlinePassed))
  const canExecute = state.isSuccess && !state.isFetching && state.data.status === 'READY_FOR_CONFIRMATION' && !expired && !disabled
  const mutation = useMutation({
    mutationFn: async () => {
      await queryClient.cancelQueries({ queryKey })
      const result = await executeCandidate(workspaceId, candidate)
      if (result.id !== candidate.id || result.status !== 'EXECUTED') throw new Error('Operation not completed')
      return result
    },
    onSuccess: async () => {
      queryClient.setQueryData<AgentCandidateStatus>(queryKey, { id: candidate.id, kind: candidate.kind, status: 'EXECUTED', expiresAt: candidate.expiresAt })
      if (candidate.kind === 'CATALOG' && candidate.preview?.type === 'CREATE_STUDENT') onExecuted(candidate.id)
      await Promise.all(
        ['bootstrap', 'lessons-range', 'dashboard', 'salary-month', 'knowledge-rules'].map((key) =>
          queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, key] }),
        ),
      )
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })
  if (dismissed) return <p className="agent-safety-note">已跳过这项操作，没有修改记录。</p>
  return (
    <div className="agent-action">
      <fieldset className="agent-action-controls" disabled={!canExecute || mutation.isPending}>
        <CandidateCard
          candidate={{ ...candidate, status: executed ? 'EXECUTED' : 'READY_FOR_CONFIRMATION' }}
          isPending={mutation.isPending}
          onExecute={() => { if (canExecute && !mutation.isPending) mutation.mutate() }}
        />
      </fieldset>
      {state.isPending && <p role="status">正在核对这项操作…</p>}
      {state.isError && (
        <p role="alert">
          暂时无法核对这项操作，请重试后再确认。
          <button type="button" className="text-button" disabled={state.isFetching} onClick={() => void state.refetch()}>重新核对</button>
        </p>
      )}
      {state.isSuccess && expired && <p role="status">这项操作已过期，请告诉助手重新准备。</p>}
      {state.data?.status === 'EXECUTING' && (
        <p role="status">
          这项操作正在处理，请稍后核对。
          <button type="button" className="text-button" disabled={state.isFetching} onClick={() => void state.refetch()}>核对操作结果</button>
        </p>
      )}
      {mutation.isError && <p className="field-error" role="alert">{getRequestError(mutation.error).message}</p>}
      {!executed && state.data?.status !== 'EXECUTING' && (
        <button type="button" className="text-button" disabled={mutation.isPending} onClick={() => setDismissed(true)}>暂不执行这项</button>
      )}
    </div>
  )
}

function useExpired(expiresAt: string) {
  const [expired, setExpired] = useState(() => Date.parse(expiresAt) <= Date.now())
  useEffect(() => {
    const remaining = Date.parse(expiresAt) - Date.now()
    setExpired(!Number.isFinite(remaining) || remaining <= 0)
    if (remaining > 0) {
      const timer = window.setTimeout(() => setExpired(true), Math.min(remaining, 2_147_483_647))
      return () => window.clearTimeout(timer)
    }
  }, [expiresAt])
  return expired
}

function candidateStatusQuery(candidate: Pick<AgentCandidate, 'id' | 'kind'>, workspaceId: string) {
  return {
    queryKey: ['workspace', workspaceId, 'agent-candidate-status', candidate.id],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const result = await agentCandidateApi.status(workspaceId, candidate.id, signal)
      if (
        result.id !== candidate.id ||
        result.kind !== candidate.kind ||
        !['READY_FOR_CONFIRMATION', 'EXECUTING', 'EXECUTED', 'EXPIRED'].includes(result.status)
      ) throw new Error('Invalid candidate state')
      return result
    },
    retry: false,
    refetchInterval: (query: { state: { data?: AgentCandidateStatus; dataUpdateCount: number } }) =>
      query.state.data?.status === 'EXECUTING' && query.state.dataUpdateCount < 12 ? 2500 : false,
  }
}

async function executeCandidate(workspaceId: string, candidate: AgentCandidate) {
  switch (candidate.kind) {
    case 'LESSON': return agentCandidateApi.executeLesson(workspaceId, candidate.id)
    case 'CONFIRMATION': {
      if (!candidate.preview?.lesson.id) throw new Error('Missing confirmation lesson identity')
      return agentCandidateApi.executeConfirmation(workspaceId, candidate.preview.lesson.id, candidate.id)
    }
    case 'RECURRING': return agentCandidateApi.executeRecurringSchedule(workspaceId, candidate.id)
    case 'CATALOG': return agentCandidateApi.executeCatalogMutation(workspaceId, candidate.id)
    case 'KNOWLEDGE_RULE': return agentCandidateApi.executeKnowledgeRule(workspaceId, candidate.id)
    case 'LESSON_MUTATION': return agentCandidateApi.executeLessonMutation(workspaceId, candidate.id)
  }
}
