// 隔离视觉探针：拦截全部 API，输出关键元素的计算样式，用于核对对比度与遮挡。
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'file:///D:/AI study plan/projects/05-ai-teaching-workbench/.cache/playwright-cli/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs'

const baseUrl = process.env.UI_BASE_URL ?? 'http://127.0.0.1:5179'
const outputDir = fileURLToPath(new URL('../output/playwright/ui-probe/', import.meta.url))
await mkdir(outputDir, { recursive: true })

const students = [
  { id: 's1', displayName: '林小满', disambiguationNote: '三年级', status: 'ACTIVE' },
  { id: 's2', displayName: '周砚秋', disambiguationNote: '初二', status: 'ACTIVE' },
]
const subjects = [{ id: 'subject1', name: '数学', status: 'ACTIVE' }]
const summary = {
  month: '2026-11', configuredBaseSalaryFen: 620000, baseSalaryCandidateFen: 620000,
  baseSalaryStatus: 'PENDING_CONFIRMATION', obligationTargetMinutes: 2400,
  confirmedEffectiveMinutes: 1980, obligationMinutes: 1980, remainingObligationMinutes: 420,
  performanceMinutes: 720, performancePayFen: 146000, estimatedTotalFen: 766000, version: 3,
}
const lessons = [{
  id: 'l1', subject: subjects[0], lessonType: 'ONE_TO_ONE', participants: [students[0]],
  plannedStartAt: '2026-11-17T00:30:00Z', plannedDurationMinutes: 90, status: 'SCHEDULED',
  source: 'MANUAL', version: 0,
}]

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-device-scale-factor=2'],
})
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  serviceWorkers: 'block',
})
await context.route('**/sw.js', (route) => route.abort())
await context.route('**/api/**', async (route) => {
  const path = new URL(route.request().url()).pathname
  if (!path.startsWith('/api/')) return route.continue()
  const json = (payload, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) })
  if (path === '/api/auth/me') return json({ user: { id: 'u1', username: '林老师' }, workspaces: [{ id: 'fixture' }] })
  if (path.endsWith('/bootstrap')) return json({
    workspace: { id: 'fixture', teacherExternalId: 'fixture', timezone: 'Asia/Shanghai', weekStartsOn: 1 },
    students, subjects,
    compensationRule: { id: 'rule1', versionNumber: 3, effectiveFrom: '2026-09-01', monthlyBaseSalaryFen: 620000, monthlyObligationMinutes: 2400, oneToOneHourlyRateFen: 10000, durationBasis: 'ACTUAL', headcountBasis: 'ACTUAL_ATTENDANCE', groupRateBands: [{ minHeadcount: 2, maxHeadcount: 3, hourlyRateFen: 13000 }] },
  })
  if (path.endsWith('/dashboard')) return json({
    date: '2026-11-17', timezone: 'Asia/Shanghai',
    lessons: lessons.filter((item) => item.plannedStartAt.startsWith('2026-11-17')),
    counts: { scheduled: 1, confirmed: 0, cancelled: 0, pendingConfirmation: 0 },
    todaySummary: { plannedLessonCount: 1, confirmedLessonCount: 0, actualTeachingMinutes: 0, studentAttendanceCount: 0, performancePayFen: 0 },
    monthSummary: summary,
  })
  if (path.endsWith('/lessons')) return json(lessons)
  if (path.endsWith('/knowledge-rules') || path.endsWith('/lesson-groups') || path.endsWith('/students') || path.endsWith('/subjects')) return json([])
  if (path.includes('/agent/conversations')) return json({ items: [], nextOffset: null })
  return json({ code: 'NOT_FOUND' }, 404)
})

const page = await context.newPage()
page.on('pageerror', (error) => console.log('PAGEERROR:', error.message))
page.on('console', (message) => { if (message.type() === 'error') console.log('CONSOLE:', message.text().slice(0, 200)) })
page.on('requestfailed', (request) => console.log('FAILED:', request.url().slice(0, 120), request.failure()?.errorText))
await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
console.log('BODY:', (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300))

const report = await page.evaluate(() => {
  const pick = (selector) => {
    const node = document.querySelector(selector)
    if (!node) return { selector, missing: true }
    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    return {
      selector,
      text: node.textContent?.trim().slice(0, 40),
      color: style.color,
      background: style.backgroundImage === 'none' ? style.backgroundColor : style.backgroundImage.slice(0, 120),
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fontFamily: style.fontFamily,
      opacity: style.opacity,
      textShadow: style.textShadow,
      mixBlendMode: style.mixBlendMode,
      box: { top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width), height: Math.round(box.height) },
    }
  }
  const card = document.querySelector('.obligation-card')
  const cardStyle = card ? getComputedStyle(card) : null
  const behind = card
    ? document.elementsFromPoint(60, card.getBoundingClientRect().top + 60).map((node) => node.className || node.tagName).slice(0, 6)
    : []
  return {
    bodyInk: getComputedStyle(document.body).getPropertyValue('--ink').trim(),
    cardBackground: cardStyle ? cardStyle.backgroundImage.slice(0, 140) : null,
    strong: pick('.obligation-card strong'),
    small: pick('.obligation-card strong small'),
    cardText: pick('.obligation-card p'),
    stackAtCard: behind,
    themeSwitcher: pick('.theme-switcher'),
    avatar: pick('.today-page .avatar'),
  }
})
console.log(JSON.stringify(report, null, 2))

