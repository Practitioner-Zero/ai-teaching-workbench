import type { ReactNode } from 'react'

interface StateProps {
  title: string
  description: string
  action?: ReactNode
  traceId?: string
  variant?: 'empty' | 'error'
}

function StatePanel({ title, description, action, traceId, variant = 'empty' }: StateProps) {
  return (
    <section className={`async-state async-state-${variant}`} aria-live="polite">
      <h2>{title}</h2>
      <p>{description}</p>
      {traceId && <p className="trace-id">追踪编号：{traceId}</p>}
      {action}
    </section>
  )
}

export function LoadingState({ label = '正在读取课程与统计信息…' }: { label?: string }) {
  return (
    <section className="async-state" aria-busy="true" aria-live="polite">
      <span className="async-spinner" aria-hidden="true" />
      <h2>正在整理教学账本</h2>
      <p>{label}</p>
    </section>
  )
}

export function EmptyState({
  title = '这里还没有记录',
  description = '完成第一项业务操作后，相关内容会出现在这里。',
  action,
}: Partial<StateProps>) {
  return <StatePanel title={title} description={description} action={action} variant="empty" />
}

export function ErrorState({
  message = '请求失败，系统不会使用演示数据掩盖异常。',
  traceId,
  onRetry,
}: {
  message?: string
  traceId?: string
  onRetry?: () => void
}) {
  return (
    <StatePanel
      title="暂时无法读取数据"
      description={message}
      traceId={traceId}
      variant="error"
      action={onRetry ? <button type="button" onClick={onRetry}>重新加载</button> : undefined}
    />
  )
}
