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

export function LoadingState({ label = '马上就好，别急…' }: { label?: string }) {
  return (
    <section className="async-state async-state-loading" aria-busy="true" aria-live="polite">
      <div className="glass-skeleton-stack" aria-hidden="true">
        <span className="skeleton-pill short" />
        <span className="skeleton-block" />
        <span className="skeleton-row"><i /><i /></span>
      </div>
      <div className="async-state-copy">
        <h2>翻开账本中</h2>
        <p>{label}</p>
      </div>
    </section>
  )
}

export function EmptyState({
  title = '这里还空着呢',
  description = '记下第一笔，这里就会慢慢充实起来。',
  action,
}: Partial<StateProps>) {
  return <StatePanel title={title} description={description} action={action} variant="empty" />
}

export function ErrorState({
  message = '网络好像开了点小差，点一下重新试试吧。',
  traceId,
  onRetry,
}: {
  message?: string
  traceId?: string
  onRetry?: () => void
}) {
  return (
    <StatePanel
      title="页面有点小卡顿"
      description={message}
      traceId={traceId}
      variant="error"
      action={onRetry ? <button className="secondary-button" type="button" onClick={onRetry}><RotateCw size={15} aria-hidden="true" />再试一次</button> : undefined}
    />
  )
}
