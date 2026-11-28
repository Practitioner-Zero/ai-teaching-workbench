// 本地 Canvas 清冷光学景深场景插画生成器：
// 1:1 对标三张参照图的冰川雾蓝 / 冷杉青岚 / 月影星灰清冷色调，剔除暖黄与棕褐浊色，绘制高通透冷调景深静物（共 18 张 1440×1920 WebP）。
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'file:///D:/AI study plan/projects/05-ai-teaching-workbench/.cache/playwright-cli/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs'

const outputDir = fileURLToPath(new URL('../../frontend/public/assets/glass/', import.meta.url))
await mkdir(outputDir, { recursive: true })

const THEMES = ['a', 'b', 'c']
const filterScenes = process.argv.slice(2)
const SCENES = filterScenes.length ? filterScenes : ['today', 'entry', 'calendar', 'statistics', 'agent', 'settings']

const html = String.raw`<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<body>
<canvas id="stage" width="1440" height="1920"></canvas>
<script>
const PALETTES = {
  a: {
    name: '冰川雾蓝',
    wall: ['#496b8e', '#6587a7', '#7494b0', '#3d5977'],
    topMist: ['rgba(182, 224, 255, 0.58)', 'rgba(182, 224, 255, 0)'],
    icePocket: ['rgba(116, 196, 255, 0.52)', 'rgba(116, 196, 255, 0)'],
    mintPocket: ['rgba(142, 232, 220, 0.44)', 'rgba(142, 232, 220, 0)'],
    lowerGlow: ['rgba(186, 214, 242, 0.36)', 'rgba(46, 72, 98, 0)'],
    beam: 'rgba(240, 250, 255, 0.16)',
    vignetteTop: 'rgba(24, 44, 66, 0.14)',
    vignetteBottom: 'rgba(20, 38, 58, 0.38)',
    windowSky: ['#b6deff', '#8ec4ed', '#95d6d2', '#cbe4f8'],
    windowShadow: 'rgba(16, 34, 54, 0.36)',
    windowCasing: 'rgba(238, 248, 255, 0.32)',
    mullionDark: 'rgba(38, 64, 90, 0.44)',
    mullionLight: 'rgba(248, 253, 255, 0.80)',
    bokeh: [
      'rgba(82, 168, 246, 0.54)',
      'rgba(136, 228, 214, 0.50)',
      'rgba(104, 148, 204, 0.50)',
      'rgba(214, 240, 255, 0.56)',
      'rgba(168, 206, 248, 0.48)',
    ],
    mountainFar: 'rgba(66, 104, 138, 0.46)',
    mountainNear: 'rgba(44, 78, 108, 0.54)',
    cloudTint: 'rgba(246, 252, 255, 0.72)',
    cardDeck: [
      ['#5e96c8', '#3c6791', '#d8f0ff'],
      ['#64b8b2', '#3d7c7e', '#dcfaf5'],
      ['#758ec4', '#4a6091', '#e4ecff'],
      ['#6baad6', '#43749c', '#e6f5ff'],
    ],
    glassFillTop: 'rgba(242, 250, 255, 0.38)',
    glassFillBottom: 'rgba(154, 198, 232, 0.14)',
    glassStroke: 'rgba(248, 253, 255, 0.68)',
    barTop: 'rgba(232, 247, 255, 0.78)',
    barBottom: 'rgba(126, 176, 216, 0.24)',
    barAccentTop: 'rgba(130, 212, 255, 0.92)',
    barAccentBottom: 'rgba(148, 236, 224, 0.34)',
    prismOuter: 'rgba(238, 249, 255, 0.62)',
    prismMid: 'rgba(134, 194, 238, 0.34)',
    prismCyan: 'rgba(116, 206, 255, 0.52)',
    prismMint: 'rgba(148, 238, 224, 0.48)',
    binders: [
      ['#6394bd', '#43698c'],
      ['#5fa8a8', '#3e767a'],
      ['#778bb8', '#50628c'],
    ],
    metalLight: '#f4fbff',
  },
  b: {
    name: '冷杉青岚',
    wall: ['#355d6c', '#4f7d8c', '#63909c', '#2a4b58'],
    topMist: ['rgba(172, 238, 232, 0.54)', 'rgba(172, 238, 232, 0)'],
    icePocket: ['rgba(108, 216, 224, 0.50)', 'rgba(108, 216, 224, 0)'],
    mintPocket: ['rgba(152, 242, 216, 0.44)', 'rgba(152, 242, 216, 0)'],
    lowerGlow: ['rgba(176, 224, 228, 0.34)', 'rgba(30, 62, 72, 0)'],
    beam: 'rgba(236, 255, 252, 0.16)',
    vignetteTop: 'rgba(16, 38, 46, 0.14)',
    vignetteBottom: 'rgba(14, 34, 42, 0.40)',
    windowSky: ['#b4f0ea', '#84cbd0', '#8cdcc6', '#ccf6f0'],
    windowShadow: 'rgba(12, 32, 40, 0.36)',
    windowCasing: 'rgba(234, 254, 250, 0.32)',
    mullionDark: 'rgba(26, 58, 68, 0.44)',
    mullionLight: 'rgba(246, 255, 253, 0.80)',
    bokeh: [
      'rgba(72, 192, 198, 0.54)',
      'rgba(132, 234, 208, 0.50)',
      'rgba(78, 152, 174, 0.50)',
      'rgba(212, 252, 246, 0.56)',
      'rgba(154, 222, 232, 0.48)',
    ],
    mountainFar: 'rgba(48, 96, 108, 0.46)',
    mountainNear: 'rgba(32, 72, 82, 0.56)',
    cloudTint: 'rgba(242, 255, 252, 0.72)',
    cardDeck: [
      ['#4ea4ad', '#326f78', '#d6faf8'],
      ['#5cb89e', '#387a6b', '#dcfcf0'],
      ['#5f92b0', '#3d637d', '#e0f2fc'],
      ['#58b0bd', '#377582', '#e2fcff'],
    ],
    glassFillTop: 'rgba(238, 255, 252, 0.38)',
    glassFillBottom: 'rgba(138, 204, 206, 0.14)',
    glassStroke: 'rgba(244, 255, 252, 0.68)',
    barTop: 'rgba(226, 253, 248, 0.78)',
    barBottom: 'rgba(112, 182, 188, 0.24)',
    barAccentTop: 'rgba(122, 232, 224, 0.92)',
    barAccentBottom: 'rgba(148, 240, 206, 0.34)',
    prismOuter: 'rgba(234, 255, 250, 0.62)',
    prismMid: 'rgba(122, 202, 206, 0.34)',
    prismCyan: 'rgba(108, 224, 226, 0.52)',
    prismMint: 'rgba(152, 244, 214, 0.48)',
    binders: [
      ['#4d959e', '#336870'],
      ['#58a490', '#397062'],
      ['#608ea6', '#3f6275'],
    ],
    metalLight: '#f0fffc',
  },
  c: {
    name: '月影星灰',
    wall: ['#48587d', '#64769d', '#7889ae', '#3a4769'],
    topMist: ['rgba(196, 214, 255, 0.56)', 'rgba(196, 214, 255, 0)'],
    icePocket: ['rgba(138, 178, 255, 0.50)', 'rgba(138, 178, 255, 0)'],
    mintPocket: ['rgba(156, 216, 246, 0.42)', 'rgba(156, 216, 246, 0)'],
    lowerGlow: ['rgba(198, 210, 244, 0.34)', 'rgba(42, 54, 82, 0)'],
    beam: 'rgba(244, 248, 255, 0.16)',
    vignetteTop: 'rgba(22, 30, 52, 0.15)',
    vignetteBottom: 'rgba(18, 26, 46, 0.40)',
    windowSky: ['#c4d8ff', '#9ab4ea', '#a4cbe8', '#dce8ff'],
    windowShadow: 'rgba(16, 24, 46, 0.38)',
    windowCasing: 'rgba(242, 246, 255, 0.32)',
    mullionDark: 'rgba(40, 52, 82, 0.44)',
    mullionLight: 'rgba(250, 252, 255, 0.80)',
    bokeh: [
      'rgba(116, 158, 246, 0.54)',
      'rgba(152, 208, 248, 0.50)',
      'rgba(132, 144, 208, 0.50)',
      'rgba(224, 234, 255, 0.56)',
      'rgba(178, 196, 248, 0.48)',
    ],
    mountainFar: 'rgba(66, 82, 122, 0.46)',
    mountainNear: 'rgba(46, 60, 96, 0.56)',
    cloudTint: 'rgba(248, 250, 255, 0.72)',
    cardDeck: [
      ['#6a84c2', '#465b91', '#e0ebff'],
      ['#6ca2c8', '#467094', '#dff2ff'],
      ['#8288c2', '#565c91', '#eaeaff'],
      ['#7298cf', '#496a9c', '#e6f0ff'],
    ],
    glassFillTop: 'rgba(244, 248, 255, 0.38)',
    glassFillBottom: 'rgba(164, 184, 228, 0.14)',
    glassStroke: 'rgba(250, 252, 255, 0.68)',
    barTop: 'rgba(236, 243, 255, 0.78)',
    barBottom: 'rgba(138, 160, 212, 0.24)',
    barAccentTop: 'rgba(152, 192, 255, 0.92)',
    barAccentBottom: 'rgba(164, 220, 248, 0.34)',
    prismOuter: 'rgba(242, 247, 255, 0.62)',
    prismMid: 'rgba(148, 174, 232, 0.34)',
    prismCyan: 'rgba(136, 184, 255, 0.52)',
    prismMint: 'rgba(164, 222, 252, 0.48)',
    binders: [
      ['#687fb5', '#475a88'],
      ['#6692b8', '#44688a'],
      ['#7d80b2', '#555884'],
    ],
    metalLight: '#f6f9ff',
  },
}

function makeRng(seedStart) {
  let seed = seedStart >>> 0
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function paintAtmosphere(ctx, w, h, p) {
  const wall = ctx.createLinearGradient(60, 0, w - 60, h)
  wall.addColorStop(0, p.wall[0])
  wall.addColorStop(0.38, p.wall[1])
  wall.addColorStop(0.72, p.wall[2])
  wall.addColorStop(1, p.wall[3])
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, w, h)

  const radial = (cx, cy, radius, stops) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
    g.addColorStop(0, stops[0])
    g.addColorStop(1, stops[1])
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }
  radial(w * 0.22, h * 0.12, w * 0.74, p.topMist)
  radial(w * 0.85, h * 0.30, w * 0.78, p.icePocket)
  radial(w * 0.16, h * 0.56, w * 0.70, p.mintPocket)
  radial(w * 0.80, h * 0.82, w * 0.76, p.lowerGlow)
  radial(w * 0.50, h * 0.42, w * 0.56, [p.beam, 'rgba(0,0,0,0)'])

  // 贯穿中下屏的清冷液态散景光斑，让长列表滚动时毛玻璃始终透出冷调冰晶层次
  ctx.save()
  ctx.filter = 'blur(46px)'
  ctx.fillStyle = p.icePocket[0]
  ctx.globalAlpha = 0.42
  ctx.beginPath()
  ctx.ellipse(w * 0.76, h * 0.68, 280, 180, -0.28, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = p.mintPocket[0]
  ctx.globalAlpha = 0.36
  ctx.beginPath()
  ctx.ellipse(w * 0.24, h * 0.76, 250, 160, 0.24, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function paintPostPolishAndGrain(ctx, w, h, p, seed) {
  const shade = ctx.createLinearGradient(0, 0, 0, h)
  shade.addColorStop(0, p.vignetteTop)
  shade.addColorStop(0.36, 'rgba(0,0,0,0)')
  shade.addColorStop(0.76, 'rgba(10, 22, 36, 0.06)')
  shade.addColorStop(1, p.vignetteBottom)
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, w, h)

  const img = ctx.getImageData(0, 0, w, h)
  const data = img.data
  let noise = (918273 + seed * 7919) >>> 0
  for (let i = 0; i < data.length; i += 4) {
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0
    const delta = ((noise >>> 28) & 5) - 2
    data[i] = Math.max(0, Math.min(255, data[i] + delta))
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + delta))
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + delta))
  }
  ctx.putImageData(img, 0, 0)
}

function paintGlacierAtrium(ctx, w, h, p, variant) {
  const rand = makeRng(variant === 'entry' ? 4109 : 1927)
  ctx.save()
  if (variant === 'entry') {
    ctx.translate(960, 490)
    ctx.rotate(0.14)
  } else {
    ctx.translate(945, 460)
    ctx.rotate(-0.14)
  }

  const winW = 640
  const winH = 1060
  const x0 = -winW / 2
  const y0 = -winH / 2

  ctx.save()
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 84
  ctx.shadowOffsetX = -18
  ctx.shadowOffsetY = 28
  roundRectPath(ctx, x0 - 20, y0 - 20, winW + 40, winH + 40, 32)
  ctx.fillStyle = p.windowCasing
  ctx.fill()
  ctx.restore()

  roundRectPath(ctx, x0, y0, winW, winH, 22)
  const sky = ctx.createLinearGradient(x0, y0, x0 + winW * 0.5, y0 + winH)
  sky.addColorStop(0, p.windowSky[0])
  sky.addColorStop(0.45, p.windowSky[1])
  sky.addColorStop(0.78, p.windowSky[2])
  sky.addColorStop(1, p.windowSky[3])
  ctx.fillStyle = sky
  ctx.fill()

  ctx.save()
  roundRectPath(ctx, x0, y0, winW, winH, 22)
  ctx.clip()

  // 晴空云絮
  ctx.filter = 'blur(16px)'
  for (let c = 0; c < 14; c++) {
    const cx = x0 + rand() * winW
    const cy = y0 + 70 + rand() * (winH * 0.42)
    ctx.fillStyle = p.cloudTint
    ctx.globalAlpha = 0.35 + rand() * 0.35
    ctx.beginPath()
    ctx.ellipse(cx, cy, 80 + rand() * 110, 24 + rand() * 34, -0.12 + rand() * 0.24, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.filter = 'none'

  // 远山冷雾剪影
  ctx.beginPath()
  ctx.moveTo(x0 - 20, y0 + winH)
  ctx.lineTo(x0 - 20, y0 + winH * 0.62)
  ctx.quadraticCurveTo(x0 + winW * 0.28, y0 + winH * 0.46, x0 + winW * 0.56, y0 + winH * 0.58)
  ctx.quadraticCurveTo(x0 + winW * 0.82, y0 + winH * 0.42, x0 + winW + 20, y0 + winH * 0.54)
  ctx.lineTo(x0 + winW + 20, y0 + winH)
  ctx.closePath()
  ctx.fillStyle = p.mountainFar
  ctx.fill()

  ctx.beginPath()
  ctx.moveTo(x0 - 20, y0 + winH)
  ctx.lineTo(x0 - 20, y0 + winH * 0.74)
  ctx.quadraticCurveTo(x0 + winW * 0.36, y0 + winH * 0.60, x0 + winW * 0.68, y0 + winH * 0.70)
  ctx.quadraticCurveTo(x0 + winW * 0.90, y0 + winH * 0.62, x0 + winW + 20, y0 + winH * 0.68)
  ctx.lineTo(x0 + winW + 20, y0 + winH)
  ctx.closePath()
  ctx.fillStyle = p.mountainNear
  ctx.fill()

  // 清冷冰晶散景光斑
  ctx.filter = 'blur(12px)'
  for (let n = 0; n < 160; n++) {
    const bx = x0 - 40 + rand() * (winW + 100)
    const by = y0 + winH * 0.24 + rand() * (winH * 0.74)
    const rx = 10 + rand() * 28
    const ry = rx * (0.68 + rand() * 0.32)
    ctx.beginPath()
    ctx.ellipse(bx, by, rx, ry, rand() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = p.bokeh[n % p.bokeh.length]
    ctx.fill()
  }
  ctx.filter = 'none'

  const paneSheen = ctx.createLinearGradient(x0, y0, x0 + winW, y0 + winH)
  paneSheen.addColorStop(0, 'rgba(255,255,255,0.34)')
  paneSheen.addColorStop(0.46, 'rgba(255,255,255,0.06)')
  paneSheen.addColorStop(1, 'rgba(210,240,255,0.18)')
  ctx.fillStyle = paneSheen
  ctx.fillRect(x0, y0, winW, winH)
  ctx.restore()

  // 现代极细银白建筑窗框
  const vBarX = x0 + winW * 0.48
  const hBar1Y = y0 + winH * 0.38
  const hBar2Y = y0 + winH * 0.72
  ctx.fillStyle = p.mullionDark
  ctx.fillRect(vBarX - 4.5, y0, 9, winH)
  ctx.fillRect(x0, hBar1Y - 4.5, winW, 9)
  ctx.fillRect(x0, hBar2Y - 4.5, winW, 9)

  ctx.fillStyle = p.mullionLight
  ctx.fillRect(vBarX + 4, y0, 2, winH)
  ctx.fillRect(x0, hBar1Y + 4, winW, 2)
  ctx.fillRect(x0, hBar2Y + 4, winW, 2)

  roundRectPath(ctx, x0, y0, winW, winH, 22)
  ctx.lineWidth = 2.4
  ctx.strokeStyle = p.glassStroke
  ctx.stroke()
  ctx.restore()

  // 悬浮冰晶折射圆环（增强中景灵动度）
  ctx.save()
  ctx.translate(420, 1180)
  ctx.rotate(-0.22)
  ctx.beginPath()
  ctx.ellipse(0, 0, 220, 150, 0, 0, Math.PI * 2)
  const ringGrad = ctx.createLinearGradient(-220, -150, 220, 150)
  ringGrad.addColorStop(0, p.prismOuter)
  ringGrad.addColorStop(0.5, p.prismCyan)
  ringGrad.addColorStop(1, 'rgba(255,255,255,0.04)')
  ctx.fillStyle = ringGrad
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = p.glassStroke
  ctx.stroke()
  ctx.restore()
}

function paintCalendarDeck(ctx, w, h, p) {
  const cards = [
    { cx: 660, cy: 485, rot: -0.24, w: 320, h: 455, colors: p.cardDeck[0] },
    { cx: 820, cy: 445, rot: -0.09, w: 332, h: 470, colors: p.cardDeck[1] },
    { cx: 975, cy: 445, rot: 0.07, w: 336, h: 472, colors: p.cardDeck[2] },
    { cx: 1120, cy: 492, rot: 0.22, w: 330, h: 460, colors: p.cardDeck[3] },
  ]

  cards.forEach((c, idx) => {
    ctx.save()
    ctx.translate(c.cx, c.cy)
    ctx.rotate(c.rot)
    const x0 = -c.w / 2
    const y0 = -c.h / 2

    ctx.save()
    ctx.shadowColor = p.windowShadow
    ctx.shadowBlur = 50
    ctx.shadowOffsetX = -10
    ctx.shadowOffsetY = 22
    roundRectPath(ctx, x0, y0, c.w, c.h, 30)
    const grad = ctx.createLinearGradient(x0, y0, x0 + c.w, y0 + c.h)
    grad.addColorStop(0, c.colors[0])
    grad.addColorStop(1, c.colors[1])
    ctx.fillStyle = grad
    ctx.fill()
    ctx.restore()

    ctx.save()
    roundRectPath(ctx, x0, y0, c.w, c.h, 30)
    ctx.clip()
    const orb = ctx.createRadialGradient(x0 + c.w * 0.72, y0 + c.h * 0.26, 12, x0 + c.w * 0.72, y0 + c.h * 0.26, c.w * 0.78)
    orb.addColorStop(0, c.colors[2])
    orb.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.globalAlpha = 0.50
    ctx.fillStyle = orb
    ctx.fillRect(x0, y0, c.w, c.h)
    ctx.globalAlpha = 1

    // 卡片内清冷极光山脊与玻璃胶囊条
    ctx.beginPath()
    ctx.moveTo(x0, y0 + c.h * 0.56)
    ctx.quadraticCurveTo(x0 + c.w * 0.42, y0 + c.h * 0.38, x0 + c.w, y0 + c.h * 0.52)
    ctx.lineTo(x0 + c.w, y0 + c.h)
    ctx.lineTo(x0, y0 + c.h)
    ctx.closePath()
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    ctx.fill()

    for (let r = 0; r < 3; r++) {
      const ry = y0 + c.h - 192 + r * 52
      roundRectPath(ctx, x0 + 26, ry, c.w - 52, 38, 14)
      ctx.fillStyle = 'rgba(255,255,255,0.18)'
      ctx.fill()
      roundRectPath(ctx, x0 + 40, ry + 14, (c.w - 110) * (r === 1 ? 0.62 : 0.82), 8, 4)
      ctx.fillStyle = 'rgba(255,255,255,0.52)'
      ctx.fill()
    }
    ctx.restore()

    roundRectPath(ctx, x0, y0, c.w, c.h, 30)
    ctx.lineWidth = idx === 3 ? 3.2 : 2.4
    ctx.strokeStyle = 'rgba(255,255,255,0.78)'
    ctx.stroke()
    ctx.restore()
  })
}

function paintStatisticsPrisms(ctx, w, h, p) {
  ctx.save()
  ctx.translate(975, 465)
  ctx.rotate(-0.15)

  const plateW = 580
  const plateH = 720
  const x0 = -plateW / 2
  const y0 = -plateH / 2

  ctx.save()
  const halo = ctx.createRadialGradient(40, -40, 20, 40, -40, 390)
  halo.addColorStop(0, p.prismCyan)
  halo.addColorStop(0.55, p.prismMint)
  halo.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = halo
  ctx.fillRect(-520, -520, 1040, 1040)
  ctx.restore()

  ctx.save()
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 64
  ctx.shadowOffsetX = -16
  ctx.shadowOffsetY = 28
  roundRectPath(ctx, x0, y0, plateW, plateH, 38)
  const glass = ctx.createLinearGradient(x0, y0, x0 + plateW, y0 + plateH)
  glass.addColorStop(0, p.glassFillTop)
  glass.addColorStop(1, p.glassFillBottom)
  ctx.fillStyle = glass
  ctx.fill()
  ctx.restore()

  roundRectPath(ctx, x0, y0, plateW, plateH, 38)
  ctx.lineWidth = 2.6
  ctx.strokeStyle = p.glassStroke
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(x0 + 150, y0 + 160, 74, 0, Math.PI * 2)
  ctx.lineWidth = 14
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x0 + 150, y0 + 160, 74, -Math.PI * 0.5, Math.PI * 0.85)
  ctx.lineWidth = 14
  ctx.lineCap = 'round'
  ctx.strokeStyle = p.barAccentTop
  ctx.stroke()

  const heights = [156, 244, 352, 302, 442]
  const barW = 64
  const gap = 24
  const baseLine = y0 + plateH - 76
  heights.forEach((bh, idx) => {
    const bx = x0 + 88 + idx * (barW + gap)
    const by = baseLine - bh
    const isPeak = idx === 4 || idx === 2
    ctx.save()
    ctx.shadowColor = 'rgba(14, 30, 48, 0.24)'
    ctx.shadowBlur = 22
    ctx.shadowOffsetY = 10
    roundRectPath(ctx, bx, by, barW, bh, 20)
    const bg = ctx.createLinearGradient(bx, by, bx, baseLine)
    bg.addColorStop(0, isPeak ? p.barAccentTop : p.barTop)
    bg.addColorStop(1, isPeak ? p.barAccentBottom : p.barBottom)
    ctx.fillStyle = bg
    ctx.fill()
    ctx.restore()

    roundRectPath(ctx, bx, by, barW, bh, 20)
    ctx.lineWidth = 2.2
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()
  })
  ctx.restore()
}

function paintAgentPrism(ctx, w, h, p) {
  ctx.save()
  const caustic = ctx.createRadialGradient(880, 420, 20, 880, 420, 560)
  caustic.addColorStop(0, p.prismCyan)
  caustic.addColorStop(0.50, p.prismMint)
  caustic.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = caustic
  ctx.fillRect(0, 0, w, h)
  ctx.restore()

  const drawLens = (cx, cy, rx, ry, rot, alpha) => {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.globalAlpha = alpha
    ctx.shadowColor = p.windowShadow
    ctx.shadowBlur = 52
    ctx.shadowOffsetY = 20
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    const grad = ctx.createLinearGradient(-rx, -ry, rx, ry)
    grad.addColorStop(0, p.prismOuter)
    grad.addColorStop(0.45, p.prismCyan)
    grad.addColorStop(0.82, p.prismMint)
    grad.addColorStop(1, p.prismMid)
    ctx.fillStyle = grad
    ctx.fill()
    ctx.lineWidth = 2.6
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()
    ctx.restore()
  }

  drawLens(1050, 520, 235, 168, 0.46, 0.56)
  drawLens(860, 450, 255, 182, -0.32, 0.72)
  drawLens(980, 345, 220, 265, 0.14, 0.86)
}

function paintSettingsBinders(ctx, w, h, p) {
  ctx.save()
  ctx.translate(990, 490)
  ctx.rotate(-0.16)

  const spineW = 142
  const spineH = 700
  const gap = 26

  p.binders.forEach((colors, idx) => {
    const bx = -235 + idx * (spineW + gap)
    const by = -spineH / 2 + idx * 28

    ctx.save()
    ctx.shadowColor = p.windowShadow
    ctx.shadowBlur = 48
    ctx.shadowOffsetX = -12
    ctx.shadowOffsetY = 22
    roundRectPath(ctx, bx, by, spineW, spineH, 28)
    const bg = ctx.createLinearGradient(bx, by, bx + spineW, by + spineH)
    bg.addColorStop(0, colors[0])
    bg.addColorStop(1, colors[1])
    ctx.fillStyle = bg
    ctx.fill()
    ctx.restore()

    roundRectPath(ctx, bx, by, spineW, spineH, 28)
    const sheen = ctx.createLinearGradient(bx, by, bx + spineW, by)
    sheen.addColorStop(0, 'rgba(255,255,255,0.34)')
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.06)')
    sheen.addColorStop(1, 'rgba(0,0,0,0.08)')
    ctx.fillStyle = sheen
    ctx.fill()
    ctx.lineWidth = 2.4
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()

    roundRectPath(ctx, bx + 24, by + 68, spineW - 48, 168, 16)
    ctx.fillStyle = 'rgba(244,251,255,0.48)'
    ctx.fill()
    for (let line = 0; line < 3; line++) {
      ctx.fillStyle = 'rgba(28, 52, 76, 0.30)'
      roundRectPath(ctx, bx + 40, by + 106 + line * 30, spineW - 80, 4, 2)
      ctx.fill()
    }

    const gx = bx + spineW / 2
    const gy = by + spineH - 76
    ctx.beginPath()
    ctx.arc(gx, gy, 20, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(18, 34, 52, 0.24)'
    ctx.fill()
    ctx.lineWidth = 3.5
    ctx.strokeStyle = p.metalLight
    ctx.stroke()
  })
  ctx.restore()
}

window.renderGlassScene = (themeKey, sceneKey) => {
  const canvas = document.getElementById('stage')
  const ctx = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  const p = PALETTES[themeKey] || PALETTES.a
  ctx.clearRect(0, 0, w, h)

  const seed = (themeKey.charCodeAt(0) * 31) + sceneKey.length * 17
  paintAtmosphere(ctx, w, h, p)

  if (sceneKey === 'today') paintGlacierAtrium(ctx, w, h, p, 'today')
  else if (sceneKey === 'entry') paintGlacierAtrium(ctx, w, h, p, 'entry')
  else if (sceneKey === 'calendar') paintCalendarDeck(ctx, w, h, p)
  else if (sceneKey === 'statistics') paintStatisticsPrisms(ctx, w, h, p)
  else if (sceneKey === 'agent') paintAgentPrism(ctx, w, h, p)
  else if (sceneKey === 'settings') paintSettingsBinders(ctx, w, h, p)

  paintPostPolishAndGrain(ctx, w, h, p, seed)
  return canvas.toDataURL('image/webp', 0.91)
}
</script>
</body>
</html>`

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 1920 } })
await page.setContent(html, { waitUntil: 'load' })

for (const theme of THEMES) {
  for (const scene of SCENES) {
    const dataUrl = await page.evaluate(([t, s]) => window.renderGlassScene(t, s), [theme, scene])
    const base64 = dataUrl.replace(/^data:image\/webp;base64,/, '')
    const buffer = Buffer.from(base64, 'base64')
    const fileName = `${theme}-${scene}.webp`
    await writeFile(join(outputDir, fileName), buffer)
    if (theme === 'a') {
      await writeFile(join(outputDir, `${scene}.webp`), buffer)
    }
    console.log(`generated ${fileName} (${Math.round(buffer.byteLength / 1024)} KB)`)
  }
}

await browser.close()