const card = page.locator('.obligation-card').first()
if (await card.count()) await card.screenshot({ path: join(outputDir, 'obligation-card.png') })
await page.screenshot({ path: join(outputDir, 'today-top.png'), clip: { x: 0, y: 0, width: 390, height: 260 } })

await page.setViewportSize({ width: 320, height: 844 })
await page.reload({ waitUntil: 'networkidle' })
await page.waitForTimeout(800)
const narrow = await page.evaluate(() => {
  const box = (selector) => {
    const node = document.querySelector(selector)
    if (!node) return null
    const rect = node.getBoundingClientRect()
    return { top: Math.round(rect.top), left: Math.round(rect.left), right: Math.round(rect.right), bottom: Math.round(rect.bottom) }
  }
  const override = (a, b) => (a && b ? !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top) : null)
  const theme = box('.theme-switcher')
  const avatar = box('.screen .avatar')
  const heading = box('.screen h1')
  return { theme, avatar, heading, themeOverlapsAvatar: override(theme, avatar), themeOverlapsHeading: override(theme, heading) }
})
console.log('NARROW:', JSON.stringify(narrow))

await page.setViewportSize({ width: 390, height: 844 })
await page.goto(baseUrl + '/agent', { waitUntil: 'networkidle' })
await page.waitForTimeout(800)
const agent = await page.evaluate(() => {
  const read = (selector) => {
    const node = document.querySelector(selector)
    if (!node) return null
    const style = getComputedStyle(node)
    return { text: node.textContent?.trim().slice(0, 20), className: node.className, color: style.color, background: style.backgroundColor }
  }
  const hero = document.querySelector('.agent-hero, [class*="hero"]')
  const eyebrow = hero?.querySelector('span, p, small') ?? null
  const readNode = (node) => {
    if (!node) return null
    const style = getComputedStyle(node)
    return { text: node.textContent?.trim().slice(0, 20), className: node.className, color: style.color, fontSize: style.fontSize }
  }
  return { heroClass: hero?.className ?? null, firstChild: readNode(eyebrow), title: read('.agent-hero h2') }
})
console.log('AGENT:', JSON.stringify(agent))

const contrastAudit = async (label) => {
  const rows = await page.evaluate(() => {
    const parse = (value) => {
      const match = value.match(/rgba?\(([^)]+)\)/)
      if (!match) return null
      const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number)
      const [r, g, b] = parts
      const a = parts.length > 3 ? parts[3] : 1
      return { r, g, b, a }
    }
    const luminance = ({ r, g, b }) => {
      const channel = (c) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const ratio = (a, b) => {
      const la = luminance(a)
      const lb = luminance(b)
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
    }
    const results = []
    const walked = new Set()
    for (const node of document.querySelectorAll('.screen *')) {
      const text = Array.from(node.childNodes)
        .filter((child) => child.nodeType === 3)
        .map((child) => child.textContent.trim())
        .join('')
        .trim()
      if (!text) continue
      const style = getComputedStyle(node)
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.2) continue
      const rect = node.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      const foreground = parse(style.color)
      if (!foreground || foreground.a < 0.5) continue
      let background = null
      let cursor = node
      while (cursor && cursor !== document.documentElement) {
        const current = getComputedStyle(cursor)
        if (current.backgroundImage !== 'none') { background = 'image'; break }
        const parsed = parse(current.backgroundColor)
        if (parsed && parsed.a > 0.85) { background = parsed; break }
        cursor = cursor.parentElement
      }
      if (!background || background === 'image') continue
      const key = `${style.color}|${rect.top.toFixed(0)}|${text.slice(0, 12)}`
      if (walked.has(key)) continue
      walked.add(key)
      const value = ratio(foreground, background)
      const fontSize = parseFloat(style.fontSize)
      const bold = Number(style.fontWeight) >= 600
      const large = fontSize >= 24 || (fontSize >= 18.66 && bold)
      const minimum = large ? 3 : 4.5
      if (value < minimum) {
        results.push({ text: text.slice(0, 24), className: String(node.className).slice(0, 40), color: style.color, background: `rgb(${background.r},${background.g},${background.b})`, fontSize, ratio: Number(value.toFixed(2)), minimum })
      }
    }
    return results.sort((first, second) => first.ratio - second.ratio).slice(0, 15)
  })
  console.log(`CONTRAST ${label}:`, rows.length ? JSON.stringify(rows) : 'none')
}

