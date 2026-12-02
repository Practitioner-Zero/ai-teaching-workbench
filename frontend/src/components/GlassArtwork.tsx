import { useId, type ReactNode } from 'react'
import { useTheme, type Theme } from '../theme'

/**
 * 1:1 对标三张参照图的真实摄影镂空、镜面反射倒影与半透明背景插画组件集：
 * 1. AmbientBackdrop：全局低透明度实景光影 + 精致建筑/星轨线稿背景插画层
 * 2. PhotoKnockoutHero：参照图 1「NIK / ON」双排巨型粗黑体实景照片镂空 + 底部光学镜面倒影
 * 3. MirrorPhotoShowcase：带真实向下镜像倒影（scaleY(-1) + 柔和渐变淡出）的实景画廊胶囊
 * 4. AuthShowcaseArt：登录/注册卡片内双排摄影镂空窗（EDU / 24H）+ 倒影
 * 5. AgentDeckArt：参照图 2「色彩」同款顶部实景头像 + 巨幅白字 + 四张白边实景扇形卡 + 镜面倒影
 * 6. PromptThumbArt：参照图 2 预设列表内 46×46 白边实景摄影缩略图
 * 7. StatePrismArt：极简清冷光学线框状态图标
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
  | 'fjord-fir'
  | 'moonlit-ridge'
  | 'glacier-peak'
  | 'glacier-mist'
  | 'ice-horizon'
  | 'emerald-valley'
  | 'pine-mist'
  | 'silver-moon-lake'
  | 'starry-slate'
  | 'dusk-clouds'
  | 'moonlit-arch'
  | 'sunlit-meadow'
  | 'morning-leaves'
  | 'spring-tea-field'
  | 'campus-corridor'
  | 'campus-track'
  | 'campus-library'
  | 'campus-classroom'
  | 'campus-path'

const THEME_BACKDROP_MAP: Record<Theme, Record<string, { primary: PhotoAssetKey; accent: PhotoAssetKey }>> = {
  // 冰川雾蓝：冰湖 / 雾蓝天际 / 冰透玻璃 / 冰川雪峰 / 冰原海平线
  a: {
    entry: { primary: 'glacier-peak', accent: 'alpine-lake' },
    today: { primary: 'alpine-lake', accent: 'misty-sky' },
    calendar: { primary: 'misty-sky', accent: 'glacier-peak' },
    statistics: { primary: 'glacier-mist', accent: 'ice-horizon' },
    agent: { primary: 'glacier-peak', accent: 'alpine-lake' },
    settings: { primary: 'ice-horizon', accent: 'glass-building' },
  },
  // 冷杉青岚：青雾冷杉山 / 深绿林海 / 峡湾青水 / 青岚山谷 / 晨雾松林
  b: {
    entry: { primary: 'fjord-fir', accent: 'mint-water' },
    today: { primary: 'fjord-fir', accent: 'cool-forest' },
    calendar: { primary: 'cool-forest', accent: 'fjord-fir' },
    statistics: { primary: 'mint-water', accent: 'emerald-valley' },
    agent: { primary: 'emerald-valley', accent: 'pine-mist' },
    settings: { primary: 'pine-mist', accent: 'mint-water' },
  },
  // 月影星灰：月影山脊 / 银月夜湖 / 星河远山 / 暮色银云 / 暮光玻璃馆
  c: {
    entry: { primary: 'moonlit-ridge', accent: 'starry-slate' },
    today: { primary: 'moonlit-ridge', accent: 'silver-moon-lake' },
    calendar: { primary: 'silver-moon-lake', accent: 'moonlit-ridge' },
    statistics: { primary: 'starry-slate', accent: 'moonlit-arch' },
    agent: { primary: 'dusk-clouds', accent: 'moonlit-ridge' },
    settings: { primary: 'moonlit-arch', accent: 'starry-slate' },
  },
  // 晴野青禾：晴空绿荫 / 阳光草坪 / 晴野绿坡 / 晨光透叶 / 春日茶山
  d: {
    entry: { primary: 'sunlit-meadow', accent: 'sky-trees' },
    today: { primary: 'sky-trees', accent: 'morning-leaves' },
    calendar: { primary: 'campus-lawn', accent: 'sunlit-meadow' },
    statistics: { primary: 'sunlit-meadow', accent: 'spring-tea-field' },
    agent: { primary: 'morning-leaves', accent: 'sky-trees' },
    settings: { primary: 'spring-tea-field', accent: 'campus-lawn' },
  },
  // 晴昼校园：学院晴廊 / 阳光操场跑道 / 静谧阅览 / 窗光教室 / 校园林荫道
  e: {
    entry: { primary: 'campus-corridor', accent: 'campus-path' },
    today: { primary: 'campus-corridor', accent: 'campus-path' },
    calendar: { primary: 'campus-track', accent: 'campus-corridor' },
    statistics: { primary: 'campus-library', accent: 'campus-classroom' },
    agent: { primary: 'campus-classroom', accent: 'campus-corridor' },
    settings: { primary: 'campus-path', accent: 'campus-library' },
  },
}

export function resolveThemePhoto(photo: PhotoAssetKey, theme: Theme): PhotoAssetKey {
  if (theme === 'a') {
    if (photo === 'campus-lawn') return 'glacier-peak'
    if (photo === 'cool-forest') return 'ice-horizon'
    if (photo === 'sky-trees') return 'alpine-lake'
  }
  if (theme === 'b') {
    if (photo === 'alpine-lake' || photo === 'misty-sky') return 'fjord-fir'
    if (photo === 'sky-trees') return 'cool-forest'
    if (photo === 'campus-lawn') return 'emerald-valley'
    if (photo === 'glass-building' || photo === 'white-studio') return 'mint-water'
  }
  if (theme === 'c') {
    if (photo === 'alpine-lake' || photo === 'sky-trees') return 'moonlit-ridge'
    if (photo === 'campus-lawn') return 'silver-moon-lake'
    if (photo === 'cool-forest') return 'dusk-clouds'
    if (photo === 'glass-building' || photo === 'mint-water') return 'starry-slate'
    if (photo === 'white-studio') return 'moonlit-arch'
  }
  if (theme === 'd') {
    if (photo === 'alpine-lake' || photo === 'misty-sky') return 'sunlit-meadow'
    if (photo === 'glass-building' || photo === 'mint-water') return 'spring-tea-field'
    if (photo === 'cool-forest' || photo === 'white-studio') return 'morning-leaves'
  }
  if (theme === 'e') {
    if (photo === 'alpine-lake' || photo === 'misty-sky') return 'campus-track'
    if (photo === 'sky-trees') return 'campus-corridor'
    if (photo === 'campus-lawn') return 'campus-path'
    if (photo === 'glass-building' || photo === 'mint-water') return 'campus-library'
    if (photo === 'cool-forest' || photo === 'white-studio') return 'campus-classroom'
  }
  return photo
}

export function AmbientBackdrop({ section }: { section: string }) {
  const [theme] = useTheme()
  const sectionMap = THEME_BACKDROP_MAP[theme] ?? THEME_BACKDROP_MAP.a
  const pair = sectionMap[section] ?? sectionMap.entry
  return (
    <div className={`ambient-backdrop is-${section} is-theme-${theme}`} aria-hidden="true">
      {/* 主半透明实景摄影插画层：保留清晰可辨的自然云层、林冠、湖泊与建筑幕墙光影 */}
      <img
        className="ambient-photo-layer"
        src={`/assets/photos/${pair.primary}.webp`}
        alt=""
        loading="eager"
      />
      {/* 下半屏副摄影光影层：长列表滚动时毛玻璃卡片依然透出丰富景深 */}
      <img
        className="ambient-photo-accent"
        src={`/assets/photos/${pair.accent}.webp`}
        alt=""
        loading="lazy"
      />
      {/* 柔和雾面阅读平衡层 */}
      <div className="ambient-scrim" />
      {/* 半透明清冷光学建筑/星轨插画线稿层 */}
      <svg className="ambient-line-art" viewBox="0 0 430 932" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="ambientOrbitGlow" cx="76%" cy="22%" r="48%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
            <stop offset="60%" stopColor="rgba(168,216,255,0.08)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </radialGradient>
        </defs>
        <circle cx="330" cy="210" r="220" fill="url(#ambientOrbitGlow)" />
        <circle cx="348" cy="186" r="146" fill="none" stroke="rgba(255,255,255,0.24)" strokeWidth="0.9" />
        <circle cx="348" cy="186" r="196" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" strokeDasharray="3 7" />
        <ellipse cx="90" cy="640" rx="180" ry="96" transform="rotate(-18 90 640)" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="0.85" />
        <line x1="28" y1="142" x2="104" y2="142" stroke="rgba(255,255,255,0.22)" strokeWidth="0.8" />
        <line x1="348" y1="22" x2="348" y2="54" stroke="rgba(255,255,255,0.26)" strokeWidth="0.8" />
        <circle cx="242" cy="286" r="3" fill="rgba(255,255,255,0.48)" />
        <circle cx="96" cy="548" r="2.2" fill="rgba(255,255,255,0.38)" />
        <path d="M-20 820 Q120 710 245 770 T450 690" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
        <path d="M-20 848 Q138 746 260 798 T450 726" fill="none" stroke="rgba(255,255,255,0.11)" strokeWidth="0.8" />
      </svg>
    </div>
  )
}

