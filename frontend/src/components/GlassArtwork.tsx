import type { ReactNode } from 'react'

/**
 * 参照图 1 & 2 风格的层叠毛玻璃与扇形插画组件集：
 * 1. AuthShowcaseArt：登录/注册顶部的微倾层叠玻璃账本卡组
 * 2. AgentDeckArt：助手首页参照图 2「色彩」风格的四张微倾扇形景深卡片组
 * 3. StatePrismArt：空状态与异常状态的高精致度磨砂层叠插画
 */

export function AuthShowcaseArt() {
  return (
    <div className="glass-auth-showcase" aria-hidden="true">
      <div className="glass-showcase-meta">
        <span>PERSONAL WORKBENCH</span>
        <span>01 / 03</span>
      </div>
      <div className="glass-fan-mini">
        <div className="fan-mini-card fan-mini-left">
          <small>SCHEDULE</small>
          <b>排课</b>
        </div>
        <div className="fan-mini-card fan-mini-center">
          <small>HOURS</small>
          <b>24h</b>
          <i />
        </div>
        <div className="fan-mini-card fan-mini-right">
          <small>LEDGER</small>
          <b>课酬</b>
        </div>
      </div>
    </div>
  )
}

export function AgentDeckArt() {
  return (
    <div className="agent-fan-stage" aria-hidden="true">
      <div className="agent-fan-eyebrow">
        <span>SMART COPILOT</span>
        <i />
        <span>CONFIRM FIRST</span>
      </div>
      <div className="agent-fan-deck">
        <div className="agent-fan-card card-1">
          <span className="fan-card-tag">01</span>
          <div className="fan-card-scenery scenery-dawn" />
          <b>排课建议</b>
        </div>
        <div className="agent-fan-card card-2">
          <span className="fan-card-tag">02</span>
          <div className="fan-card-scenery scenery-mist" />
          <b>课时进度</b>
        </div>
        <div className="agent-fan-card card-3">
          <span className="fan-card-tag">03</span>
          <div className="fan-card-scenery scenery-amber" />
          <b>绩效试算</b>
        </div>
        <div className="agent-fan-card card-4">
          <span className="fan-card-tag">04</span>
          <div className="fan-card-scenery scenery-prism" />
          <b>口头约定</b>
        </div>
      </div>
    </div>
  )
}

export function StatePrismArt({ variant = 'empty' }: { variant?: 'empty' | 'error' }) {
  return (
    <div className={`state-prism-art is-${variant}`} aria-hidden="true">
      <svg width="84" height="68" viewBox="0 0 84 68" fill="none">
        <defs>
          <linearGradient id={`prismBack-${variant}`} x1="10" y1="8" x2="64" y2="58" gradientUnits="userSpaceOnUse">
            <stop stopColor="white" stopOpacity="0.34" />
            <stop offset="1" stopColor="white" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={`prismFront-${variant}`} x1="22" y1="10" x2="72" y2="62" gradientUnits="userSpaceOnUse">
            <stop stopColor="white" stopOpacity="0.52" />
            <stop offset="0.55" stopColor="white" stopOpacity="0.18" />
            <stop offset="1" stopColor="white" stopOpacity="0.28" />
          </linearGradient>
        </defs>
        <g transform="rotate(-8 34 36)">
          <rect x="12" y="12" width="42" height="46" rx="11" fill={`url(#prismBack-${variant})`} stroke="white" strokeOpacity="0.38" strokeWidth="1.2" />
          <line x1="21" y1="25" x2="43" y2="25" stroke="white" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
          <line x1="21" y1="33" x2="37" y2="33" stroke="white" strokeOpacity="0.3" strokeWidth="2" strokeLinecap="round" />
        </g>
        <g transform="rotate(6 52 34)">
          <rect x="28" y="9" width="44" height="48" rx="12" fill={`url(#prismFront-${variant})`} stroke="white" strokeOpacity="0.62" strokeWidth="1.3" />
          {variant === 'empty' ? (
            <>
              <circle cx="50" cy="29" r="9.5" fill="white" fillOpacity="0.22" stroke="white" strokeOpacity="0.72" strokeWidth="1.3" />
              <path d="M50 25V33M46 29H54" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
              <line x1="39" y1="45" x2="61" y2="45" stroke="white" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx="50" cy="29" r="9.5" fill="#ffb8a3" fillOpacity="0.28" stroke="#ffd5c8" strokeOpacity="0.82" strokeWidth="1.3" />
              <path d="M50 24.8V29.8" stroke="#fff2ed" strokeWidth="2" strokeLinecap="round" />
              <circle cx="50" cy="33.4" r="1.15" fill="#fff2ed" />
              <line x1="39" y1="45" x2="61" y2="45" stroke="white" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
            </>
          )}
        </g>
      </svg>
    </div>
  )
}

export function BentoHeader({ kicker, index, action }: { kicker: string; index?: string; action?: ReactNode }) {
  return (
    <div className="glass-bento-kicker">
      <span>{kicker}</span>
      {action ?? (index ? <i>{index}</i> : null)}
    </div>
  )
}