await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
await contrastAudit('today')
for (const [route, name] of [['/calendar', 'calendar'], ['/statistics', 'statistics'], ['/agent', 'agent'], ['/settings', 'settings'], ['/settings/students', 'students']]) {
  await page.goto(baseUrl + route, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  await contrastAudit(name)
}

for (const theme of ['b', 'c']) {
  await page.evaluate((value) => window.localStorage.setItem('teacher-workbench.theme', value), theme)
  for (const [route, name] of [['/', 'today'], ['/statistics', 'statistics'], ['/agent', 'agent']]) {
    await page.goto(baseUrl + route, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    await contrastAudit(`${theme}-${name}`)
  }
}

await page.evaluate(() => window.localStorage.setItem('teacher-workbench.theme', 'a'))
await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /排一节课/ }).first().click()
await page.waitForTimeout(700)
await page.screenshot({ path: join(outputDir, 'sheet-top.png') })
const sheetBox = await page.evaluate(() => {
  const dialog = document.querySelector('[role="dialog"]')
  if (!dialog) return null
  const scrollers = Array.from(dialog.querySelectorAll('*')).filter((node) => {
    const style = getComputedStyle(node)
    return /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 8
  })
  const rect = dialog.getBoundingClientRect()
  return {
    dialog: { top: Math.round(rect.top), height: Math.round(rect.height) },
    scrollables: scrollers.length,
    maxScroll: scrollers[0] ? scrollers[0].scrollHeight - scrollers[0].clientHeight : 0,
  }
})
console.log('SHEET:', JSON.stringify(sheetBox))
await page.mouse.move(195, 500)
await page.mouse.wheel(0, 700)
await page.waitForTimeout(500)
await page.screenshot({ path: join(outputDir, 'sheet-middle.png') })
await page.mouse.wheel(0, 900)
await page.waitForTimeout(500)
await page.screenshot({ path: join(outputDir, 'sheet-bottom.png') })
console.log('SHEET BOTTOM TEXT:', (await page.locator('[role="dialog"]').innerText()).replace(/\s+/g, ' ').slice(-160))

await page.keyboard.press('Escape')
for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 844 })
  for (const [route, name] of [['/', 'today'], ['/calendar', 'calendar'], ['/statistics', 'statistics'], ['/agent', 'agent'], ['/settings', 'settings'], ['/settings/students', 'students']]) {
    await page.goto(baseUrl + route, { waitUntil: 'networkidle' })
    await page.waitForTimeout(400)
    const overflow = await page.evaluate(() => {
      const root = document.querySelector('.screen') ?? document.body
      const offenders = []
      for (const node of root.querySelectorAll('*')) {
        const rect = node.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        if (rect.right > window.innerWidth + 1) {
          offenders.push({ className: String(node.className).slice(0, 32), right: Math.round(rect.right), text: (node.textContent ?? '').trim().slice(0, 16) })
        }
      }
      return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, viewport: window.innerWidth, offenders: offenders.slice(0, 5) }
    })
    const bad = overflow.scrollWidth > overflow.clientWidth + 1 || overflow.offenders.length > 0
    console.log(`OVERFLOW ${width}-${name}:`, bad ? JSON.stringify(overflow) : 'none')
  }
}

const typeAudit = async (label) => {
  const rows = await page.evaluate(() => {
    const histogram = new Map()
    for (const node of document.querySelectorAll('.screen *')) {
      const text = Array.from(node.childNodes)
        .filter((child) => child.nodeType === 3)
        .map((child) => child.textContent.trim())
        .join('')
        .trim()
      if (!text) continue
      const style = getComputedStyle(node)
      if (style.visibility === 'hidden' || style.display === 'none') continue
      const rect = node.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      const key = `${style.fontSize}/${style.fontWeight}`
      const entry = histogram.get(key) ?? { key, count: 0, sample: text.slice(0, 14) }
      entry.count += 1
      histogram.set(key, entry)
    }
    return Array.from(histogram.values()).sort((first, second) => second.count - first.count)
  })
  console.log(`TYPE ${label}:`, JSON.stringify(rows.slice(0, 14)))
}

await page.setViewportSize({ width: 390, height: 844 })
for (const [route, name] of [['/', 'today'], ['/statistics', 'statistics'], ['/agent', 'agent']]) {
  await page.goto(baseUrl + route, { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  await typeAudit(name)
}
await browser.close()
