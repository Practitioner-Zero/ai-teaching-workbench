import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 22, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function IconSun(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="4.1" />
      <path d="M12 3.2v1.9M12 18.9v1.9M3.2 12h1.9M18.9 12h1.9M5.8 5.8l1.3 1.3M16.9 16.9l1.3 1.3M18.2 5.8l-1.3 1.3M7.1 16.9l-1.3 1.3" />
    </Svg>
  )
}

export function IconStats(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 19.2h16" />
      <path d="M6.6 19.2v-6.1M11.2 19.2V8.4M15.8 19.2v-3.6M20 19.2V6" strokeWidth={2.1} />
      <path d="M6.6 11.4 11.2 7l4.6 2.6L20 4.4" strokeWidth={1.2} strokeDasharray="2.2 2.4" />
    </Svg>
  )
}

export function IconCalendar(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.6" y="5.4" width="16.8" height="14.4" rx="4" />
      <path d="M3.6 10.2h16.8" />
      <path d="M8.4 3.4v3.2M15.6 3.4v3.2" strokeWidth={1.9} />
      <path d="M7.8 13.8h1.6M11.2 13.8h1.6M14.6 13.8h1.6M7.8 16.6h1.6M11.2 16.6h1.6" strokeWidth={1.9} />
    </Svg>
  )
}

export function IconAssistant(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.4c.9 3 1.6 3.7 4.6 4.6-3 .9-3.7 1.6-4.6 4.6-.9-3-1.6-3.7-4.6-4.6 3-.9 3.7-1.6 4.6-4.6Z" strokeWidth={1.5} />
      <path d="M17.6 13.2c.5 1.6.9 2 2.5 2.5-1.6.5-2 .9-2.5 2.5-.5-1.6-.9-2-2.5-2.5 1.6-.5 2-.9 2.5-2.5Z" strokeWidth={1.4} />
      <path d="M6.6 14.2c.4 1.2.7 1.5 1.9 1.9-1.2.4-1.5.7-1.9 1.9-.4-1.2-.7-1.5-1.9-1.9 1.2-.4 1.5-.7 1.9-1.9Z" strokeWidth={1.3} />
    </Svg>
  )
}

export function IconMe(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8.6" r="3.7" />
      <path d="M4.9 20.2c.9-3.4 3.7-5.2 7.1-5.2s6.2 1.8 7.1 5.2" />
      <path d="M9.4 12.6c.8 1 1.7 1.4 2.6 1.4s1.8-.4 2.6-1.4" strokeWidth={1.2} />
    </Svg>
  )
}

export function IconPen(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M15.6 4.3 19.7 8.4 9.3 18.8l-5.2 1.1 1.1-5.2L15.6 4.3Z" />
      <path d="M13.6 6.3 17.7 10.4" strokeWidth={1.2} />
    </Svg>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m4.8 12.6 4.5 4.5L19.4 6.9" strokeWidth={2.1} />
    </Svg>
  )
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8" strokeWidth={1.9} />
    </Svg>
  )
}

export function IconBack(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14.4 5.6 8 12l6.4 6.4" strokeWidth={1.9} />
    </Svg>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 5.2v13.6M5.2 12h13.6" strokeWidth={1.9} />
    </Svg>
  )
}

export function IconClock(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 7.6V12l3.1 1.9" />
    </Svg>
  )
}

export function IconCoin(props: IconProps) {
  return (
    <Svg {...props}>
      <ellipse cx="12" cy="7.6" rx="7.2" ry="3.1" />
      <path d="M4.8 7.6v3.2c0 1.7 3.2 3.1 7.2 3.1s7.2-1.4 7.2-3.1V7.6" />
      <path d="M4.8 10.8v3.2c0 1.7 3.2 3.1 7.2 3.1s7.2-1.4 7.2-3.1v-3.2" strokeWidth={1.5} />
    </Svg>
  )
}

/** 手记封面标记：书脊、丝带与压印。 */
export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" focusable="false">
      <rect x="4.5" y="4" width="23" height="24" rx="4.4" fill="currentColor" opacity=".94" />
      <rect x="7.6" y="4" width="2.6" height="24" rx="1.3" fill="#0f2018" opacity=".42" />
      <path d="M19.4 4h2.2v8.4l-1.1-1.5-1.1 1.5V4Z" fill="#b4503a" />
      <circle cx="16.4" cy="16.6" r="2.5" stroke="#d9bd8b" strokeWidth="1.3" />
      <path d="M11.4 23.4h9.6" stroke="#d9bd8b" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

/** 手绘分隔线，用来替代满屏的纯色边线。 */
export function SketchRule({ className = '' }: { className?: string }) {
  return (
    <svg className={'sketch-rule ' + className} viewBox="0 0 240 8" fill="none" aria-hidden="true" focusable="false" preserveAspectRatio="none">
      <path d="M2 5.4c38-2.6 76 1.7 114-.6 34-2.1 68 1.3 122-1.2" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  )
}
