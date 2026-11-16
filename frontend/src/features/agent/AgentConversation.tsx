import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { agentStreamFetch, agentStreamUrl, agentCandidateApi, agentApi } from '../../api/client'
import { getRequestError } from '../../api/errors'
import { ApiRequestError } from '../../api/client'
import type { AgentCandidate, AgentCandidateStatus, AgentChatRequest, AgentChatResponse, AgentRunIdentity, AgentRunSnapshot, AgentHistoryTurn } from '../../api/types'
import { Header } from '../../components/Shell'
import { newIdempotencyKey } from '../../lib/format'
import { CandidateCard, formatAgentAnswer } from './AgentCandidateCards'
import { ClarificationForm } from './ClarificationForm'

type ChatMessage = UIMessage<unknown, { result: AgentChatResponse; failure: { code: string; status: number; traceId: string } }>
type PendingQuestion = { requestId: string; questionId: string }
const prompts = ['这周我上了多少课，绩效课酬是多少？', '帮我看下本月的义务课时和绩效课时', '明天晚上 7 点给小明排一节 90 分钟数学一对一']

function messageResult(message: ChatMessage) {
  return message.parts.find((part) => part.type === 'data-result')?.data
}

export function AgentConversation({ workspaceId, conversationId, history, onLockedChange, olderControl }: {
  workspaceId: string; conversationId: string; history: AgentHistoryTurn[]
  onLockedChange: (locked: boolean) => void; olderControl?: ReactNode
}) {
  const queryClient = useQueryClient()
  const draftKey = 'teaching-workbench-agent-draft:' + workspaceId + ':' + conversationId
  const [draft, setDraft] = useState(() => { try { return sessionStorage.getItem(draftKey) ?? '' } catch { return '' } })
  useEffect(() => { try { if (draft) sessionStorage.setItem(draftKey, draft); else sessionStorage.removeItem(draftKey) } catch { /* Draft stays in the current page. */ } }, [draft, draftKey])
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [resumable, setResumable] = useState(false)
  const [hasNewReply, setHasNewReply] = useState(false)
  const [initialMessageIds] = useState(() => new Set(historyMessages(history).map((message) => message.id)))
  // Accepted means the server returned a complete result for that answer; it clears its draft.
  const [acceptedQuestions, setAcceptedQuestions] = useState<Set<string>>(() => {
    const completed = history.filter(turn => turn.response)
    return new Set(completed.slice(1).flatMap(turn => turn.response?.clarification ? [turn.response.clarification.questionId] : []))
  })
  // Closed means this question can no longer be answered (expired or replaced); its draft stays.
  const [closedQuestions, setClosedQuestions] = useState<Set<string>>(() => new Set())
  const streamFailure = useRef<ApiRequestError | undefined>(undefined)
  const preflightFailure = useRef<ApiRequestError | undefined>(undefined)
  const [rejectedFields, setRejectedFields] = useState<string[]>([])
  const storageKey = 'teaching-workbench-agent-run:' + workspaceId + ':' + conversationId
  const questionStorageKey = 'teaching-workbench-agent-question:' + workspaceId + ':' + conversationId
  const pendingQuestion = useRef<PendingQuestion | undefined>(readPendingQuestion(questionStorageKey))
  const identity = useRef<AgentRunIdentity | undefined>(readRunIdentity(storageKey, workspaceId, conversationId)
    ?? readRunIdentity('teaching-workbench-agent-run:' + workspaceId, workspaceId, conversationId)
    ?? (history[0]?.state === 'RUNNING' ? { workspaceId, conversationId, requestId: history[0].requestId } : undefined))
  const [runState, setRunState] = useState<AgentRunSnapshot['state'] | undefined>(() => identity.current ? 'UNKNOWN' : undefined)
  const checkingRef = useRef(false)
  const recoveringStream = useRef(false)
  const lifecycle = useRef<AbortController | undefined>(undefined)
  const request = useRef<AgentChatRequest | undefined>(undefined)
  const transcript = useRef<HTMLDivElement>(null)
  const transcriptContent = useRef<HTMLDivElement>(null)
  const prependPosition = useRef<{ height: number; top: number } | undefined>(undefined)
  const nearBottom = useRef(true)
  const submitting = useRef(false)
  const transport = useMemo(() => new DefaultChatTransport<ChatMessage>({
    api: agentStreamUrl,
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    fetch: async (input, init) => {
      try { return await agentStreamFetch(input, init) } catch (cause) {
        if (cause instanceof ApiRequestError && request.current?.clarification &&
          ((cause.status === 422 && cause.code === 'AGENT_CLARIFICATION_INVALID') || (cause.status === 409 && cause.code === 'AGENT_CLARIFICATION_EXPIRED'))) preflightFailure.current = cause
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
      if (part.type === 'data-failure') {
        streamFailure.current = new ApiRequestError(part.data.status, { ...part.data, message: '' })
        setError(getRequestError(streamFailure.current).message)
      }
    },
    onError: (cause) => {
      if (recoveringStream.current || lifecycle.current?.signal.aborted) return
      if (preflightFailure.current) { rejectClarification(); return }
      setRunState('UNKNOWN'); setError(getRequestError(streamFailure.current ?? cause).message)
    },
    onFinish: ({ message: reply, isAbort, isError, isDisconnect }) => {
      if (isAbort || recoveringStream.current || lifecycle.current?.signal.aborted) return
      if (preflightFailure.current) { rejectClarification(); return }
      if (!isError && !isDisconnect && messageResult(reply)) {
        acceptClarification();
        setAcceptedQuestionsForNext(reply)
        setRunState('COMPLETED'); setError(''); refreshConversationList()
      }
      else { setRunState('UNKNOWN'); setError(streamFailure.current ? getRequestError(streamFailure.current).message : '这次回复没有完整送达，已收到的内容已保留。请先核对结果，不用重复发送。') }
    },
  })
  const busy = status === 'submitted' || status === 'streaming'
  const unresolved = runState === 'RUNNING' || runState === 'STOPPING' || runState === 'UNKNOWN'
  const blocked = busy || checking || unresolved
  function refreshConversationList() { void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'agent-conversations'] }) }
  useEffect(() => { onLockedChange(blocked); return () => onLockedChange(false) }, [blocked, onLockedChange])
  useEffect(() => {
    setMessages(current => {
      const known = new Set(current.map(message => message.id))
      const missing = history.filter(turn => !known.has('user:' + turn.requestId))
      if (missing.length && transcript.current && !nearBottom.current) {
        prependPosition.current = { height: transcript.current.scrollHeight, top: transcript.current.scrollTop }
      }
      return missing.length ? [...historyMessages(missing), ...current] : current
    })
  }, [history, setMessages])
  const latestQuestion = [...messages].reverse().map(messageResult).find(Boolean)?.clarification
  function acceptClarification(questionId = request.current?.clarification?.questionId ?? answeredQuestionId()) {
    if (questionId) setAcceptedQuestions((current) => new Set([...current, questionId]))
  }
  function answeredQuestionId() {
    const saved = pendingQuestion.current
    return saved && saved.requestId === identity.current?.requestId ? saved.questionId : undefined
  }
  /** A complete result may itself raise a follow-up question; only a superseded one is closed. */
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
    // Expiry disables the form but keeps the stored draft so the user can reuse it.
    const questionId = request.current?.clarification?.questionId
    if (failure.code === 'AGENT_CLARIFICATION_EXPIRED' && questionId)
      setClosedQuestions((current) => new Set([...current, questionId]))
    identity.current = undefined
    try { sessionStorage.removeItem(storageKey) } catch { /* Current tab can still retry. */ }
  }
  useLayoutEffect(() => {
    const panel = transcript.current
    if (!panel) return
    if (prependPosition.current) {
      panel.scrollTop = prependPosition.current.top + panel.scrollHeight - prependPosition.current.height
      prependPosition.current = undefined
    } else if (nearBottom.current) panel.scrollTop = panel.scrollHeight
    else setHasNewReply(true)
  }, [messages, status])
  useLayoutEffect(() => {
    const panel = transcript.current
    const content = transcriptContent.current
    if (!panel || !content) return
    let frame = 0
    let height = content.getBoundingClientRect().height
    // Candidate updates and expanded forms can resize without a new chat message.
    const observer = new ResizeObserver(() => {
      const nextHeight = content.getBoundingClientRect().height
      if (!nearBottom.current && nextHeight > height) setHasNewReply(true)
      height = nextHeight
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (nearBottom.current) panel.scrollTop = panel.scrollHeight
      })
    })
    observer.observe(content)
    observer.observe(panel)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [])
  useEffect(() => {
    const panel = transcript.current
    if (!panel) return
    // A shrinking viewport raises the maximum scroll offset; keep following only if the reader was at the bottom.
    const keepFollowing = () => {
      if (!nearBottom.current) return
      requestAnimationFrame(() => { panel.scrollTop = panel.scrollHeight })
    }
    window.addEventListener('resize', keepFollowing)
    window.visualViewport?.addEventListener('resize', keepFollowing)
    return () => {
      window.removeEventListener('resize', keepFollowing)
      window.visualViewport?.removeEventListener('resize', keepFollowing)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => { controller.abort(); void stop() }
  }, [stop])
  useEffect(() => {
    if (!identity.current) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => void recover(false, controller.signal), 0)
    return () => { window.clearTimeout(timer); controller.abort() }
    // A restored identity is checked once per mounted conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (busy || checking || (runState !== 'RUNNING' && runState !== 'STOPPING')) return
    const timer = window.setTimeout(() => void recover(), 2500)
    return () => window.clearTimeout(timer)
    // Recovery reads a snapshot only; it never submits the original action again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, checking, runState])

  async function ask(text: string, clarification?: AgentChatRequest['clarification']) {
    const value = text.trim()
    if (!value || blocked || submitting.current || checkingRef.current) return
    submitting.current = true
    request.current = { workspaceId, conversationId, requestId: newIdempotencyKey(), message: value, ...(clarification ? { clarification } : {}) }
    identity.current = { workspaceId, conversationId, requestId: request.current.requestId }
    try { sessionStorage.setItem(storageKey, JSON.stringify(identity.current)) } catch { /* Storage may be disabled; current-tab recovery remains available. */ }
    try {
      if (clarification) sessionStorage.setItem(questionStorageKey, JSON.stringify({ requestId: request.current.requestId, questionId: clarification.questionId }))
      else sessionStorage.removeItem(questionStorageKey)
    } catch { /* Current-tab recovery keeps the same reference. */ }
    pendingQuestion.current = clarification ? { requestId: request.current.requestId, questionId: clarification.questionId } : undefined
    setError('')
    streamFailure.current = undefined
    preflightFailure.current = undefined
    setRejectedFields([])
    setRunState('RUNNING')
    setResumable(false)
    setDraft('')
    nearBottom.current = true
    try { await sendMessage({ id: 'user:' + request.current.requestId, role: 'user', parts: [{ type: 'text', text: value }] }) } finally { submitting.current = false }
  }
  async function recover(cancel = false, signal?: AbortSignal, resume = false) {
    const target = identity.current
    if (!target || checkingRef.current) return
    const mountedSignal = lifecycle.current?.signal
    checkingRef.current = true
    setChecking(true)
    setResumable(false)
    try {
      const timeout = AbortSignal.timeout(resume ? 120000 : 15000)
      const requestSignal = AbortSignal.any([timeout, ...(signal ? [signal] : []), ...(mountedSignal ? [mountedSignal] : [])])
      const runIdentity = pickRunIdentity(target)
      const snapshot: AgentRunSnapshot = resume
        ? { requestId: target.requestId, conversationId: target.conversationId, state: 'COMPLETED', response: await agentApi.resume(runIdentity, requestSignal) }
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
        // The answer counts as accepted only after a validated result exists.
        acceptClarification(answeredQuestionId())
        const result = snapshot.response
        setMessages((current) => {
          const userIndex = current.findIndex((message) => message.id === 'user:' + target.requestId)
          return [...current.filter((message, index) => message.id !== 'recovered:' + target.requestId && (userIndex < 0 || index <= userIndex || message.role !== 'assistant')), {
          id: 'recovered:' + target.requestId, role: 'assistant',
          parts: [{ type: 'text', text: result.answer }, { type: 'data-result', data: result }],
          }]
        })
      }
      setRunState(snapshot.state)
      setResumable(snapshot.resumable === true)
      refreshConversationList()
      setError('')
    } catch (cause) {
      if (!signal?.aborted && !mountedSignal?.aborted && identity.current?.requestId === target.requestId) {
        setRunState('UNKNOWN')
        setError(getRequestError(cause).message)
      }
    } finally {
      checkingRef.current = false
      if (!mountedSignal?.aborted) setChecking(false)
    }
  }
  function submit(event: FormEvent) { event.preventDefault(); void ask(draft) }
  return <section className="agent-conversation" aria-label="教学助手对话">
    <Header title="AI 助手" subtitle="课怎么排、课酬怎么算，一起理清楚" />
    <div className="agent-transcript" ref={transcript} aria-label="会话记录" onWheel={(event) => {
      // Stop following as soon as the reader scrolls upward; the next onScroll keeps the final position authoritative.
      if (event.deltaY < 0) nearBottom.current = false
    }} onScroll={() => {
      const panel = transcript.current
      if (!panel) return
      nearBottom.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 64
      if (nearBottom.current) setHasNewReply(false)
    }}>
      <div className="agent-transcript-content" ref={transcriptContent}>
      {olderControl}
      {!messages.length && <section className="agent-hero">
        <span className="agent-hero-orb" aria-hidden="true">✦</span>
        <div><small>你的教学助手</small><h2>琐碎安排，交给我搭把手</h2><p>排课、查课时、核对课酬都可以。缺什么我会问，改动由你拍板。</p></div>
      </section>}
      {!messages.length && <div className="agent-message hint"><b>从今天的安排开始</b><span>问问本周课时，或说出你想调整的课程。</span></div>}
      {messages.map((entry) => {
        const result = messageResult(entry)
        const candidates = result?.candidates ?? (result?.candidate ? [result.candidate] : [])
        const animateText = entry.role === 'assistant' && !initialMessageIds.has(entry.id)
        return <article className="agent-turn" key={entry.id}>
          <div className={'agent-message ' + (entry.role === 'user' ? 'user' : 'assistant')}>
            <b>{entry.role === 'user' ? '你' : '教学助手'}</b>
            {entry.parts.map((part, index) => part.type === 'text' ? <TypewriterMarkdown key={index} text={part.text} animate={animateText} /> : null)}
          </div>
          {candidates.map((item) => <CandidateAction key={item.id} candidate={item} workspaceId={workspaceId} disabled={blocked} />)}
          {!!result?.knowledgeSources?.length && <details className="agent-knowledge-sources">
            <summary>查看规则参考 · {result.knowledgeSources.length} 条</summary>
            <p>这些是回复当时检索的参考，规则可能已更新。涉及课时和课酬，请以工作台确认的记录为准。</p>
            {result.knowledgeSources.map((source) => <section key={source.ruleId}>
              <b>{source.title}</b><p>{source.content}</p>
              <small>规则更新时间：{new Date(source.updatedAt).toLocaleString('zh-CN')} · 检索时间：{new Date(source.retrievedAt).toLocaleString('zh-CN')}</small>
            </section>)}
          </details>}
          {result?.notices?.map((code) => <p className="agent-safety-note" role="status" key={code}>{code === 'MEMORY_READ_UNAVAILABLE' ? '暂时没能找回之前的对话和表达偏好，本次仅参考当前可用内容。' : '这次对话暂时没能保存，重新打开后可能需要补充说明。'}</p>)}
          {result?.steps?.length ? <StepResults steps={result.steps} candidates={candidates} workspaceId={workspaceId} /> : null}
          {result?.clarification && <ClarificationForm key={result.clarification.questionId} question={result.clarification}
            draftKey={'teaching-workbench-agent-clarification:' + workspaceId + ':' + conversationId + ':' + result.clarification.questionId}
            accepted={acceptedQuestions.has(result.clarification.questionId)}
            rejected={request.current?.clarification?.questionId === result.clarification.questionId ? rejectedFields : undefined}
            disabled={blocked || acceptedQuestions.has(result.clarification.questionId) || closedQuestions.has(result.clarification.questionId) || latestQuestion?.questionId !== result.clarification.questionId}
            onReply={(values) => void ask('已补充所选信息，请继续处理原来的完整需求。', { questionId: result.clarification!.questionId, values })} />}
        </article>
      })}
      {error && <div className="agent-message error" role="alert"><b>这次没有完整完成</b><span>{error}</span></div>}
      {identity.current && !busy && <button className="secondary-button" type="button" disabled={checking} onClick={() => void recover()}>核对并找回结果</button>}
      {resumable && !busy && <button className="primary-button" type="button" disabled={checking} onClick={() => void recover(false, undefined, true)}>从上次进度继续</button>}
      {!messages.length && <section className="agent-suggestions" aria-label="示例提问"><small>快捷提问</small><div>{prompts.map((prompt) => <button key={prompt} type="button" onClick={() => void ask(prompt)} disabled={blocked}>{prompt}</button>)}</div></section>}
      </div>
    </div>
    <div className="agent-composer">
    {hasNewReply && <button className="secondary-button agent-new-reply" type="button" onClick={() => { nearBottom.current = true; setHasNewReply(false); transcript.current?.scrollTo({ top: transcript.current.scrollHeight }) }}>查看新回复 ↓</button>}
    <p className="agent-run-status" role="status">{checking ? '正在核对处理状态…' : runState === 'STOPPING' ? '正在停止，请稍候确认结果…' : busy ? status === 'submitted' ? '正在查看你的需求…' : '正在回复…' : runState ? runStatusText[runState] : ''}</p>
    <form className="agent-input-bar" onSubmit={submit}>
      <textarea aria-label="告诉助手你的需求" value={draft} maxLength={1000} rows={2} placeholder="可以一次说出排课、查询或调整需求…" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(draft) }
      }} />
      {busy || unresolved ? <button className="secondary-button" type="button" disabled={checking || runState === 'STOPPING'} onClick={() => void recover(true)}>停止回复</button> : <button className="primary-button" type="submit" disabled={blocked || !draft.trim()}>发送</button>}
    </form>
    <p className="agent-safety-note">生成建议不代表操作已完成。课程、课时和薪资以确认后的记录为准。</p>
    </div>
  </section>
}

