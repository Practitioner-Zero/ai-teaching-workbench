// Explicitly authorized live smoke check. Writes only to its isolated trial account.
async (page) => {
  const checks = []
  const assert = (condition, message) => { if (!condition) throw new Error(message); checks.push(message) }
  let bootstrap = page.trialWorkspace
  if (!bootstrap) {
  await page.getByRole('textbox', { name: /^学生 / }).fill('联调学生甲\n联调学生乙')
  await page.getByRole('textbox', { name: /^科目 / }).fill('联调数学')
  await page.getByRole('spinbutton', { name: '月度底薪（元）', exact: true }).fill('3000')
  await page.getByRole('spinbutton', { name: '义务课时（小时）', exact: true }).fill('1')
  await page.getByRole('spinbutton', { name: '一对一课酬（元 / 小时）', exact: true }).fill('100')
  await page.getByRole('spinbutton', { name: '班课小时费率' }).nth(0).fill('150')
  await page.getByRole('spinbutton', { name: '班课小时费率' }).nth(1).fill('200')
  const initialized = page.waitForResponse(r => r.url().endsWith('/api/workspaces/bootstrap') && r.request().method() === 'POST')
  await page.getByRole('button', { name: '创建并进入工作台', exact: true }).click()
  const response = await initialized
  assert(response.ok(), 'UI workspace initialization succeeds')
  bootstrap = await response.json()
  page.trialWorkspace = bootstrap
  }
  const origin = await page.evaluate(() => location.origin)
  const root = `${origin}/api/workspaces/${bootstrap.workspace.id}`
  const headers = { 'X-Requested-With': 'XMLHttpRequest' }
  const key = () => page.evaluate(() => crypto.randomUUID())
  async function post(path, data, idempotencyKey = undefined) {
    return page.request.post(path, { headers: { ...headers, ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) }, data, timeout: 30000 })
  }
  const lessonRequest = { subjectId: bootstrap.subjects[0].id, lessonType: 'ONE_TO_ONE', participantIds: [bootstrap.students[0].id], plannedStartAt: '2026-10-18T09:00:00+08:00', plannedDurationMinutes: 90 }
  const lessonKey = await key()
  const created = await post(`${root}/lessons`, lessonRequest, lessonKey)
  assert(created.ok(), 'Create one-to-one lesson')
  const lesson = await created.json()
  const replay = await post(`${root}/lessons`, lessonRequest, lessonKey)
  assert(replay.ok() && (await replay.json()).id === lesson.id, 'Lesson idempotency prevents duplicates')
  const command = { expectedVersion: lesson.version, outcomeCode: 'COMPLETED', actualStartAt: lessonRequest.plannedStartAt, actualDurationMinutes: 90, actualAttendeeStudentIds: lessonRequest.participantIds, teacherConfirmedHeadcount: 1, note: '独立测试账号验收' }
  const confirmed = await post(`${root}/lessons/${lesson.id}/confirmation`, command, await key())
  assert(confirmed.ok(), 'Confirm completed lesson')
  const confirmation = await confirmed.json()
  assert(confirmation.workHourRecord.obligationMinutes === 60 && confirmation.workHourRecord.performanceMinutes === 30, 'Obligation threshold splits 90 minutes into 60 + 30')
  assert(confirmation.performancePay.amountFen === 5000, 'One-to-one performance pay equals 50 yuan')
  const group = await post(`${root}/lessons`, { ...lessonRequest, lessonType: 'GROUP', participantIds: bootstrap.students.map(s => s.id), plannedStartAt: '2026-10-18T11:00:00+08:00', plannedDurationMinutes: 60 }, await key())
  assert(group.ok(), 'Create group lesson')
  const groupLesson = await group.json()
  const groupConfirmation = await post(`${root}/lessons/${groupLesson.id}/confirmation`, { ...command, expectedVersion: groupLesson.version, actualStartAt: '2026-10-18T11:00:00+08:00', actualDurationMinutes: 60, actualAttendeeStudentIds: bootstrap.students.map(s => s.id), teacherConfirmedHeadcount: 2 }, await key())
  assert(groupConfirmation.ok() && (await groupConfirmation.json()).performancePay.amountFen === 15000, 'Two-student group performance pay equals 150 yuan')
  const salary = await page.request.get(`${root}/salary-months/2026-10`)
  assert(salary.ok(), 'Salary endpoint responds')
  const summary = (await salary.json()).summary
  assert(summary.confirmedEffectiveMinutes === 150 && summary.performanceMinutes === 90 && summary.performancePayFen === 20000, 'Monthly summary totals 150 minutes and 200 yuan performance pay')
  const recurring = { subjectId: lessonRequest.subjectId, lessonType: 'ONE_TO_ONE', participantIds: lessonRequest.participantIds, effectiveFrom: '2026-10-20', effectiveUntil: '2026-10-27', plannedStartTime: '19:00', plannedDurationMinutes: 60, weekdays: [2] }
  const preview = await post(`${root}/recurring-schedules/preview`, recurring)
  assert(preview.ok() && (await preview.json()).occurrenceCount === 2, 'Recurring schedule preview has two lessons')
  const recurringKey = await key()
  const scheduled = await post(`${root}/recurring-schedules`, recurring, recurringKey)
  assert(scheduled.ok(), 'Create recurring schedule')
  const schedule = await scheduled.json()
  assert(schedule.createdLessonCount === 2, 'Recurring schedule creates two lessons')
  const repeated = await post(`${root}/recurring-schedules`, recurring, recurringKey)
  assert(repeated.ok() && (await repeated.json()).recurringScheduleId === schedule.recurringScheduleId, 'Recurring creation is idempotent')
  const conflicts = await post(`${root}/recurring-schedules/preview`, recurring)
  assert(conflicts.ok() && (await conflicts.json()).conflicts.length === 2, 'Repeated schedule detects both conflicts')
  await page.reload()
  await page.getByRole('link', { name: '统计', exact: true }).click()
  await page.getByText('加载中', { exact: true }).waitFor({ state: 'hidden' }).catch(() => {})
  assert((await page.request.get(`${origin}/api/auth/me`)).ok(), 'Session survives reload')
  return { checks, monthlySummary: { confirmedEffectiveMinutes: summary.confirmedEffectiveMinutes, performanceMinutes: summary.performanceMinutes, performancePayFen: summary.performancePayFen } }
}
