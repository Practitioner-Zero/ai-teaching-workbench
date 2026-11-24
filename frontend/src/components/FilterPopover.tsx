import { useId, useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { SlidersHorizontal, X } from 'lucide-react'

interface FilterPopoverProps {
  children: ReactNode
  activeCount: number
  onClear: () => void
  label?: string
}

export function FilterPopover({ children, activeCount, onClear, label = '筛选' }: FilterPopoverProps) {
  const [open, setOpen] = useState(false)
  const titleId = useId()

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button className="filter-trigger" type="button" aria-label={`${label}${activeCount ? `，已启用 ${activeCount} 项` : ''}`}>
          <SlidersHorizontal size={17} strokeWidth={2} aria-hidden="true" />
          <span>{label}</span>
          {activeCount > 0 && <b>{activeCount}</b>}
        </button>
      </Popover.Trigger>
      <Popover.Content className="filter-popover" align="end" sideOffset={8} collisionPadding={12} aria-labelledby={titleId}>
        <header className="filter-popover-header">
          <div>
            <span>筛选条件</span>
            <b id={titleId}>筛选当前列表</b>
          </div>
          <Popover.Close asChild>
            <button className="icon-button" type="button" aria-label="关闭筛选">
              <X size={17} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </Popover.Close>
        </header>
        <div className="filter-popover-body">{children}</div>
        <footer className="filter-popover-footer">
          <button className="text-button" type="button" disabled={activeCount === 0} onClick={onClear}>清除筛选</button>
          <Popover.Close asChild>
            <button className="primary-button compact" type="button">查看结果</button>
          </Popover.Close>
        </footer>
      </Popover.Content>
    </Popover.Root>
  )
}
