// 本地 Canvas 原创景深毛玻璃场景插画生成器：
// 参照柔雾蓝灰 / 海松 / 暖檀三套光学色场，绘制贯穿全屏的柔焦冷暖散景与立体磨砂静物（共 18 张 1440×1920 WebP）。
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
    name: '蓝灰',
    wall: ['#4f6d87', '#6c879d', '#6f818f', '#3d5568'],
    topMist: ['rgba(182, 214, 238, 0.52)', 'rgba(182, 214, 238, 0)'],
    warmPocket: ['rgba(236, 202, 172, 0.56)', 'rgba(226, 186, 156, 0)'],
    sagePocket: ['rgba(146, 194, 188, 0.44)', 'rgba(146, 194, 188, 0)'],
    lowerGlow: ['rgba(188, 176, 168, 0.34)', 'rgba(54, 76, 94, 0)'],
    beam: 'rgba(244, 250, 255, 0.12)',
    vignetteTop: 'rgba(34, 52, 68, 0.18)',
    vignetteBottom: 'rgba(28, 44, 58, 0.42)',
    windowSky: ['#b8d8ee', '#9dc2d8', '#a9bcac', '#dfc3a4'],
    windowShadow: 'rgba(22, 38, 52, 0.38)',
    windowCasing: 'rgba(240, 248, 255, 0.28)',
    mullionDark: 'rgba(46, 68, 84, 0.48)',
    mullionLight: 'rgba(255, 250, 244, 0.72)',
    bokeh: ['rgba(94, 134, 122, 0.54)', 'rgba(176, 204, 188, 0.52)', 'rgba(112, 152, 168, 0.50)', 'rgba(236, 204, 162, 0.52)', 'rgba(218, 234, 242, 0.48)'],
    stem: 'rgba(48, 76, 78, 0.46)',
    stemAccent: 'rgba(248, 228, 198, 0.46)',
    plantStyle: 'reeds',
    cardDeck: [
      ['#7ea6bf', '#53738a', '#dcecf6'],
      ['#8db6ad', '#587d78', '#e5f5f0'],
      ['#c9ab94', '#856c62', '#faeee4'],
      ['#90adc7', '#5a7590', '#eef7fc'],
    ],
    glassFillTop: 'rgba(244, 251, 255, 0.34)',
    glassFillBottom: 'rgba(172, 202, 220, 0.12)',
    glassStroke: 'rgba(250, 253, 255, 0.62)',
    glassInner: 'rgba(255, 255, 255, 0.28)',
    barTop: 'rgba(236, 248, 255, 0.72)',
    barBottom: 'rgba(148, 182, 204, 0.24)',
    barAccentTop: 'rgba(252, 234, 208, 0.86)',
    barAccentBottom: 'rgba(196, 214, 226, 0.30)',
    prismOuter: 'rgba(238, 249, 255, 0.56)',
    prismMid: 'rgba(164, 204, 226, 0.32)',
    prismWarm: 'rgba(244, 208, 182, 0.46)',
    prismCool: 'rgba(182, 224, 246, 0.48)',
    binders: [
      ['#7296b0', '#4f6e86'],
      ['#6fa09c', '#4d7674'],
      ['#9c949e', '#6c6672'],
    ],
    metalLight: '#f4fbff',
  },
  b: {
    name: '海松',
    wall: ['#38625a', '#578278', '#5f7d73', '#2c4c45'],
    topMist: ['rgba(176, 228, 210, 0.48)', 'rgba(176, 228, 210, 0)'],
    warmPocket: ['rgba(226, 224, 176, 0.48)', 'rgba(226, 224, 176, 0)'],
    sagePocket: ['rgba(132, 202, 182, 0.44)', 'rgba(132, 202, 182, 0)'],
    lowerGlow: ['rgba(172, 196, 178, 0.30)', 'rgba(36, 66, 60, 0)'],
    beam: 'rgba(236, 255, 246, 0.12)',
    vignetteTop: 'rgba(20, 44, 39, 0.18)',
    vignetteBottom: 'rgba(18, 38, 34, 0.44)',
    windowSky: ['#bce6d8', '#99c9ba', '#9cb896', '#d4d0a6'],
    windowShadow: 'rgba(14, 34, 30, 0.38)',
    windowCasing: 'rgba(232, 252, 244, 0.28)',
    mullionDark: 'rgba(30, 60, 54, 0.48)',
    mullionLight: 'rgba(246, 255, 242, 0.72)',
    bokeh: ['rgba(54, 108, 88, 0.56)', 'rgba(132, 186, 156, 0.52)', 'rgba(84, 142, 124, 0.52)', 'rgba(216, 226, 168, 0.48)', 'rgba(196, 236, 218, 0.48)'],
    stem: 'rgba(28, 66, 54, 0.48)',
    stemAccent: 'rgba(234, 248, 212, 0.46)',
    plantStyle: 'bamboo',
    cardDeck: [
      ['#699f92', '#447066', '#def7ef'],
      ['#85ad8c', '#567a5e', '#ebf7ec'],
      ['#bdb88e', '#7d7958', '#faf7e4'],
      ['#72a69d', '#49746d', '#e4f8f4'],
    ],
    glassFillTop: 'rgba(236, 255, 246, 0.34)',
    glassFillBottom: 'rgba(142, 198, 180, 0.12)',
    glassStroke: 'rgba(242, 255, 249, 0.62)',
    glassInner: 'rgba(255, 255, 255, 0.28)',
    barTop: 'rgba(226, 252, 240, 0.72)',
    barBottom: 'rgba(122, 182, 164, 0.24)',
    barAccentTop: 'rgba(242, 248, 206, 0.86)',
    barAccentBottom: 'rgba(174, 222, 200, 0.30)',
    prismOuter: 'rgba(232, 254, 244, 0.56)',
    prismMid: 'rgba(142, 206, 184, 0.32)',
    prismWarm: 'rgba(232, 240, 188, 0.44)',
    prismCool: 'rgba(168, 236, 212, 0.48)',
    binders: [
      ['#588f83', '#3b665d'],
      ['#6e997e', '#4b7059'],
      ['#859987', '#5d7060'],
    ],
    metalLight: '#f0fff8',
  },
  c: {
    name: '暖檀',
    wall: ['#6b534b', '#8b7064', '#866e66', '#4d3a35'],
    topMist: ['rgba(242, 216, 192, 0.46)', 'rgba(242, 216, 192, 0)'],
    warmPocket: ['rgba(252, 214, 172, 0.56)', 'rgba(252, 214, 172, 0)'],
    sagePocket: ['rgba(204, 178, 158, 0.42)', 'rgba(204, 178, 158, 0)'],
    lowerGlow: ['rgba(218, 184, 158, 0.32)', 'rgba(68, 50, 46, 0)'],
    beam: 'rgba(255, 244, 230, 0.13)',
    vignetteTop: 'rgba(42, 30, 27, 0.18)',
    vignetteBottom: 'rgba(38, 26, 23, 0.44)',
    windowSky: ['#eed7c2', '#d7baa3', '#c6aa8c', '#e6c298'],
    windowShadow: 'rgba(32, 20, 17, 0.38)',
    windowCasing: 'rgba(255, 242, 228, 0.28)',
    mullionDark: 'rgba(68, 48, 42, 0.48)',
    mullionLight: 'rgba(255, 248, 236, 0.74)',
    bokeh: ['rgba(128, 94, 72, 0.54)', 'rgba(196, 158, 118, 0.52)', 'rgba(156, 118, 92, 0.52)', 'rgba(244, 206, 156, 0.52)', 'rgba(232, 206, 182, 0.48)'],
    stem: 'rgba(86, 60, 46, 0.48)',
    stemAccent: 'rgba(255, 232, 196, 0.48)',
    plantStyle: 'pampas',
    cardDeck: [
      ['#a88778', '#75594e', '#faeee6'],
      ['#ba9876', '#82654a', '#fdf2e4'],
      ['#9d8c8a', '#6d5e5d', '#f5eded'],
      ['#b58d79', '#7d5c4c', '#fcede4'],
    ],
    glassFillTop: 'rgba(255, 244, 232, 0.34)',
    glassFillBottom: 'rgba(204, 168, 144, 0.12)',
    glassStroke: 'rgba(255, 248, 238, 0.62)',
    glassInner: 'rgba(255, 252, 248, 0.28)',
    barTop: 'rgba(255, 238, 218, 0.74)',
    barBottom: 'rgba(194, 154, 128, 0.24)',
    barAccentTop: 'rgba(255, 244, 214, 0.88)',
    barAccentBottom: 'rgba(226, 184, 144, 0.32)',
    prismOuter: 'rgba(255, 242, 226, 0.56)',
    prismMid: 'rgba(214, 172, 144, 0.32)',
    prismWarm: 'rgba(252, 208, 160, 0.46)',
    prismCool: 'rgba(242, 222, 200, 0.48)',
    binders: [
      ['#98766c', '#6c5048'],
      ['#a6846c', '#765b47'],
      ['#8f7b75', '#655450'],
    ],
    metalLight: '#fff8f0',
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
  const wall = ctx.createLinearGradient(80, 0, w - 80, h)
  wall.addColorStop(0, p.wall[0])
  wall.addColorStop(0.36, p.wall[1])
  wall.addColorStop(0.70, p.wall[2])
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
  // 贯穿上中下三段的柔焦色场，确保整页毛玻璃卡片滚动时都有冷暖光学折射
  radial(w * 0.24, h * 0.14, w * 0.72, p.topMist)
  radial(w * 0.84, h * 0.34, w * 0.76, p.warmPocket)
  radial(w * 0.18, h * 0.58, w * 0.68, p.sagePocket)
  radial(w * 0.78, h * 0.80, w * 0.74, p.lowerGlow)
  radial(w * 0.52, h * 0.44, w * 0.54, [p.beam, 'rgba(0,0,0,0)'])

  // 底部远景柔焦玻璃光斑（让下半屏卡片也透出微光层次）
  ctx.save()
  ctx.filter = 'blur(42px)'
  ctx.fillStyle = p.warmPocket[0]
  ctx.globalAlpha = 0.36
  ctx.beginPath()
  ctx.ellipse(w * 0.74, h * 0.72, 260, 170, -0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = p.topMist[0]
  ctx.globalAlpha = 0.32
  ctx.beginPath()
  ctx.ellipse(w * 0.26, h * 0.78, 240, 150, 0.25, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function paintPostPolishAndGrain(ctx, w, h, p, seed) {
  const shade = ctx.createLinearGradient(0, 0, 0, h)
  shade.addColorStop(0, p.vignetteTop)
  shade.addColorStop(0.35, 'rgba(0,0,0,0)')
  shade.addColorStop(0.75, 'rgba(0,0,0,0.08)')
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

function paintBotanicalWindow(ctx, w, h, p, variant) {
  const rand = makeRng(variant === 'entry' ? 4109 : 1927)
  ctx.save()
  if (variant === 'entry') {
    ctx.translate(980, 500)
    ctx.rotate(0.16)
  } else {
    ctx.translate(960, 470)
    ctx.rotate(-0.15)
  }

  const winW = 620
  const winH = 1040
  const x0 = -winW / 2
  const y0 = -winH / 2

  ctx.save()
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 78
  ctx.shadowOffsetX = -20
  ctx.shadowOffsetY = 30
  roundRectPath(ctx, x0 - 20, y0 - 20, winW + 40, winH + 40, 28)
  ctx.fillStyle = p.windowCasing
  ctx.fill()
  ctx.restore()

  roundRectPath(ctx, x0, y0, winW, winH, 18)
  const sky = ctx.createLinearGradient(x0, y0, x0 + winW * 0.55, y0 + winH)
  sky.addColorStop(0, p.windowSky[0])
  sky.addColorStop(0.46, p.windowSky[1])
  sky.addColorStop(0.76, p.windowSky[2])
  sky.addColorStop(1, p.windowSky[3])
  ctx.fillStyle = sky
  ctx.fill()

  ctx.save()
  roundRectPath(ctx, x0, y0, winW, winH, 18)
  ctx.clip()

  // 晨光散景光轮
  ctx.filter = 'blur(14px)'
  for (let n = 0; n < 210; n++) {
    const bx = x0 - 60 + rand() * (winW + 140)
    const by = y0 + winH * 0.34 + rand() * (winH * 0.66)
    const rx = 12 + rand() * (22 + (by - y0) * 0.048)
    const ry = rx * (0.62 + rand() * 0.36)
    ctx.beginPath()
    ctx.ellipse(bx, by, rx, ry, rand() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = p.bokeh[n % p.bokeh.length]
    ctx.fill()
  }
  ctx.filter = 'none'

  // 窗后柔焦植物剪影
  ctx.filter = 'blur(1.2px)'
  if (p.plantStyle === 'reeds') {
    for (let i = 0; i < 34; i++) {
      const baseX = x0 + winW * (0.34 + rand() * 0.62)
      const baseY = y0 + winH + 24
      const tipX = baseX - 95 - rand() * 230
      const tipY = y0 + winH * (0.36 + rand() * 0.40)
      ctx.lineWidth = 1.7 + rand() * 2.0
      ctx.strokeStyle = i % 3 === 0 ? p.stemAccent : p.stem
      ctx.beginPath()
      ctx.moveTo(baseX, baseY)
      ctx.quadraticCurveTo(baseX - 34, (baseY + tipY) * 0.5, tipX, tipY)
      ctx.stroke()
    }
  } else if (p.plantStyle === 'bamboo') {
    for (let s = 0; s < 7; s++) {
      const sx = x0 + winW * (0.30 + s * 0.11)
      const sy = y0 + winH + 22
      const tx = sx - 76 - rand() * 96
      const ty = y0 + winH * (0.30 + rand() * 0.28)
      ctx.lineWidth = 2.8
      ctx.strokeStyle = p.stem
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.quadraticCurveTo(sx - 24, (sy + ty) * 0.52, tx, ty)
      ctx.stroke()
      for (let leaf = 0; leaf < 9; leaf++) {
        const t = 0.22 + (leaf / 9) * 0.74
        const lx = sx + (tx - sx) * t + (rand() - 0.5) * 30
        const ly = sy + (ty - sy) * t
        const angle = -2.4 + rand() * 1.3
        const len = 38 + rand() * 46
        ctx.save()
        ctx.translate(lx, ly)
        ctx.rotate(angle)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(len * 0.45, -7.5, len, 0)
        ctx.quadraticCurveTo(len * 0.45, 7.5, 0, 0)
        ctx.fillStyle = leaf % 3 === 0 ? p.stemAccent : p.stem
        ctx.fill()
        ctx.restore()
      }
    }
  } else {
    for (let i = 0; i < 18; i++) {
      const sx = x0 + winW * (0.32 + rand() * 0.60)
      const sy = y0 + winH + 24
      const tx = sx - 80 - rand() * 175
      const ty = y0 + winH * (0.36 + rand() * 0.36)
      ctx.lineWidth = 2.2
      ctx.strokeStyle = p.stem
      ctx.beginPath()
      ctx.moveTo(sx, baseYFallback(sy))
      ctx.quadraticCurveTo(sx - 20, (sy + ty) * 0.54, tx, ty)
      ctx.stroke()
      for (let wisp = 0; wisp < 10; wisp++) {
        const u = wisp / 10
        const px = tx + (sx - tx) * (u * 0.28)
        const py = ty + (sy - ty) * (u * 0.28)
        ctx.lineWidth = 1.5
        ctx.strokeStyle = wisp % 2 === 0 ? p.stemAccent : p.stem
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.quadraticCurveTo(px - 24 - rand() * 20, py - 18, px - 38 - rand() * 30, py - 8 + rand() * 18)
        ctx.stroke()
      }
    }
  }
  ctx.filter = 'none'

  const paneSheen = ctx.createLinearGradient(x0, y0, x0 + winW, y0 + winH)
  paneSheen.addColorStop(0, 'rgba(255,255,255,0.28)')
  paneSheen.addColorStop(0.45, 'rgba(255,255,255,0.05)')
  paneSheen.addColorStop(1, 'rgba(255,255,255,0.16)')
  ctx.fillStyle = paneSheen
  ctx.fillRect(x0, y0, winW, winH)
  ctx.restore()

  const vBarX = x0 + winW * 0.48
  const hBar1Y = y0 + winH * 0.36
  const hBar2Y = y0 + winH * 0.70
  ctx.fillStyle = p.mullionDark
  ctx.fillRect(vBarX - 6, y0, 12, winH)
  ctx.fillRect(x0, hBar1Y - 5.5, winW, 11)
  ctx.fillRect(x0, hBar2Y - 5.5, winW, 11)

  ctx.fillStyle = p.mullionLight
  ctx.fillRect(vBarX + 5, y0, 2.5, winH)
  ctx.fillRect(x0, hBar1Y + 5, winW, 2.5)
  ctx.fillRect(x0, hBar2Y + 5, winW, 2.5)

  roundRectPath(ctx, x0, y0, winW, winH, 18)
  ctx.lineWidth = 2.5
  ctx.strokeStyle = p.glassStroke
  ctx.stroke()
  ctx.restore()

  // 斜向柔光束穿过中景玻璃卡后方
  ctx.save()
  ctx.fillStyle = p.beam
  ctx.beginPath()
  ctx.moveTo(w * 0.54, h * 0.10)
  ctx.lineTo(w, h * 0.22)
  ctx.lineTo(w, h * 0.82)
  ctx.lineTo(w * 0.04, h * 0.66)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function baseYFallback(v) { return v }

// 参照图 2 风格：扇形层叠景深日程卡组（置于中上偏右，使日历控件与卡片边缘折射出丰富层次）
function paintCalendarDeck(ctx, w, h, p) {
  const cards = [
    { cx: 690, cy: 490, rot: -0.24, w: 320, h: 450, colors: p.cardDeck[0] },
    { cx: 835, cy: 455, rot: -0.09, w: 330, h: 465, colors: p.cardDeck[1] },
    { cx: 985, cy: 450, rot: 0.07, w: 335, h: 470, colors: p.cardDeck[2] },
    { cx: 1120, cy: 495, rot: 0.22, w: 330, h: 460, colors: p.cardDeck[3] },
  ]

  cards.forEach((c, idx) => {
    ctx.save()
    ctx.translate(c.cx, c.cy)
    ctx.rotate(c.rot)
    const x0 = -c.w / 2
    const y0 = -c.h / 2

    ctx.save()
    ctx.shadowColor = p.windowShadow
    ctx.shadowBlur = 48
    ctx.shadowOffsetX = -10
    ctx.shadowOffsetY = 22
    roundRectPath(ctx, x0, y0, c.w, c.h, 30)
    const grad = ctx.createLinearGradient(x0, y0, x0 + c.w, y0 + c.h)
    grad.addColorStop(0, c.colors[0])
    grad.addColorStop(1, c.colors[1])
    ctx.fillStyle = grad
    ctx.fill()
    ctx.restore()

    // 卡片内部柔焦晨昏光晕与课表纹理
    ctx.save()
    roundRectPath(ctx, x0, y0, c.w, c.h, 30)
    ctx.clip()
    const orb = ctx.createRadialGradient(x0 + c.w * 0.72, y0 + c.h * 0.28, 12, x0 + c.w * 0.72, y0 + c.h * 0.28, c.w * 0.75)
    orb.addColorStop(0, c.colors[2])
    orb.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.globalAlpha = 0.42
    ctx.fillStyle = orb
    ctx.fillRect(x0, y0, c.w, c.h)
    ctx.globalAlpha = 1

    // 精致玻璃内胶囊条纹
    for (let r = 0; r < 3; r++) {
      const ry = y0 + c.h - 195 + r * 52
      roundRectPath(ctx, x0 + 26, ry, c.w - 52, 38, 14)
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      ctx.fill()
      roundRectPath(ctx, x0 + 40, ry + 14, (c.w - 110) * (r === 1 ? 0.62 : 0.82), 8, 4)
      ctx.fillStyle = 'rgba(255,255,255,0.44)'
      ctx.fill()
    }
    ctx.restore()

    // 参照图 2 标志性纯白亮边卡片描边
    roundRectPath(ctx, x0, y0, c.w, c.h, 30)
    ctx.lineWidth = idx === 3 ? 3.2 : 2.4
    ctx.strokeStyle = 'rgba(255,255,255,0.68)'
    ctx.stroke()
    ctx.restore()
  })
}

function paintStatisticsPrisms(ctx, w, h, p) {
  ctx.save()
  ctx.translate(980, 470)
  ctx.rotate(-0.16)

  const plateW = 580
  const plateH = 720
  const x0 = -plateW / 2
  const y0 = -plateH / 2

  // 背后发光柔和光环
  ctx.save()
  const halo = ctx.createRadialGradient(40, -40, 20, 40, -40, 380)
  halo.addColorStop(0, p.prismWarm)
  halo.addColorStop(0.55, p.prismCool)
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

  // 精密刻度与立体圆环
  ctx.beginPath()
  ctx.arc(x0 + 150, y0 + 160, 74, 0, Math.PI * 2)
  ctx.lineWidth = 14
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x0 + 150, y0 + 160, 74, -Math.PI * 0.5, Math.PI * 0.85)
  ctx.lineWidth = 14
  ctx.lineCap = 'round'
  ctx.strokeStyle = p.barAccentTop
  ctx.stroke()

  const heights = [156, 240, 348, 298, 438]
  const barW = 64
  const gap = 24
  const baseLine = y0 + plateH - 76
  heights.forEach((bh, idx) => {
    const bx = x0 + 88 + idx * (barW + gap)
    const by = baseLine - bh
    const isPeak = idx === 4 || idx === 2
    ctx.save()
    ctx.shadowColor = 'rgba(20, 35, 48, 0.22)'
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
  const caustic = ctx.createRadialGradient(960, 440, 20, 960, 440, 520)
  caustic.addColorStop(0, p.prismWarm)
  caustic.addColorStop(0.48, p.prismCool)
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
    ctx.shadowBlur = 50
    ctx.shadowOffsetY = 20
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    const grad = ctx.createLinearGradient(-rx, -ry, rx, ry)
    grad.addColorStop(0, p.prismOuter)
    grad.addColorStop(0.45, p.prismCool)
    grad.addColorStop(0.82, p.prismWarm)
    grad.addColorStop(1, p.prismMid)
    ctx.fillStyle = grad
    ctx.fill()
    ctx.lineWidth = 2.6
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()
    ctx.restore()
  }

  drawLens(1060, 530, 230, 165, 0.48, 0.52)
  drawLens(880, 460, 250, 180, -0.32, 0.68)
  drawLens(990, 360, 215, 260, 0.14, 0.84)
}

function paintSettingsBinders(ctx, w, h, p) {
  ctx.save()
  ctx.translate(995, 495)
  ctx.rotate(-0.17)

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
    sheen.addColorStop(0, 'rgba(255,255,255,0.28)')
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.05)')
    sheen.addColorStop(1, 'rgba(0,0,0,0.10)')
    ctx.fillStyle = sheen
    ctx.fill()
    ctx.lineWidth = 2.4
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()

    roundRectPath(ctx, bx + 24, by + 68, spineW - 48, 168, 16)
    ctx.fillStyle = 'rgba(255,255,255,0.42)'
    ctx.fill()
    for (let line = 0; line < 3; line++) {
      ctx.fillStyle = 'rgba(35, 55, 70, 0.28)'
      roundRectPath(ctx, bx + 40, by + 106 + line * 30, spineW - 80, 4, 2)
      ctx.fill()
    }

    const gx = bx + spineW / 2
    const gy = by + spineH - 76
    ctx.beginPath()
    ctx.arc(gx, gy, 20, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(20, 32, 42, 0.24)'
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

  if (sceneKey === 'today') paintBotanicalWindow(ctx, w, h, p, 'today')
  else if (sceneKey === 'entry') paintBotanicalWindow(ctx, w, h, p, 'entry')
  else if (sceneKey === 'calendar') paintCalendarDeck(ctx, w, h, p)
  else if (sceneKey === 'statistics') paintStatisticsPrisms(ctx, w, h, p)
  else if (sceneKey === 'agent') paintAgentPrism(ctx, w, h, p)
  else if (sceneKey === 'settings') paintSettingsBinders(ctx, w, h, p)

  paintPostPolishAndGrain(ctx, w, h, p, seed)
  return canvas.toDataURL('image/webp', 0.90)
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