export function PhotoKnockoutHero({
  topText,
  bottomText,
  topPhoto = 'sky-trees',
  bottomPhoto = 'campus-lawn',
  label,
  compact = false,
  reflect = true,
}: {
  topText: string
  bottomText: string
  topPhoto?: PhotoAssetKey
  bottomPhoto?: PhotoAssetKey
  label?: string
  compact?: boolean
  reflect?: boolean
}) {
  const [theme] = useTheme()
  const resolvedTop = resolveThemePhoto(topPhoto, theme)
  const resolvedBottom = resolveThemePhoto(bottomPhoto, theme)
  const uid = useId().replace(/:/g, '')
  const topClip = `knockout-top-${uid}`
  const bottomClip = `knockout-bottom-${uid}`

  const viewW = compact ? 320 : 340
  const viewH = compact ? 156 : 210
  const fontSize = compact ? 82 : 108
  const topY = compact ? 70 : 94
  const bottomY = compact ? 148 : 196

  const renderSvg = (isReflection = false) => (
    <svg
      className={isReflection ? 'photo-knockout-svg is-reflection' : 'photo-knockout-svg'}
      viewBox={`0 0 ${viewW} ${viewH}`}
      role="img"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={isReflection ? `${topClip}-r` : topClip}>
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
        <clipPath id={isReflection ? `${bottomClip}-r` : bottomClip}>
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

      {!isReflection && (
        <g clipPath={`url(#${topClip})`}>
          <image
            href={`/assets/photos/${resolvedTop}.webp`}
            x="0"
            y="0"
            width={viewW}
            height={compact ? 92 : 122}
            preserveAspectRatio="xMidYMid slice"
          />
        </g>
      )}

      <g clipPath={`url(#${isReflection ? `${bottomClip}-r` : bottomClip})`}>
        <image
          href={`/assets/photos/${resolvedBottom}.webp`}
          x="0"
          y={compact ? 72 : 96}
          width={viewW}
          height={compact ? 96 : 128}
          preserveAspectRatio="xMidYMid slice"
        />
      </g>
    </svg>
  )

  return (
    <div className={`photo-knockout-stage${compact ? ' is-compact' : ''}${reflect ? ' has-reflection' : ''}`} aria-label={label}>
      {renderSvg(false)}
      {reflect && (
        <div className="photo-knockout-mirror" aria-hidden="true">
          {renderSvg(true)}
        </div>
      )}
    </div>
  )
}