/** Reveal newly received assistant text progressively without changing the stored message. */
function TypewriterMarkdown({ text, animate }: { text: string; animate: boolean }) {
  const [visibleLength, setVisibleLength] = useState(animate ? 0 : text.length)
  const visibleRef = useRef(animate ? 0 : text.length)
  const previousText = useRef(text)
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    const target = text
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!animate || reducedMotion) {
      visibleRef.current = target.length
      setVisibleLength(target.length)
      setTyping(false)
      previousText.current = target
      return
    }
    if (!target.startsWith(previousText.current)) {
      visibleRef.current = 0
      setVisibleLength(0)
    }
    previousText.current = target
    if (visibleRef.current >= target.length) {
      setTyping(false)
      return
    }
    setTyping(true)
    let frame = 0
    let last = performance.now()
    const duration = Math.min(2_200, Math.max(600, target.length * 14))
    const charsPerMs = target.length / duration
    const tick = (now: number) => {
      const pending = target.length - visibleRef.current
      if (pending <= 0) {
        setTyping(false)
        return
      }
      const next = Math.min(target.length, visibleRef.current + Math.max(1, Math.ceil(charsPerMs * Math.max(8, now - last))))
      last = now
      visibleRef.current = next
      setVisibleLength(next)
      if (next < target.length) frame = requestAnimationFrame(tick)
      else setTyping(false)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [animate, text])

  if (!typing) return <div className="agent-markdown">{formatAgentAnswer(text)}</div>
  return <div className="agent-typewriter agent-typing" data-typing="true">
    {/* Reserve the final layout so progressive text never pushes the transcript around. */}
    <div className="agent-typewriter-measure" aria-hidden="true">{formatAgentAnswer(text)}</div>
    <div className="agent-markdown agent-typewriter-live">
      {formatAgentAnswer(text.slice(0, visibleLength))}
      <span className="agent-typing-caret" aria-hidden="true" />
    </div>
  </div>
}

