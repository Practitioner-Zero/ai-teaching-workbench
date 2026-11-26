// 隔离视觉核对：拦截全部 API，仅渲染合成数据，不接触真实账号或数据库。
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'file:///D:/AI study plan/projects/05-ai-teaching-workbench/.cache/playwright-cli/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs'

const baseUrl = process.env.UI_BASE_URL ?? 'http://127.0.0.1:5179'
const output = new URL('../output/playwright/ui-v2/', import.meta.url)
const outputDir = fileURLToPath(output)
await mkdir(outputDir, { recursive: true })

const students = [
  { id: 's1', displayName: '林小满', disambiguationNote: '三年级', status: 'ACTIVE' },
  { id: 's2', displayName: '周砚秋', disambiguationNote: '初二', status: 'ACTIVE' },
  { id: 's3', displayName: '陈一诺', disambiguationNote: '六年级', status: 'ACTIVE' },
]
const subjects = [
  { id: 'subject1', name: '数学', status: 'ACTIVE' },
  { id: 'subject2', name: '英语', status: 'ACTIVE' },
]
const summary = {
  month: '2026-11', configuredBaseSalaryFen: 620000, baseSalaryCandidateFen: 620000,
  baseSalaryStatus: 'PENDING_CONFIRMATION', obligationTargetMinutes: 2400,
  confirmedEffectiveMinutes: 1980, obligationMinutes: 2400, remainingObligationMinutes: 420,
  performanceMinutes: 720, performancePayFen: 146000, estimatedTotalFen: 766000, version: 3,
}
const lesson = (id, subject, type, participants, start, duration, status = 'SCHEDULED') => ({
  id, subject, lessonType: type, participants, plannedStartAt: start, plannedDurationMinutes: duration, status, source: 'MANUAL', version: 0,
})
const lessons = [
  lesson('l1', subjects[0], 'ONE_TO_ONE', [students[0]], '2026-11-17T00:30:00Z', 90),
  lesson('l2', subjects[1], 'GROUP', students.slice(1), '2026-11-17T02:00:00Z', 60),
  lesson('l3', subjects[0], 'GROUP', students, '2026-11-16T01:00:00Z', 60),
  lesson('l4', subjects[1], 'ONE_TO_ONE', [students[2]], '2026-11-18T09:00:00Z', 45),
]
const salaryMonth = {
  summary,
  details: [{
    lesson: lessons[2],
    workHourRecord: { id: 'wh1', accountingOccurredAt: '2026-11-16T02:00:00Z', salaryMonth: '2026-11', plannedMinutes: 60, actualMinutes: 60, countedMinutes: 60, obligationMinutes: 60, performanceMinutes: 0, status: 'CONFIRMED' },
    performancePay: { calculationStatus: 'NOT_APPLICABLE', billableHeadcount: 3, performanceMinutes: 0, status: 'CONFIRMED' },
  }, {
    lesson: lessons[0],
    workHourRecord: { id: 'wh2', accountingOccurredAt: '2026-11-17T02:00:00Z', salaryMonth: '2026-11', plannedMinutes: 90, actualMinutes: 90, countedMinutes: 90, obligationMinutes: 0, performanceMinutes: 90, status: 'CONFIRMED' },
    performancePay: { id: 'pp2', calculationStatus: 'CALCULATED', billableHeadcount: 1, performanceMinutes: 90, hourlyRateFen: 10000, amountFen: 15000, status: 'CONFIRMED' },
  }],
}
const agentResponse = {
  answer: '本周已确认 3 节课，共 210 分钟。其中绩效课时 90 分钟，按当前规则预计 150 元。',
  mode: 'QUERY_OR_CANDIDATE',
  steps: [
    { id: 'step-1', label: '分析问题类型', status: 'RESULT_RETURNED', candidateIds: [] },
    { id: 'step-2', label: '查询课程与课酬', status: 'RESULT_RETURNED', candidateIds: [] },
  ],
  traceId: 'FIXTURE-AGENT',
}
const agentHistory = {
  items: [{
    requestId: '11111111-1111-4111-8111-111111111111',
    conversationId: '22222222-2222-4222-8222-222222222222',
    message: '这周我上了多少课，绩效课酬是多少？',
    state: 'COMPLETED',
    response: agentResponse,
    createdAt: '2026-11-17T02:00:00Z',
  }],
  nextOffset: null,
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-device-scale-factor=2'],
})
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block' })
let authorized = false
let emptyCatalog = false
let errorDashboard = false
let delayDashboard = 0
const problems = []
const page = await context.newPage()
page.on('pageerror', (error) => problems.push('pageerror: ' + error.message))
page.on('console', (message) => { if (message.type() === 'error') problems.push('console: ' + message.text()) })
page.on('response', (response) => { if (response.status() >= 400) problems.push('http ' + response.status() + ' ' + response.url()) })

