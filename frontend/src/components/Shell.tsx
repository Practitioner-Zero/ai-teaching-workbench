import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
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
  const uid = useId()
  const bgId = `kexu-a1-bg-${uid}`
  const jadeId = `kexu-a1-jade-${uid}`
  return (
    <span className="glass-brand-mark" aria-hidden="true">
      <svg width="100%" height="100%" viewBox="0 0 48 48" fill="none">
        <defs>
          <linearGradient id={bgId} x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#275650" />
            <stop offset="55%" stopColor="#193b38" />
            <stop offset="100%" stopColor="#112726" />
          </linearGradient>
          <linearGradient id={jadeId} x1="18" y1="12" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#c4f0e4" />
            <stop offset="100%" stopColor="#69c2b4" />
          </linearGradient>
        </defs>
        <rect x="1.5" y="1.5" width="45" height="45" rx="13" fill={`url(#${bgId})`} stroke="rgba(182,235,222,0.36)" strokeWidth="1.5" />
        <rect x="13" y="12" width="5.2" height="24" rx="2.6" fill="#f7f4ec" />
        <path d="M21 23.2L30.8 13.4C31.9 12.3 33.7 12.3 34.8 13.4C35.8 14.4 35.8 16.1 34.8 17.1L25.4 26.5L21 23.2Z" fill={`url(#${jadeId})`} />
        <path d="M22.2 24.4L34.4 31.8C35.7 32.6 36.1 34.3 35.3 35.6C34.5 36.8 32.9 37.2 31.6 36.4L20.4 29.4L22.2 24.4Z" fill="#efeae0" fillOpacity="0.92" />
        <path d="M36 9.5L37.1 12.2L39.8 13.3L37.1 14.4L36 17.1L34.9 14.4L32.2 13.3L34.9 12.2L36 9.5Z" fill="#f3cf88" />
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
