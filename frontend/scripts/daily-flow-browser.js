// Isolated browser fixture: all API traffic is intercepted; no real account or database.
async (page) => {
  const errors = []
  const requests = []
  const unknownRequests = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => { if ('serviceWorker' in navigator) navigator.serviceWorker.register = async () => ({}) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.clock.setFixedTime(new Date('2026-10-13T06:00:00Z'))
  const students = [{ id: 's1', displayName: '测试学生甲', status: 'ACTIVE' }, { id: 's2', displayName: '测试学生乙', status: 'ACTIVE' }]
  const subject = { id: 'subject1', name: '数学', status: 'ACTIVE' }
  const summary = {
    month: '2026-10', configuredBaseSalaryFen: 300000, baseSalaryCandidateFen: 300000,
    baseSalaryStatus: 'CALCULATING', obligationTargetMinutes: 1200, confirmedEffectiveMinutes: 60,
    obligationMinutes: 60, remainingObligationMinutes: 1140, performanceMinutes: 0,
    performancePayFen: 0, estimatedTotalFen: 300000, version: 1,
  }
  const bootstrap = {
    workspace: { id: 'fixture', teacherExternalId: 'fixture', timezone: 'Asia/Shanghai', weekStartsOn: 1 },
    students, subjects: [subject],
    compensationRule: { id: 'rule1', versionNumber: 1, effectiveFrom: '2026-10-01', monthlyBaseSalaryFen: 300000,
      monthlyObligationMinutes: 1200, oneToOneHourlyRateFen: 10000, durationBasis: 'ACTUAL', headcountBasis: 'ACTUAL_ATTENDANCE', groupRateBands: [] },
  }
  const lessons = [
    { id: 'ended', subject, lessonType: 'ONE_TO_ONE', participants: [students[0]], plannedStartAt: '2026-10-13T01:00:00Z', plannedDurationMinutes: 60, status: 'SCHEDULED', source: 'MANUAL', version: 0 },
    { id: 'future', subject, lessonType: 'ONE_TO_ONE', participants: [students[1]], plannedStartAt: '2026-10-13T08:00:00Z', plannedDurationMinutes: 60, status: 'SCHEDULED', source: 'MANUAL', version: 0 },
    { id: 'blocked', subject, lessonType: 'GROUP', participants: students, plannedStartAt: '2026-10-12T01:00:00Z', plannedDurationMinutes: 60, status: 'SCHEDULED', source: 'MANUAL', version: 0 },
  ]
  const details = []
  let failNextCreate = true
  let failNextConfirm = true
  let failNextStudentCreate = true
  let failNextUpdate = true
  let createdLessonCount = 0
  await page.context().unroute('**/sw.js')
  await page.context().unroute('**/api/**')
  await page.context().route('**/sw.js', (route) => route.abort())
  await page.context().route('**/api/**', async (route) => {
    const req = route.request()
    const rawUrl = req.url()
    const path = rawUrl.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    if (!path.startsWith('/api/')) return route.continue()
    const queryValue = (name) => {
      const match = rawUrl.match(new RegExp(`[?&]${name}=([^&]+)`))
      return match ? decodeURIComponent(match[1]) : null
    }
    const method = req.method()
    const body = req.postDataJSON()
    requests.push({ path, method, body, idempotencyKey: req.headers()['idempotency-key'] })
    const json = (payload, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) })
    if (path === '/api/auth/me') return json({ user: { id: 'fixture-user', username: '交互验证' }, workspaces: [{ id: 'fixture' }] })
    if (path.includes('/agent/conversations')) return json({ items: [], nextOffset: null })
    if (path.endsWith('/bootstrap')) return json(bootstrap)
    if (path.endsWith('/lesson-groups')) return json([{ id: 'g1', name: '测试班组', status: 'ACTIVE', students }])
    if (path.endsWith('/students') && method === 'POST') {
      if (failNextStudentCreate) { failNextStudentCreate = false; return json({ code: 'SERVICE_UNAVAILABLE', message: 'Test fixture unavailable' }, 503) }
      const student = { id: `s${students.length + 1}`, displayName: body.displayName, disambiguationNote: body.disambiguationNote, status: 'ACTIVE' }
      students.push(student)
      return json(student)
    }
    if (path.endsWith('/subjects') && method === 'POST') {
      const createdSubject = { id: 'subject2', name: body.name, status: 'ACTIVE' }
      bootstrap.subjects.push(createdSubject)
      return json(createdSubject)
    }
    if (path.endsWith('/dashboard')) return json({ date: '2026-10-13', timezone: 'Asia/Shanghai', lessons: lessons.filter((lesson) => lesson.plannedStartAt.startsWith('2026-10-13')),
      counts: { scheduled: 2, confirmed: 0, cancelled: 0, pendingConfirmation: 2 },
      todaySummary: { plannedLessonCount: 2, confirmedLessonCount: details.length, actualTeachingMinutes: details.length * 60, studentAttendanceCount: details.length, performancePayFen: 0 }, monthSummary: summary })
    if (path.endsWith('/lessons')) {
      if (method === 'GET') return json(lessons.filter((lesson) => lesson.plannedStartAt >= queryValue('from') && lesson.plannedStartAt < queryValue('to')))
      if (method === 'POST') {
        if (failNextCreate) { failNextCreate = false; return json({ code: 'LESSON_TIME_CONFLICT', message: '该时段已有课程，请调整时间。', traceId: 'fixture-error' }, 409) }
        createdLessonCount++
        const lesson = { id: `created-${createdLessonCount}`, subject: bootstrap.subjects.find((item) => item.id === body.subjectId), lessonType: body.lessonType, participants: students.filter((student) => body.participantIds.includes(student.id)), plannedStartAt: body.plannedStartAt, plannedDurationMinutes: body.plannedDurationMinutes, status: 'SCHEDULED', source: 'MANUAL', version: 0 }
        lessons.push(lesson)
        return json(lesson)
      }
    }
    if (/^\/api\/workspaces\/fixture\/lessons\/[^/]+$/.test(path) && method === 'PATCH') {
      const lesson = lessons.find((item) => item.id === path.split('/').at(-1))
      if (!lesson) return json({ code: 'LESSON_NOT_FOUND', message: '课程不存在。' }, 404)
      if (body.expectedVersion !== lesson.version) return json({ code: 'LESSON_VERSION_CONFLICT', message: '课程已被修改，请刷新后重试。' }, 409)
      if (failNextUpdate) { failNextUpdate = false; return json({ code: 'LESSON_TIME_CONFLICT', message: '该时段已有课程，请调整时间。' }, 409) }
      Object.assign(lesson, { subject: bootstrap.subjects.find((item) => item.id === body.subjectId), lessonType: body.lessonType, participants: students.filter((student) => body.participantIds.includes(student.id)), plannedStartAt: body.plannedStartAt, plannedDurationMinutes: body.plannedDurationMinutes, version: lesson.version + 1 })
      return json(lesson)
    }
    if (path.endsWith('/confirmation')) {
      if (failNextConfirm) { failNextConfirm = false; return json({ code: 'SERVICE_UNAVAILABLE', message: '记录暂未保存，请重试。' }, 503) }
      const lesson = lessons.find((lesson) => path.includes(`/${lesson.id}/`))
      const blocked = lesson.id === 'blocked'
      lesson.status = blocked ? 'EXCEPTION_PENDING' : 'CONFIRMED'
      lesson.version++
      const workHourRecord = { id: `wh-${lesson.id}`, accountingOccurredAt: body.actualStartAt, salaryMonth: '2026-10', plannedMinutes: 60, actualMinutes: body.actualDurationMinutes, countedMinutes: blocked ? 0 : body.actualDurationMinutes, obligationMinutes: blocked ? 0 : body.actualDurationMinutes, performanceMinutes: 0, status: blocked ? 'PENDING' : 'ACTIVE' }
      const performancePay = { calculationStatus: blocked ? 'BLOCKED' : 'NOT_APPLICABLE', billableHeadcount: body.actualAttendeeStudentIds.length, performanceMinutes: 0, amountFen: blocked ? undefined : 0, blockReason: blocked ? 'MANUAL_THRESHOLD_CONFIRMATION_REQUIRED' : undefined, status: 'ACTIVE' }
      details.push({ lesson, workHourRecord, performancePay })
      return json({ lesson, confirmation: { id: `confirmation-${lesson.id}`, ...body, actualAttendanceHeadcount: body.actualAttendeeStudentIds.length, createdAt: '2026-10-13T06:00:00Z' }, workHourRecord, performancePay, monthSummary: summary })
    }
    if (path.includes('/salary-months/')) return json({ summary, details })
    unknownRequests.push(`${method} ${path}`)
    return json({ code: 'UNEXPECTED_TEST_REQUEST', message: '测试未配置该接口' }, 501)
  })
  // Test state lives only in this temporary browser session.
  page.dailyFlowFixture = { errors, requests, unknownRequests, bootstrap, lessons }
  await page.goto('http://127.0.0.1:5179/')
  await page.getByRole('heading', { name: '今天的课', exact: true }).waitFor()
  return { mode: 'isolated API fixture', viewport: '390x844', page: await page.title() }
}
