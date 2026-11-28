import { useId, type ReactNode } from 'react'

/**
 * 1:1 对标三张参照图的真实摄影镂空与扇形实景卡片组件集：
 * 1. PhotoKnockoutHero：参照图 1「NIK / ON」双排巨型粗黑体实景照片镂空嵌透（无外框、无描边、上下两排各嵌一张高清摄影）
 * 2. AuthShowcaseArt：登录/注册卡片内同款双排摄影镂空窗（EDU / 24H）与毛玻璃微胶囊
 * 3. AgentDeckArt：参照图 2「色彩」同款顶部圆形实景头像 + 巨幅白字半掩 + 四张白边真实风景照片扇形卡
 * 4. PromptThumbArt：参照图 2 预设列表内 46×46 白边实景摄影缩略图
 * 5. StatePrismArt：极简清冷光学线框状态图标
 */

export type PhotoAssetKey =
  | 'sky-trees'
  | 'campus-lawn'
  | 'cool-forest'
  | 'alpine-lake'
  | 'mint-water'
  | 'glass-building'
  | 'white-studio'
  | 'misty-sky'

export function PhotoKnockoutHero({
  topText,
  bottomText,
  topPhoto = 'sky-trees',
  bottomPhoto = 'campus-lawn',
  label,
  compact = false,
}: {
  topText: string
  bottomText: string
  topPhoto?: PhotoAssetKey
  bottomPhoto?: PhotoAssetKey
  label?: string
  compact?: boolean
}) {
  const uid = useId().replace(/:/g, '')
  const topClip = `knockout-top-${uid}`
  const bottomClip = `knockout-bottom-${uid}`

  const viewW = compact ? 320 : 340
  const viewH = compact ? 156 : 210
  const fontSize = compact ? 82 : 108
  const topY = compact ? 70 : 94
  const bottomY = compact ? 148 : 196

  return (
    <div className={`photo-knockout-stage${compact ? ' is-compact' : ''}`} aria-label={label}>
      <svg
        className="photo-knockout-svg"
        viewBox={`0 0 ${viewW} ${viewH}`}
        role="img"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={topClip}>
            <text
              x="0"
              y={topY}
              fontFamily="'Arial Black', 'Outfit', 'Inter', 'PingFang SC', system-ui, sans-serif"
              fontSize={fontSize}
              fontWeight="900"
              letterSpacing="-4"
            >
              {topText}
            </text>
          </clipPath>
          <clipPath id={bottomClip}>
            <text
              x="0"
              y={bottomY}
              fontFamily="'Arial Black', 'Outfit', 'Inter', 'PingFang SC', system-ui, sans-serif"
              fontSize={fontSize}
              fontWeight="900"
              letterSpacing="-4"
            >
              {bottomText}
            </text>
          </clipPath>
        </defs>

        <g clipPath={`url(#${topClip})`}>
          <image
            href={`/assets/photos/${topPhoto}.webp`}
            x="0"
            y="0"
            width={viewW}
            height={compact ? 92 : 122}
            preserveAspectRatio="xMidYMid slice"
          />
        </g>

        <g clipPath={`url(#${bottomClip})`}>
          <image
            href={`/assets/photos/${bottomPhoto}.webp`}
            x="0"
            y={compact ? 72 : 96}
            width={viewW}
            height={compact ? 96 : 128}
            preserveAspectRatio="xMidYMid slice"
          />
        </g>
      </svg>
    </div>
  )
}

export function AuthShowcaseArt() {
  return (
    <div className="glass-auth-showcase" aria-hidden="true">
      <div className="glass-showcase-meta">
        <span>PERSONAL / WORKBENCH</span>
        <span>01 / 03</span>
      </div>
      <PhotoKnockoutHero
        topText="EDU"
        bottomText="24H"
        topPhoto="sky-trees"
        bottomPhoto="campus-lawn"
        compact
      />
      <div className="glass-auth-showcase-foot">
        <span>教学工作台</span>
        <div className="glass-auth-pills">
          <i className="is-active">排课</i>
          <i>课时</i>
          <i>课酬</i>
        </div>
      </div>
    </div>
  )
}

