import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import * as Popover from '@radix-ui/react-popover'
import { CalendarDays, Check, ChartNoAxesColumnIncreasing, ChevronLeft, Palette, Sparkles, Sun, UserRound, Wifi, WifiOff } from 'lucide-react'
import { useWorkspace } from '../workspace/WorkspaceContext'
import { THEMES, useTheme, type Theme } from '../theme'
import { AmbientBackdrop } from './GlassArtwork'

export type { Theme }

export function Shell({ children, persistentAgent }: { children: ReactNode; persistentAgent?: ReactNode }) {
  const location = useLocation()
  const { workspaceId } = useWorkspace()
  const shell = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLElement>(null)
  const isAgent = location.pathname === '/agent' && Boolean(workspaceId)
  const section = workspaceId ? location.pathname.split('/')[1] || 'today' : 'entry'
  const [theme] = useTheme()
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    screen.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.pathname])

  useEffect(() => {
    const viewport = window.visualViewport
    let baseline = Math.max(window.innerHeight, viewport?.height ?? window.innerHeight)
    const updateViewport = () => {
      const currentHeight = viewport?.height ?? window.innerHeight
      if (currentHeight > baseline) baseline = currentHeight
      const isKeyboard = baseline - currentHeight > 140
      setKeyboardOpen(isKeyboard)
      if (isAgent) {
        shell.current?.style.setProperty('--agent-viewport-height', `${currentHeight}px`)
      } else {
        shell.current?.style.removeProperty('--agent-viewport-height')
      }
    }
    updateViewport()
    viewport?.addEventListener('resize', updateViewport)
    window.addEventListener('resize', updateViewport)
    return () => {
      viewport?.removeEventListener('resize', updateViewport)
      window.removeEventListener('resize', updateViewport)
      shell.current?.style.removeProperty('--agent-viewport-height')
    }
  }, [isAgent])

  return (
    <div ref={shell} data-section={section} className={`app-shell theme-${theme}${isAgent ? ' app-shell-agent' : ''}${keyboardOpen ? ' is-keyboard-open' : ''}`}>
      <AmbientBackdrop section={section} />
      <header className="shell-top">
        <Link className="shell-wordmark" to="/today">
          <BrandMark />
          <span className="shell-wordmark-copy">
            <b>课序</b>
            <small>KEXU</small>
          </span>
        </Link>
        <ThemePopoverButton />
      </header>
      <NetworkStatusBanner />
      <main ref={screen} className="screen">
        {persistentAgent && (
          <div className="screen-stage" hidden={!isAgent} style={isAgent ? undefined : { display: 'none' }}>
            {persistentAgent}
          </div>
        )}
        {!isAgent && (
          <motion.div
            key={location.pathname}
            className="screen-stage"
            initial={reduceMotion ? false : { opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduceMotion ? { duration: 0.01 } : { duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        )}
      </main>
      {workspaceId && <nav className="bottom-nav" aria-label="主导航">
        <NavItem to="/today" label="今日" icon={<Sun size={18} strokeWidth={1.9} />} active={location.pathname === '/' || location.pathname === '/today'} />
        <NavItem to="/calendar" label="日历" icon={<CalendarDays size={18} strokeWidth={1.9} />} active={location.pathname === '/calendar'} />
        <NavItem to="/statistics" label="统计" icon={<ChartNoAxesColumnIncreasing size={18} strokeWidth={1.9} />} active={location.pathname === '/statistics'} />
        <NavItem to="/agent" label="小序" icon={<Sparkles size={18} strokeWidth={1.9} />} active={location.pathname === '/agent'} />
        <NavItem to="/settings" label="我的" icon={<UserRound size={18} strokeWidth={1.9} />} active={location.pathname.startsWith('/settings')} />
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
          <Palette size={17} strokeWidth={1.9} aria-hidden="true" />
          <span>主题</span>
        </button>
      </Popover.Trigger>
      <Popover.Content className="theme-popover" align="end" sideOffset={8} collisionPadding={12}>
        <header>
          <span>AMBIENCE</span>
          <b>界面雾霭色调</b>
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
  return (
    <span className="glass-brand-mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <rect x="4" y="4.5" width="12.5" height="15.5" rx="3.5" fill="currentColor" fillOpacity="0.26" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8.5 3.5H17.5C19.1569 3.5 20.5 4.84315 20.5 6.5V16.5C20.5 17.8807 19.3807 19 18 19H16.5" stroke="currentColor" strokeOpacity="0.72" strokeWidth="1.35" strokeLinecap="round" />
        <path d="M7.5 9.5H13M7.5 13H11.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="13.2" cy="15.8" r="1.4" fill="currentColor" />
      </svg>
    </span>
  )
}

function NavItem({ to, label, icon, active }: { to: string; label: string; icon: ReactNode; active: boolean }) {
  const reduceMotion = useReducedMotion()
  return (
    <Link className={active ? 'nav-item active' : 'nav-item'} to={to} aria-current={active ? 'page' : undefined}>
      {active && (
        <motion.span
          layoutId="nav-active-pill"
          className="nav-active-pill"
          aria-hidden="true"
          transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 420, damping: 34, mass: 0.78 }}
        />
      )}
      <span className="nav-icon" aria-hidden="true">{icon}</span>
      <span className="nav-label">{label}</span>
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

function NetworkStatusBanner() {
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [justRestored, setJustRestored] = useState(false)

  useEffect(() => {
    let timer: number | undefined
    const handleOffline = () => {
      window.clearTimeout(timer)
      setJustRestored(false)
      setOnline(false)
    }
    const handleOnline = () => {
      setOnline(true)
      setJustRestored(true)
      timer = window.setTimeout(() => setJustRestored(false), 2600)
    }
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  if (online && !justRestored) return null
  return (
    <div className={`network-status-banner ${online ? 'is-online' : 'is-offline'}`} role="status" aria-live="polite">
      {online ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
      <span>{online ? '网络回来啦，数据已恢复连接' : '当前离线，已缓存页面仍可浏览，联网后可继续记课和问助手'}</span>
    </div>
  )
}
