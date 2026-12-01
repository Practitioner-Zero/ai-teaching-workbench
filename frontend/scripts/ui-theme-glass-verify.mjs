// 三套主题 × 六类场景插画与全路由毛玻璃视觉回归脚本（隔离 API 夹具，不接触真实数据库或外部服务）。
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'file:///D:/AI study plan/projects/05-ai-teaching-workbench/.cache/playwright-cli/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs'

const frontendDir = fileURLToPath(new URL('../', import.meta.url))
const outputDir = fileURLToPath(new URL('../../output/playwright/glass-ui/', import.meta.url))
await mkdir(outputDir, { recursive: true })

const port = 5187
const baseUrl = `http://127.0.0.1:${port}`
const usePreview = existsSync(join(frontendDir, 'dist/index.html'))
const viteArgs = usePreview
  ? ['./node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
  : ['./node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort']

const vite = spawn(process.execPath, viteArgs, {
  cwd: frontendDir,
  stdio: ['ignore', 'pipe', 'pipe'],
})

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Vite dev server start timeout')), 20000)
  vite.stdout.on('data', (chunk) => {
    if (String(chunk).includes(String(port))) {
      clearTimeout(timer)
      resolve()
    }
  })
  vite.stderr.on('data', (chunk) => {
    const text = String(chunk)
    if (text.includes('Error')) {
      clearTimeout(timer)
      reject(new Error(text))
    }
  })
  vite.on('exit', (code) => {
    clearTimeout(timer)
    reject(new Error(`Vite exited early with code ${code}`))
  })
})

const students = [
  { id: 's1', displayName: '林同学', disambiguationNote: '高一', status: 'ACTIVE' },
  { id: 's2', displayName: '周同学', disambiguationNote: '初二', status: 'ACTIVE' },
]
const subjects = [
  { id: 'sub1', name: '高中数学', status: 'ACTIVE' },
  { id: 'sub2', name: '初中英语', status: 'ACTIVE' },
]
const summary = {
  month: '2026-11',
  configuredBaseSalaryFen: 350000,
  baseSalaryCandidateFen: 350000,
  baseSalaryStatus: 'PENDING_CONFIRMATION',
  obligationTargetMinutes: 1440,
  confirmedEffectiveMinutes: 1020,
  obligationMinutes: 1020,
  remainingObligationMinutes: 420,
  performanceMinutes: 840,
  performancePayFen: 126000,
  estimatedTotalFen: 476000,
  version: 1,
}
const mkLesson = (id, subject, type, participants, start, duration, status = 'SCHEDULED') => ({
  id,
  subject,
  lessonType: type,
  participants,
  plannedStartAt: start,
  plannedDurationMinutes: duration,
  status,
  source: 'MANUAL',
  version: 0,
})
const lessons = [
  mkLesson('l-overdue', subjects[1], 'ONE_TO_ONE', [students[1]], '2026-11-25T02:00:00Z', 60),
  mkLesson('l-next', subjects[0], 'ONE_TO_ONE', [students[0]], '2026-11-26T08:30:00Z', 90),
  mkLesson('l-evening', subjects[0], 'GROUP', students, '2026-11-26T11:00:00Z', 60),
  mkLesson('l-done', subjects[0], 'ONE_TO_ONE', [students[0]], '2026-11-24T01:00:00Z', 60, 'CONFIRMED'),
]
const salaryMonth = {
  summary,
  details: [{
    lesson: lessons[3],
    workHourRecord: {
      id: 'wh1',
      accountingOccurredAt: '2026-11-24T02:00:00Z',
      salaryMonth: '2026-11',
      plannedMinutes: 60,
      actualMinutes: 60,
      countedMinutes: 60,
      obligationMinutes: 60,
      performanceMinutes: 0,
      status: 'CONFIRMED',
    },
    performancePay: {
      calculationStatus: 'NOT_APPLICABLE',
      billableHeadcount: 1,
      performanceMinutes: 0,
      amountFen: 0,
      status: 'CONFIRMED',
    },
  }],
}
const rule = {
  id: 'r1',
  versionNumber: 1,
  effectiveFrom: '2026-11-01',
  monthlyBaseSalaryFen: 350000,
  monthlyObligationMinutes: 1440,
  bottomSalaryStrategy: 'FULL',
  shortfallDeductionPerHourFen: 0,
  oneToOneHourlyRateFen: 9000,
  durationBasis: 'ACTUAL',
  thresholdStrategy: 'SPLIT_BY_MINUTE',
  headcountBasis: 'ACTUAL_ATTENDANCE',
  groupRateBands: [{ minHeadcount: 2, maxHeadcount: 4, hourlyRateFen: 13000 }],
  outcomePolicies: [],
}

