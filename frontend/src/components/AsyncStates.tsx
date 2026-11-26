import type { ReactNode } from 'react'
import { RotateCw } from 'lucide-react'
import { StatePrismArt } from './GlassArtwork'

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
      <StatePrismArt variant={variant} />
      <div className="async-state-copy">
        <h2>{title}</h2>
        <p>{description}</p>
        {traceId && <p className="trace-id">追踪编号：{traceId}</p>}
      </div>
      {action && <div className="async-state-actions">{action}</div>}
    </section>
  )
}

export function LoadingState({ label = '正在读取课程与统计信息…' }: { label?: string }) {
  return (
    <section className="async-state async-state-loading" aria-busy="true" aria-live="polite">
      <div className="glass-skeleton-stack" aria-hidden="true">
        <span className="skeleton-pill short" />
        <span className="skeleton-block" />
        <span className="skeleton-row"><i /><i /></span>
      </div>
      <div className="async-state-copy">
        <h2>正在整理教学账本</h2>
        <p>{label}</p>
      </div>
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
      action={onRetry ? <button className="secondary-button" type="button" onClick={onRetry}><RotateCw size={15} aria-hidden="true" />重新加载</button> : undefined}
    />
  )
}