await context.route('**/sw.js', (route) => route.abort())
await context.route('**/api/**', async (route) => {
  const url = new URL(route.request().url())
  const path = url.pathname
  if (!path.startsWith('/api/')) return route.continue()
  const json = (payload, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) })
  if (path === '/api/auth/me') return authorized
    ? json({ user: { id: 'u1', username: '林老师' }, workspaces: [{ id: 'fixture' }] })
    : json({ code: 'UNAUTHORIZED', message: '未登录' }, 401)
  if (path.endsWith('/bootstrap')) return json({
    workspace: { id: 'fixture', teacherExternalId: 'fixture', timezone: 'Asia/Shanghai', weekStartsOn: 1 },
    students: emptyCatalog ? [] : students, subjects,
    compensationRule: { id: 'rule1', versionNumber: 3, effectiveFrom: '2026-09-01', monthlyBaseSalaryFen: 620000, monthlyObligationMinutes: 2400, oneToOneHourlyRateFen: 10000, durationBasis: 'ACTUAL', headcountBasis: 'ACTUAL_ATTENDANCE', groupRateBands: [{ minHeadcount: 2, maxHeadcount: 3, hourlyRateFen: 13000 }, { minHeadcount: 4, maxHeadcount: 6, hourlyRateFen: 16000 }] },
  })
  if (path.endsWith('/dashboard')) {
    if (delayDashboard) await new Promise((resolve) => setTimeout(resolve, delayDashboard))
    if (errorDashboard) return json({ code: 'SERVICE_UNAVAILABLE', message: '课表暂时没有取到，教学记录不会因此丢失。', traceId: 'FIXTURE-500' }, 500)
    return json({
      date: '2026-11-17', timezone: 'Asia/Shanghai', lessons: lessons.filter((item) => item.plannedStartAt.startsWith('2026-11-17')),
      counts: { scheduled: 3, confirmed: 6, cancelled: 0, pendingConfirmation: 2 },
      todaySummary: { plannedLessonCount: 2, confirmedLessonCount: 1, actualTeachingMinutes: 150, studentAttendanceCount: 3, performancePayFen: 15000 },
      monthSummary: summary,
    })
  }
  if (path.includes('/salary-months/')) return json(salaryMonth)
  if (path.endsWith('/knowledge-rules')) return json([{ id: 'k1', title: '班课不足三人按一对一计', content: '学生临时缺席导致不足三人时，按实际到课人数计费，需在课后记录中说明。', status: 'ACTIVE', effectiveFrom: '2026-09-01', updatedAt: '2026-10-02T02:00:00Z', version: 2 }])
  if (path.endsWith('/lesson-groups')) return json([{ id: 'g1', name: '周三晚自习小班', status: 'ACTIVE', students: students.slice(1) }])
  if (/\/agent\/conversations\/[^/]+$/.test(path)) return json(agentHistory)
  if (path.endsWith('/agent/conversations')) return json({ items: [], nextOffset: null })
  if (path.endsWith('/lessons')) return json(lessons)
  if (path.endsWith('/compensation-rules')) return json({ rules: [], current: null })
  if (path.endsWith('/students') || path.endsWith('/subjects')) return json([])
  return json({ code: 'NOT_FOUND', message: 'fixture' }, 404)
})

async function shoot(name, width = 390) {
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(outputDir, `${name}-${width}.png`), fullPage: true })
}

