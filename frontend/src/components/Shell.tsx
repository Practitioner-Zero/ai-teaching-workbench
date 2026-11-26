import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import * as Popover from '@radix-ui/react-popover'
import { CalendarDays, Check, ChartNoAxesColumnIncreasing, ChevronLeft, Palette, Sparkles, Sun, UserRound } from 'lucide-react'
import { useWorkspace } from '../workspace/WorkspaceContext'
import { THEMES, useTheme, type Theme } from '../theme'

export type { Theme }

export function Shell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const { workspaceId } = useWorkspace()
  const shell = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLElement>(null)
  const isAgent = location.pathname === '/agent' && Boolean(workspaceId)
  const section = workspaceId ? location.pathname.split('/')[1] || 'today' : 'entry'
  const [theme] = useTheme()

  useEffect(() => {
    screen.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.pathname])

  useEffect(() => {
    if (!isAgent) return
    const viewport = window.visualViewport
    const resize = () => shell.current?.style.setProperty('--agent-viewport-height', `${viewport?.height ?? window.innerHeight}px`)
    resize()
    viewport?.addEventListener('resize', resize)
    window.addEventListener('resize', resize)
    return () => {
      viewport?.removeEventListener('resize', resize)
      window.removeEventListener('resize', resize)
      shell.current?.style.removeProperty('--agent-viewport-height')
    }
  }, [isAgent])

  return (
    <div ref={shell} data-section={section} className={`app-shell theme-${theme}${isAgent ? ' app-shell-agent' : ''}`}>
      <header className="shell-top">
        <Link className="shell-wordmark" to="/"><BrandMark />教时账本</Link>
        <ThemePopoverButton />
      </header>
      <main ref={screen} className="screen">{children}</main>
      {workspaceId && <nav className="bottom-nav" aria-label="主导航">
        <NavItem to="/" label="今日" icon={<Sun size={21} strokeWidth={1.8} />} active={location.pathname === '/'} />
        <NavItem to="/calendar" label="日历" icon={<CalendarDays size={21} strokeWidth={1.8} />} active={location.pathname === '/calendar'} />
        <NavItem to="/statistics" label="统计" icon={<ChartNoAxesColumnIncreasing size={21} strokeWidth={1.8} />} active={location.pathname === '/statistics'} />
        <NavItem to="/agent" label="助手" icon={<Sparkles size={21} strokeWidth={1.8} />} active={location.pathname === '/agent'} />
        <NavItem to="/settings" label="我的" icon={<UserRound size={21} strokeWidth={1.8} />} active={location.pathname.startsWith('/settings')} />
      </nav>}
    </div>
  )
}

export function ThemePopoverButton() {
  const [theme, setTheme] = useTheme()
  const [themeOpen, setThemeOpen] = useState(false)

  return (
    <Popover.Root open={themeOpen} onOpenChange={setThemeOpen}>
      <Popover.Trigger asChild>
        <button className="theme-trigger" type="button" aria-label="选择界面主题">
          <Palette size={17} strokeWidth={2} aria-hidden="true" />
          <span>主题</span>
        </button>
      </Popover.Trigger>
      <Popover.Content className="theme-popover" align="end" sideOffset={8} collisionPadding={12}>
        <header>
          <b>界面色调</b>
        </header>
        <div className="theme-options">
          {THEMES.map((item) => (
            <button
              className={theme === item.value ? 'theme-option active' : 'theme-option'}
              type="button"
              key={item.value}
              onClick={() => { setTheme(item.value); setThemeOpen(false) }}
              aria-pressed={theme === item.value}
            >
              <i className={`theme-swatch theme-swatch-${item.value}`} aria-hidden="true" />
              <span><b>{item.label}</b><small>{item.description}</small></span>
              {theme === item.value && <Check size={16} strokeWidth={2.3} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </Popover.Content>
    </Popover.Root>
  )
}

export function BrandMark() {
  return <span className="glass-brand-mark" aria-hidden="true"><i /><i /><i /></span>
}

function NavItem({ to, label, icon, active }: { to: string; label: string; icon: ReactNode; active: boolean }) {
  return (
    <Link className={active ? 'nav-item active' : 'nav-item'} to={to} aria-current={active ? 'page' : undefined}>
      <span className="nav-icon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </Link>
  )
}

export function Header({ title, subtitle, backTo }: { title: string; subtitle?: string; backTo?: string }) {
  return (
    <header className="page-header">
      {backTo && <Link className="back-button" to={backTo} aria-label="返回"><ChevronLeft size={19} strokeWidth={2.1} /></Link>}
      <div className="page-heading">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </header>
  )
}
