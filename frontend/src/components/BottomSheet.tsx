import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Drawer } from 'vaul'

interface BottomSheetProps {
  open: boolean
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
}

export function BottomSheet({ open, title, description, children, footer, onClose }: BottomSheetProps) {
  const portalContainer = document.querySelector<HTMLElement>('.app-shell') ?? undefined

  useEffect(() => {
    if (!open) return undefined
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose, open])

  return (
    <Drawer.Root open={open} repositionInputs={false} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
      <Drawer.Portal container={portalContainer}>
        <Drawer.Overlay className="sheet-backdrop" />
        <Drawer.Content className="bottom-sheet" aria-describedby={description ? undefined : 'sheet-description-fallback'}>
          <div className="bottom-sheet-body">
            <div className="sheet-handle" aria-hidden="true" />
            <header className="sheet-header">
              <div>
                <Drawer.Title asChild><h2>{title}</h2></Drawer.Title>
                {description ? <Drawer.Description asChild><p>{description}</p></Drawer.Description> : <Drawer.Description id="sheet-description-fallback" className="sr-only">在弹层中完成操作，提交后关闭。</Drawer.Description>}
              </div>
              <Drawer.Close asChild>
                <button className="sheet-close" type="button" aria-label="关闭">
                  <X size={18} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </Drawer.Close>
            </header>
            <div className="sheet-content">{children}</div>
            {footer && <footer className="sheet-footer">{footer}</footer>}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
