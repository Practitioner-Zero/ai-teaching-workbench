import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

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
      <div className="theme-switcher" aria-label="颜色主题">
        {(['a', 'b', 'c'] as Theme[]).map((item) => (
          <button
            className={theme === item ? 'theme-dot active' : 'theme-dot'}
            type="button"
            key={item}
            onClick={() => setTheme(item)}
            aria-label={`主题${item.toUpperCase()}`}
            aria-pressed={theme === item}
          >
            {item.toUpperCase()}
          </button>
        ))}
      </div>
      <main className="screen">{children}</main>
      <nav className="bottom-nav" aria-label="主导航">
        <NavItem to="/" label="今日" icon="今" active={location.pathname === '/'} />
        <NavItem to="/statistics" label="统计" icon="统" active={location.pathname === '/statistics'} />
        <NavItem to="/calendar" label="日历" icon="排" active={location.pathname === '/calendar'} />
        <NavItem to="/agent" label="助手" icon="AI" active={location.pathname === '/agent'} />
        <NavItem to="/settings" label="我的" icon="我" active={location.pathname.startsWith('/settings')} />
      </nav>
    </div>
  )
}

function NavItem({ to, label, icon, active }: { to: string; label: string; icon: string; active: boolean }) {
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
      {backTo && <Link className="back-button" to={backTo} aria-label="返回">←</Link>}
      <div className="page-heading">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </header>
  )
}