let browser
try {
  browser = await chromium.launch({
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

  let authState = 'guest' // 'guest' | 'no-workspace' | 'ready'
  let agentClarification = false
  const problems = []
  const loadedGlassAssets = new Set()

  const page = await context.newPage()
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('status of 401')) problems.push(`console: ${msg.text()}`)
  })
  page.on('response', (res) => {
    const url = res.url()
    if (url.includes('/assets/glass/')) {
      if (res.status() === 200) {
        loadedGlassAssets.add(new URL(url).pathname)
      } else {
        problems.push(`asset-http-${res.status()}: ${url}`)
      }
    } else if (res.status() >= 400 && !url.endsWith('/api/auth/me')) {
      problems.push(`http-${res.status()}: ${url}`)
    }
  })

  await context.route('**/sw.js', (route) => route.abort())
  await context.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const json = (payload, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) })

    if (path === '/api/auth/me') {
      if (authState === 'guest') return json({ code: 'UNAUTHORIZED', message: '未登录' }, 401)
      if (authState === 'no-workspace') return json({ user: { id: 'u1', username: '林老师' }, workspaces: [] })
      return json({ user: { id: 'u1', username: '林老师' }, workspaces: [{ id: 'fixture' }] })
    }
    if (path.endsWith('/bootstrap')) {
      return json({
        workspace: { id: 'fixture', teacherExternalId: 'fixture', timezone: 'Asia/Shanghai', weekStartsOn: 1 },
        students,
        subjects,
        compensationRule: rule,
      })
    }
    if (path.endsWith('/dashboard')) {
      return json({
        date: '2026-11-26',
        timezone: 'Asia/Shanghai',
        lessons: lessons.filter((item) => item.plannedStartAt.startsWith('2026-11-26')),
        counts: { scheduled: 2, confirmed: 1, cancelled: 0, pendingConfirmation: 1 },
        todaySummary: { plannedLessonCount: 3, confirmedLessonCount: 1, actualTeachingMinutes: 60, studentAttendanceCount: 1, performancePayFen: 0 },
        monthSummary: summary,
      })
    }
    if (path.includes('/salary-months/')) return json(salaryMonth)
    if (path.endsWith('/lessons')) return json(lessons)
    if (path.endsWith('/students')) return json(students)
    if (path.endsWith('/subjects')) return json(subjects)
    if (path.endsWith('/lesson-groups')) return json([{ id: 'g1', name: '周三班', status: 'ACTIVE', students }])
    if (path.endsWith('/compensation-rules')) return json({ versions: [rule] })
    if (path.endsWith('/knowledge-rules')) return json([{ id: 'k1', title: '补课约定', content: '补课时段以双方确认的时间为准。', status: 'ACTIVE', effectiveFrom: '2026-11-01', updatedAt: '2026-11-10T02:00:00Z', version: 1 }])
    if (/\/agent\/conversations\/[^/]+$/.test(path)) {
      if (!agentClarification) return json({ items: [], nextOffset: null })
      return json({
        items: [{
          requestId: '11111111-1111-4111-8111-111111111111',
          conversationId: '22222222-2222-4222-8222-222222222222',
          message: '帮我排一节数学课',
          state: 'AWAITING_CLARIFICATION',
          response: {
            answer: '可以，我先核对一些排课信息。',
            mode: 'CLARIFICATION_REQUIRED',
            clarification: {
              questionId: '33333333-3333-4333-8333-333333333333',
              title: '先确认哪位同学',
              reason: '排课需要明确学生姓名',
              fields: [{ id: 'studentId', label: '上课学生', type: 'select', required: true, options: students.map((s) => ({ value: s.id, label: s.displayName })) }],
            },
            steps: [],
            traceId: 'FIXTURE-CLARIFY',
          },
          createdAt: '2026-11-26T02:00:00Z',
        }],
        nextOffset: null,
      })
    }
    if (path.endsWith('/agent/conversations')) return json({ items: [], nextOffset: null })
    return json({ ok: true })
  })

  // 1. Entry: Login, Register & Theme Switch on Login
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(450)
  await page.screenshot({ path: join(outputDir, '00-login-390.png') })

  for (const [themeCode, label] of [['b', '冷杉青岚'], ['c', '月影星灰'], ['a', '冰川雾蓝']]) {
    await page.getByRole('button', { name: '选择界面主题' }).click()
    await page.getByRole('button', { name: new RegExp(label) }).click()
    await page.waitForTimeout(350)
    const bg = await page.locator('.auth-page').evaluate((el) => getComputedStyle(el).backgroundImage)
    if (!bg.includes(`/assets/glass/${themeCode}-entry.webp`)) {
      problems.push(`auth-theme-${themeCode}-bg-mismatch: ${bg}`)
    }
    if (themeCode !== 'a') {
      await page.screenshot({ path: join(outputDir, `00-login-theme-${themeCode}-390.png`) })
    }
  }

  await page.getByRole('button', { name: '创建账号', exact: true }).click()
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outputDir, '00-register-390.png') })

  // 2. First-time workspace setup (bottom nav must stay hidden, entry scene active across themes)
  authState = 'no-workspace'
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(450)
  const navDuringSetup = await page.locator('.bottom-nav').count()
  if (navDuringSetup !== 0) problems.push(`setup-nav-visible: count=${navDuringSetup}`)
  await page.screenshot({ path: join(outputDir, '00-setup-390.png') })

  // 3. Ready workspace: verify all 18 theme × scene combinations + core routes + viewports
  authState = 'ready'
  const mainRoutes = [
    ['/', '01-today', 'today'],
    ['/calendar', '02-calendar', 'calendar'],
    ['/statistics', '03-statistics', 'statistics'],
    ['/agent', '04-agent', 'agent'],
    ['/settings', '05-settings', 'settings'],
  ]
  const subRoutes = [
    ['/settings/students', '06-students'],
    ['/settings/subjects', '07-subjects'],
    ['/settings/lesson-groups', '08-groups'],
    ['/settings/compensation', '09-compensation'],
    ['/settings/knowledge-rules', '10-knowledge'],
  ]

  // Check all 3 themes across all 6 scenes (entry already checked above; now today/calendar/statistics/agent/settings)
  const themeMeta = [
    ['a', '冰川雾蓝'],
    ['b', '冷杉青岚'],
    ['c', '月影星灰'],
  ]

  for (const [themeCode, themeLabel] of themeMeta) {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '选择界面主题' }).click()
    await page.getByRole('button', { name: new RegExp(themeLabel) }).click()
    await page.waitForTimeout(350)

    const rootTheme = await page.evaluate(() => document.documentElement.dataset.theme)
    if (rootTheme !== themeCode) problems.push(`root-dataset-theme-mismatch: expected ${themeCode}, got ${rootTheme}`)

    for (const [route, shotPrefix, sceneKey] of mainRoutes) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(450)
      const check = await page.evaluate(async ([t, s]) => {
        const shell = document.querySelector('.app-shell')
        const bg = shell ? getComputedStyle(shell).backgroundImage : ''
        const expectedUrl = `/assets/glass/${t}-${s}.webp`
        const img = new Image()
        img.src = expectedUrl
        await img.decode().catch(() => {})
        return {
          bgMatches: bg.includes(expectedUrl),
          bg,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
        }
      }, [themeCode, sceneKey])

      if (!check.bgMatches) problems.push(`bg-mismatch [${themeCode}/${sceneKey}]: ${check.bg}`)
      if (check.naturalWidth !== 1440 || check.naturalHeight !== 1920) {
        problems.push(`asset-dim-mismatch [${themeCode}/${sceneKey}]: ${check.naturalWidth}x${check.naturalHeight}`)
      }

      if (themeCode === 'a') {
        await page.screenshot({ path: join(outputDir, `${shotPrefix}-390.png`) })
      } else {
        await page.screenshot({ path: join(outputDir, `16-theme-${themeCode}-${sceneKey}-390.png`) })
        if (sceneKey === 'today') {
          await page.screenshot({ path: join(outputDir, `16-theme-${themeCode}-390.png`) })
        }
      }
    }
  }

  // Restore theme A and test sub-routes + multi-viewport (320, 390, 768, 1440) + interactive sheets/popovers
  await page.evaluate(() => window.localStorage.setItem('teacher-workbench.theme', 'a'))
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })

  for (const [route, shotPrefix] of subRoutes) {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(350)
    await page.screenshot({ path: join(outputDir, `${shotPrefix}-390.png`) })
  }

  // Desktop 1440 & Tablet 768 & Narrow 320 overflow + background coverage checks
  for (const [width, height] of [[320, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    for (const [route, shotPrefix] of [...mainRoutes, ...subRoutes]) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(120)
      const overflow = await page.evaluate(() => {
        const root = document.querySelector('.screen') ?? document.body
        return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth }
      })
      if (overflow.scrollWidth > overflow.clientWidth + 1) {
        problems.push(`overflow-${width} [${route}]: ${overflow.scrollWidth} > ${overflow.clientWidth}`)
      }
      if (width === 1440) {
        await page.screenshot({ path: join(outputDir, `${shotPrefix}-1440.png`) })
      }
    }
  }

  // Also capture desktop 1440 in Theme B and Theme C on Today to prove desktop background spans 100% seamlessly
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const [themeCode, label] of [['b', '冷杉青岚'], ['c', '月影星灰'], ['a', '冰川雾蓝']]) {
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: '选择界面主题' }).click()
    await page.getByRole('button', { name: new RegExp(label) }).click()
    await page.waitForTimeout(350)
    if (themeCode !== 'a') {
      await page.screenshot({ path: join(outputDir, `16-theme-${themeCode}-today-1440.png`) })
    }
  }

  // Interactive flows at 390x844
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${baseUrl}/calendar`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(350)

  // Month view
  await page.getByRole('radio', { name: '月' }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(outputDir, '13-calendar-month-390.png') })

  // Create lesson drawer + Date picker popover
  await page.getByRole('button', { name: /排一节课/ }).click()
  await page.locator('[role="dialog"]').waitFor({ state: 'visible' })
  await page.waitForTimeout(350)
  await page.screenshot({ path: join(outputDir, '11-calendar-drawer-390.png') })

  await page.locator('[role="dialog"]').getByRole('button', { name: '打开日期选择' }).click()
  await page.locator('.themed-date-popover').waitFor({ state: 'visible' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(outputDir, '12-date-picker-390.png') })
  await page.getByRole('button', { name: '关闭选择' }).click()
  await page.keyboard.press('Escape')

  // Record lesson sheet on Today
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: '记录上课', exact: true }).click()
  await page.locator('[role="dialog"]').waitFor({ state: 'visible' })
  await page.waitForTimeout(350)
  await page.screenshot({ path: join(outputDir, '17-record-390.png') })
  await page.keyboard.press('Escape')

  // Agent history popover + clarification card
  await page.goto(`${baseUrl}/agent`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: '记录', exact: true }).click()
  await page.locator('.agent-history-popover').waitFor({ state: 'visible' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: join(outputDir, '14-agent-history-390.png') })
  await page.keyboard.press('Escape')

  agentClarification = true
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(outputDir, '15-agent-form-390.png') })

  // Full Agent end-to-end conversation + interrupt & retry simulation
  agentClarification = false
  await page.evaluate(() => sessionStorage.clear())
  await page.goto(`${baseUrl}/agent`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(350)

  // 1) Interactive fanned deck + category filter tabs + preset fill + clear draft
  await page.getByRole('tab', { name: '排课', exact: true }).click()
  const schedulePresetCount = await page.locator('.agent-preset-row').count()
  if (schedulePresetCount !== 2) problems.push(`agent-preset-filter-mismatch: count=${schedulePresetCount}`)
  await page.getByRole('button', { name: /填入编辑：明天晚上 7 点/ }).click()
  const filledDraft = await page.getByRole('textbox', { name: '告诉助手你的需求' }).inputValue()
  if (!filledDraft.includes('明天晚上 7 点')) problems.push('agent-preset-fill-failed')
  await page.getByRole('button', { name: '清空输入' }).click()
  if ((await page.getByRole('textbox', { name: '告诉助手你的需求' }).inputValue()) !== '') problems.push('agent-clear-draft-failed')

  // 2) Install streaming harness in page to test thinking -> mid-stream stop -> edit/regenerate -> timeout cancel-and-retry -> multi-step
  await page.route('**/api/workspaces/fixture/agent/candidates/*/status', (route) => {
    const id = route.request().url().split('/').at(-2)
    return route.fulfill({ json: { id, kind: 'LESSON', status: 'READY_FOR_CONFIRMATION', expiresAt: '2099-10-14T06:00:00Z' } })
  })
  await page.evaluate(() => {
    const originalFetch = window.fetch
    window.__sim = { calls: [], controllers: [], snapshots: {}, cancels: [] }
    window.fetch = async (input, init) => {
      const url = String(input)
      if (/\/api\/agent\/runs\/(status|cancel)$/.test(url)) {
        const body = JSON.parse(init.body)
        const isCancel = url.endsWith('/cancel')
        if (isCancel) window.__sim.cancels.push(body)
        const snap = window.__sim.snapshots[body.requestId] ?? (isCancel ? { state: 'CANCELLED' } : { state: 'UNKNOWN' })
        return Response.json({ ...body, ...snap })
      }
      if (!url.endsWith('/api/agent/chat/stream')) return originalFetch(input, init)
      const call = { body: JSON.parse(init.body), aborted: false }
      window.__sim.calls.push(call)
      return new Response(new ReadableStream({
        start(controller) {
          window.__sim.controllers.push(controller)
          init.signal.addEventListener('abort', () => {
            call.aborted = true
            try { controller.error(new DOMException('Aborted', 'AbortError')) } catch {}
          }, { once: true })
        },
      }), { headers: { 'Content-Type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
    }
  })
  const emitSim = (idx, events, close = false) => page.evaluate(({ idx, events, close }) => {
    const ctrl = window.__sim.controllers[idx]
    for (const ev of events) {
      ctrl.enqueue(new TextEncoder().encode('data: ' + (ev === '[DONE]' ? ev : JSON.stringify(ev)) + '\n\n'))
    }
    if (close) ctrl.close()
  }, { idx, events, close })

  // Quick intent pill -> Send -> Thinking bubble appears -> Stop before text -> Interrupted note + Retry bar!
  await page.getByRole('button', { name: '排单次课', exact: true }).click()
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__sim.calls.length === 1)
  await page.locator('.agent-thinking-card').waitFor({ state: 'visible' })
  await page.screenshot({ path: join(outputDir, '19-agent-thinking-390.png') })

  await page.getByRole('button', { name: '停止回复' }).click()
  await page.getByRole('button', { name: '重新生成' }).waitFor({ state: 'visible' })
  await page.locator('.agent-interrupted-note').waitFor({ state: 'visible' })
  await page.screenshot({ path: join(outputDir, '20-agent-stopped-retry-390.png') })

  // Click 编辑重发 -> puts original prompt back into composer!
  await page.getByRole('button', { name: '编辑重发' }).click()
  const restoredText = await page.getByRole('textbox', { name: '告诉助手你的需求' }).inputValue()
  if (!restoredText.includes('高中数学')) problems.push(`agent-edit-resend-mismatch: ${restoredText}`)
  await page.getByRole('button', { name: '清空输入' }).click()

  // Click 重新生成 -> sends a brand-new requestId!
  await page.getByRole('button', { name: '重新生成' }).click()
  await page.waitForFunction(() => window.__sim.calls.length === 2)
  const idsCheck = await page.evaluate(() => window.__sim.calls[0].body.requestId !== window.__sim.calls[1].body.requestId)
  if (!idsCheck) problems.push('agent-retry-reused-request-id')

  // Simulate timeout failure -> UNKNOWN state -> Click 中止并重试 -> cancels run #2 and auto-starts run #3!
  await emitSim(1, [
    { type: 'start', messageId: 'm2' },
    { type: 'text-start', id: 't2' },
    { type: 'text-delta', id: 't2', delta: '正在检索周三晚间时段…' },
    { type: 'data-failure', data: { code: 'AGENT_REQUEST_TIMEOUT', status: 504, traceId: 'sim-timeout' } },
    { type: 'error', errorText: 'timeout' },
    '[DONE]',
  ], true)
  await page.getByRole('button', { name: '中止并重试' }).waitFor({ state: 'visible' })
  await page.getByRole('button', { name: '中止并重试' }).click()
  await page.waitForFunction(() => window.__sim.cancels.length >= 2 && window.__sim.calls.length === 3)

  // Complete run #3 with multi-step plan + lesson candidate + follow-up chips!
  const lessonCandidate = {
    kind: 'LESSON',
    id: 'cand-lesson-1',
    status: 'READY_FOR_CONFIRMATION',
    expiresAt: '2099-10-14T06:00:00Z',
    preview: {
      subject: subjects[0],
      lessonType: 'ONE_TO_ONE',
      participants: [students[0]],
      plannedStartAt: '2026-11-27T11:00:00Z',
      plannedDurationMinutes: 90,
    },
  }
  const fullAnswer = '**排课冲突检查通过**\n已为你准备好明晚 19:00 的高中数学一对一排课建议，确认下方卡片即可正式写入日历。'
  await emitSim(2, [
    { type: 'start', messageId: 'm3' },
    { type: 'text-start', id: 't3' },
    { type: 'text-delta', id: 't3', delta: fullAnswer },
    { type: 'text-end', id: 't3' },
    {
      type: 'data-result',
      data: {
        answer: fullAnswer,
        mode: 'QUERY_OR_CANDIDATE',
        traceId: 'sim-ok',
        candidates: [lessonCandidate],
        steps: [
          { id: 'step-1', label: '核对学生与晚间课程冲突', status: 'RESULT_RETURNED', candidateIds: [] },
          { id: 'step-2', label: '生成高中数学一对一排课待确认单', status: 'AWAITING_CONFIRMATION', candidateIds: ['cand-lesson-1'] },
        ],
      },
    },
    { type: 'finish', finishReason: 'stop' },
    '[DONE]',
  ], true)
  await page.locator('.agent-steps').waitFor({ state: 'visible' })
  await page.getByRole('link', { name: /去排课日历核对/ }).waitFor({ state: 'visible' })
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(outputDir, '21-agent-multistep-reply-390.png') })

  // Contrast audit across themes A, B, C on opaque/control surfaces
  const contrastIssues = []
  for (const themeCode of ['a', 'b', 'c']) {
    await page.evaluate((t) => window.localStorage.setItem('teacher-workbench.theme', t), themeCode)
    for (const route of ['/', '/statistics', '/settings']) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(250)
      const issues = await page.evaluate(() => {
        const parse = (value) => {
          const match = value.match(/rgba?\(([^)]+)\)/)
          if (!match) return null
          const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number)
          return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
        }
        const lum = ({ r, g, b }) => {
          const ch = (c) => {
            const s = c / 255
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          }
          return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
        }
        const bad = []
        for (const node of document.querySelectorAll('.screen *')) {
          const text = Array.from(node.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('')
          if (!text) continue
          const style = getComputedStyle(node)
          if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.2) continue
          const rect = node.getBoundingClientRect()
          if (!rect.width || !rect.height) continue
          const fg = parse(style.color)
          if (!fg || fg.a < 0.5) continue
          let bg = null
          let cur = node
          while (cur && cur !== document.documentElement) {
            const cs = getComputedStyle(cur)
            if (cs.backgroundImage !== 'none') { bg = 'image'; break }
            const p = parse(cs.backgroundColor)
            if (p && p.a > 0.85) { bg = p; break }
            cur = cur.parentElement
          }
          if (!bg || bg === 'image') continue
          const l1 = lum(fg)
          const l2 = lum(bg)
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
          const fs = parseFloat(style.fontSize)
          const min = fs >= 24 || (fs >= 18.66 && Number(style.fontWeight) >= 600) ? 3 : 4.5
          if (ratio < min) bad.push(`${text.slice(0, 16)}(${ratio.toFixed(2)}<${min})`)
        }
        return bad
      })
      if (issues.length) contrastIssues.push(`${themeCode}:${route} -> ${issues.join(', ')}`)
    }
  }

  console.log(`Loaded glass assets (${loadedGlassAssets.size}/18):`, [...loadedGlassAssets].sort().join(', '))
  console.log('Contrast issues:', contrastIssues.length ? contrastIssues.join(' | ') : 'none')
  console.log('Problems:', problems.length ? problems.join(' | ') : 'none')

  if (loadedGlassAssets.size < 18 || problems.length > 0 || contrastIssues.length > 0) {
    process.exitCode = 1
  }
} finally {
  if (browser) await browser.close().catch(() => {})
  vite.kill()
}
