import { useMemo, useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import * as Popover from '@radix-ui/react-popover'
import { History, Plus, X } from 'lucide-react'
import { WorkspaceRequired } from '../../components/WorkspaceRequired'
import { useWorkspace } from '../../workspace/WorkspaceContext'
import { AgentConversation } from './AgentConversation'
import { agentApi } from '../../api/client'
import { newIdempotencyKey } from '../../lib/format'

export function AgentPage() {
  const { workspaceId } = useWorkspace()
  if (!workspaceId) return <WorkspaceRequired />
  return <ConversationWorkspace key={workspaceId} workspaceId={workspaceId} />
}

function ConversationWorkspace({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()
  const [conversationId, setConversationId] = useState(() => getConversationId(workspaceId))
  const [showHistory, setShowHistory] = useState(false)
  const [locked, setLocked] = useState(false)
  const [fresh, setFresh] = useState(false)
  const list = useInfiniteQuery({
    queryKey: ['workspace', workspaceId, 'agent-conversations'],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => agentApi.conversations(workspaceId, pageParam, signal),
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    enabled: showHistory, retry: false,
  })
  const history = useInfiniteQuery({
    queryKey: ['workspace', workspaceId, 'agent-history', conversationId],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => agentApi.history(workspaceId, conversationId, pageParam, signal),
    getNextPageParam: (page) => page.nextOffset ?? undefined,
    enabled: !fresh, retry: false, staleTime: 0, refetchOnWindowFocus: false,
  })
  const turns = useMemo(() => fresh ? [] : history.data?.pages.flatMap(page => page.items) ?? [], [fresh, history.data])
  function select(id: string, isNew = false) {
    if (locked) return
    if (id === conversationId) { setShowHistory(false); return }
    queryClient.removeQueries({ queryKey: ['workspace', workspaceId, 'agent-history', id], exact: true })
    setConversationId(id); setFresh(isNew); setShowHistory(false)
    try { sessionStorage.setItem('teaching-workbench-agent-conversation:' + workspaceId, id) } catch { /* Current page remains usable. */ }
  }
  return <div className="agent-workspace">
    <header className="agent-chat-header">
      <div className="agent-chat-title">
        <h1>教学小助手</h1>
        <p>动动嘴就能排课、记课、算课酬</p>
      </div>
      <nav className="agent-conversation-toolbar" aria-label="对话管理">
        <button type="button" className="agent-chat-action" disabled={locked} onClick={() => select(newIdempotencyKey(), true)}><Plus size={16} aria-hidden="true" /><span>新对话</span></button>
        <Popover.Root open={showHistory} onOpenChange={(next) => { if (!locked) setShowHistory(next) }}>
          <Popover.Trigger asChild>
            <button type="button" className="agent-chat-action" disabled={locked}><History size={16} aria-hidden="true" /><span>聊过</span></button>
          </Popover.Trigger>
          <Popover.Content className="agent-history-popover" align="end" sideOffset={8} collisionPadding={12} aria-label="历史对话">
            <header className="agent-history-popover-heading">
              <div><span>历史</span><h2>翻翻上次聊到哪</h2></div>
              <Popover.Close className="agent-popover-close" aria-label="关闭历史对话"><X size={16} aria-hidden="true" /></Popover.Close>
            </header>
            <div id="agent-history-list" className="agent-history-list">
              {list.isPending && <p role="status">正在翻找之前的聊天…</p>}
              {list.isError && <p role="alert">历史记录暂时没拉下来。<button className="text-button" onClick={() => void list.refetch()}>再试一次</button></p>}
              {list.isSuccess && !list.data.pages[0].items.length && <p>还没聊过呢，发第一句话就会收进这里。</p>}
              {list.data?.pages.flatMap(page => page.items).map(item => <button type="button" key={item.conversationId} aria-current={item.conversationId === conversationId ? 'true' : undefined} onClick={() => select(item.conversationId)}>
                <span>{item.title}</span><small>{new Date(item.updatedAt).toLocaleDateString('zh-CN')}</small>
              </button>)}
              {list.hasNextPage && <button className="text-button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>看看更早的</button>}
            </div>
          </Popover.Content>
        </Popover.Root>
      </nav>
    </header>
    {locked && <p className="agent-history-note">还在整理这条回复，等它说完就能切对话啦。</p>}
    {!fresh && history.isPending ? <p role="status">正在打开上次的聊天…</p> : !fresh && history.isError && !history.data ? <div role="alert">这段聊天暂时没打开，记录都还在别担心。<button className="text-button" onClick={() => void history.refetch()}>再试一次</button></div> :
      <AgentConversation key={conversationId} workspaceId={workspaceId} conversationId={conversationId}
        history={turns}
        onLockedChange={setLocked}
        olderControl={history.hasNextPage ? <div>
          {history.isFetchNextPageError && <p role="alert">更早的消息暂时没能打开，当前对话和草稿都还在，可以再试一次。</p>}
          <button type="button" className="text-button" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>查看更早的消息</button>
        </div> : undefined} />}
  </div>
}

function getConversationId(workspaceId: string) {
  const key = 'teaching-workbench-agent-conversation:' + workspaceId
  try {
    const existing = sessionStorage.getItem(key)
    if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) return existing
  } catch { /* Storage may be disabled. */ }
  const id = newIdempotencyKey()
  try { sessionStorage.setItem(key, id) } catch { /* Current page remains usable. */ }
  return id
}