await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await shoot('login')
const loginStyles = await page.evaluate(() => {
  const read = (placeholder) => {
    const input = document.querySelector(`input[placeholder="${placeholder}"]`)
    if (!input) return { placeholder, missing: true }
    const root = input.closest('.rt-TextFieldRoot')
    const style = getComputedStyle(input)
    const placeholderStyle = getComputedStyle(input, '::placeholder')
    const rootStyle = root ? getComputedStyle(root) : null
    const inputBox = input.getBoundingClientRect()
    const rootBox = root?.getBoundingClientRect()
    return {
      placeholder,
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      placeholderFontSize: placeholderStyle.fontSize,
      placeholderColor: placeholderStyle.color,
      rootHeight: rootBox ? Math.round(rootBox.height) : null,
      inputHeight: Math.round(inputBox.height),
      rootPadding: rootStyle?.padding ?? null,
      rootBorder: rootStyle?.border ?? null,
    }
  }
  return [read('请输入账号名称'), read('请输入登录密码')]
})
console.log('login styles:', JSON.stringify(loginStyles))
await page.getByRole('button', { name: '创建账号', exact: true }).click()
await page.waitForTimeout(200)
await page.screenshot({ path: join(outputDir, 'login-register-390.png'), fullPage: true })
await page.getByPlaceholder('请输入账号名称').fill('a')
await page.getByPlaceholder('请输入登录密码').fill('123')
await page.getByRole('button', { name: '创建并进入工作台' }).click()
await page.waitForTimeout(150)
await page.screenshot({ path: join(outputDir, 'login-validation-390.png'), fullPage: true })
console.log('validation focus:', await page.evaluate(() => {
  const active = document.activeElement
  return active instanceof HTMLInputElement
    ? { placeholder: active.placeholder, invalid: active.getAttribute('aria-invalid') }
    : { tag: active?.tagName, invalid: null }
}))
console.log('login text:', (await page.locator('body').innerText()).slice(0, 120).replace(/\s+/g, ' '))
console.log('problems so far:', problems.join(' | ') || 'none')

authorized = true
await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await page.locator('.obligation-card').waitFor({ state: 'visible', timeout: 10000 })
await shoot('today')
console.log('today text:', (await page.locator('.screen').innerText()).slice(0, 140).replace(/\s+/g, ' '))
try {
  await page.getByRole('button', { name: /排一节课/ }).first().click({ timeout: 8000 })
  await page.waitForTimeout(600)
  await shoot('sheet-create')
  const sheetBox = await page.locator('[role="dialog"]').boundingBox()
  const sheetStyle = await page.locator('[role="dialog"]').evaluate((node) => {
    const style = getComputedStyle(node)
    return { backgroundColor: style.backgroundColor, color: style.color, position: style.position }
  })
  console.log('sheet viewport box:', JSON.stringify(sheetBox))
  console.log('sheet style:', JSON.stringify(sheetStyle))
  await page.screenshot({ path: join(outputDir, 'sheet-create-viewport-390.png') })
  await page.keyboard.press('Escape')
  let closed = true
  try {
    await page.locator('[role="dialog"]').waitFor({ state: 'detached', timeout: 2500 })
  } catch {
    closed = false
  }
  console.log('sheet closed:', closed)
} catch (error) {
  console.log('sheet open failed:', error.message.split('\n')[0])
}

for (const [route, name] of [['/calendar', 'calendar'], ['/statistics', 'statistics'], ['/agent', 'agent'], ['/settings', 'settings'], ['/settings/students', 'students']]) {
  await page.goto(baseUrl + route, { waitUntil: 'networkidle' })
  await shoot(name)
  if (name === 'agent') {
    const text = await page.locator('.agent-conversation').innerText()
    const leaked = ['已返回结果', '分析问题类型', '查询课程与课酬'].filter((value) => text.includes(value))
    console.log('agent internal-step leak:', leaked.length ? leaked.join(', ') : 'none')
    console.log('agent transcript height:', await page.locator('.agent-transcript').evaluate((node) => Math.round(node.getBoundingClientRect().height)))
    const composer = page.getByLabel('告诉助手你的需求')
    await composer.fill('第一行\n第二行\n第三行\n第四行')
    const grownHeight = await composer.evaluate((node) => Math.round(node.getBoundingClientRect().height))
    await composer.fill('')
    await page.waitForTimeout(100)
    const resetHeight = await composer.evaluate((node) => Math.round(node.getBoundingClientRect().height))
    console.log('agent composer heights:', JSON.stringify({ grownHeight, resetHeight }))
    const historyTrigger = page.getByRole('button', { name: '记录' })
    await historyTrigger.click()
    await page.locator('.agent-history-popover').waitFor({ state: 'visible' })
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(outputDir, 'agent-history-390.png') })
    const historyBox = await page.locator('.agent-history-popover').evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return { top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom), left: Math.round(rect.left) }
    })
    console.log('agent history popover:', JSON.stringify(historyBox))
    await page.keyboard.press('Escape')
    await page.locator('.agent-history-popover').waitFor({ state: 'detached' })
    console.log('agent history focus returned:', await historyTrigger.evaluate((node) => node === document.activeElement))
    await page.getByRole('button', { name: '新对话' }).click()
    await page.locator('.agent-hero').waitFor({ state: 'visible' })
    await page.waitForTimeout(250)
    await page.screenshot({ path: join(outputDir, 'agent-empty-390.png') })
  }
}

