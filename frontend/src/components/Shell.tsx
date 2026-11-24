import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import * as Popover from '@radix-ui/react-popover'
import { CalendarDays, Check, ChartNoAxesColumnIncreasing, ChevronLeft, Palette, Sparkles, Sun, UserRound } from 'lucide-react'

export type Theme = 'a' | 'b' | 'c'

const THEME_STORAGE_KEY = 'teacher-workbench.theme'

function readTheme(): Theme {
  const theme = window.localStorage.getItem(THEME_STORAGE_KEY)
  return theme === 'b' || theme === 'c' ? theme : 'a'
}

export function Shell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const shell = useRef<HTMLDivElement>(null)
  const isAgent = location.pathname === '/agent'
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [themeOpen, setThemeOpen] = useState(false)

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

  useEffect(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  }, [theme])

  return (
    <div ref={shell} className={`app-shell theme-${theme}${isAgent ? ' app-shell-agent' : ''}`}>
      <Popover.Root open={themeOpen} onOpenChange={setThemeOpen}>
        <Popover.Trigger asChild>
          <button className="theme-trigger" type="button" aria-label="选择界面主题">
            <Palette size={17} strokeWidth={2} aria-hidden="true" />
            <span>主题</span>
          </button>
        </Popover.Trigger>
        <Popover.Content className="theme-popover" align="end" sideOffset={8} collisionPadding={12}>
          <header>
            <span>界面主题</span>
            <b>选择工作台气质</b>
          </header>
          <div className="theme-options">
            {THEMES.map((item) => (
              <button className={theme === item.value ? 'theme-option active' : 'theme-option'} type="button" key={item.value} onClick={() => { setTheme(item.value); setThemeOpen(false) }} aria-pressed={theme === item.value}>
                <i className={`theme-swatch theme-swatch-${item.value}`} aria-hidden="true" />
                <span><b>{item.label}</b><small>{item.description}</small></span>
                {theme === item.value && <Check size={16} strokeWidth={2.3} aria-hidden="true" />}
              </button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Root>
      <main className="screen">{children}</main>
      <nav className="bottom-nav" aria-label="主导航">
        <NavItem to="/" label="今日" icon={<Sun size={21} strokeWidth={1.8} />} active={location.pathname === '/'} />
        <NavItem to="/statistics" label="统计" icon={<ChartNoAxesColumnIncreasing size={21} strokeWidth={1.8} />} active={location.pathname === '/statistics'} />
        <NavItem to="/calendar" label="日历" icon={<CalendarDays size={21} strokeWidth={1.8} />} active={location.pathname === '/calendar'} />
        <NavItem to="/agent" label="助手" icon={<Sparkles size={21} strokeWidth={1.8} />} active={location.pathname === '/agent'} />
        <NavItem to="/settings" label="我的" icon={<UserRound size={21} strokeWidth={1.8} />} active={location.pathname.startsWith('/settings')} />
      </nav>
    </div>
  )
}

const THEMES: Array<{ value: Theme; label: string; description: string }> = [
  { value: 'a', label: '纸墨', description: '温和、清晰，适合长时间记录' },
  { value: 'b', label: '海松', description: '冷静、克制，突出数据与安排' },
  { value: 'c', label: '暖檀', description: '温暖、柔和，降低屏幕刺激' },
]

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
