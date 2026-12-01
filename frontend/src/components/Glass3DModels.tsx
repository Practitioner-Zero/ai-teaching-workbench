import { useEffect, useRef } from 'react'

/**
 * 轻量级 60fps 3D 光学玻璃模型组件集（零外部重依赖，支持 Retina DPR 与 prefers-reduced-motion）：
 * 1. CrystalPrism3D：3D 实时投影折射晶体棱镜 + 轨道进度光环（用于统计页课时/课酬视觉锚点）
 * 2. OrbitalClock3D：3D 悬浮玻璃天体仪 / 排课轨道环模型（用于排课日历页视觉锚点）
 * 3. FolioStack3D：真 CSS 3D preserve-3d 悬浮三层透明玻璃账本模型 + 底部镜面反射（用于我的工作区）
 */

type Vec3 = [number, number, number]

function rotate3D([x, y, z]: Vec3, rx: number, ry: number, rz = 0): Vec3 {
  const cy = Math.cos(ry)
  const sy = Math.sin(ry)
  const x1 = x * cy + z * sy
  const z1 = -x * sy + z * cy

  const cx = Math.cos(rx)
  const sx = Math.sin(rx)
  const y2 = y * cx - z1 * sx
  const z2 = y * sx + z1 * cx

  if (!rz) return [x1, y2, z2]
  const cz = Math.cos(rz)
  const sz = Math.sin(rz)
  return [x1 * cz - y2 * sz, x1 * sz + y2 * cz, z2]
}

export function CrystalPrism3D({
  progress = 72,
  size = 112,
}: {
  progress?: number
  size?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tiltRef = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = size * dpr
    canvas.height = size * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const cx = size / 2
    const cy = size * 0.46
    const scale = size * 0.27

    // 拉伸双锥八面体（清冷切割玻璃晶体）
    const vertices: Vec3[] = [
      [0, -1.32, 0],
      [0.92, -0.04, 0],
      [0, -0.04, 0.92],
      [-0.92, -0.04, 0],
      [0, -0.04, -0.92],
      [0, 1.18, 0],
    ]
    const faces: Array<[number, number, number]> = [
      [0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1],
      [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4],
    ]

    let frame = 0
    let start = performance.now()
    const pct = Math.max(0, Math.min(100, progress)) / 100

    const render = (now: number) => {
      const t = reduced ? 0.5 : (now - start) * 0.00055
      const rx = 0.28 + tiltRef.current.y * 0.28
      const ry = t + tiltRef.current.x * 0.45

      ctx.clearRect(0, 0, size, size)

      // 柔和光学底面镜面光晕（模拟桌面倒影）
      const floor = ctx.createRadialGradient(cx, size * 0.86, 2, cx, size * 0.86, size * 0.34)
      floor.addColorStop(0, 'rgba(218, 240, 255, 0.34)')
      floor.addColorStop(0.6, 'rgba(130, 198, 255, 0.12)')
      floor.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = floor
      ctx.fillRect(0, size * 0.68, size, size * 0.32)

      // 3D 倾斜轨道进度环（后半段）
      ctx.save()
      ctx.translate(cx, cy + 4)
      ctx.rotate(-0.26)
      ctx.scale(1, 0.34)
      ctx.beginPath()
      ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)'
      ctx.lineWidth = 2.2
      ctx.stroke()

      ctx.beginPath()
      ctx.arc(0, 0, size * 0.42, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * pct)
      ctx.strokeStyle = 'rgba(138, 212, 255, 0.88)'
      ctx.lineWidth = 3.2
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.restore()

      // 投影 3D 晶体各面并按深度排序
      const projected = vertices.map((v) => {
        const [x, y, z] = rotate3D(v, rx, ry, 0.08)
        const persp = 3.4 / (3.4 - z * 0.55)
        return { x: cx + x * scale * persp, y: cy + y * scale * persp, z }
      })

      const sortedFaces = faces
        .map(([a, b, c]) => {
          const va = projected[a]
          const vb = projected[b]
          const vc = projected[c]
          const avgZ = (va.z + vb.z + vc.z) / 3
          // 屏幕空间叉积估算受光强度
          const area = (vb.x - va.x) * (vc.y - va.y) - (vb.y - va.y) * (vc.x - va.x)
          return { va, vb, vc, avgZ, area }
        })
        .sort((m, n) => m.avgZ - n.avgZ)

      for (const face of sortedFaces) {
        ctx.beginPath()
        ctx.moveTo(face.va.x, face.va.y)
        ctx.lineTo(face.vb.x, face.vb.y)
        ctx.lineTo(face.vc.x, face.vc.y)
        ctx.closePath()

        const frontFacing = face.area > 0
        const lum = Math.max(0.12, Math.min(0.62, 0.26 + face.avgZ * 0.22 + (frontFacing ? 0.14 : -0.06)))
        const grad = ctx.createLinearGradient(face.va.x, face.va.y, face.vc.x, face.vc.y)
        grad.addColorStop(0, `rgba(245, 252, 255, ${lum.toFixed(2)})`)
        grad.addColorStop(1, `rgba(146, 206, 248, ${(lum * 0.48).toFixed(2)})`)
        ctx.fillStyle = grad
        ctx.fill()

        ctx.strokeStyle = frontFacing ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.22)'
        ctx.lineWidth = frontFacing ? 1.05 : 0.65
        ctx.stroke()
      }

      // 顶部顶点微星光
      const apex = projected[0]
      const spark = ctx.createRadialGradient(apex.x, apex.y, 0.5, apex.x, apex.y, 10)
      spark.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
      spark.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = spark
      ctx.beginPath()
      ctx.arc(apex.x, apex.y, 10, 0, Math.PI * 2)
      ctx.fill()

      if (!reduced) frame = requestAnimationFrame(render)
    }

    frame = requestAnimationFrame(render)
    return () => cancelAnimationFrame(frame)
  }, [progress, size])

  return (
    <div
      className="glass-3d-canvas-wrap"
      aria-hidden="true"
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        tiltRef.current = {
          x: ((e.clientX - rect.left) / rect.width - 0.5) * 2,
          y: ((e.clientY - rect.top) / rect.height - 0.5) * 2,
        }
      }}
      onPointerLeave={() => { tiltRef.current = { x: 0, y: 0 } }}
    >
      <canvas ref={canvasRef} style={{ width: size, height: size }} />
    </div>
  )
}