for (const width of [390, 320]) {
  await page.setViewportSize({ width, height: 844 })
  await page.goto(baseUrl + '/calendar', { waitUntil: 'networkidle' })
  const dateTrigger = page.getByRole('button', { name: '打开日期选择' }).first()
  await dateTrigger.click()
  await page.locator('.themed-date-popover').waitFor({ state: 'visible' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outputDir, `date-popover-${width}.png`) })
  const dateLayout = await page.evaluate(() => {
    const box = (selector) => {
      const node = document.querySelector(selector)
      if (!node) return null
      const rect = node.getBoundingClientRect()
      return { top: Math.round(rect.top), right: Math.round(rect.right), bottom: Math.round(rect.bottom), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) }
    }
    const overlaps = (first, second) => first && second
      ? !(first.right <= second.left || second.right <= first.left || first.bottom <= second.top || second.bottom <= first.top)
      : null
    const header = box('.themed-popover-header')
    const close = box('.themed-popover-close')
    const nav = box('.themed-date-popover .rdp-nav')
    const caption = box('.themed-date-popover .rdp-month_caption')
    const popover = box('.themed-date-popover')
    const bottomNav = box('.bottom-nav')
    return {
      header, close, nav, caption, popover,
      closeOverlapsNav: overlaps(close, nav),
      closeOverlapsCaption: overlaps(close, caption),
      popoverOverlapsBottomNav: overlaps(popover, bottomNav),
    }
  })
  console.log(`date layout ${width}:`, JSON.stringify(dateLayout))
  await page.getByRole('button', { name: '关闭选择' }).click()
  await page.locator('.themed-date-popover').waitFor({ state: 'detached' })
  console.log(`date focus returned ${width}:`, await dateTrigger.evaluate((node) => node === document.activeElement))
}

await page.goto(baseUrl + '/settings', { waitUntil: 'networkidle' })
await page.locator('.screen').evaluate((node) => { node.scrollTop = node.scrollHeight })
await page.waitForTimeout(200)
await page.screenshot({ path: join(outputDir, 'settings-bottom-390.png'), fullPage: true })

await page.getByRole('button', { name: '选择界面主题' }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: join(outputDir, 'theme-popover-viewport-390.png') })
await page.keyboard.press('Escape')

await page.goto(baseUrl + '/calendar', { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /^筛选/ }).click()
await page.waitForTimeout(250)
await page.screenshot({ path: join(outputDir, 'calendar-filter-viewport-390.png') })
await page.keyboard.press('Escape')

await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await shoot('today', 320)
await page.goto(baseUrl + '/agent', { waitUntil: 'networkidle' })
await shoot('agent', 320)
await page.goto(baseUrl + '/settings', { waitUntil: 'networkidle' })
await shoot('settings', 320)
await page.goto(baseUrl + '/settings/students', { waitUntil: 'networkidle' })
await shoot('students', 320)

emptyCatalog = true
await page.setViewportSize({ width: 390, height: 844 })
await page.goto(baseUrl + '/settings/students', { waitUntil: 'networkidle' })
await shoot('students-empty')

emptyCatalog = false
errorDashboard = true
await page.goto(baseUrl + '/', { waitUntil: 'networkidle' })
await shoot('today-error')

errorDashboard = false
delayDashboard = 2400
await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(350)
await page.screenshot({ path: join(outputDir, 'today-loading-390.png'), fullPage: true })
await page.waitForTimeout(2600)

console.log(problems.length ? problems.join('\n') : 'no console errors')
await browser.close()