const runStatusText: Record<AgentRunSnapshot['state'], string> = {
  RUNNING: '仍在处理，稍后会核对结果。',
  STOPPING: '正在停止，请稍候确认结果…',
  COMPLETED: '回复已完成，请查看各项处理结果。',
  FAILED: '这次处理未完成。请先核对已有安排，再发送新的需求。',
  CANCELLED: '本次回复已停止，已收到的内容已保留，待确认操作没有自动执行。',
  UNKNOWN: '暂时无法确认是否结束。请先核对结果，避免重复安排。',
  NOT_FOUND: '没有找到这次处理记录。请先检查已有安排，再决定是否重新发送。',
}

function readRunIdentity(key: string, workspaceId: string, conversationId: string): AgentRunIdentity | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as AgentRunIdentity | null
    if (saved?.workspaceId === workspaceId && saved.conversationId === conversationId && typeof saved.requestId === 'string' && /^[0-9a-f-]{36}$/i.test(saved.requestId))
      return { workspaceId, conversationId, requestId: saved.requestId }
  } catch { /* A browser cache is not an authoritative result. */ }
}

/** Local-only marker of which question the restored run was answering. */
function readPendingQuestion(key: string): PendingQuestion | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PendingQuestion | null
    if (saved && typeof saved.requestId === 'string' && typeof saved.questionId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(saved.requestId) && /^[0-9a-f-]{36}$/i.test(saved.questionId)) return saved
  } catch { /* Ignore an unreadable local marker. */ }
}