export function OrbitalClock3D({ size = 86 }: { size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = size * dpr
    canvas.height = size * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const cx = size / 2
    const cy = size * 0.48
    const r = size * 0.34
    let frame = 0
    const start = performance.now()

    const drawRing3D = (rx: number, ry: number, radius: number, color: string, width: number) => {
      ctx.beginPath()
      for (let i = 0; i <= 60; i++) {
        const a = (i / 60) * Math.PI * 2
        const [x, y, z] = rotate3D([Math.cos(a) * radius, Math.sin(a) * radius, 0], rx, ry)
        const persp = 3.2 / (3.2 - z * 0.025)
        const px = cx + x * persp
        const py = cy + y * persp
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.stroke()
    }

    const render = (now: number) => {
      const t = reduced ? 0.6 : (now - start) * 0.0006
      ctx.clearRect(0, 0, size, size)

      // 中心半透玻璃球核
      const core = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, 2, cx, cy, r * 0.56)
      core.addColorStop(0, 'rgba(255, 255, 255, 0.85)')
      core.addColorStop(0.5, 'rgba(168, 214, 248, 0.36)')
      core.addColorStop(1, 'rgba(92, 134, 174, 0.14)')
      ctx.fillStyle = core
      ctx.beginPath()
      ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)'
      ctx.lineWidth = 1
      ctx.stroke()

      // 三层 3D 陀螺轨道环
      drawRing3D(1.05, t, r * 1.15, 'rgba(255, 255, 255, 0.54)', 1.2)
      drawRing3D(0.52, -t * 0.75 + 0.8, r * 0.96, 'rgba(148, 214, 255, 0.66)', 1.4)
      drawRing3D(-0.78, t * 0.5 + 1.4, r * 0.78, 'rgba(255, 255, 255, 0.30)', 0.9)

      // 轨道光点卫星
      const [sx, sy] = rotate3D([Math.cos(t * 1.8) * r * 1.15, Math.sin(t * 1.8) * r * 1.15, 0], 1.05, t)
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(cx + sx, cy + sy, 2.6, 0, Math.PI * 2)
      ctx.fill()

      if (!reduced) frame = requestAnimationFrame(render)
    }

    frame = requestAnimationFrame(render)
    return () => cancelAnimationFrame(frame)
  }, [size])

  return (
    <div className="glass-3d-orbital" aria-hidden="true">
      <canvas ref={canvasRef} style={{ width: size, height: size }} />
    </div>
  )
}

export function FolioStack3D() {
  return (
    <div className="glass-3d-folio-stage" aria-hidden="true">
      <div className="glass-3d-folio-stack">
        <span className="folio-plate plate-back" />
        <span className="folio-plate plate-mid" />
        <span className="folio-plate plate-front">
          <i />
          <b />
        </span>
      </div>
      <div className="glass-3d-folio-reflection" />
    </div>
  )
}