/** 带真实向下摄像镜面反射倒影的实景卡片条（用于日历与统计页丰富画面元素） */
export function MirrorPhotoShowcase({
  photo,
  kicker,
  title,
  meta,
  trailing,
}: {
  photo: PhotoAssetKey
  kicker: string
  title: string
  meta: string
  trailing?: ReactNode
}) {
  const [theme] = useTheme()
  const resolvedPhoto = resolveThemePhoto(photo, theme)
  return (
    <section className="mirror-showcase-card" aria-label={title}>
      <div className="mirror-showcase-thumb-wrap" aria-hidden="true">
        <div className="mirror-photo-frame">
          <img src={`/assets/photos/${resolvedPhoto}.webp`} alt="" loading="eager" />
        </div>
        <div className="mirror-photo-reflection">
          <img src={`/assets/photos/${resolvedPhoto}.webp`} alt="" loading="lazy" />
        </div>
      </div>
      <div className="mirror-showcase-copy">
        <span>{kicker}</span>
        <b>{title}</b>
        <small>{meta}</small>
      </div>
      {trailing && <div className="mirror-showcase-trailing">{trailing}</div>}
    </section>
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
        reflect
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

      {/* 参照玻璃镜面展台：四张照片卡投射到下方毛玻璃抽屉顶沿的实景倒影 */}
      <div className="agent-fan-reflection" aria-hidden="true">
        {DECK_CARDS.map((card, index) => (
          <span key={card.id} className={`agent-fan-reflect-slice slice-${index + 1}`}>
            <img src={`/assets/photos/${card.photo}.webp`} alt="" loading="lazy" />
          </span>
        ))}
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