/** Status and cancel accept exactly three fields. */
function pickRunIdentity(identity: AgentRunIdentity): AgentRunIdentity {
  return { workspaceId: identity.workspaceId, conversationId: identity.conversationId, requestId: identity.requestId }
}

function historyMessages(history: AgentHistoryTurn[]): ChatMessage[] {
  return [...history].reverse().flatMap((turn): ChatMessage[] => [
    { id: 'user:' + turn.requestId, role: 'user', parts: [{ type: 'text', text: turn.message || '这条提问暂时无法显示。' }] },
    { id: 'recovered:' + turn.requestId, role: 'assistant', parts: turn.response ? [
      { type: 'text', text: turn.response.answer }, { type: 'data-result', data: turn.response },
    ] : [{ type: 'text', text: turn.state === 'RUNNING' ? '这条需求的结果还需要核对。' : turn.state === 'FAILED' ? '这次处理没有完成，你可以核对安排后再继续。' : '这次回复暂时无法找回，课程安排请以工作台记录为准。' }] },
  ])
}

function CandidateAction({ candidate, workspaceId, disabled }: { candidate: AgentCandidate; workspaceId: string; disabled: boolean }) {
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
      if (result.status !== 'EXECUTED') throw new Error('Operation not completed')
      return result
    },
    onSuccess: async () => {
      queryClient.setQueryData<AgentCandidateStatus>(queryKey, { id: candidate.id, kind: candidate.kind, status: 'EXECUTED', expiresAt: candidate.expiresAt })
      await Promise.all(['bootstrap', 'lessons-range', 'dashboard', 'salary-month', 'knowledge-rules'].map((key) => queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, key] })))
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey }) },
  })
  if (dismissed) return <p className="agent-safety-note">已跳过这项操作，没有修改记录。</p>
  return <div className="agent-action">
    <fieldset className="agent-action-controls" disabled={!canExecute || mutation.isPending}>
      <CandidateCard candidate={{ ...candidate, status: executed ? 'EXECUTED' : 'READY_FOR_CONFIRMATION' }} isPending={mutation.isPending} onExecute={() => { if (canExecute && !mutation.isPending) mutation.mutate() }} />
    </fieldset>
    {state.isPending && <p role="status">正在核对这项操作…</p>}
    {state.isError && <p role="alert">暂时无法核对这项操作，请重试后再确认。<button type="button" className="text-button" disabled={state.isFetching} onClick={() => void state.refetch()}>重新核对</button></p>}
    {state.isSuccess && expired && <p role="status">这项操作已过期，请告诉助手重新准备。</p>}
    {state.data?.status === 'EXECUTING' && <p role="status">这项操作正在处理，请稍后核对。<button type="button" className="text-button" disabled={state.isFetching} onClick={() => void state.refetch()}>核对操作结果</button></p>}
    {mutation.isError && <p className="field-error" role="alert">{getRequestError(mutation.error).message}</p>}
    {!executed && state.data?.status !== 'EXECUTING' && <button type="button" className="text-button" disabled={mutation.isPending} onClick={() => setDismissed(true)}>暂不执行这项</button>}
  </div>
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

