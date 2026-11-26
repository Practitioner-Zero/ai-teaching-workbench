// 本地 Canvas 原创场景插画生成器：为 A 蓝灰、B 海松、C 暖檀三套主题分别独立绘制六类高分辨率模块背景（共 18 张 WebP）。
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
    wall: ['#355b74', '#658ba1', '#31536a', '#13283a'],
    sunGlow: ['rgba(238, 207, 174, 0.56)', 'rgba(238, 207, 174, 0)'],
    bounceGlow: ['rgba(128, 178, 196, 0.36)', 'rgba(128, 178, 196, 0)'],
    beam: 'rgba(220, 240, 248, 0.085)',
    leftShade: ['rgba(18, 38, 56, 0.52)', 'rgba(18, 38, 56, 0.14)', 'rgba(18, 38, 56, 0.03)'],
    bottomShade: ['rgba(17, 36, 52, 0)', 'rgba(17, 36, 52, 0.34)', 'rgba(15, 31, 46, 0.72)'],
    windowSky: ['#b8d5e7', '#a2bcc6', '#9da98f', '#cbb89c'],
    windowShadow: 'rgba(14, 34, 50, 0.52)',
    windowCasing: 'rgba(216, 234, 242, 0.24)',
    mullionDark: 'rgba(27, 50, 66, 0.58)',
    mullionLight: 'rgba(246, 238, 224, 0.66)',
    bokeh: ['rgba(76, 108, 98, 0.58)', 'rgba(158, 178, 156, 0.50)', 'rgba(94, 126, 120, 0.56)', 'rgba(212, 188, 146, 0.44)', 'rgba(186, 208, 198, 0.52)'],
    stem: 'rgba(42, 68, 68, 0.48)',
    stemAccent: 'rgba(232, 214, 184, 0.32)',
    plantStyle: 'reeds',
    paperTop: '#d7e6ee',
    paperBottom: '#b8ccd6',
    paperBack: 'rgba(176, 200, 214, 0.46)',
    paperRule: 'rgba(46, 76, 96, 0.24)',
    paperHeader: 'rgba(54, 88, 112, 0.44)',
    paperCheck: 'rgba(58, 96, 120, 0.38)',
    paperHighlight: 'rgba(245, 252, 255, 0.78)',
    metalDark: '#58758a',
    metalLight: '#e8f4fa',
    glassFillTop: 'rgba(214, 238, 250, 0.24)',
    glassFillBottom: 'rgba(128, 166, 188, 0.10)',
    glassStroke: 'rgba(232, 247, 255, 0.46)',
    glassInner: 'rgba(245, 252, 255, 0.22)',
    barTop: 'rgba(220, 242, 252, 0.62)',
    barBottom: 'rgba(126, 166, 190, 0.22)',
    barAccentTop: 'rgba(244, 234, 214, 0.76)',
    barAccentBottom: 'rgba(182, 208, 222, 0.28)',
    prismOuter: 'rgba(222, 242, 252, 0.48)',
    prismMid: 'rgba(140, 186, 212, 0.28)',
    prismWarm: 'rgba(238, 208, 184, 0.34)',
    prismCool: 'rgba(164, 216, 240, 0.42)',
    binders: [
      ['#567892', '#3d5b73'],
      ['#53787a', '#3b5c5f'],
      ['#6d7386', '#505668'],
    ],
    labelPlate: 'rgba(226, 240, 247, 0.56)',
  },
  b: {
    name: '海松',
    wall: ['#214b45', '#4d7c72', '#1f4640', '#0c2220'],
    sunGlow: ['rgba(218, 238, 192, 0.50)', 'rgba(218, 238, 192, 0)'],
    bounceGlow: ['rgba(98, 174, 154, 0.36)', 'rgba(98, 174, 154, 0)'],
    beam: 'rgba(206, 244, 226, 0.085)',
    leftShade: ['rgba(11, 34, 31, 0.54)', 'rgba(13, 39, 36, 0.15)', 'rgba(11, 34, 31, 0.03)'],
    bottomShade: ['rgba(11, 33, 30, 0)', 'rgba(11, 33, 30, 0.36)', 'rgba(9, 26, 24, 0.74)'],
    windowSky: ['#b5dfd2', '#95bfb2', '#8fa883', '#bfc49b'],
    windowShadow: 'rgba(7, 26, 23, 0.54)',
    windowCasing: 'rgba(206, 240, 226, 0.24)',
    mullionDark: 'rgba(18, 46, 42, 0.60)',
    mullionLight: 'rgba(238, 250, 232, 0.66)',
    bokeh: ['rgba(38, 84, 68, 0.62)', 'rgba(104, 154, 126, 0.52)', 'rgba(62, 114, 96, 0.58)', 'rgba(196, 212, 154, 0.44)', 'rgba(162, 210, 186, 0.52)'],
    stem: 'rgba(22, 58, 46, 0.54)',
    stemAccent: 'rgba(214, 238, 198, 0.34)',
    plantStyle: 'bamboo',
    paperTop: '#d3ece2',
    paperBottom: '#afcDC1',
    paperBack: 'rgba(162, 204, 188, 0.46)',
    paperRule: 'rgba(28, 72, 64, 0.25)',
    paperHeader: 'rgba(34, 86, 76, 0.46)',
    paperCheck: 'rgba(38, 94, 82, 0.40)',
    paperHighlight: 'rgba(240, 255, 248, 0.78)',
    metalDark: '#446e65',
    metalLight: '#e3f9ef',
    glassFillTop: 'rgba(202, 244, 226, 0.24)',
    glassFillBottom: 'rgba(102, 162, 144, 0.10)',
    glassStroke: 'rgba(222, 252, 238, 0.46)',
    glassInner: 'rgba(240, 255, 248, 0.22)',
    barTop: 'rgba(204, 246, 228, 0.62)',
    barBottom: 'rgba(98, 162, 144, 0.22)',
    barAccentTop: 'rgba(232, 244, 198, 0.76)',
    barAccentBottom: 'rgba(154, 212, 188, 0.28)',
    prismOuter: 'rgba(210, 248, 232, 0.48)',
    prismMid: 'rgba(112, 186, 162, 0.28)',
    prismWarm: 'rgba(222, 236, 182, 0.34)',
    prismCool: 'rgba(148, 228, 200, 0.44)',
    binders: [
      ['#3d7369', '#28534b'],
      ['#527d68', '#395c4b'],
      ['#637c6b', '#475c4e'],
    ],
    labelPlate: 'rgba(220, 246, 234, 0.56)',
  },
  c: {
    name: '暖檀',
    wall: ['#5d4640', '#8d6f63', '#4e3b36', '#231917'],
    sunGlow: ['rgba(248, 214, 168, 0.58)', 'rgba(248, 214, 168, 0)'],
    bounceGlow: ['rgba(188, 136, 104, 0.34)', 'rgba(188, 136, 104, 0)'],
    beam: 'rgba(255, 232, 202, 0.09)',
    leftShade: ['rgba(36, 25, 23, 0.54)', 'rgba(44, 31, 28, 0.15)', 'rgba(36, 25, 23, 0.03)'],
    bottomShade: ['rgba(35, 24, 22, 0)', 'rgba(35, 24, 22, 0.36)', 'rgba(27, 18, 16, 0.74)'],
    windowSky: ['#e6cfb8', '#cbb09a', '#b89b7c', '#d8b48a'],
    windowShadow: 'rgba(26, 16, 13, 0.54)',
    windowCasing: 'rgba(248, 228, 206, 0.25)',
    mullionDark: 'rgba(58, 40, 35, 0.60)',
    mullionLight: 'rgba(255, 243, 224, 0.70)',
    bokeh: ['rgba(112, 82, 60, 0.58)', 'rgba(178, 142, 102, 0.50)', 'rgba(136, 102, 76, 0.56)', 'rgba(232, 194, 142, 0.48)', 'rgba(206, 174, 138, 0.52)'],
    stem: 'rgba(78, 54, 40, 0.50)',
    stemAccent: 'rgba(248, 220, 180, 0.42)',
    plantStyle: 'pampas',
    paperTop: '#efe0cf',
    paperBottom: '#d2bda8',
    paperBack: 'rgba(212, 188, 166, 0.46)',
    paperRule: 'rgba(86, 60, 48, 0.24)',
    paperHeader: 'rgba(104, 72, 58, 0.46)',
    paperCheck: 'rgba(114, 78, 60, 0.40)',
    paperHighlight: 'rgba(255, 248, 238, 0.80)',
    metalDark: '#826552',
    metalLight: '#fff0dc',
    glassFillTop: 'rgba(252, 232, 208, 0.25)',
    glassFillBottom: 'rgba(176, 138, 112, 0.11)',
    glassStroke: 'rgba(255, 241, 222, 0.48)',
    glassInner: 'rgba(255, 248, 238, 0.24)',
    barTop: 'rgba(250, 228, 200, 0.64)',
    barBottom: 'rgba(172, 132, 106, 0.24)',
    barAccentTop: 'rgba(255, 238, 204, 0.80)',
    barAccentBottom: 'rgba(214, 168, 126, 0.30)',
    prismOuter: 'rgba(252, 234, 212, 0.50)',
    prismMid: 'rgba(196, 152, 122, 0.30)',
    prismWarm: 'rgba(248, 198, 146, 0.40)',
    prismCool: 'rgba(236, 212, 186, 0.42)',
    binders: [
      ['#7e5f56', '#5b433c'],
      ['#8c6b54', '#664c3b'],
      ['#78645e', '#574742'],
    ],
    labelPlate: 'rgba(248, 234, 218, 0.58)',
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

function paintAtmosphere(ctx, w, h, p, seedOffset = 0) {
  const wall = ctx.createLinearGradient(120, 0, w - 140, h)
  wall.addColorStop(0, p.wall[0])
  wall.addColorStop(0.34, p.wall[1])
  wall.addColorStop(0.64, p.wall[2])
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
  radial(w * 0.84, h * 0.27, w * 0.66, p.sunGlow)
  radial(w * 0.22, h * 0.68, w * 0.62, p.bounceGlow)
  radial(w * 0.56, h * 0.44, w * 0.48, [p.beam, 'rgba(0,0,0,0)'])
}

function paintPostShadingAndGrain(ctx, w, h, p, seed) {
  const leftShade = ctx.createLinearGradient(0, 0, w, 0)
  leftShade.addColorStop(0, p.leftShade[0])
  leftShade.addColorStop(0.56, p.leftShade[1])
  leftShade.addColorStop(1, p.leftShade[2])
  ctx.fillStyle = leftShade
  ctx.fillRect(0, 0, w, h)

  const bottomShade = ctx.createLinearGradient(0, h * 0.42, 0, h)
  bottomShade.addColorStop(0, p.bottomShade[0])
  bottomShade.addColorStop(0.54, p.bottomShade[1])
  bottomShade.addColorStop(1, p.bottomShade[2])
  ctx.fillStyle = bottomShade
  ctx.fillRect(0, 0, w, h)

  const img = ctx.getImageData(0, 0, w, h)
  const data = img.data
  let noise = (918273 + seed * 7919) >>> 0
  for (let i = 0; i < data.length; i += 4) {
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0
    const delta = ((noise >>> 28) & 7) - 3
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
    ctx.translate(1090, 470)
    ctx.rotate(0.21)
  } else {
    ctx.translate(1115, 430)
    ctx.rotate(-0.19)
  }

  const winW = 540
  const winH = 980
  const x0 = -winW / 2
  const y0 = -winH / 2

  // Cast shadow & outer frosted casing
  ctx.save()
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 68
  ctx.shadowOffsetX = -18
  ctx.shadowOffsetY = 28
  roundRectPath(ctx, x0 - 18, y0 - 18, winW + 36, winH + 36, 16)
  ctx.fillStyle = p.windowCasing
  ctx.fill()
  ctx.restore()

  // Outdoor sky & warm horizon gradient inside window
  roundRectPath(ctx, x0, y0, winW, winH, 10)
  const sky = ctx.createLinearGradient(x0, y0, x0 + winW * 0.45, y0 + winH)
  sky.addColorStop(0, p.windowSky[0])
  sky.addColorStop(0.50, p.windowSky[1])
  sky.addColorStop(0.78, p.windowSky[2])
  sky.addColorStop(1, p.windowSky[3])
  ctx.fillStyle = sky
  ctx.fill()

  ctx.save()
  roundRectPath(ctx, x0, y0, winW, winH, 10)
  ctx.clip()

  // Soft painterly outdoor foliage bokeh
  ctx.filter = 'blur(11px)'
  for (let n = 0; n < 190; n++) {
    const bx = x0 - 60 + rand() * (winW + 140)
    const by = y0 + winH * 0.46 + rand() * (winH * 0.56)
    const rx = 10 + rand() * (18 + (by - y0) * 0.045)
    const ry = rx * (0.58 + rand() * 0.34)
    ctx.beginPath()
    ctx.ellipse(bx, by, rx, ry, rand() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = p.bokeh[n % p.bokeh.length]
    ctx.fill()
  }
  ctx.filter = 'none'

  // Theme-specific botanical silhouettes behind frosted glass
  ctx.filter = 'blur(1.1px)'
  if (p.plantStyle === 'reeds') {
    for (let i = 0; i < 30; i++) {
      const baseX = x0 + winW * (0.42 + rand() * 0.55)
      const baseY = y0 + winH + 20
      const tipX = baseX - 90 - rand() * 210
      const tipY = y0 + winH * (0.42 + rand() * 0.36)
      ctx.lineWidth = 1.6 + rand() * 1.8
      ctx.strokeStyle = i % 4 === 0 ? p.stemAccent : p.stem
      ctx.beginPath()
      ctx.moveTo(baseX, baseY)
      ctx.quadraticCurveTo(baseX - 30, (baseY + tipY) * 0.5, tipX, tipY)
      ctx.stroke()
    }
  } else if (p.plantStyle === 'bamboo') {
    for (let s = 0; s < 6; s++) {
      const sx = x0 + winW * (0.36 + s * 0.12)
      const sy = y0 + winH + 20
      const tx = sx - 70 - rand() * 90
      const ty = y0 + winH * (0.34 + rand() * 0.25)
      ctx.lineWidth = 2.6
      ctx.strokeStyle = p.stem
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.quadraticCurveTo(sx - 24, (sy + ty) * 0.52, tx, ty)
      ctx.stroke()
      for (let leaf = 0; leaf < 8; leaf++) {
        const t = 0.25 + (leaf / 8) * 0.72
        const lx = sx + (tx - sx) * t + (rand() - 0.5) * 28
        const ly = sy + (ty - sy) * t
        const angle = -2.4 + rand() * 1.3
        const len = 36 + rand() * 44
        ctx.save()
        ctx.translate(lx, ly)
        ctx.rotate(angle)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(len * 0.45, -7, len, 0)
        ctx.quadraticCurveTo(len * 0.45, 7, 0, 0)
        ctx.fillStyle = leaf % 3 === 0 ? p.stemAccent : p.stem
        ctx.fill()
        ctx.restore()
      }
    }
  } else {
    // Warm pampas plumes for 暖檀
    for (let i = 0; i < 16; i++) {
      const sx = x0 + winW * (0.38 + rand() * 0.56)
      const sy = y0 + winH + 24
      const tx = sx - 75 - rand() * 165
      const ty = y0 + winH * (0.40 + rand() * 0.34)
      ctx.lineWidth = 2.1
      ctx.strokeStyle = p.stem
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.quadraticCurveTo(sx - 18, (sy + ty) * 0.54, tx, ty)
      ctx.stroke()
      // Soft golden plume wisps near tip
      for (let wisp = 0; wisp < 9; wisp++) {
        const u = wisp / 9
        const px = tx + (sx - tx) * (u * 0.28)
        const py = ty + (sy - ty) * (u * 0.28)
        ctx.lineWidth = 1.4
        ctx.strokeStyle = wisp % 2 === 0 ? p.stemAccent : p.stem
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.quadraticCurveTo(px - 22 - rand() * 20, py - 18, px - 36 - rand() * 28, py - 8 + rand() * 18)
        ctx.stroke()
      }
    }
  }
  ctx.filter = 'none'

  // Subtle condensation / frosted pane sheen
  const paneSheen = ctx.createLinearGradient(x0, y0, x0 + winW, y0 + winH)
  paneSheen.addColorStop(0, 'rgba(255,255,255,0.20)')
  paneSheen.addColorStop(0.45, 'rgba(255,255,255,0.03)')
  paneSheen.addColorStop(1, 'rgba(255,255,255,0.12)')
  ctx.fillStyle = paneSheen
  ctx.fillRect(x0, y0, winW, winH)
  ctx.restore()

  // Crisp architectural mullions (vertical & horizontal bars + sunlit bevels)
  const vBarX = x0 + winW * 0.48
  const hBar1Y = y0 + winH * 0.36
  const hBar2Y = y0 + winH * 0.71
  ctx.fillStyle = p.mullionDark
  ctx.fillRect(x0 - 8, y0 - 8, 14, winH + 16)
  ctx.fillRect(x0 + winW - 6, y0 - 8, 14, winH + 16)
  ctx.fillRect(x0 - 8, y0 - 8, winW + 16, 14)
  ctx.fillRect(x0 - 8, y0 + winH - 6, winW + 16, 14)
  ctx.fillRect(vBarX - 7, y0, 14, winH)
  ctx.fillRect(x0, hBar1Y - 6, winW, 13)
  ctx.fillRect(x0, hBar2Y - 6, winW, 13)

  ctx.fillStyle = p.mullionLight
  ctx.fillRect(x0 + 5, y0 - 6, 3, winH + 12)
  ctx.fillRect(vBarX + 6, y0, 3, winH)
  ctx.fillRect(x0, hBar1Y + 6, winW, 2.5)
  ctx.fillRect(x0, hBar2Y + 6, winW, 2.5)
  ctx.restore()

  // Diagonal volumetric sunbeam across the room
  ctx.save()
  ctx.fillStyle = p.beam
  ctx.beginPath()
  ctx.moveTo(w * 0.62, h * 0.16)
  ctx.lineTo(w, h * 0.24)
  ctx.lineTo(w, h * 0.78)
  ctx.lineTo(w * 0.08, h * 0.64)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function paintCalendarAgenda(ctx, w, h, p) {
  ctx.save()
  ctx.translate(1110, 470)
  ctx.rotate(-0.24)

  const padW = 470
  const padH = 690
  const x0 = -padW / 2
  const y0 = -padH / 2

  // Under-sheet offset page
  ctx.save()
  ctx.translate(22, 26)
  ctx.rotate(0.035)
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 54
  ctx.shadowOffsetX = -14
  ctx.shadowOffsetY = 24
  roundRectPath(ctx, x0, y0, padW, padH, 26)
  ctx.fillStyle = p.paperBack
  ctx.fill()
  ctx.restore()

  // Main agenda sheet
  ctx.save()
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 38
  ctx.shadowOffsetX = -10
  ctx.shadowOffsetY = 18
  roundRectPath(ctx, x0, y0, padW, padH, 26)
  const pageGrad = ctx.createLinearGradient(x0, y0, x0 + padW, y0 + padH)
  pageGrad.addColorStop(0, p.paperTop)
  pageGrad.addColorStop(1, p.paperBottom)
  ctx.fillStyle = pageGrad
  ctx.fill()
  ctx.restore()

  // Specular paper edge rim
  roundRectPath(ctx, x0, y0, padW, padH, 26)
  ctx.lineWidth = 2.2
  ctx.strokeStyle = p.paperHighlight
  ctx.stroke()

  // Header bar & schedule rows
  ctx.fillStyle = p.paperHeader
  roundRectPath(ctx, x0 + 44, y0 + 74, padW - 88, 6, 3)
  ctx.fill()
  roundRectPath(ctx, x0 + 44, y0 + 96, (padW - 88) * 0.44, 4, 2)
  ctx.fill()

  for (let row = 0; row < 6; row++) {
    const ry = y0 + 156 + row * 78
    // Checkbox rounded square
    roundRectPath(ctx, x0 + 46, ry, 24, 24, 6)
    ctx.lineWidth = 2
    ctx.strokeStyle = p.paperCheck
    ctx.stroke()
    if (row === 0 || row === 2) {
      ctx.fillStyle = p.paperHeader
      roundRectPath(ctx, x0 + 52, ry + 6, 12, 12, 3)
      ctx.fill()
    }
    // Time-slot line + subtle divider
    ctx.fillStyle = p.paperRule
    const lineW = (padW - 140) * (row % 2 === 0 ? 0.86 : 0.66)
    roundRectPath(ctx, x0 + 88, ry + 6, lineW, 5, 2.5)
    ctx.fill()
    ctx.fillStyle = p.paperRule
    ctx.globalAlpha = 0.45
    ctx.fillRect(x0 + 46, ry + 48, padW - 92, 1.5)
    ctx.globalAlpha = 1
  }

  // Metallic top spiral binding rings
  const ringCount = 6
  for (let i = 0; i < ringCount; i++) {
    const rx = x0 + 58 + i * ((padW - 116) / (ringCount - 1))
    const ry = y0 - 16
    ctx.fillStyle = p.windowShadow
    ctx.beginPath()
    ctx.arc(rx, y0 + 26, 8, 0, Math.PI * 2)
    ctx.fill()

    roundRectPath(ctx, rx - 6, ry, 12, 46, 6)
    const ringGrad = ctx.createLinearGradient(rx - 6, ry, rx + 6, ry)
    ringGrad.addColorStop(0, p.metalDark)
    ringGrad.addColorStop(0.45, p.metalLight)
    ringGrad.addColorStop(1, p.metalDark)
    ctx.fillStyle = ringGrad
    ctx.fill()
  }
  ctx.restore()
}

function paintStatisticsScale(ctx, w, h, p) {
  ctx.save()
  ctx.translate(1095, 455)
  ctx.rotate(-0.23)

  const plateW = 500
  const plateH = 650
  const x0 = -plateW / 2
  const y0 = -plateH / 2

  ctx.save()
  ctx.shadowColor = p.windowShadow
  ctx.shadowBlur = 56
  ctx.shadowOffsetX = -16
  ctx.shadowOffsetY = 26
  roundRectPath(ctx, x0, y0, plateW, plateH, 32)
  const glass = ctx.createLinearGradient(x0, y0, x0 + plateW, y0 + plateH)
  glass.addColorStop(0, p.glassFillTop)
  glass.addColorStop(1, p.glassFillBottom)
  ctx.fillStyle = glass
  ctx.fill()
  ctx.restore()

  roundRectPath(ctx, x0, y0, plateW, plateH, 32)
  ctx.lineWidth = 2.4
  ctx.strokeStyle = p.glassStroke
  ctx.stroke()

  // Precision etched tick marks & horizontal hairlines
  for (let t = 0; t < 9; t++) {
    const ty = y0 + 78 + t * 62
    const major = t % 2 === 0
    ctx.fillStyle = p.glassStroke
    ctx.globalAlpha = major ? 0.68 : 0.38
    roundRectPath(ctx, x0 + 38, ty, major ? 28 : 16, 3, 1.5)
    ctx.fill()
    ctx.globalAlpha = 0.16
    ctx.fillRect(x0 + 78, ty + 1, plateW - 116, 1.4)
  }
  ctx.globalAlpha = 1

  // Rising luminous optical glass bars
  const heights = [138, 214, 318, 276, 404]
  const barW = 54
  const gap = 20
  const baseLine = y0 + plateH - 68
  heights.forEach((bh, idx) => {
    const bx = x0 + 92 + idx * (barW + gap)
    const by = baseLine - bh
    const isPeak = idx === 4 || idx === 2
    roundRectPath(ctx, bx, by, barW, bh, 14)
    const bg = ctx.createLinearGradient(bx, by, bx, baseLine)
    bg.addColorStop(0, isPeak ? p.barAccentTop : p.barTop)
    bg.addColorStop(1, isPeak ? p.barAccentBottom : p.barBottom)
    ctx.fillStyle = bg
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()
  })
  ctx.restore()
}

function paintAgentPrism(ctx, w, h, p) {
  // Ambient caustic glow behind prism
  ctx.save()
  const caustic = ctx.createRadialGradient(1080, 440, 20, 1080, 440, 440)
  caustic.addColorStop(0, p.prismWarm)
  caustic.addColorStop(0.5, p.prismCool)
  caustic.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = caustic
  ctx.fillRect(0, 0, w, h)
  ctx.restore()

  const drawRibbonRing = (cx, cy, scale, rot, alpha) => {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.scale(scale, scale)
    ctx.globalAlpha = alpha

    const traceOuter = () => {
      ctx.moveTo(-190, -40)
      ctx.bezierCurveTo(-180, -210, 80, -290, 220, -240)
      ctx.bezierCurveTo(270, -220, 250, 40, 190, 140)
      ctx.bezierCurveTo(110, 250, -140, 290, -200, 180)
      ctx.bezierCurveTo(-230, 120, -200, 20, -190, -40)
      ctx.closePath()
    }
    const traceInner = () => {
      ctx.moveTo(-124, -26)
      ctx.bezierCurveTo(-116, -146, 56, -206, 156, -172)
      ctx.bezierCurveTo(192, -158, 176, 26, 132, 98)
      ctx.bezierCurveTo(76, 176, -96, 204, -138, 126)
      ctx.bezierCurveTo(-160, 84, -132, 14, -124, -26)
      ctx.closePath()
    }

    ctx.save()
    ctx.shadowColor = p.windowShadow
    ctx.shadowBlur = 46
    ctx.shadowOffsetX = -12
    ctx.shadowOffsetY = 20
    ctx.beginPath()
    traceOuter()
    traceInner()
    const ringGrad = ctx.createLinearGradient(-210, -250, 230, 240)
    ringGrad.addColorStop(0, p.prismOuter)
    ringGrad.addColorStop(0.38, p.prismCool)
    ringGrad.addColorStop(0.72, p.prismWarm)
    ringGrad.addColorStop(1, p.prismMid)
    ctx.fillStyle = ringGrad
    ctx.fill('evenodd')
    ctx.restore()

    ctx.beginPath()
    traceOuter()
    ctx.lineWidth = 2.6
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()

    ctx.beginPath()
    traceInner()
    ctx.lineWidth = 2
    ctx.strokeStyle = p.glassInner
    ctx.stroke()
    ctx.restore()
  }

  drawRibbonRing(1140, 520, 0.78, 0.42, 0.42)
  drawRibbonRing(1065, 395, 1.08, -0.14, 0.96)
}

function paintSettingsBinders(ctx, w, h, p) {
  ctx.save()
  ctx.translate(1105, 495)
  ctx.rotate(-0.21)

  const spineW = 122
  const spineH = 660
  const gap = 24

  p.binders.forEach((colors, idx) => {
    const bx = -210 + idx * (spineW + gap)
    const by = -spineH / 2 + idx * 24

    ctx.save()
    ctx.shadowColor = p.windowShadow
    ctx.shadowBlur = 42
    ctx.shadowOffsetX = -10
    ctx.shadowOffsetY = 20
    roundRectPath(ctx, bx, by, spineW, spineH, 22)
    const bg = ctx.createLinearGradient(bx, by, bx + spineW, by + spineH)
    bg.addColorStop(0, colors[0])
    bg.addColorStop(1, colors[1])
    ctx.fillStyle = bg
    ctx.fill()
    ctx.restore()

    // Frosted glass sheen & crisp edge rim
    roundRectPath(ctx, bx, by, spineW, spineH, 22)
    const sheen = ctx.createLinearGradient(bx, by, bx + spineW, by)
    sheen.addColorStop(0, 'rgba(255,255,255,0.22)')
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.03)')
    sheen.addColorStop(1, 'rgba(0,0,0,0.12)')
    ctx.fillStyle = sheen
    ctx.fill()
    ctx.lineWidth = 2.2
    ctx.strokeStyle = p.glassStroke
    ctx.stroke()

    // Spine label plate
    roundRectPath(ctx, bx + 22, by + 64, spineW - 44, 156, 11)
    ctx.fillStyle = p.labelPlate
    ctx.fill()
    for (let line = 0; line < 3; line++) {
      ctx.fillStyle = p.paperRule
      roundRectPath(ctx, bx + 36, by + 98 + line * 28, spineW - 72, 3.5, 1.75)
      ctx.fill()
    }

    // Subtle horizontal embossing groove
    ctx.fillStyle = p.glassInner
    ctx.fillRect(bx + 16, by + 256, spineW - 32, 2)

    // Metallic finger-pull grommet ring
    const gx = bx + spineW / 2
    const gy = by + spineH - 68
    ctx.beginPath()
    ctx.arc(gx, gy, 18, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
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
  paintAtmosphere(ctx, w, h, p, seed)

  if (sceneKey === 'today') paintBotanicalWindow(ctx, w, h, p, 'today')
  else if (sceneKey === 'entry') paintBotanicalWindow(ctx, w, h, p, 'entry')
  else if (sceneKey === 'calendar') paintCalendarAgenda(ctx, w, h, p)
  else if (sceneKey === 'statistics') paintStatisticsScale(ctx, w, h, p)
  else if (sceneKey === 'agent') paintAgentPrism(ctx, w, h, p)
  else if (sceneKey === 'settings') paintSettingsBinders(ctx, w, h, p)

  paintPostShadingAndGrain(ctx, w, h, p, seed)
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