export type AgentDeckCategory = 'all' | 'schedule' | 'hours' | 'salary' | 'rules'

const DECK_CARDS: ReadonlyArray<{
  id: Exclude<AgentDeckCategory, 'all'>
  tag: string
  subtitle: string
  photo: PhotoAssetKey
}> = [
  { id: 'schedule', tag: '智能排课', subtitle: '单次与周期冲突自检', photo: 'cool-forest' },
  { id: 'hours', tag: '课时进度', subtitle: '义务与超额分钟核对', photo: 'alpine-lake' },
  { id: 'salary', tag: '课酬试算', subtitle: '底薪与绩效分档核算', photo: 'mint-water' },
  { id: 'rules', tag: '口头约定', subtitle: '个人排课偏好规则库', photo: 'glass-building' },
]

export function AgentDeckArt({
  activeCategory = 'all',
  onSelectCategory,
}: {
  activeCategory?: AgentDeckCategory
  onSelectCategory?: (category: AgentDeckCategory) => void
}) {
  const currentMeta = DECK_CARDS.find((c) => c.id === activeCategory)
  const activePhoto = currentMeta?.photo ?? 'alpine-lake'

  return (
    <div className="agent-fan-stage">
      <div className="agent-stage-avatar" aria-hidden="true">
        <img src={`/assets/photos/thumb-${activePhoto}.webp`} alt="" />
      </div>
      <div className="agent-fan-eyebrow" aria-hidden="true">
        <span>{currentMeta ? `${currentMeta.tag} · ${currentMeta.subtitle}` : '清冷光学智助 · 确认后执行'}</span>
      </div>
      <div className="agent-fan-dots" aria-hidden="true">
        <span>‹</span>
        <i className={activeCategory === 'all' ? 'is-wide' : ''} />
        {DECK_CARDS.map((card) => (
          <i key={card.id} className={activeCategory === card.id ? 'is-wide' : ''} />
        ))}
        <span>›</span>
      </div>

      {/* 参照图 2「色彩」同款空间构图：巨幅纯白标题半藏在四张白边实景照片卡后方 */}
      <div className="agent-fan-backdrop-word" aria-hidden="true">
        智助
      </div>

      <div className="agent-fan-deck" role="group" aria-label="助手能力卡片组">
        {DECK_CARDS.map((card, index) => {
          const isSelected = activeCategory === card.id
          return (
            <button
              key={card.id}
              type="button"
              className={`agent-fan-card card-${index + 1}${isSelected ? ' is-selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() => onSelectCategory?.(isSelected ? 'all' : card.id)}
            >
              <img
                className="fan-card-photo"
                src={`/assets/photos/${card.photo}.webp`}
                alt=""
                loading="eager"
              />
              <span className="fan-card-scrim" aria-hidden="true" />
              <b>{card.tag}</b>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function PromptThumbArt({ photo }: { photo: PhotoAssetKey }) {
  return (
    <span className="agent-prompt-thumb" aria-hidden="true">
      <img src={`/assets/photos/thumb-${photo}.webp`} alt="" loading="lazy" />
    </span>
  )
}

export function StatePrismArt({ variant = 'empty' }: { variant?: 'empty' | 'error' }) {
  return (
    <div className={`state-prism-art is-${variant}`} aria-hidden="true">
      <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
        <rect x="11" y="13" width="32" height="38" rx="9" transform="rotate(-7 11 13)" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.34)" strokeWidth="1.2" />
        <rect x="21" y="11" width="34" height="40" rx="10" transform="rotate(5 21 11)" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.62)" strokeWidth="1.2" />
        {variant === 'empty' ? (
          <path d="M37 26V36M32 31H42" stroke="rgba(255,255,255,0.9)" strokeWidth="1.6" strokeLinecap="round" />
        ) : (
          <>
            <path d="M37 25.5V32.5" stroke="rgba(255,255,255,0.92)" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="37" cy="36.5" r="1.2" fill="rgba(255,255,255,0.92)" />
          </>
        )}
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