const stepStatusText: Record<NonNullable<AgentChatResponse['steps']>[number]['status'], string> = {
  NEEDS_INPUT: '等你补充', AWAITING_CONFIRMATION: '待你确认', RESULT_RETURNED: '已返回结果', NEEDS_REVIEW: '需要核对',
}

/** A step never claims success: writes only become complete after candidate receipts say EXECUTED. */
function StepResults({ steps, candidates, workspaceId }: {
  steps: NonNullable<AgentChatResponse['steps']>; candidates: AgentCandidate[]; workspaceId: string
}) {
  const referenced = [...new Map(steps.flatMap((step) => step.candidateIds)
    .map((id) => candidates.find((candidate) => candidate.id === id))
    .filter((candidate): candidate is AgentCandidate => !!candidate)
    .map((candidate) => [candidate.id, candidate])).values()]
  const receipts = useQueries({ queries: referenced.map((candidate) => candidateStatusQuery(candidate, workspaceId)) })
  const receiptByCandidate = new Map(referenced.map((candidate, index) => [candidate.id, receipts[index]]))
  return <ol className="agent-steps" aria-label="这次的处理进度">{steps.map((step) => {
    // A candidate id absent from this response cannot prove anything about the step.
    const allExecuted = step.candidateIds.length > 0 && step.candidateIds.every((id) => {
      const receipt = receiptByCandidate.get(id)
      return receipt?.data?.id === id && receipt.data.kind === candidates.find((candidate) => candidate.id === id)?.kind &&
        receipt.data.status === 'EXECUTED'
    })
    return <li key={step.id} className={'agent-step step-' + step.status.toLowerCase()}>
      <span>{allExecuted ? '已执行' : stepStatusText[step.status]}</span>
      <b>{step.label}</b>
      {!!step.candidateIds.length && <small>{allExecuted ? '这项已经写入记录。'
        : stepStatusText[step.status] === '待你确认' ? '确认后才会写入记录。' : '还没有确认写入成功。'}</small>}
    </li>
  })}</ol>
}

function candidateStatusQuery(candidate: Pick<AgentCandidate, 'id' | 'kind'>, workspaceId: string) {
  return {
    queryKey: ['workspace', workspaceId, 'agent-candidate-status', candidate.id],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const result = await agentCandidateApi.status(workspaceId, candidate.id, signal)
      if (result.id !== candidate.id || result.kind !== candidate.kind ||
        !['READY_FOR_CONFIRMATION', 'EXECUTING', 'EXECUTED', 'EXPIRED'].includes(result.status)) throw new Error('Invalid candidate state')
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

